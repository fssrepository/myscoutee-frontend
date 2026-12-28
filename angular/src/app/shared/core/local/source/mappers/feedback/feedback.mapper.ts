import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { ActivityMemberRole, FeedbackListFilter } from '../../../../common/workspace-constants';
import { FeedbackDetailDto, FeedbackPageResultDto } from '../../../../contracts/feedback/feedback.interface';
import type { ActivityEventDTO } from '../../../../contracts/common/activity.interface';
import type { FeedbackCardDto, FeedbackDto, FeedbackPageCountsDto, FeedbackPageQueryDto, FeedbackPageStateSnapshotDto, FeedbackQueryDto, FeedbackReceivedEntryDto, FeedbackReceivedEventDto, FeedbackStatDto, FeedbackStatOptionDto, FeedbackStatQueryDto, FeedbackStatSectionDto, FeedbackStatSectionKey, FeedbackStateDto, SubmittedFeedbackAnswer } from '../../../../contracts/feedback/feedback.interface';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import type { FeedbackStatRecord } from '../../entity/feedback/feedback.entity';

export class LocalFeedbackMapper {
  private static readonly DEFAULT_UNLOCK_DELAY_MS = 2 * 60 * 60 * 1000;

  static toPageResult(options: {
    query: FeedbackPageQueryDto;
    events: readonly ActivityEventDTO[];
    organizerEvents?: readonly ActivityEventDTO[];
    users: readonly UserDto[];
    activeUser: UserDto;
    states: readonly FeedbackStateDto[];
    receivedEvents: readonly FeedbackReceivedEventDto[];
    minglePeersByEventId?: Readonly<Record<string, readonly string[]>>;
    feedbackUnlockDelayMs?: number;
    nowMs?: number;
  }): FeedbackPageResultDto {
    const query = this.normalizeQuery(options.query);
    const events = this.uniqueEvents(options.events);
    const organizerEvents = this.uniqueEvents(options.organizerEvents ?? options.events);
    const users = this.uniqueUsers(options.users, options.activeUser);
    const state = this.stateSnapshotFromDtos(options.states);
    const receivedEvents = this.cloneReceivedEvents(options.receivedEvents);
    const receivedByEventId = new Map(receivedEvents.map(item => [item.eventId, item.entries]));
    const unlockDelayMs = options.feedbackUnlockDelayMs ?? this.DEFAULT_UNLOCK_DELAY_MS;
    const nowMs = options.nowMs ?? Date.now();
    const feedbackCards = this.toFeedbackCards({
      events,
      users,
      activeUser: options.activeUser,
      minglePeersByEventId: options.minglePeersByEventId,
      feedbackUnlockDelayMs: unlockDelayMs,
      nowMs
    });
    const cardsByEventId = this.cardsByEventId(feedbackCards);
    const allItems = this.toFeedbackEventItems({
      events,
      cardsByEventId,
      state,
      activeUserId: options.activeUser.id,
      minglePeersByEventId: options.minglePeersByEventId,
      feedbackUnlockDelayMs: unlockDelayMs,
      nowMs
    });
    const organizerItems = this.toOrganizerItems(organizerEvents, receivedByEventId, unlockDelayMs, nowMs);
    const filtered = this.filterItems(query.filter, allItems, organizerItems);
    const pageItems = filtered.slice(query.page * query.pageSize, (query.page * query.pageSize) + query.pageSize);

    return new FeedbackPageResultDto({
      items: pageItems,
      total: filtered.length,
      allItems,
      organizerItems,
      receivedEvents,
      state,
      counts: this.counts(options.activeUser)
    });
  }

  static toDetail(options: {
    query: FeedbackQueryDto;
    events: readonly ActivityEventDTO[];
    users: readonly UserDto[];
    activeUser: UserDto;
    minglePeersByEventId?: Readonly<Record<string, readonly string[]>>;
    feedbackUnlockDelayMs?: number;
    nowMs?: number;
  }): FeedbackDetailDto {
    const eventId = options.query.eventId.trim();
    const userId = options.query.userId.trim();
    if (!userId || !eventId) {
      return new FeedbackDetailDto({ eventId });
    }
    const events = this.uniqueEvents(options.events);
    const event = events.find(item => item.id === eventId) ?? null;
    if (!event) {
      return new FeedbackDetailDto({ eventId });
    }
    const users = this.uniqueUsers(options.users, options.activeUser);
    const cards = this.toFeedbackCards({
      events: [event],
      users,
      activeUser: options.activeUser,
      minglePeersByEventId: options.minglePeersByEventId,
      feedbackUnlockDelayMs: options.feedbackUnlockDelayMs ?? this.DEFAULT_UNLOCK_DELAY_MS,
      nowMs: options.nowMs ?? Date.now()
    }).filter(card => card.eventId === eventId);
    return new FeedbackDetailDto({
      eventId,
      title: event.title,
      cards
    });
  }

  static toStat(options: {
    query: FeedbackStatQueryDto;
    records: readonly FeedbackStatRecord[];
  }): FeedbackStatDto {
    const eventId = options.query.eventId.trim();
    const records = options.records
      .filter(record => record.eventId === eventId)
      .map(record => ({
        eventId,
        viewerUserId: record.viewerUserId.trim(),
        submittedAtIso: record.submittedAtIso.trim(),
        updatedAtIso: record.updatedAtIso.trim(),
        overallValue: record.overallValue.trim(),
        improveValue: record.improveValue.trim(),
        personalityTraitIds: (record.personalityTraitIds ?? [])
          .map(traitId => traitId.trim())
          .filter(Boolean)
      }))
      .filter(record => record.viewerUserId.length > 0);
    const totalResponses = records.length;
    return {
      eventId,
      totalResponses,
      sections: [
        this.toStatSection(
          'overall',
          totalResponses,
          records.map(record => record.overallValue)
        ),
        this.toStatSection(
          'improve',
          totalResponses,
          records.map(record => record.improveValue)
        ),
        this.toStatSection(
          'traits',
          totalResponses,
          records.flatMap(record => record.personalityTraitIds)
        )
      ]
    };
  }

  private static toFeedbackCards(options: {
    events: readonly ActivityEventDTO[];
    users: readonly UserDto[];
    activeUser: UserDto;
    minglePeersByEventId?: Readonly<Record<string, readonly string[]>>;
    feedbackUnlockDelayMs: number;
    nowMs: number;
  }): FeedbackCardDto[] {
    const cards: FeedbackCardDto[] = [];
    for (const event of options.events) {
      if (!this.isFeedbackAttendeeEvent(event)) {
        continue;
      }
      const startMs = this.eventStartAtMs(event);
      const mingle = options.minglePeersByEventId?.[event.id] !== undefined;
      if (mingle ? !this.isFeedbackUnlocked(event, options.feedbackUnlockDelayMs, options.nowMs)
        : startMs === null || options.nowMs < startMs + options.feedbackUnlockDelayMs) {
        continue;
      }
      const eventLabel = this.feedbackWhenLabel(event);
      const host = this.feedbackHostUserForEvent(event, options.users, options.activeUser);
      const hostId = host?.id ?? event.creatorUserId ?? '';
      const peerIds = options.minglePeersByEventId?.[event.id];
      const attendees = peerIds === undefined
        ? this.feedbackAttendeesForEvent(event, hostId, options.users, options.activeUser.id)
        : options.users.filter(user => user.id !== hostId && user.id !== options.activeUser.id && peerIds.includes(user.id));
      if (host) cards.push({
        id: `feedback-event-${event.id}`,
        eventId: event.id,
        kind: 'event',
        targetUserId: host.id,
        targetRole: 'Admin',
        eventTitle: event.title,
        eventSubtitle: event.subtitle,
        eventImageUrl: event.imageUrl?.trim() || '',
        eventTimeframe: event.timeframe,
        eventStartAtIso: event.startAtIso?.trim() ?? '',
        eventLabel,
        targetName: host.name,
        targetAge: host.age,
        targetCity: host.city,
        targetGender: host.gender,
        targetTraitLabel: host.traitLabel,
        targetImageUrl: AppUtils.firstImageUrl(host.images)
      });
      for (const attendee of attendees) {
        const attendeeRole = this.feedbackRoleForAttendee(event.id, attendee.id);
        cards.push({
          id: `feedback-attendee-${event.id}-${attendee.id}`,
          eventId: event.id,
          kind: 'attendee',
          attendeeUserId: attendee.id,
          targetUserId: attendee.id,
          targetRole: attendeeRole,
          eventTitle: event.title,
          eventSubtitle: event.subtitle,
          eventImageUrl: event.imageUrl?.trim() || '',
          eventTimeframe: event.timeframe,
          eventStartAtIso: event.startAtIso?.trim() ?? '',
          eventLabel,
          targetName: attendee.name,
          targetAge: attendee.age,
          targetCity: attendee.city,
          targetGender: attendee.gender,
          targetTraitLabel: attendee.traitLabel,
          targetImageUrl: AppUtils.firstImageUrl(attendee.images)
        });
      }
    }
    return cards;
  }

  private static toFeedbackEventItems(options: {
    events: readonly ActivityEventDTO[];
    cardsByEventId: Record<string, FeedbackCardDto[]>;
    state: FeedbackPageStateSnapshotDto;
    activeUserId: string;
    minglePeersByEventId?: Readonly<Record<string, readonly string[]>>;
    feedbackUnlockDelayMs: number;
    nowMs: number;
  }): FeedbackDto[] {
    const items: FeedbackDto[] = [];
    for (const event of options.events) {
      if (!this.isFeedbackAttendeeEvent(event)) {
        continue;
      }
      const startMs = this.eventStartAtMs(event);
      const mingle = options.minglePeersByEventId?.[event.id] !== undefined;
      if (mingle ? !this.isFeedbackUnlocked(event, options.feedbackUnlockDelayMs, options.nowMs)
        : startMs === null || options.nowMs < startMs + options.feedbackUnlockDelayMs) {
        continue;
      }
      const cards = (options.cardsByEventId[event.id] ?? [])
        .filter(card => !(card.kind === 'attendee' && card.attendeeUserId === options.activeUserId));
      if (cards.length === 0) {
        continue;
      }
      const eventSubmitted = Boolean(options.state.submittedEventsById[event.id]);
      const pendingCards = eventSubmitted
        ? 0
        : cards.filter(card => !options.state.submittedCardsById[card.id]).length;
      const isRemoved = Boolean(options.state.removedEventsById[event.id]);
      items.push({
        eventId: event.id,
        title: event.title,
        subtitle: event.subtitle,
        timeframe: event.timeframe,
        imageUrl: event.imageUrl?.trim() || '',
        startAtMs: startMs ?? 0,
        pendingCards,
        totalCards: cards.length,
        isRemoved,
        isFeedbacked: !isRemoved && pendingCards === 0,
        feedbackedAtMs: this.isoToMs(options.state.submittedEventsById[event.id]),
        removedAtMs: this.isoToMs(options.state.removedEventDatesById[event.id])
      });
    }
    return this.sortPendingItems(items);
  }

  private static toOrganizerItems(
    events: readonly ActivityEventDTO[],
    receivedByEventId: Map<string, readonly FeedbackReceivedEntryDto[]>,
    feedbackUnlockDelayMs: number,
    nowMs: number
  ): FeedbackDto[] {
    return events
      .filter(event => !this.isTrashedEvent(event) && !this.isInvitationEvent(event) && this.isEventAdmin(event))
      .filter(event => this.isFeedbackUnlocked(event, feedbackUnlockDelayMs, nowMs))
      .map(event => {
        const entries = receivedByEventId.get(event.id) ?? [];
        return {
          eventId: event.id,
          title: event.title,
          subtitle: event.subtitle,
          timeframe: event.timeframe,
          imageUrl: event.imageUrl?.trim() || '',
          startAtMs: this.eventStartAtMs(event) ?? 0,
          pendingCards: entries.length,
          totalCards: entries.length,
          isRemoved: false,
          isFeedbacked: false,
          feedbackedAtMs: this.entriesLatestAtMs(entries),
          removedAtMs: null,
          isOwnEvent: true
        };
      })
      .filter(item => item.eventId.length > 0)
      .sort((left, right) =>
        this.compareDates(left.startAtMs, right.startAtMs, 'asc')
        || left.title.localeCompare(right.title)
        || right.totalCards - left.totalCards
        || this.compareDates(left.feedbackedAtMs, right.feedbackedAtMs, 'desc')
      );
  }

  private static filterItems(
    filter: FeedbackListFilter,
    allItems: readonly FeedbackDto[],
    organizerItems: readonly FeedbackDto[]
  ): FeedbackDto[] {
    switch (filter) {
      case 'own-events':
        return organizerItems.map(item => ({ ...item }));
      case 'feedbacked':
        return allItems
          .filter(item => item.isFeedbacked)
          .sort((left, right) =>
            this.compareDates(left.feedbackedAtMs ?? left.startAtMs, right.feedbackedAtMs ?? right.startAtMs, 'desc')
            || right.title.localeCompare(left.title)
          );
      case 'removed':
        return allItems
          .filter(item => item.isRemoved)
          .sort((left, right) =>
            this.compareDates(left.removedAtMs ?? left.feedbackedAtMs ?? left.startAtMs, right.removedAtMs ?? right.feedbackedAtMs ?? right.startAtMs, 'desc')
            || right.title.localeCompare(left.title)
          );
      case 'pending':
      default:
        return this.sortPendingItems(allItems.filter(item => !item.isRemoved && item.pendingCards > 0));
    }
  }

  private static sortPendingItems(items: readonly FeedbackDto[]): FeedbackDto[] {
    return [...items].sort((left, right) =>
      this.compareDates(left.startAtMs, right.startAtMs, 'asc')
      || left.title.localeCompare(right.title)
    );
  }

  private static isFeedbackUnlocked(
    event: ActivityEventDTO,
    feedbackUnlockDelayMs: number,
    nowMs: number
  ): boolean {
    const endAtMs = new Date(event.endAtIso ?? '').getTime();
    return Number.isFinite(endAtMs) && nowMs >= endAtMs + feedbackUnlockDelayMs;
  }

  private static counts(activeUser: UserDto): FeedbackPageCountsDto {
    const counters = activeUser.activities?.feedbackCounts;
    return {
      ownEvents: this.counter(counters?.ownEvents),
      pending: this.counter(counters?.pending),
      feedbacked: this.counter(counters?.feedbacked),
      removed: this.counter(counters?.removed)
    };
  }

  private static counter(value: number | null | undefined): number {
    return Math.max(0, Math.trunc(Number(value) || 0));
  }

  private static toStatSection(
    key: FeedbackStatSectionKey,
    responseCount: number,
    values: readonly string[]
  ): FeedbackStatSectionDto {
    return {
      key,
      responseCount,
      options: this.countStatOptions(values)
    };
  }

  private static countStatOptions(values: readonly string[]): FeedbackStatOptionDto[] {
    const countByKey = new Map<string, number>();
    for (const value of values) {
      const normalizedValue = value.trim();
      if (!normalizedValue) {
        continue;
      }
      countByKey.set(normalizedValue, (countByKey.get(normalizedValue) ?? 0) + 1);
    }
    return [...countByKey.entries()]
      .map(([key, count]) => ({ key, count }))
      .sort((left, right) => right.count - left.count || left.key.localeCompare(right.key));
  }

  private static stateSnapshotFromDtos(states: readonly FeedbackStateDto[]): FeedbackPageStateSnapshotDto {
    const snapshot = this.emptyStateSnapshot();
    for (const state of states) {
      const eventId = state.eventId?.trim() ?? '';
      if (!eventId) {
        continue;
      }
      if (state.removed) {
        snapshot.removedEventsById[eventId] = true;
        const removedAtIso = state.removedAtIso?.trim() ?? '';
        if (removedAtIso) {
          snapshot.removedEventDatesById[eventId] = removedAtIso;
        }
      }
      const submittedAtIso = state.submittedAtIso?.trim() ?? '';
      if (submittedAtIso) {
        snapshot.submittedEventsById[eventId] = submittedAtIso;
      }
      const organizerNote = state.organizerNote?.trim() ?? '';
      if (organizerNote) {
        snapshot.organizerNotesByEventId[eventId] = organizerNote;
      }
      for (const [cardId, answer] of Object.entries(state.answersByCardId ?? {})) {
        const normalizedCardId = cardId.trim();
        if (!normalizedCardId || !answer) {
          continue;
        }
        snapshot.submittedCardsById[normalizedCardId] = true;
        snapshot.submittedAnswersByCardId[normalizedCardId] = this.cloneSubmittedFeedbackAnswer(answer);
      }
    }
    return snapshot;
  }

  private static emptyStateSnapshot(): FeedbackPageStateSnapshotDto {
    return {
      submittedCardsById: {},
      submittedAnswersByCardId: {},
      submittedEventsById: {},
      removedEventsById: {},
      removedEventDatesById: {},
      organizerNotesByEventId: {}
    };
  }

  private static cloneReceivedEvents(events: readonly FeedbackReceivedEventDto[] | undefined): FeedbackReceivedEventDto[] {
    return (events ?? [])
      .map(item => {
        const eventId = item.eventId?.trim() ?? '';
        return {
          eventId,
          entries: (item.entries ?? []).map(entry => ({
            viewerUserId: entry.viewerUserId?.trim() ?? '',
            viewerName: entry.viewerName?.trim() ?? '',
            viewerInitials: entry.viewerInitials?.trim() ?? '',
            viewerGender: entry.viewerGender === 'woman' ? 'woman' as const : 'man' as const,
            viewerImageUrl: entry.viewerImageUrl?.trim() ?? '',
            eventId: entry.eventId?.trim() || eventId,
            submittedAtIso: entry.submittedAtIso?.trim() ?? '',
            updatedAtIso: entry.updatedAtIso?.trim() ?? '',
            organizerNote: entry.organizerNote?.trim() ?? '',
            answers: (entry.answers ?? []).map(answer => this.cloneSubmittedFeedbackAnswer(answer))
          })).filter(entry => entry.viewerUserId.length > 0)
        };
      })
      .filter(item => item.eventId.length > 0);
  }

  private static cardsByEventId(cards: readonly FeedbackCardDto[]): Record<string, FeedbackCardDto[]> {
    const next: Record<string, FeedbackCardDto[]> = {};
    for (const card of cards) {
      const eventId = card.eventId?.trim() ?? '';
      if (!eventId) {
        continue;
      }
      next[eventId] = [...(next[eventId] ?? []), { ...card }];
    }
    return next;
  }

  private static uniqueEvents(events: readonly ActivityEventDTO[]): ActivityEventDTO[] {
    const byId = new Map<string, ActivityEventDTO>();
    for (const event of events) {
      const eventId = event.id?.trim() ?? '';
      if (!eventId) {
        continue;
      }
      const current = byId.get(eventId);
      if (!current || this.eventPreferenceScore(event) > this.eventPreferenceScore(current)) {
        byId.set(eventId, event);
      }
    }
    return [...byId.values()];
  }

  private static eventPreferenceScore(event: ActivityEventDTO): number {
    return (this.isEventAdmin(event) ? 8 : 0)
      + (event.type === 'hosting' ? 4 : 0)
      + (!this.isInvitationEvent(event) ? 2 : 0)
      + (!this.isTrashedEvent(event) ? 1 : 0);
  }

  private static isFeedbackAttendeeEvent(event: ActivityEventDTO): boolean {
    return event.type === 'events'
      && !this.isTrashedEvent(event)
      && !this.isInvitationEvent(event)
      && !this.isEventAdmin(event);
  }

  private static isEventAdmin(event: ActivityEventDTO): boolean {
    const userId = `${event.userId ?? ''}`.trim();
    return !!userId && (
      event.creatorUserId === userId
      || (event.adminIds ?? []).some(adminId => `${adminId ?? ''}`.trim() === userId)
    );
  }

  private static isInvitationEvent(event: ActivityEventDTO): boolean {
    return event.type === 'invitations';
  }

  private static isTrashedEvent(event: ActivityEventDTO): boolean {
    return event.status === 'T';
  }

  private static uniqueUsers(users: readonly UserDto[], activeUser: UserDto): UserDto[] {
    const byId = new Map<string, UserDto>();
    for (const user of [activeUser, ...users]) {
      const userId = user.id?.trim() ?? '';
      if (userId) {
        byId.set(userId, user);
      }
    }
    return [...byId.values()];
  }

  private static normalizeQuery(query: FeedbackPageQueryDto): FeedbackPageQueryDto {
    return {
      userId: query.userId.trim(),
      filter: query.filter,
      page: Math.max(0, Math.trunc(Number(query.page) || 0)),
      pageSize: Math.max(1, Math.trunc(Number(query.pageSize) || 1))
    };
  }

  private static feedbackHostUserForEvent(event: ActivityEventDTO, users: readonly UserDto[], activeUser: UserDto): UserDto | undefined {
    const creatorUserId = event.creatorUserId?.trim() ?? '';
    if (creatorUserId) {
      return users.find(user => user.id === creatorUserId);
    }
    const candidates = users.filter(user => user.id !== activeUser.id);
    if (candidates.length === 0) {
      return activeUser;
    }
    const index = AppUtils.hashText(`feedback-host:${event.id}`) % candidates.length;
    return candidates[index] ?? candidates[0];
  }

  private static feedbackAttendeesForEvent(event: ActivityEventDTO, hostId: string, users: readonly UserDto[], activeUserId: string): UserDto[] {
    return FeedbackPageResultDto.feedbackAttendeesForEvent(event, hostId, users, activeUserId);
  }

  private static feedbackRoleForAttendee(eventId: string, attendeeUserId: string): ActivityMemberRole {
    return FeedbackPageResultDto.feedbackRoleForAttendee(eventId, attendeeUserId);
  }

  private static eventStartAtMs(event: ActivityEventDTO): number | null {
    const iso = event.startAtIso?.trim() ?? '';
    if (!iso) {
      return null;
    }
    const value = new Date(iso).getTime();
    return Number.isNaN(value) ? null : value;
  }

  private static feedbackWhenLabel(event: ActivityEventDTO): string {
    const startMs = this.eventStartAtMs(event);
    if (startMs === null) {
      return 'Recent event';
    }
    const parsed = new Date(startMs);
    const day = parsed.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    const time = parsed.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    return `${day} · ${time}`;
  }

  private static entriesLatestAtMs(entries: readonly FeedbackReceivedEntryDto[]): number | null {
    let latestAtMs: number | null = null;
    for (const entry of entries) {
      const candidateMs = this.entryTimestampMs(entry);
      if (candidateMs <= 0) {
        continue;
      }
      latestAtMs = latestAtMs === null ? candidateMs : Math.max(latestAtMs, candidateMs);
    }
    return latestAtMs;
  }

  private static entryTimestampMs(entry: FeedbackReceivedEntryDto): number {
    const iso = entry.updatedAtIso?.trim()
      || entry.submittedAtIso?.trim()
      || (entry.answers ?? []).map(answer => answer.submittedAtIso?.trim() ?? '').find(Boolean)
      || '';
    return this.isoToMs(iso) ?? 0;
  }

  private static cloneSubmittedFeedbackAnswer(answer: SubmittedFeedbackAnswer): SubmittedFeedbackAnswer {
    return FeedbackPageResultDto.cloneSubmittedAnswer(answer);
  }

  private static isoToMs(iso: string | null | undefined): number | null {
    const normalizedIso = iso?.trim() ?? '';
    if (!normalizedIso) {
      return null;
    }
    const value = new Date(normalizedIso).getTime();
    return Number.isNaN(value) ? null : value;
  }

  private static compareDates(
    leftMs: number | null | undefined,
    rightMs: number | null | undefined,
    direction: 'asc' | 'desc'
  ): number {
    const left = Number.isFinite(leftMs) && (leftMs ?? 0) > 0 ? Number(leftMs) : null;
    const right = Number.isFinite(rightMs) && (rightMs ?? 0) > 0 ? Number(rightMs) : null;
    if (left === null && right === null) {
      return 0;
    }
    if (left === null) {
      return 1;
    }
    if (right === null) {
      return -1;
    }
    return direction === 'asc' ? left - right : right - left;
  }
}
