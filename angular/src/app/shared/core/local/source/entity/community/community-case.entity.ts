import type { CaseFields, CaseStatus, CaseMembershipStatus, CaseBoardTask, CaseSupport, CaseRecommendation, CaseOffer, ScheduledTaskFields } from '../../../../contracts/community/community-case.interface';
export const COMMUNITY_CASES_TABLE_NAME = 'serviceCases' as const;
export const COMMUNITY_TASKS_TABLE_NAME = 'communityScheduledTasks' as const;
export type CommunityCaseFeedbackWork = import('../../../../contracts/feedback/feedback.interface').FeedbackPreparationContext;
export interface CommunityCaseRecord extends CaseFields {
  counterOwners?: Record<string, string>;
  feedbackWork?:CommunityCaseFeedbackWork|null;
  id: string; baseGroupId: string; ownerAccountId: string | null; status: CaseStatus;
  chatAccountIds?: string[];
  memberStates?: Record<string, CaseMembershipStatus>; boardTasks?: CaseBoardTask[];
  participantAccountIds: string[]; attentionAccountIds: string[]; support: CaseSupport[];
  recommendations: CaseRecommendation[]; offers: CaseOffer[]; scheduledTaskId: string | null; dueAtIso: string | null;
  createdAtIso: string; updatedAtIso: string; version: number;
}
export interface CommunityTaskRecord extends ScheduledTaskFields { counterOwners?: Record<string, string>; deleted?: boolean; id: string; baseGroupId: string; ownerAccountId: string; createdAtIso: string; updatedAtIso: string; version: number; }
export interface CommunityCasesMemorySchema {
  [COMMUNITY_CASES_TABLE_NAME]: { byId: Record<string, CommunityCaseRecord>; ids: string[] };
  [COMMUNITY_TASKS_TABLE_NAME]: { byId: Record<string, CommunityTaskRecord>; ids: string[] };
}

export function caseMembershipStatus(c: CommunityCaseRecord, id: string): CaseMembershipStatus | null {
  if (!c.participantAccountIds.includes(id)) return null;
  return c.memberStates?.[id] ?? c.support.find(s => s.accountId === id)?.status ?? 'accepted';
}
// Keep the first support record, as in the single-member lookup.
// Build a fresh index for each operation because membership changes in place.
export function indexCaseMembers(c: CommunityCaseRecord) {
  const support = new Map<string, CaseSupport>();
  c.support.forEach(item => {
    if (!support.has(item.accountId)) support.set(item.accountId, item);
  });
  const statuses = new Map<string, CaseMembershipStatus>();
  c.participantAccountIds.forEach(id => {
    statuses.set(id, c.memberStates?.[id] ?? support.get(id)?.status ?? 'accepted');
  });
  const audience = new Set(c.audienceAccountIds);
  const invited = new Set(c.chatAccountIds);
  const resident = (id: string) => !support.has(id) || audience.has(id) || id === c.ownerAccountId;
  const active = (id: string) => statuses.get(id) === 'accepted';
  const reviewer = (id: string) => active(id) && resident(id);
  // A chat invitation applies to the common channel only. A quotation
  // includes just its provider alongside the participating residents.
  const canChat = (id: string, offer?: CaseOffer) =>
    active(id) && (resident(id) || (offer ? offer.providerAccountId === id : invited.has(id)));
  return { statuses, active, reviewer, canChat };
}

export function activeCaseParticipantIds(c: CommunityCaseRecord): string[] {
  return c.participantAccountIds.filter(indexCaseMembers(c).active);
}

export function notifiedCaseParticipantIds(c: CommunityCaseRecord): string[] {
  const { statuses } = indexCaseMembers(c);
  return c.participantAccountIds.filter(id => {
    const status = statuses.get(id);
    return status === 'accepted' || status === 'invited';
  });
}

export function canAccessCaseChat(c: CommunityCaseRecord, id: string, offerId?: string | null): boolean {
  const offer = offerId ? c.offers.find(item => item.id === offerId) : undefined;
  if (offerId && !offer) return false;
  return indexCaseMembers(c).canChat(id, offer);
}

/** Taking responsibility is separate from accepting a case invitation. */
export function canTakeOverCase(c: CommunityCaseRecord, actor: string): boolean {
  return !c.ownerAccountId && c.status !== 'trash'
    && ['invited', 'accepted'].includes(caseMembershipStatus(c, actor) ?? '');
}
