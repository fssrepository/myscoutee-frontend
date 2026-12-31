import { ActivityMemberRole } from '../../common/workspace-constants';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import * as AppConstants from '../../common/workspace-constants';
export type FeedbackBucket = 'pending' | 'feedbacked' | 'removed' | 'received';
export interface FeedbackEvaluation {
  id:string; baseGroupId:string; caseId:string; caseTitle:string; serviceId:string|null;
  providerAccountId:string; viewerAccountId:string; status:Exclude<FeedbackBucket,'received'>;
  criteria:Record<string,number>; average:number|null; comment:string; createdAtIso:string; submittedAtIso:string|null;
}
export interface FeedbackEvaluationItem { feedback:FeedbackEvaluation; providerName:string; reviewerName:string; serviceTitle?:string|null; serviceImageUrl?:string|null; }
export type FeedbackEvaluationKey = Pick<FeedbackEvaluation, 'caseId' | 'id'>;
export interface FeedbackCommand { userId:string; action:'submit'|'remove'|'restore'; criteria?:Record<string,number>; comment?:string; }
export interface FeedbackStats { count:number; average:number; criteria:Record<string,number>; }
export interface IFeedbackService {
  loadPage(query: FeedbackPageQueryDto): Promise<FeedbackPageResultDto>;
  loadStatistics(query: FeedbackStatQueryDto): Promise<FeedbackStatDto>;
  loadDetail(query: FeedbackQueryDto): Promise<FeedbackDetailDto>;
  submit(userId: string, request: FeedbackDetailDto): Promise<FeedbackDetailDto>;
  saveNote(request: FeedbackNoteRequestDto): Promise<void>;
  remove(userId: string, eventId: string): Promise<void>;
  restore(userId: string, eventId: string): Promise<void>;
  action(target: FeedbackEvaluationKey, command: FeedbackCommand): Promise<void>;
  stats(userId:string,provider:string,signal?:AbortSignal):Promise<FeedbackStats>;
}

export interface FeedbackPreparationContext {
  reviewers: string[];
  providers: { accountId: string; serviceId: string | null }[];
  createdAtIso: string;
  caseTitle: string;
}

export interface SubmittedFeedbackAnswer {
  cardId: string;
  eventId: string;
  kind: 'event' | 'attendee';
  targetUserId: string | null;
  targetRole: AppConstants.ActivityMemberRole;
  primaryValue: string;
  secondaryValue: string;
  eventComment: string;
  personalityTraitIds: string[];
  tags: string[];
  submittedAtIso: string;
}

export interface FeedbackStateDto {
  eventId: string;
  removed: boolean;
  submittedAtIso: string;
  removedAtIso?: string;
  organizerNote: string;
  answersByCardId?: Record<string, SubmittedFeedbackAnswer>;
}

export interface FeedbackPageQueryDto {
  campaignId?: string | null;
  userId: string;
  filter: AppConstants.FeedbackListFilter;
  page: number;
  pageSize: number;
}

export interface FeedbackQueryDto {
  userId: string;
  eventId: string;
}

export type FeedbackStatSectionKey = 'overall' | 'improve' | 'traits';

export interface FeedbackStatQueryDto {
  userId: string;
  eventId: string;
}

export interface FeedbackStatOptionDto {
  key: string;
  count: number;
}

export interface FeedbackStatSectionDto {
  key: FeedbackStatSectionKey;
  responseCount: number;
  options: FeedbackStatOptionDto[];
}

export interface FeedbackStatDto {
  eventId: string;
  totalResponses: number;
  sections: FeedbackStatSectionDto[];
}

export interface FeedbackPageCountsDto {
  ownEvents: number;
  pending: number;
  feedbacked: number;
  removed: number;
}

export interface FeedbackPageStateSnapshotDto {
  submittedCardsById: Record<string, true>;
  submittedAnswersByCardId: Record<string, SubmittedFeedbackAnswer>;
  submittedEventsById: Record<string, string>;
  removedEventsById: Record<string, true>;
  removedEventDatesById: Record<string, string>;
  organizerNotesByEventId: Record<string, string>;
}

export interface FeedbackDto {
  eventId: string;
  title: string;
  subtitle: string;
  timeframe: string;
  imageUrl: string;
  startAtMs: number;
  pendingCards: number;
  totalCards: number;
  isRemoved: boolean;
  isFeedbacked: boolean;
  feedbackedAtMs: number | null;
  removedAtMs?: number | null;
  isOwnEvent?: boolean;
}

export interface FeedbackCardDto {
  id: string;
  eventId: string;
  kind: 'event' | 'attendee';
  attendeeUserId?: string;
  targetUserId?: string;
  targetRole?: AppConstants.ActivityMemberRole;
  eventTitle: string;
  eventSubtitle: string;
  eventImageUrl: string;
  eventTimeframe: string;
  eventStartAtIso: string;
  eventLabel: string;
  targetName: string;
  targetAge?: number;
  targetCity?: string;
  targetGender?: AppConstants.UserGender;
  targetTraitLabel?: string;
  targetImageUrl?: string;
  answerPrimary?: string;
  answerSecondary?: string;
  eventComment?: string;
  selectedTraitIds?: string[];
}

export interface FeedbackReceivedEntryDto {
  viewerUserId: string;
  viewerName: string;
  viewerInitials: string;
  viewerGender: AppConstants.UserGender;
  viewerImageUrl: string;
  eventId: string;
  submittedAtIso: string;
  updatedAtIso: string;
  organizerNote: string;
  answers: SubmittedFeedbackAnswer[];
}

export interface FeedbackReceivedEventDto {
  eventId: string;
  entries: FeedbackReceivedEntryDto[];
}

export type FeedbackFilterCountDelta = Partial<Record<AppConstants.FeedbackListFilter, number>>;

type FeedbackListName = 'items' | 'allItems' | 'organizerItems';
type FeedbackPositions = Partial<Record<FeedbackListName, number[]>> & { received?: FeedbackReceivedEntryDto[] };

export class FeedbackPageResultDto {
  #positions = new Map<string, FeedbackPositions>();


  static feedbackRoleForAttendee(eventId: string, attendeeUserId: string): ActivityMemberRole {
    const seed = AppUtils.hashText(`feedback-role:${eventId}:${attendeeUserId}`);
    if (seed % 11 === 0) {
      return 'Admin';
    }
    if (seed % 4 === 0) {
      return 'Manager';
    }
    return 'Member';
  }

  static feedbackAttendeesForEvent<T extends {
    id: string;
  }>(event: {
    id: string;
    acceptedMemberUserIds?: string[];
    pendingMemberUserIds?: string[];
  }, hostId: string, users: ReadonlyMap<string, T>, activeUserId: string): T[] {
    const resolved: T[] = [];
    let hasParticipant = false;
    for (const ids of [event.acceptedMemberUserIds, event.pendingMemberUserIds]) {
      for (const id of ids ?? []) {
        const userId = id.trim();
        if (!userId) continue;
        hasParticipant = true;
        if (userId === activeUserId || userId === hostId) continue;
        const user = users.get(userId);
        if (user && !resolved.includes(user)) resolved.push(user);
        if (resolved.length === 5) return resolved;
      }
    }
    // Hidden or missing participants must never be replaced with demo users.
    if (hasParticipant || !users.has(hostId)) return resolved;
    const candidates = [...users.values()].filter(user => user.id !== activeUserId && user.id !== hostId);
    if (candidates.length === 0) {
      return [];
    }
    const seed = AppUtils.hashText(`feedback-attendees:${event.id}`);
    const desired = Math.min(candidates.length, 3 + (seed % 4));
    const picked: T[] = [];
    for (let index = 0; index < candidates.length && picked.length < desired; index += 1) {
      const candidate = candidates[(seed + (index * 3)) % candidates.length];
      if (picked.includes(candidate)) {
        continue;
      }
      picked.push(candidate);
    }
    return picked;
  }

  static cloneFeedbackAnswersByCardId(answersByCardId: FeedbackStateDto['answersByCardId']): NonNullable<FeedbackStateDto['answersByCardId']> {
    const next: NonNullable<FeedbackStateDto['answersByCardId']> = {};
    for (const [cardId, answer] of Object.entries(answersByCardId ?? {})) {
      const normalizedCardId = cardId.trim();
      if (normalizedCardId && answer) next[normalizedCardId] = this.cloneSubmittedAnswer(answer, normalizedCardId, true);
    }
    return next;
  }

  readonly evaluations: FeedbackEvaluationItem[];
  readonly evaluationCounts: Record<string, number>;
  readonly items: FeedbackDto[];
  readonly total: number;
  readonly allItems: FeedbackDto[];
  readonly organizerItems: FeedbackDto[];
  readonly receivedEvents: readonly FeedbackReceivedEventDto[];
  readonly state: FeedbackPageStateSnapshotDto;
  readonly counts: FeedbackPageCountsDto;

  constructor(result: Partial<FeedbackPageResultDto> | null | undefined = null) {
    this.evaluations = structuredClone(result?.evaluations ?? []);
    this.evaluationCounts = { ...result?.evaluationCounts };
    this.items = this.clonePageItems('items', result?.items);
    this.allItems = this.clonePageItems('allItems', result?.allItems);
    this.organizerItems = this.clonePageItems('organizerItems', result?.organizerItems);
    this.total = Math.max(0, Math.trunc(Number(result?.total) || 0));
    this.receivedEvents = this.cloneReceivedEvents(result?.receivedEvents);
    this.state = FeedbackPageResultDto.cloneStateSnapshot(result?.state);
    this.counts = {
      ownEvents: Math.max(0, Math.trunc(Number(result?.counts?.ownEvents) || 0)),
      pending: Math.max(0, Math.trunc(Number(result?.counts?.pending) || 0)),
      feedbacked: Math.max(0, Math.trunc(Number(result?.counts?.feedbacked) || 0)),
      removed: Math.max(0, Math.trunc(Number(result?.counts?.removed) || 0))
    };
  }

  itemById(eventId: string): FeedbackDto | null {
    const positions = this.#positions.get(eventId.trim());
    if (!positions) return null;
    if (positions.items) return this.items[positions.items[0]];
    if (positions.allItems) return this.allItems[positions.allItems[0]];
    return positions.organizerItems ? this.organizerItems[positions.organizerItems[0]] : null;
  }

  organizerItemById(eventId: string): FeedbackDto | null {
    const index = this.#positions.get(eventId.trim())?.organizerItems?.[0];
    return index === undefined ? null : this.organizerItems[index];
  }

  eventTitleById(eventId: string): string {
    return this.itemById(eventId)?.title?.trim() || 'this event';
  }

  filterCount(filter: AppConstants.FeedbackListFilter): number {
    switch (filter) {
      case 'own-events':
        return Math.max(0, Math.trunc(Number(this.counts.ownEvents) || 0));
      case 'feedbacked':
        return Math.max(0, Math.trunc(Number(this.counts.feedbacked) || 0));
      case 'removed':
        return Math.max(0, Math.trunc(Number(this.counts.removed) || 0));
      case 'pending':
      default:
        return Math.max(0, Math.trunc(Number(this.counts.pending) || 0));
    }
  }

  filterCountWithDelta(
    filter: AppConstants.FeedbackListFilter,
    delta: FeedbackFilterCountDelta = {}
  ): number {
    return Math.max(0, this.filterCount(filter) + (delta[filter] ?? 0));
  }

  itemMatchesFilter(item: FeedbackDto, filter: AppConstants.FeedbackListFilter): boolean {
    switch (filter) {
      case 'own-events':
        return item.isOwnEvent === true;
      case 'feedbacked':
        return item.isFeedbacked === true;
      case 'removed':
        return item.isRemoved === true;
      case 'pending':
      default:
        return !item.isRemoved && item.pendingCards > 0;
    }
  }

  applySubmitToItem(
    item: FeedbackDto,
    dto: FeedbackDetailDto
  ): FeedbackDto {
    const submittedAtMs = this.submitTimestampMs(dto);
    const pendingCards = Math.max(0, item.pendingCards - dto.cards.length);
    return {
      ...item,
      pendingCards,
      isRemoved: false,
      isFeedbacked: pendingCards === 0,
      feedbackedAtMs: pendingCards === 0 ? submittedAtMs : item.feedbackedAtMs,
      removedAtMs: null
    };
  }

  removeItem(item: FeedbackDto, removedAtMs = Date.now()): FeedbackDto {
    return {
      ...item,
      isRemoved: true,
      isFeedbacked: false,
      removedAtMs
    };
  }

  restoreItem(item: FeedbackDto): FeedbackDto {
    return {
      ...item,
      isRemoved: false,
      isFeedbacked: item.pendingCards === 0,
      removedAtMs: null
    };
  }

  filterCountDelta(
    before: FeedbackDto,
    after: FeedbackDto
  ): Required<FeedbackFilterCountDelta> {
    return {
      pending: this.filterMembershipDelta(before, after, 'pending'),
      feedbacked: this.filterMembershipDelta(before, after, 'feedbacked'),
      removed: this.filterMembershipDelta(before, after, 'removed'),
      'own-events': this.filterMembershipDelta(before, after, 'own-events')
    };
  }

  // Edits preserve event IDs and positions, so successive snapshots can share the index.
  private withChanges(changes: Partial<Pick<FeedbackPageResultDto, FeedbackListName | 'state'>>): FeedbackPageResultDto {
    const next = Object.assign(new FeedbackPageResultDto(), this, changes);
    next.#positions = this.#positions;
    return next;
  }

  patchItem(item: FeedbackDto): FeedbackPageResultDto {
    const positions = this.#positions.get(item.eventId);
    if (!positions?.items && !positions?.allItems && !positions?.organizerItems) return this;
    const updated = this.clonePageItem(item);
    const patchList = (name: FeedbackListName) => {
      const indices = positions[name];
      if (!indices) return this[name];
      const rows = this[name].slice();
      indices.forEach(index => { rows[index] = updated; });
      return rows;
    };
    return this.withChanges({
      items: patchList('items'),
      allItems: patchList('allItems'),
      organizerItems: patchList('organizerItems')
    });
  }

  patchOrganizerNote(eventId: string, text: string): FeedbackPageResultDto {
    const normalizedEventId = eventId.trim();
    if (!normalizedEventId) {
      return this;
    }
    const organizerNotesByEventId = { ...this.state.organizerNotesByEventId };
    const trimmedText = text.trim();
    if (trimmedText) {
      organizerNotesByEventId[normalizedEventId] = trimmedText;
    } else {
      delete organizerNotesByEventId[normalizedEventId];
    }
    return this.withChanges({
      state: {
        ...this.state,
        organizerNotesByEventId
      }
    });
  }

  receivedEntries(eventId: string): readonly FeedbackReceivedEntryDto[] {
    return this.#positions.get(eventId.trim())?.received ?? [];
  }

  static entriesLatestAtMs(entries: readonly FeedbackReceivedEntryDto[]): number | null {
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

  groupTimestampMs(item: FeedbackDto, filter: AppConstants.FeedbackListFilter): number | null {
    switch (filter) {
      case 'feedbacked':
        return FeedbackPageResultDto.numberOrNull(item.feedbackedAtMs ?? item.startAtMs);
      case 'removed':
        return FeedbackPageResultDto.numberOrNull(item.removedAtMs ?? item.feedbackedAtMs ?? item.startAtMs);
      case 'own-events':
      case 'pending':
      default:
        return FeedbackPageResultDto.numberOrNull(item.startAtMs);
    }
  }

  private eventPositions(eventId: string): FeedbackPositions {
    let positions = this.#positions.get(eventId);
    if (!positions) {
      positions = {};
      this.#positions.set(eventId, positions);
    }
    return positions;
  }

  private clonePageItems(name: FeedbackListName, items: readonly FeedbackDto[] = []): FeedbackDto[] {
    const rows: FeedbackDto[] = [];
    items?.forEach(item => {
      const row = this.clonePageItem(item);
      if (!row.eventId) return;
      const positions = this.eventPositions(row.eventId);
      (positions[name] ??= []).push(rows.length);
      rows.push(row);
    });
    return rows;
  }

  private clonePageItem(item: FeedbackDto): FeedbackDto {
    return {
      eventId: item.eventId?.trim() ?? '',
      title: item.title?.trim() ?? '',
      subtitle: item.subtitle?.trim() ?? '',
      timeframe: item.timeframe?.trim() ?? '',
      imageUrl: item.imageUrl?.trim() ?? '',
      startAtMs: Math.max(0, Math.trunc(Number(item.startAtMs) || 0)),
      pendingCards: Math.max(0, Math.trunc(Number(item.pendingCards) || 0)),
      totalCards: Math.max(0, Math.trunc(Number(item.totalCards) || 0)),
      isRemoved: item.isRemoved === true,
      isFeedbacked: item.isFeedbacked === true,
      feedbackedAtMs: FeedbackPageResultDto.numberOrNull(item.feedbackedAtMs),
      removedAtMs: FeedbackPageResultDto.numberOrNull(item.removedAtMs),
      isOwnEvent: item.isOwnEvent === true
    };
  }

  private cloneReceivedEvents(
    events: readonly FeedbackReceivedEventDto[] | undefined
  ): FeedbackReceivedEventDto[] {
    const result: FeedbackReceivedEventDto[] = [];
    for (const item of events ?? []) {
      const eventId = item.eventId?.trim();
      if (!eventId) continue;
      const entries = (item.entries ?? []).map(entry => ({
        viewerUserId: entry.viewerUserId?.trim() ?? '',
        viewerName: entry.viewerName?.trim() ?? '',
        viewerInitials: entry.viewerInitials?.trim() ?? '',
        viewerGender: (entry.viewerGender === 'woman' ? 'woman' : 'man') as AppConstants.UserGender,
        viewerImageUrl: entry.viewerImageUrl?.trim() ?? '',
        eventId: entry.eventId?.trim() || eventId,
        submittedAtIso: entry.submittedAtIso?.trim() ?? '',
        updatedAtIso: entry.updatedAtIso?.trim() ?? '',
        organizerNote: entry.organizerNote?.trim() ?? '',
        answers: (entry.answers ?? []).map(answer => FeedbackPageResultDto.cloneSubmittedAnswer(answer))
      })).filter(entry => entry.viewerUserId.length > 0);
      result.push({ eventId, entries });
      this.eventPositions(eventId).received ??= entries;
    }
    return result;
  }

  private static cloneStateSnapshot(
    state: Partial<FeedbackPageStateSnapshotDto> | null | undefined
  ): FeedbackPageStateSnapshotDto {
    const next: FeedbackPageStateSnapshotDto = {
      submittedCardsById: {},
      submittedAnswersByCardId: {},
      submittedEventsById: {},
      removedEventsById: {},
      removedEventDatesById: {},
      organizerNotesByEventId: {}
    };
    for (const [key, value] of Object.entries(state?.submittedCardsById ?? {})) {
      const normalizedKey = key.trim();
      if (normalizedKey && value) {
        next.submittedCardsById[normalizedKey] = true;
      }
    }
    for (const [key, value] of Object.entries(state?.submittedAnswersByCardId ?? {})) {
      const normalizedKey = key.trim();
      if (normalizedKey && value) {
        next.submittedAnswersByCardId[normalizedKey] = FeedbackPageResultDto.cloneSubmittedAnswer(value);
      }
    }
    for (const [key, value] of Object.entries(state?.submittedEventsById ?? {})) {
      const normalizedKey = key.trim();
      const normalizedValue = value?.trim() ?? '';
      if (normalizedKey && normalizedValue) {
        next.submittedEventsById[normalizedKey] = normalizedValue;
      }
    }
    for (const [key, value] of Object.entries(state?.removedEventsById ?? {})) {
      const normalizedKey = key.trim();
      if (normalizedKey && value) {
        next.removedEventsById[normalizedKey] = true;
      }
    }
    for (const [key, value] of Object.entries(state?.removedEventDatesById ?? {})) {
      const normalizedKey = key.trim();
      const normalizedValue = value?.trim() ?? '';
      if (normalizedKey && normalizedValue) {
        next.removedEventDatesById[normalizedKey] = normalizedValue;
      }
    }
    for (const [key, value] of Object.entries(state?.organizerNotesByEventId ?? {})) {
      const normalizedKey = key.trim();
      const normalizedValue = value?.trim() ?? '';
      if (normalizedKey && normalizedValue) {
        next.organizerNotesByEventId[normalizedKey] = normalizedValue;
      }
    }
    return next;
  }

  static cloneSubmittedAnswer(answer: SubmittedFeedbackAnswer, cardIdFallback = '', trimTags = false): SubmittedFeedbackAnswer {
    return {
      ...answer,
      cardId: answer.cardId?.trim() || cardIdFallback,
      eventId: answer.eventId?.trim() ?? '',
      kind: answer.kind === 'attendee' ? 'attendee' : 'event',
      targetUserId: answer.targetUserId?.trim() || null,
      targetRole: answer.targetRole === 'Admin' || answer.targetRole === 'Manager' ? answer.targetRole : 'Member',
      primaryValue: answer.primaryValue?.trim() ?? '',
      secondaryValue: answer.secondaryValue?.trim() ?? '',
      eventComment: answer.kind === 'event' ? answer.eventComment?.trim() ?? '' : '',
      personalityTraitIds: trimTags ? (answer.personalityTraitIds ?? []).map(id => id.trim()).filter(Boolean) : [...(answer.personalityTraitIds ?? [])],
      tags: trimTags ? (answer.tags ?? []).map(tag => tag.trim()).filter(Boolean) : [...(answer.tags ?? [])],
      submittedAtIso: answer.submittedAtIso?.trim() ?? ''
    };
  }

  private static numberOrNull(value: number | null | undefined): number | null {
    return typeof value === 'number' && value > 0 && Number.isFinite(value) ? value : null;
  }

  private submitTimestampMs(dto: FeedbackDetailDto): number {
    const submittedAtIso = dto.submittedAtIso.trim();
    const submittedAtMs = submittedAtIso ? new Date(submittedAtIso).getTime() : Date.now();
    return Number.isNaN(submittedAtMs) ? Date.now() : submittedAtMs;
  }

  private filterMembershipDelta(
    before: FeedbackDto,
    after: FeedbackDto,
    filter: AppConstants.FeedbackListFilter
  ): number {
    const wasVisible = this.itemMatchesFilter(before, filter);
    const isVisible = this.itemMatchesFilter(after, filter);
    return wasVisible === isVisible ? 0 : wasVisible ? -1 : 1;
  }

  private static entryTimestampMs(entry: FeedbackReceivedEntryDto): number {
    const iso = entry.updatedAtIso?.trim()
      || entry.submittedAtIso?.trim()
      || entry.answers?.find(answer => answer.submittedAtIso?.trim())?.submittedAtIso.trim()
      || '';
    const value = iso ? new Date(iso).getTime() : 0;
    return Number.isNaN(value) ? 0 : value;
  }

}

export interface FeedbackDetailPendingOptions {
  activeUserId?: string | null;
  fallbackTitle?: string | null;
}

export class FeedbackDetailDto {
  readonly eventId: string;
  readonly title: string;
  readonly submittedAtIso: string;
  readonly organizerNote: string;
  readonly cards: FeedbackCardDto[];

  constructor(result: Partial<FeedbackDetailDto> | null | undefined = null) {
    this.eventId = result?.eventId?.trim() ?? '';
    this.title = result?.title?.trim() ?? '';
    this.submittedAtIso = result?.submittedAtIso?.trim() ?? '';
    this.organizerNote = result?.organizerNote?.trim() ?? '';
    this.cards = FeedbackDetailDto.cloneCards(result?.cards);
  }

  pending(options: FeedbackDetailPendingOptions = {}): FeedbackDetailDto {
    const activeUserId = options.activeUserId?.trim() ?? '';
    return new FeedbackDetailDto({
      ...this,
      title: this.title || options.fallbackTitle?.trim() || '',
      cards: this.cards.filter(card =>
        card.eventId === this.eventId
        && !(card.kind === 'attendee' && card.attendeeUserId === activeUserId)
      )
    });
  }

  submitted(options: { submittedAtIso: string }): FeedbackDetailDto {
    return new FeedbackDetailDto({
      ...this,
      submittedAtIso: options.submittedAtIso
    });
  }

  withPersistedState(state: FeedbackStateDto | null | undefined): FeedbackDetailDto {
    const answersByCardId = state?.answersByCardId ?? {};
    let byTarget: Map<string | null, SubmittedFeedbackAnswer> | undefined;
    let eventAnswer: SubmittedFeedbackAnswer | undefined;
    // Legacy cards may have new IDs. Match the first answer for each target only when needed.
    const legacyAnswer = (card: FeedbackCardDto) => {
      if (!byTarget) {
        byTarget = new Map();
        for (const answer of Object.values(answersByCardId)) {
          if (answer.kind === 'event') eventAnswer ??= answer;
          else if (answer.kind === 'attendee' && !byTarget.has(answer.targetUserId)) byTarget.set(answer.targetUserId, answer);
        }
      }
      return card.kind === 'event' ? eventAnswer : byTarget.get(card.targetUserId ?? null);
    };
    return new FeedbackDetailDto({
      ...this,
      submittedAtIso: state?.submittedAtIso?.trim() || this.submittedAtIso,
      organizerNote: state ? state.organizerNote?.trim() ?? '' : this.organizerNote,
      cards: this.cards.map(card => {
        const answer = answersByCardId[card.id] ?? legacyAnswer(card);
        if (!answer) {
          return card;
        }
        return {
          ...card,
          answerPrimary: answer.primaryValue?.trim() ?? '',
          answerSecondary: answer.secondaryValue?.trim() ?? '',
          eventComment: answer.kind === 'event' ? answer.eventComment?.trim() ?? '' : '',
          selectedTraitIds: [...(answer.personalityTraitIds ?? [])]
            .map(traitId => traitId.trim())
            .filter(Boolean)
        };
      })
    });
  }

  withEmptyAnswers(): FeedbackDetailDto {
    return new FeedbackDetailDto({
      ...this,
      cards: this.cards.map(card => ({
        ...card,
        answerPrimary: '',
        answerSecondary: '',
        eventComment: '',
        selectedTraitIds: []
      }))
    });
  }

  withFormValue(value: unknown): FeedbackDetailDto {
    const record = FeedbackDetailDto.isRecord(value) ? value : {};
    const inputCards = Array.isArray(record['cards']) ? record['cards'] : [];
    const cardInputById = new Map<string, Record<string, unknown>>();
    for (const item of inputCards) {
      if (!FeedbackDetailDto.isRecord(item)) {
        continue;
      }
      const cardId = `${item['id'] ?? ''}`.trim();
      if (cardId) {
        cardInputById.set(cardId, item);
      }
    }
    return new FeedbackDetailDto({
      ...this,
      cards: this.cards.map(card => {
        const inputCard = cardInputById.get(card.id) ?? {};
        return {
          ...card,
          answerPrimary: FeedbackDetailDto.stringValue(inputCard['answerPrimary']),
          answerSecondary: FeedbackDetailDto.stringValue(inputCard['answerSecondary']),
          eventComment: card.kind === 'event'
            ? FeedbackDetailDto.stringValue(inputCard['eventComment'])
            : '',
          selectedTraitIds: FeedbackDetailDto.normalizeSelectedTraitIds(inputCard['selectedTraitIds'])
        };
      })
    });
  }

  static cloneCards(cards: readonly FeedbackCardDto[] | undefined) {
    return (cards ?? []).map(card => ({
      id: card.id?.trim() ?? '',
      eventId: card.eventId?.trim() ?? '',
      kind: card.kind === 'attendee' ? 'attendee' as const : 'event' as const,
      attendeeUserId: card.attendeeUserId?.trim() || undefined,
      targetUserId: card.targetUserId?.trim() || undefined,
      targetRole: FeedbackDetailDto.normalizeRole(card.targetRole),
      eventTitle: card.eventTitle?.trim() ?? '',
      eventSubtitle: card.eventSubtitle?.trim() ?? '',
      eventImageUrl: card.eventImageUrl?.trim() ?? '',
      eventTimeframe: card.eventTimeframe?.trim() ?? '',
      eventStartAtIso: card.eventStartAtIso?.trim() ?? '',
      eventLabel: card.eventLabel?.trim() ?? '',
      targetName: card.targetName?.trim() ?? '',
      targetAge: FeedbackDetailDto.numberOrUndefined(card.targetAge),
      targetCity: card.targetCity?.trim() || undefined,
      targetGender: card.targetGender === 'woman' ? 'woman' as const : 'man' as const,
      targetTraitLabel: card.targetTraitLabel?.trim() || undefined,
      targetImageUrl: card.targetImageUrl?.trim() || undefined,
      answerPrimary: card.answerPrimary?.trim() ?? '',
      answerSecondary: card.answerSecondary?.trim() ?? '',
      eventComment: card.kind === 'event' ? card.eventComment?.trim() ?? '' : '',
      selectedTraitIds: [...(card.selectedTraitIds ?? [])]
        .map(traitId => traitId.trim())
        .filter(Boolean)
    })).filter(card => card.id.length > 0 && card.eventId.length > 0);
  }

  private static normalizeRole(role: AppConstants.ActivityMemberRole | undefined): AppConstants.ActivityMemberRole | undefined {
    if (role === 'Admin' || role === 'Manager' || role === 'Member') {
      return role;
    }
    return undefined;
  }

  private static numberOrUndefined(value: number | null | undefined): number | undefined {
    const normalized = Number(value);
    return Number.isFinite(normalized) && normalized > 0 ? normalized : undefined;
  }

  private static stringValue(value: unknown): string {
    return `${value ?? ''}`.trim();
  }

  private static normalizeSelectedTraitIds(value: unknown): string[] {
    const requestedValues = Array.isArray(value)
      ? value
      : value === null || value === undefined || value === ''
        ? []
        : [value];
    const selectedTraitIds: string[] = [];
    for (const requestedValue of requestedValues) {
      const traitId = `${requestedValue ?? ''}`.trim();
      if (!traitId || selectedTraitIds.includes(traitId)) {
        continue;
      }
      selectedTraitIds.push(traitId);
      if (selectedTraitIds.length >= 3) {
        break;
      }
    }
    return selectedTraitIds;
  }

  private static isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }
}

export interface FeedbackNoteRequestDto {
  userId: string;
  eventId: string;
  text: string;
}

export interface FeedbackToggleRequestDto {
  userId: string;
  eventId: string;
}

