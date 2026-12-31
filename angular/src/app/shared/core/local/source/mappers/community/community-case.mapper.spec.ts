import {
  type CommunityCaseRecord, activeCaseParticipantIds, notifiedCaseParticipantIds, caseMembershipStatus,
  canAccessCaseChat, canTakeOverCase
} from '../../entity/community/community-case.entity';
import type { WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
import { LocalCommunityCaseMapper } from './community-case.mapper';

function communityCase(): CommunityCaseRecord {
  return {
    id: 'help', title: 'Help', description: 'Repair', baseGroupId: 'base', communityId: 'home',
    ownerAccountId: null, status: 'open', caseType: 'fault', attentionAccountIds: ['resident'],
    participantAccountIds: ['resident', 'provider', 'other', 'waiting', 'left'], audienceAll: false,
    audienceAccountIds: ['resident'], memberStates: { waiting: 'invited', left: 'left' },
    support: ['provider', 'other', 'left'].map(accountId => ({ accountId, serviceId: null, status: 'accepted' })),
    recommendations: [{ accountId: 'resident', providerAccountId: 'provider', serviceId: null }],
    offers: [{ id: 'offer', providerAccountId: 'provider', serviceId: null, amount: 20,
      currency: 'EUR', note: '', status: 'accepted', createdAtIso: '' }],
    scheduledTaskId: null, dueAtIso: null, createdAtIso: '', updatedAtIso: '', version: 1
  };
}

describe('Community membership and recommendations', () => {
  it('keeps chat invitations, quotations and feedback audiences separate', () => {
    const record = communityCase();
    expect(activeCaseParticipantIds(record)).toEqual(['resident', 'provider', 'other']);
    expect(notifiedCaseParticipantIds(record)).toEqual(['resident', 'provider', 'other', 'waiting']);
    expect(canAccessCaseChat(record, 'resident')).toBe(true);
    expect(canAccessCaseChat(record, 'resident', 'missing')).toBe(false);
    expect(canAccessCaseChat(record, 'provider')).toBe(false);
    expect(canAccessCaseChat(record, 'provider', 'offer')).toBe(true);
    expect(canAccessCaseChat(record, 'left', 'offer')).toBe(false);
    record.chatAccountIds = ['other', 'waiting'];
    expect(canAccessCaseChat(record, 'other')).toBe(true);
    expect(canAccessCaseChat(record, 'other', 'offer')).toBe(false);
    expect(canAccessCaseChat(record, 'waiting')).toBe(false);
    record.ownerAccountId = 'provider';
    expect(canAccessCaseChat(record, 'provider')).toBe(true);
    record.audienceAccountIds.push('other');
    expect(canAccessCaseChat(record, 'other', 'offer')).toBe(true);
    expect(canTakeOverCase(record, 'resident')).toBe(false);
  });

  it('uses the first support record for legacy cases unless an explicit state overrides it', () => {
    const record = communityCase();
    delete record.memberStates;
    record.support.unshift({ accountId: 'provider', serviceId: null, status: 'declined' });
    expect(caseMembershipStatus(record, 'provider')).toBe('declined');
    expect(activeCaseParticipantIds(record)).not.toContain('provider');
    expect(caseMembershipStatus(record, 'missing')).toBeNull();
    expect(caseMembershipStatus(record, 'resident')).toBe('accepted');
    expect(canTakeOverCase(record, 'missing')).toBe(false);
    record.memberStates = { provider: 'invited' };
    expect(caseMembershipStatus(record, 'provider')).toBe('invited');
    expect(canTakeOverCase(record, 'provider')).toBe(true);
    record.status = 'trash';
    expect(canTakeOverCase(record, 'provider')).toBe(false);
  });

  it('prefers the first matching profile and keeps the original scheduled date on old reminders', () => {
    const record = communityCase();
    const people = ['First', 'Second'].map(name => ({ id: 'provider', name } as WorkspaceUserRecord));
    const dto = LocalCommunityCaseMapper.toDto(record, 'resident', false, 'Park', people);
    expect(dto.recommendations[0].providerName).toBe('First');
    const task = {
      ...record, ownerAccountId: 'owner', frequency: 'monthly' as const, enabled: true,
      startAtIso: '2026-01-02T10:00:00Z', nextDueAtIso: '2026-02-02T10:00:00Z'
    };
    expect(LocalCommunityCaseMapper.task(task, 'Park', 3, true)).toMatchObject({
      startAtIso: task.startAtIso, nextDueAtIso: task.nextDueAtIso, status: 'active'
    });
    const legacy = structuredClone(task);
    Reflect.deleteProperty(legacy, 'startAtIso');
    const reminder = LocalCommunityCaseMapper.task({ ...legacy, enabled: false }, 'Park', 3, false);
    expect(reminder).toMatchObject({ startAtIso: task.nextDueAtIso, status: 'paused', canManage: false });
    expect(reminder).not.toHaveProperty('ownerAccountId');
    expect(reminder).not.toHaveProperty('baseGroupId');
    expect(LocalCommunityCaseMapper.task({ ...task, deleted: true }, 'Park', 0, true).status).toBe('trash');
  });

  it('joins 300 recommendations once and hides offers from nonmembers', () => {
    const record = communityCase();
    const read = vi.fn(() => '0');
    const people = Array.from({ length: 300 }, (_, i) =>
      ({ id: String(i), name: 'Person ' + i, gender: 'woman', images: [] } as unknown as WorkspaceUserRecord));
    Object.defineProperty(people[0], 'id', { get: read });
    record.participantAccountIds = people.map(person => person.id);
    record.recommendations = people.map(person => ({ accountId: person.id, providerAccountId: '299', serviceId: null }));
    read.mockClear();
    const dto = LocalCommunityCaseMapper.toDto(record, '0', false, 'Park', people);
    expect(read.mock.calls.length).toBeLessThan(8);
    expect(dto.members).toHaveLength(300);
    expect(dto.recommendations[298]).toMatchObject({ providerName: 'Person 299', recommenderName: 'Person 298' });
    expect(dto.offers).toHaveLength(1);
    dto.offers[0].amount = 999;
    expect(record.offers[0].amount).toBe(20);
    const hidden = LocalCommunityCaseMapper.toDto(record, 'outsider', false, 'Park', []);
    expect(hidden).toMatchObject({ membershipStatus: null, canReviewOffers: false, offers: [], canChat: false });
    expect(hidden.recommendations[0]).toMatchObject({ providerName: '', recommenderName: '' });
    expect(LocalCommunityCaseMapper.toDto(record, 'manager', true, 'Park', []).offers).toHaveLength(1);
  });
});
