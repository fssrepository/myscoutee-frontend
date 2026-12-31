import type { CommunityCase, CommunityScheduledTask } from '../../../../contracts/community/community-case.interface';
import { indexCaseMembers, canTakeOverCase } from '../../entity/community/community-case.entity';
import type { CommunityCaseRecord, CommunityTaskRecord } from '../../entity/community/community-case.entity';
import type { WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
export class LocalCommunityCaseMapper {
  static toDto(c: CommunityCaseRecord, actor: string, canManage: boolean, groupName: string, people: readonly WorkspaceUserRecord[]): CommunityCase {
    const { baseGroupId: _base, participantAccountIds: _participants, attentionAccountIds: _attention, memberStates: _states, ...fields } = structuredClone(c);
    const { statuses, canChat } = indexCaseMembers(c);
    const membershipStatus = statuses.get(actor) ?? null;
    const canReviewOffers = canManage || membershipStatus === 'accepted';
    const names = new Map<string, string>();
    people.forEach(person => {
      if (!names.has(person.id)) names.set(person.id, person.name);
    });
    return {
      ...fields, chatAccountIds: fields.chatAccountIds ?? [], canChat: canChat(actor),
      boardTasks: fields.boardTasks ?? [], membershipStatus, canReviewOffers,
      offers: canReviewOffers ? fields.offers : [], communityName: groupName,
      affectedCount: c.audienceAccountIds.length, canManage, canTakeOver: canTakeOverCase(c, actor),
      recommendations: fields.recommendations.map(entry => ({
        ...entry, providerName: names.get(entry.providerAccountId) ?? '', recommenderName: names.get(entry.accountId) ?? ''
      })),
      unread: c.attentionAccountIds.includes(actor),
      members: people.filter(person => statuses.has(person.id)).map(person => ({
        accountId: person.id, name: person.name, avatarUrl: person.images?.[0] ?? null,
        gender: person.gender, status: statuses.get(person.id)!
      }))
    };
  }
  static task(t: CommunityTaskRecord, groupName: string, affectedCount: number, canManage: boolean): CommunityScheduledTask {
    const { baseGroupId: _base, ownerAccountId: _owner, ...fields } = structuredClone(t);
    return { ...fields, communityName: groupName, status: t.deleted ? 'trash' : t.enabled ? 'active' : 'paused', affectedCount, canManage, startAtIso: t.startAtIso ?? t.nextDueAtIso };
  }
}
