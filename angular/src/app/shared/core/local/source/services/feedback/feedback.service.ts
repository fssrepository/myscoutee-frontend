import { LocalFeedbackEvaluationsRepository } from '../../repositories/feedback/feedback-evaluations.repository';
import type { FeedbackQueryDto, FeedbackNoteRequestDto, FeedbackPageQueryDto, FeedbackStatDto, FeedbackStatQueryDto } from '../../../../contracts/feedback/feedback.interface';
import { FeedbackDetailDto, FeedbackPageResultDto } from '../../../../contracts/feedback/feedback.interface';
import { LocalFeedbackRepository } from '../../repositories/feedback/feedback.repository';
import { LocalEventsRepository } from '../../repositories/events/events.repository';
import { LocalActivityEventsMapper, LocalFeedbackMapper, WorkspaceUsersMapper } from '../../mappers';
import { Injectable, inject } from '@angular/core';
import { LocalCommunityCasesRepository } from '../../repositories/community/community-cases.repository';
import { LocalCommunityAccessService } from '../community/community-access.service';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { WorkspaceNotificationsRepository } from '../../repositories/notifications/workspace-notifications.repository';
import { LocalServiceOfferingsRepository } from '../../repositories/community/service-offerings.repository';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';
import { COMMUNITY_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
import { SERVICE_RATING_CRITERIA } from '../../../../contracts/affinity/rating-snapshot';
import type { IFeedbackService, FeedbackEvaluationKey, FeedbackEvaluation, FeedbackCommand, FeedbackBucket } from '../../../../contracts/feedback/feedback.interface';
import { LocalCommunityGroupsRepository } from '../../repositories/groups/community-groups.repository';

@Injectable({ providedIn: 'root' })
export class LocalFeedbackService extends LocalRouteDelayService implements IFeedbackService {
  private readonly repository = inject(LocalCommunityCasesRepository);
  private readonly evaluations = inject(LocalFeedbackEvaluationsRepository);
  private readonly access = inject(LocalCommunityAccessService);
  private readonly users = inject(WorkspaceUsersRepository);
  private readonly notifications = inject(WorkspaceNotificationsRepository);
  private readonly offerings = inject(LocalServiceOfferingsRepository);
  private readonly groups = inject(LocalCommunityGroupsRepository);
  private readonly eventsRepository = inject(LocalEventsRepository);
  private readonly feedbackRepository = inject(LocalFeedbackRepository);
  private running = false;

  /** The saved work is also drained after reload. */
  wake(): void {
    queueMicrotask(() => { void this.drain().catch(error => console.error('Feedback worker failed', error)); });
  }

  async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.repository.ready();
      for (const { caseId, work } of this.repository.pendingFeedbackWork()) {
        const feedback = new Map(this.evaluations.forCase(caseId).map(row => [row.id, row]));
        for (const provider of work.providers) {
          for (const viewer of work.reviewers) {
            if (viewer === provider.accountId) continue;
            const id = `${caseId}:${provider.accountId}:${viewer}`;
            if (!feedback.has(id)) {
              feedback.set(id, {
                id, baseGroupId: COMMUNITY_BASE_GROUP_ID, caseId, caseTitle: work.caseTitle,
                serviceId: provider.serviceId, providerAccountId: provider.accountId, viewerAccountId: viewer,
                status: 'pending', criteria: {}, average: null, comment: '', createdAtIso: work.createdAtIso, submittedAtIso: null
              });
            }
            this.notify(id, 'feedback-evaluation-ready', viewer, work.caseTitle, caseId);
          }
        }
        this.evaluations.save(caseId, [...feedback.values()]);
        this.repository.completeFeedbackWork(caseId);
      }
      await this.repository.flush();
    } finally {
      this.running = false;
    }
  }

  private async actor(id: string, signal?: AbortSignal) {
    await this.repository.ready();
    signal?.throwIfAborted();
    return this.access.actor(id);
  }

  private async evaluationWindow(userId: string, bucket: FeedbackBucket, offset: number, size: number) {
    const actor = await this.actor(userId);
    const stored = this.users.queryUserById(actor)?.menuCounters ?? {};
    const counts = Object.fromEntries(['pending', 'feedbacked', 'removed', 'received']
      .map(key => [key, stored[`feedbackEvaluation_${key}`] ?? 0]));
    const rows = this.evaluations.rows(actor).filter(row => {
      const own = row.viewerAccountId === actor;
      if (!own && (row.providerAccountId !== actor || row.status !== 'feedbacked')) return false;
      const key = own ? row.status : 'received';
      if (this.access.isHiddenPeer(actor, own ? row.providerAccountId : row.viewerAccountId)) {
        counts[key] = Math.max(0, counts[key] - 1);
        return false;
      }
      return key === bucket;
    })
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso) || a.id.localeCompare(b.id));
    const items = rows.slice(offset, offset + size).map(feedback => {
      const offering = feedback.serviceId ? this.offerings.find(feedback.serviceId) : null;
      const visible = offering?.baseGroupId === COMMUNITY_BASE_GROUP_ID
        && (offering.status === 'published' || offering.ownerAccountId === actor || offering.staffAccountIds.includes(actor));
      return {
        feedback: structuredClone(feedback),
        providerName: this.users.queryUserById(feedback.providerAccountId)?.name ?? '',
        reviewerName: this.users.queryUserById(feedback.viewerAccountId)?.name ?? '',
        serviceTitle: visible ? offering.title : null,
        serviceImageUrl: visible ? offering.imageUrls[0] ?? null : null
      };
    });
    return { items, total: counts[bucket], counts };
  }
  async action({ caseId, id }: FeedbackEvaluationKey, command: FeedbackCommand): Promise<void> {
    return this.withRouteDelay('/feedback', async () => {
      const actor = await this.actor(command.userId);
      const batch = this.evaluations.forCase(caseId);
      const index = batch.findIndex(row => row.id === id && row.viewerAccountId === actor);
      const row = batch[index];
      if (!row || this.access.isHiddenPeer(actor, row.providerAccountId)) throw new Error('Feedback not found');
      let next: FeedbackEvaluation;
      if (command.action === 'submit' && row.status === 'pending') {
        const criteria = command.criteria ?? {};
        const keys = SERVICE_RATING_CRITERIA.criteria.map(c => c.id);
        const comment = command.comment ?? '';
        if (Object.keys(criteria).length !== keys.length
          || keys.some(k => !Number.isInteger(criteria[k]) || criteria[k] < 1 || criteria[k] > 10)
          || comment.length > 160) throw new Error('Invalid feedback');
        next = { ...row, status: 'feedbacked', criteria: { ...criteria },
          average: keys.reduce((n, k) => n + criteria[k], 0) / keys.length,
          comment: comment.trim(), submittedAtIso: new Date().toISOString() };
      } else if (command.action === 'remove' && row.status === 'pending') {
        next = { ...row, status: 'removed' };
      } else if (command.action === 'restore' && row.status === 'removed') {
        next = { ...row, status: 'pending' };
      } else {
        throw new Error('Feedback changed');
      }
      const updated = batch.slice();
      updated[index] = next;
      this.evaluations.save(caseId, updated);
      if (command.action === 'submit') {
        this.notify(id, 'feedback-evaluation-submitted', row.providerAccountId, row.caseTitle, caseId);
      }
      await this.repository.flush();
    });
  }

  async stats(userId: string, provider: string, signal?: AbortSignal) {
    const stats = await this.withRouteDelay('/feedback', async () => {
      const actor = await this.actor(userId, signal);
      if (this.access.isHiddenPeer(actor, provider)) throw new Error('Feedback not found');
      const criteria = Object.fromEntries(SERVICE_RATING_CRITERIA.criteria.map(c => [c.id, 0]));
      let count = 0;
      let total = 0;
      for (const row of this.evaluations.rows(provider)) {
        if (row.providerAccountId !== provider || row.status !== 'feedbacked'
          || this.access.isHiddenPeer(actor, row.viewerAccountId)) continue;
        count++;
        total += row.average ?? 0;
        for (const { id } of SERVICE_RATING_CRITERIA.criteria) criteria[id] += row.criteria[id];
      }
      if (count) {
        for (const { id } of SERVICE_RATING_CRITERIA.criteria) criteria[id] /= count;
      }
      return { count, average: count ? total / count : 0, criteria };
    }, signal);
    signal?.throwIfAborted();
    return stats;
  }

  private notify(id: string, kind: string, actor: string, title: string, caseId: string): void {
    const recipientUserId = this.access.profileId(actor);
    if (!this.users.queryUserById(recipientUserId)) return;
    this.notifications.append([{
      id: `${kind}:${id}`, recipientUserId, kind, category: 'scheduled', title, message: title,
      createdAtIso: new Date().toISOString(), sourceType: 'feedback-evaluation', sourceId: id,
      actionPath: `/game?feedback=true&workspaceGroupId=${COMMUNITY_BASE_GROUP_ID}`,
      payload: { workspaceGroupId: COMMUNITY_BASE_GROUP_ID, caseId, notification_message_key: `notification.kind.${kind}.message` }
    }]);
  }

  async loadPage(query: FeedbackPageQueryDto): Promise<FeedbackPageResultDto> {
    const normalizedUserId = query.userId.trim();
    if (!normalizedUserId) {
      return new FeedbackPageResultDto();
    }
    return this.withRouteDelay('/feedback', async () => {
      await this.repository.ready();
      query = { ...query, page: Math.max(0, Math.trunc(query.page || 0)), pageSize: Math.max(1, Math.min(50, Math.trunc(query.pageSize || 1))) };
      const records = this.eventsRepository.queryFeedbackCandidateItemsByUser(normalizedUserId)
        .filter(event => !query.campaignId || event.campaignId === query.campaignId);
      const organizerRecords = this.eventsRepository.queryHostingItemsByUser(normalizedUserId)
        .filter(event => !query.campaignId || event.campaignId === query.campaignId);
      const events = LocalActivityEventsMapper.toDtoList(records);
      const organizerEvents = LocalActivityEventsMapper.toDtoList(organizerRecords);
      const users = this.users.queryVisibleUsers(normalizedUserId);
      const activeUserRecord = this.users.queryUserById(normalizedUserId);
      const activeUser = activeUserRecord ? WorkspaceUsersMapper.toDto(activeUserRecord) : users[0] ?? null;
      if (!activeUser) {
        return new FeedbackPageResultDto();
      }
      const result = LocalFeedbackMapper.toPageResult({
        query,
        events,
        organizerEvents,
        users,
        activeUser,
        minglePeersByEventId: this.feedbackRepository.queryMinglePeers(normalizedUserId, records),
        states: this.feedbackRepository.queryFeedbackStates(normalizedUserId),
        receivedEvents: this.feedbackRepository.queryReceivedFeedback(normalizedUserId,
          organizerRecords.filter(record => record.type !== 'invitations' && record.status !== 'T').map(record => record.id))
      });
      const workspaceId = activeUserRecord?.workspaceGroupId;
      if (query.campaignId || (workspaceId !== COMMUNITY_BASE_GROUP_ID
        && (!workspaceId || this.groups.find(workspaceId)?.groupType !== 'community'))) return result;
      const size = query.pageSize;
      const evaluations = await this.evaluationWindow(normalizedUserId,
        query.filter === 'own-events' ? 'received' : query.filter,
        Math.max(0, query.page * size - result.total), Math.max(0, size - result.items.length));
      return new FeedbackPageResultDto({ ...result, total: result.total + evaluations.total,
        evaluations: evaluations.items, evaluationCounts: evaluations.counts });
    });
  }

  async loadStatistics(query: FeedbackStatQueryDto): Promise<FeedbackStatDto> {
    const normalizedUserId = query.userId.trim();
    const normalizedEventId = query.eventId.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return {
        eventId: normalizedEventId,
        totalResponses: 0,
        sections: []
      };
    }
    return this.withRouteDelay('/feedback', async () => {
      return LocalFeedbackMapper.toStat({
        query: {
          userId: normalizedUserId,
          eventId: normalizedEventId
        },
        records: this.feedbackRepository.queryReceivedFeedbackStatRecords(
          normalizedUserId,
          normalizedEventId
        )
      });
    });
  }

  async loadDetail(query: FeedbackQueryDto): Promise<FeedbackDetailDto> {
    return this.withRouteDelay('/feedback', async () => {
      const detail = this.readDetail(query);
      return detail.withPersistedState(this.feedbackRepository.queryFeedbackState(query.userId, query.eventId));
    });
  }

  private readDetail(query: FeedbackQueryDto): FeedbackDetailDto {
    const normalizedUserId = query.userId.trim();
    const normalizedEventId = query.eventId.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return new FeedbackDetailDto({ eventId: normalizedEventId });
    }

    const records = this.eventsRepository.queryFeedbackCandidateItemsByUser(normalizedUserId, normalizedEventId);
    const events = LocalActivityEventsMapper.toDtoList(records);
    const users = this.users.queryVisibleUsers(normalizedUserId);
    const activeUserRecord = this.users.queryUserById(normalizedUserId);
    const activeUser = activeUserRecord ? WorkspaceUsersMapper.toDto(activeUserRecord) : users[0] ?? null;
    if (!activeUser) {
      return new FeedbackDetailDto({ eventId: normalizedEventId });
    }
    return LocalFeedbackMapper.toDetail({
      query: {
        userId: normalizedUserId,
        eventId: normalizedEventId
      },
      events,
      users,
      activeUser,
      minglePeersByEventId: this.feedbackRepository.queryMinglePeers(normalizedUserId, records)
    });
  }

  async submit(userId: string, request: FeedbackDetailDto): Promise<FeedbackDetailDto> {
    if (!userId.trim() || !request.eventId || !request.cards.length) {
      throw new Error('A feedback user, event, and at least one answer are required.');
    }
    return this.withRouteDelay('/feedback', async (): Promise<FeedbackDetailDto> => {
      const event = this.eventsRepository.queryEventRecordById(userId, request.eventId);
      const allowed = this.readDetail({ userId, eventId: request.eventId });
      const cards = new Map(allowed.cards.map(card => [card.id, card]));
      if (request.cards.some(card => {
        const target = cards.get(card.id);
        return !target || target.kind !== card.kind || target.targetUserId !== card.targetUserId;
      })) throw new Error('Invalid feedback target for this event.');
      const previous = this.feedbackRepository.queryFeedbackState(userId, request.eventId);
      this.feedbackRepository.submitFeedback(userId, request);
      if (event && (!previous?.submittedAtIso || previous.removed)) {
        const actorId = userId.trim();
        const actor = this.users.queryUserById(actorId);
        const recipients = new Set(request.cards.map(card => card.targetUserId).filter((id): id is string => !!id && id !== actorId));
        const eventTitle = event.title?.trim() || 'Event';
        const createdAtIso = new Date().toISOString();
        this.notifications.append(Array.from(recipients, recipientUserId => ({
          id: `feedback-submitted:${event.id}:${actorId}:${recipientUserId}`,
          recipientUserId,
          kind: 'feedback-submitted',
          category: 'event',
          title: 'New feedback',
          message: `You received feedback for ${eventTitle}.`,
          createdAtIso,
          readAtIso: null,
          senderUserId: actorId,
          senderName: actor?.name ?? null,
          senderAvatarUrl: actor?.images?.[0] ?? null,
          actionPath: '/game',
          sourceType: 'event',
          sourceId: event.id,
          payload: { eventId: event.id, eventTitle, senderUserId: actorId }
        })));
      }
      await this.feedbackRepository.flushToIndexedDb();
      const persistedState = this.feedbackRepository.queryFeedbackState(userId, request.eventId);
      if (!persistedState?.submittedAtIso || request.cards.some(card => !persistedState.answersByCardId?.[card.id])) {
        throw new Error('Local feedback persistence was not confirmed.');
      }
      return request.withPersistedState(persistedState);
    });
  }

  async saveNote(request: FeedbackNoteRequestDto): Promise<void> {
    await this.waitForRouteDelay('/feedback');
    this.feedbackRepository.saveFeedbackNote(request);
    await this.feedbackRepository.flushToIndexedDb();
  }

  async remove(userId: string, eventId: string): Promise<void> {
    return this.withRouteDelay('/feedback', async (): Promise<void> => {
      this.feedbackRepository.removeFeedbackEvent(userId, eventId);
      await this.feedbackRepository.flushToIndexedDb();
    });
  }

  async restore(userId: string, eventId: string): Promise<void> {
    return this.withRouteDelay('/feedback', async (): Promise<void> => {
      this.feedbackRepository.restoreFeedbackEvent(userId, eventId);
      await this.feedbackRepository.flushToIndexedDb();
    });
  }
}
