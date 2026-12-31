import { impressionScores } from './impression-score';
import { FeedbackPageResultDto } from '../../../../contracts/feedback/feedback.interface';
import { LocalMingleRepository } from '../events/mingle.repository';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import type { FeedbackStateRecord, FeedbackStatRecord } from '../../entity/feedback/feedback.entity';
import { FEEDBACK_STATES_TABLE_NAME } from '../../entity/feedback/feedback.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { type WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
import { Injectable, inject } from '@angular/core';

import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import { FeedbackDetailDto } from '../../../../contracts/feedback/feedback.interface';
import type { FeedbackReceivedEventDto, FeedbackNoteRequestDto, FeedbackStateDto } from '../../../../contracts/feedback/feedback.interface';


import { LocalEventsRepository } from '../events/events.repository';
import { WorkspaceUsersRepository } from '../accounts/workspace-users.repository';

@Injectable({
  providedIn: 'root'
})
export class LocalFeedbackRepository {
  private readonly eventsRepository = inject(LocalEventsRepository);
  private readonly mingleRepository = inject(LocalMingleRepository);
  private readonly usersRepository = inject(WorkspaceUsersRepository);
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  queryMinglePeers(userId: string, events: readonly Pick<ActivityEventRecord, 'id' | 'mode'>[]): Record<string, string[]> {
    return this.mingleRepository.completedPeers(userId, events.filter(event => event.mode === 'Mingle').map(event => event.id));
  }

  async flushToIndexedDb(): Promise<void> {
    await this.memoryDb.flushToIndexedDb();
  }

  queryFeedbackStates(userId: string): FeedbackStateDto[] {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    const table = this.memoryDb.read()[FEEDBACK_STATES_TABLE_NAME];
    const states: FeedbackStateDto[] = [];
    for (const id of table.ids) {
      const row = table.byId[id];
      if (row?.userId === normalizedUserId) states.push(this.toState(row));
    }
    return states;
  }

  queryFeedbackState(userId: string, eventId: string): FeedbackStateDto | undefined {
    const key = this.feedbackStateRecordId(userId, eventId);
    const record = this.memoryDb.read()[FEEDBACK_STATES_TABLE_NAME].byId[key];
    return record && this.toState(record);
  }

  private toState(record: FeedbackStateRecord): FeedbackStateDto {
    return {
      eventId: record.eventId,
      removed: record.removed,
      submittedAtIso: record.submittedAtIso ?? '',
      removedAtIso: record.removedAtIso ?? '',
      organizerNote: record.organizerNote,
      answersByCardId: this.visibleAnswers(record.userId, record)
    };
  }

  private *received(userId: string, eventIds: ReadonlySet<string>) {
    const table = this.memoryDb.read()[FEEDBACK_STATES_TABLE_NAME];
    for (const id of table.ids) {
      const record = table.byId[id];
      if (!record || record.userId === userId || !eventIds.has(record.eventId)) continue;
      if (this.usersRepository.isHiddenPeer(userId, record.userId)) continue;
      const answers = Object.values(this.visibleAnswers(userId, record));
      const organizerNote = record.organizerNote.trim();
      if (organizerNote || answers.length) yield { record, organizerNote, answers };
    }
  }

  queryReceivedFeedback(userId: string, ownedEventIdsInput: Iterable<string>): FeedbackReceivedEventDto[] {
    const normalizedUserId = userId.trim();
    const ownedEventIds = new Set(ownedEventIdsInput);
    if (!normalizedUserId || !ownedEventIds.size) return [];
    const byEventId = new Map<string, FeedbackReceivedEventDto['entries']>();
    for (const { record, organizerNote, answers } of this.received(normalizedUserId, ownedEventIds)) {
      const viewer = this.usersRepository.queryUserById(record.userId);
      const entries = byEventId.get(record.eventId) ?? [];
      entries.push({
        viewerUserId: record.userId,
        viewerName: viewer?.name?.trim() || record.userId,
        viewerInitials: viewer?.initials?.trim() || AppUtils.initialsFromText(viewer?.name?.trim() || record.userId),
        viewerGender: (viewer?.gender === 'woman' ? 'woman' : 'man') as 'woman' | 'man',
        viewerImageUrl: AppUtils.firstImageUrl(viewer?.images),
        eventId: record.eventId,
        submittedAtIso: record.submittedAtIso ?? '',
        updatedAtIso: record.submittedAtIso ?? '',
        organizerNote,
        answers
      });
      byEventId.set(record.eventId, entries);
    }

    return [...byEventId.entries()]
      .map(([eventId, entries]) => ({
        eventId,
        entries: entries.sort((left, right) => right.updatedAtIso.localeCompare(left.updatedAtIso))
      }))
      .sort((left, right) => right.eventId.localeCompare(left.eventId));
  }

  queryReceivedFeedbackStatRecords(userId: string, eventId: string): FeedbackStatRecord[] {
    const normalizedUserId = userId.trim();
    const normalizedEventId = eventId.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return [];
    }
    const owned = this.eventsRepository.queryItemsByUser(normalizedUserId, normalizedEventId)
      .some(row => row.type !== 'invitations' && row.status !== 'T'
        && (row.creatorUserId === normalizedUserId || row.adminIds?.includes(normalizedUserId)));
    if (!owned) return [];

    const records: FeedbackStatRecord[] = [];
    for (const { record, answers } of this.received(normalizedUserId, new Set([normalizedEventId]))) {
      const eventAnswer = answers.find(answer => answer.kind === 'event');
      const submittedAtIso = record.submittedAtIso ?? eventAnswer?.submittedAtIso ?? '';
      records.push({
        eventId: normalizedEventId,
        viewerUserId: record.userId,
        submittedAtIso,
        updatedAtIso: submittedAtIso,
        overallValue: eventAnswer?.primaryValue ?? '',
        improveValue: eventAnswer?.secondaryValue ?? '',
        personalityTraitIds: eventAnswer?.personalityTraitIds ?? []
      });
    }
    return records.sort((left, right) => right.updatedAtIso.localeCompare(left.updatedAtIso));
  }

  submitFeedback(userId: string, request: FeedbackDetailDto): void {
    const cards = FeedbackDetailDto.cloneCards(request.cards);
    if (!cards.length) return;
    const normalizedEventId = request.eventId.trim();
    const submittedAtIso = request.submittedAtIso.trim() || new Date().toISOString();
    const nextAnswersByCardId: Record<string, FeedbackStateRecord['answersByCardId'][string]> = {};
    for (const card of cards) {
      const cardId = card.id;
      const eventComment = card.eventComment;
      if ([...eventComment].length > 160) {
        throw new Error('Event feedback comments may contain at most 160 characters.');
      }
      nextAnswersByCardId[cardId] = {
        cardId,
        eventId: normalizedEventId,
        kind: card.kind,
        targetUserId: card.targetUserId ?? null,
        targetRole: card.targetRole ?? 'Member',
        primaryValue: card.answerPrimary,
        secondaryValue: card.answerSecondary,
        eventComment,
        personalityTraitIds: card.selectedTraitIds,
        tags: [],
        submittedAtIso
      };
    }
    this.updateFeedbackState(userId, normalizedEventId, current => ({
      ...current,
      removed: false,
      removedAtIso: null,
      submittedAtIso,
      answersByCardId: {
        ...current.answersByCardId,
        ...nextAnswersByCardId
      }
    }));
  }

  saveFeedbackNote(request: FeedbackNoteRequestDto): void {
    this.updateFeedbackState(request.userId, request.eventId, current => ({
      ...current,
      organizerNote: request.text.trim()
    }));
  }

  removeFeedbackEvent(userId: string, eventId: string): void {
    this.updateFeedbackState(userId, eventId, current => ({
      ...current,
      removed: true,
      removedAtIso: new Date().toISOString()
    }));
  }

  restoreFeedbackEvent(userId: string, eventId: string): void {
    this.updateFeedbackState(userId, eventId, current => ({
      ...current,
      removed: false,
      removedAtIso: null
    }));
  }

  private updateFeedbackState(
    userId: string,
    eventId: string,
    updater: (current: FeedbackStateRecord) => FeedbackStateRecord
  ): void {
    const normalizedUserId = userId.trim();
    const normalizedEventId = eventId.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return;
    }
    this.memoryDb.write(current => {
      const table = current[FEEDBACK_STATES_TABLE_NAME];
      const recordId = this.feedbackStateRecordId(normalizedUserId, normalizedEventId);
      const existing = table.byId[recordId] ?? this.createEmptyFeedbackState(normalizedUserId, normalizedEventId);
      const nextRecord = updater(existing);
      const feedbackDeltas = new Map<string, FeedbackCounterDelta>();
      const previousBucket = this.feedbackBucket(existing);
      const nextBucket = this.feedbackBucket(nextRecord);
      if (previousBucket !== nextBucket) {
        this.addFeedbackCounterDelta(feedbackDeltas, normalizedUserId, previousBucket, -1);
        this.addFeedbackCounterDelta(feedbackDeltas, normalizedUserId, nextBucket, 1);
      }
      const wasActiveSubmission = Boolean(existing.submittedAtIso?.trim()) && !existing.removed;
      const isActiveSubmission = Boolean(nextRecord.submittedAtIso?.trim()) && !nextRecord.removed;
      if (wasActiveSubmission !== isActiveSubmission) {
        const ownEventDelta = isActiveSubmission ? 1 : -1;
        for (const ownerUserId of this.eventsRepository.feedbackAdminUserIds(normalizedEventId)) {
          this.addFeedbackCounterDelta(feedbackDeltas, ownerUserId, 'ownEvents', ownEventDelta);
        }
      }
      const next = {
        ...current,
        [FEEDBACK_STATES_TABLE_NAME]: {
          byId: {
            ...table.byId,
            [recordId]: nextRecord
          },
          ids: table.byId[recordId] ? table.ids : [...table.ids, recordId]
        },
        [USERS_TABLE_NAME]: this.applyFeedbackCounterDeltas(current[USERS_TABLE_NAME], feedbackDeltas)
      };
      if (isActiveSubmission && (nextRecord.answersByCardId !== existing.answersByCardId || existing.removed)) {
        const targets = Object.values(nextRecord.answersByCardId).map(answer => answer.targetUserId ?? '').filter(Boolean);
        const scores = impressionScores(next, [normalizedUserId, ...targets]);
        const table = next[USERS_TABLE_NAME];
        const byId = { ...table.byId };
        for (const [id, score] of scores) {
          const user = byId[id];
          if (user && user.impressions?.score !== score) byId[id] = { ...user, impressions: { ...user.impressions, score } };
        }
        next[USERS_TABLE_NAME] = { ...table, byId };
      }
      return next;
    });
  }

  private feedbackBucket(record: FeedbackStateRecord): FeedbackCounterBucket {
    if (record.removed) {
      return 'removed';
    }
    return record.submittedAtIso?.trim() ? 'feedbacked' : 'pending';
  }

  private addFeedbackCounterDelta(
    deltas: Map<string, FeedbackCounterDelta>,
    userId: string,
    bucket: FeedbackCounterBucket,
    amount: number
  ): void {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return;
    }
    const current = deltas.get(normalizedUserId) ?? this.emptyFeedbackCounterDelta();
    deltas.set(normalizedUserId, {
      ...current,
      [bucket]: current[bucket] + amount
    });
  }

  private applyFeedbackCounterDeltas(
    usersTable: WorkspaceMemorySchema[typeof USERS_TABLE_NAME],
    deltas: ReadonlyMap<string, FeedbackCounterDelta>
  ): WorkspaceMemorySchema[typeof USERS_TABLE_NAME] {
    if (deltas.size === 0) {
      return usersTable;
    }
    const byId = { ...usersTable.byId };
    for (const [userId, delta] of deltas) {
      const user = byId[userId];
      if (!user) {
        continue;
      }
      byId[userId] = this.withFeedbackCounterDelta(user, delta);
    }
    return { ...usersTable, byId };
  }

  private withFeedbackCounterDelta(user: WorkspaceUserRecord, delta: FeedbackCounterDelta): WorkspaceUserRecord {
    const current = user.activities.feedbackCounts;
    const ownEvents = this.counter(current?.ownEvents) + delta.ownEvents;
    const pending = this.counter(current?.pending) + delta.pending;
    const feedbacked = this.counter(current?.feedbacked) + delta.feedbacked;
    const removed = this.counter(current?.removed) + delta.removed;
    const nextOwnEvents = Math.max(0, ownEvents);
    const nextPending = Math.max(0, pending);
    return {
      ...user,
      activities: {
        ...user.activities,
        feedback: Math.max(0, this.counter(user.activities.feedback) + nextPending - this.counter(current?.pending)
          + nextOwnEvents - this.counter(current?.ownEvents)),
        feedbackCounts: {
          ownEvents: nextOwnEvents,
          pending: nextPending,
          feedbacked: Math.max(0, feedbacked),
          removed: Math.max(0, removed)
        }
      }
    };
  }

  private counter(value: number | null | undefined): number {
    return Math.max(0, Math.trunc(Number(value) || 0));
  }

  private emptyFeedbackCounterDelta(): FeedbackCounterDelta {
    return { ownEvents: 0, pending: 0, feedbacked: 0, removed: 0 };
  }

  private createEmptyFeedbackState(userId: string, eventId: string): FeedbackStateRecord {
    return {
      id: this.feedbackStateRecordId(userId, eventId),
      userId,
      eventId,
      removed: false,
      submittedAtIso: null,
      removedAtIso: null,
      organizerNote: '',
      answersByCardId: {}
    };
  }

  private feedbackStateRecordId(userId: string, eventId: string): string {
    return `${userId.trim()}::${eventId.trim()}`;
  }

  private visibleAnswers(userId: string, record: FeedbackStateRecord): FeedbackStateRecord['answersByCardId'] {
    const answers = FeedbackPageResultDto.cloneFeedbackAnswersByCardId(record.answersByCardId);
    for (const key of Object.keys(answers)) {
      const answer = answers[key];
      if (answer.targetUserId && this.usersRepository.isHiddenPeer(userId, answer.targetUserId)) delete answers[key];
    }
    return answers;
  }
}

type FeedbackCounterBucket = 'ownEvents' | 'pending' | 'feedbacked' | 'removed';

interface FeedbackCounterDelta {
  ownEvents: number;
  pending: number;
  feedbacked: number;
  removed: number;
}
