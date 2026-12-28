import { LocalActivityMembersRepository } from '../../../local/source/repositories/events/activity-members.repository';
import { WorkspaceUsersRepository } from '../../../local/source/repositories/accounts/workspace-users.repository';
import { LocalActivityMembersService } from '../../../local/source/services/events/activity-members.service';
import { TestBed } from '@angular/core/testing';

import { environment } from '../../../../../../environments/environment';
import type { ActivityMemberDTO } from '../../../contracts/common/activity.interface';
import { HttpActivityInviteCandidatesService } from '../../../http/services/events/activity-invite-candidates.service';
import { LocalActivityInviteCandidatesService } from '../../../local/source/services/events/activity-invite-candidates.service';
import { WorkspaceUserProfileStore } from '../../../../ui/context/stores/profile/workspace-user-profile.store';
import { ActivityInviteCandidatesService } from './activity-invite-candidates.service';
import { ActivityMembersService } from './activity-members.service';
import { EventsService } from './events.service';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { GroupWorkspaceContextService } from '../groups/group-workspace-context.service';
import { LocalActivityInviteCandidatesRepository } from '../../../local/source/repositories/events/activity-invite-candidates.repository';

const member = (userId: string, status: ActivityMemberDTO['status']): ActivityMemberDTO => ({
  id: userId,
  userId,
  name: userId,
  initials: userId.slice(0, 2),
  gender: 'man',
  city: 'Austin',
  statusText: '',
  role: userId === 'manager' ? 'Manager' : 'Member',
  status,
  pendingSource: null,
  requestKind: null,
  invitedByActiveUser: false,
  metAtIso: '',
  actionAtIso: '',
  metWhere: '',
  avatarUrl: ''
});

describe('ActivityInviteCandidatesService', () => {
  const originalActivitiesDataSource = environment.activitiesDataSource;
  const replaceMembersByOwner = vi.fn();
  const manager = member('manager', 'accepted');

  beforeEach(() => {
    environment.activitiesDataSource = 'http';
    replaceMembersByOwner.mockReset().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
      providers: [
        ActivityInviteCandidatesService,
        {
          provide: SessionService,
          useValue: { currentSession: () => null }
        },
        {
          provide: WorkspaceUserProfileStore,
          useValue: { getActiveUserId: () => 'manager' }
        },
        {
          provide: ActivityMembersService,
          useValue: {
            peekMembersByOwner: () => [manager],
            peekSummaryByOwner: () => ({ capacityTotal: 4 }),
            replaceMembersByOwner
          }
        },
        {
          provide: EventsService,
          useValue: {}
        },
        {
          provide: LocalActivityInviteCandidatesService,
          useValue: {}
        },
        {
          provide: HttpActivityInviteCandidatesService,
          useValue: {}
        }
      ]
    });
  });

  afterEach(() => {
    environment.activitiesDataSource = originalActivitiesDataSource;
    TestBed.resetTestingModule();
  });

  it.each(['event', 'subEvent', 'group'] as const)('keeps one pending %s invitation when reopened from chat', async ownerType => {
    const ownerId = ownerType === 'event' ? 'event' : 'event:stage';
    const candidate = member('guest', 'accepted');
    let members = [manager];
    replaceMembersByOwner.mockImplementation((_owner, next) => { members = next; });
    TestBed.overrideProvider(ActivityMembersService, { useValue: {
      usesLocalDataSource: () => true,
      peekMembersByOwner: () => members, peekSummaryByOwner: () => ({ capacityTotal: 4 }), replaceMembersByOwner
    } });
    TestBed.overrideProvider(EventsService, { useValue: { peekKnownRecordById: () => ({ capacityTotal: 4 }) } });
    const service = TestBed.inject(ActivityInviteCandidatesService);
    const first = await service.applyInvites(ownerId, [candidate], ownerType);
    const retry = await service.applyInvites(ownerId, [candidate], ownerType);
    expect(first.invitedUserIds).toEqual(['guest']);
    expect(retry.invitedUserIds).toEqual([]);
    expect(retry.members.filter(row => row.status === 'pending')).toMatchObject([{ userId: 'guest', requestKind: 'invite' }]);
    expect(replaceMembersByOwner).toHaveBeenCalledTimes(1);
    expect(replaceMembersByOwner.mock.calls[0][0]).toEqual({ ownerId, ownerType });
  });

  it('uses the account identity for a community invite query from a group profile', async () => {
    const queryCandidates = vi.fn().mockResolvedValue({ items: [], total: 0 });
    TestBed.overrideProvider(GroupWorkspaceContextService, { useValue: { accountId: () => 'account' } });
    TestBed.overrideProvider(HttpActivityInviteCandidatesService, { useValue: { queryCandidates } });
    const service = TestBed.inject(ActivityInviteCandidatesService);
    await service.queryCandidatesByOwner('community', 'recent', 'Group', 'community');
    expect(queryCandidates).toHaveBeenCalledWith(expect.objectContaining({ activeUserId: 'account' }));
  });

  it('excludes self from local candidates even with no caller-supplied member exclusions', async () => {
    const repository = Object.create(LocalActivityInviteCandidatesRepository.prototype);
    Object.assign(repository, {
      usersRepository: { queryUserById: () => ({ id: 'account' }) },
      activityMembersRepository: { peekRecordsByOwner: () => [
        { userId: 'account', status: 'pending', requestKind: 'invite' }
      ] },
      queryMetRateItems: async () => [{ userId: 'account', happenedAt: '2026-01-01T00:00:00Z' }]
    });
    const page = await repository.queryCandidateRecords({ activeUserId: 'account',
      owner: { ownerId: 'community', ownerType: 'community' }, existingMemberUserIds: [],
      pendingInviteUserIds: [], sort: 'recent', page: 0, pageSize: 16 });
    expect(page.items).toEqual([]);
    expect(page.total).toBe(0);
  });

  it('filters blocked event invitees before paging and rechecks new invitations without removing current members', async () => {
    const blocks: Record<string, string[]> = { a: ['member'], member: ['b', 'host'] };
    const users = Object.assign(Object.create(WorkspaceUsersRepository.prototype), {
      queryUserById: (id: string) => ({ id, name: id, initials: id, images: [], languages: [], activities: {}, blockedUserIds: blocks[id] })
    });
    const records = [member('member', 'accepted')];
    const members = Object.assign(Object.create(LocalActivityMembersRepository.prototype), {
      localUsersRepository: users, normalizeOwnerRef: (owner: unknown) => owner,
      peekRecordsByOwner: () => records, replaceRecordsByOwner: vi.fn()
    });
    const repository = Object.assign(Object.create(LocalActivityInviteCandidatesRepository.prototype), {
      usersRepository: users, activityMembersRepository: members,
      queryMetRateItems: async () => ['a', 'b', 'visible'].map(userId => ({ userId, happenedAt: '2026-01-01T00:00:00Z' }))
    });
    const owner = { ownerType: 'event', ownerId: 'party' };
    const page = await repository.queryCandidateRecords({ activeUserId: 'host', owner, existingMemberUserIds: [],
      pendingInviteUserIds: [], sort: 'recent', page: 0, pageSize: 1 });
    expect(page.total).toBe(1);
    expect(page.items[0].user.id).toBe('visible');
    blocks['visible'] = ['member'];
    const service = Object.assign(Object.create(LocalActivityMembersService.prototype), {
      localUsersRepository: users, activityMembersRepository: members, entriesFromRecords: () => records
    });
    await expect(service.writeMembersByOwner(owner, [{ ...member('visible', 'pending'), requestKind: 'invite' }], 4, 'host'))
      .rejects.toThrow('Forbidden');
    expect(members.replaceRecordsByOwner).not.toHaveBeenCalled();
  });

  it('keeps the runtime Event and Sub Event scope when inviting an assigned Asset member', async () => {
    const candidate = member('invitee', 'accepted');

    const result = await TestBed.inject(ActivityInviteCandidatesService).applyInvites(
      'asset-1',
      [candidate],
      'asset',
      {
        eventId: 'event-1',
        subEventId: 'main-event:event-1'
      }
    );

    expect(replaceMembersByOwner).toHaveBeenCalledWith(
      { ownerType: 'asset', ownerId: 'asset-1' },
      [
        manager,
        expect.objectContaining({
          userId: 'invitee',
          status: 'pending',
          pendingSource: 'admin',
          requestKind: 'invite'
        })
      ],
      4,
      {
        eventId: 'event-1',
        subEventId: 'main-event:event-1'
      }
    );
    expect(result.invitedUserIds).toEqual(['invitee']);
  });
});
