import { ChangeDetectorRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogStore, UiPollCoordinator } from '@fssrepository/myscoutee-components';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { ActivityInviteCandidatesService, ActivityMembersService, AssetsService, EventChatsService, EventsService,
  I18nService, WorkspaceUsersService } from '../../../shared/core';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { ActivityInvitePopupStore } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { FollowingStore } from '../../../shared/ui/context/stores/activity/following.store';
import { MingleStore } from '../../../shared/ui/context/stores/activity/mingle.store';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';
import { CommunityGroupChangesStore } from '../../../shared/ui/context/stores/community/community-group-changes.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { EventMembersPopupComponent } from './event-members-popup.component';

describe('Event member popup mode isolation', () => {
  function popup() {
    const component = Object.create(EventMembersPopupComponent.prototype);
    Object.assign(component, { memberSummaries: new WeakMap(), memberPollIndexes: new WeakMap(), userProfileStore: { activeUserId: signal('alice') },
      mingleLive: signal(true), title: signal('Members'), subtitle: signal('Event'),
      followedOrganizers: signal(false), canShowInviteButton: signal(false), isSummaryVisible: signal(false),
      pendingOnly: signal(false), pendingCount: signal(0), mingleStore: { closeLiveView: vi.fn(), countdown: () => '9:23', state: vi.fn(() => ({ status: 'ROUND' })) },
      membersListPollScheduler: { destroy: vi.fn() }, canManageMembers: signal(false) });
    return component;
  }

  it('shows only the countdown in the shared header badge, with the phase tone', () => {
    const component = popup();
    expect(component.membersPopupModel()).toMatchObject({ headerBadge: '9:23', headerBadgeTone: 'neutral' });
    expect(component.membersPopupModel().secondarySubtitle).toBeUndefined();
    component.mingleStore.state.mockReturnValue({ status: 'PAUSED' });
    expect(component.membersPopupModel().headerBadgeTone).toBe('warning');
    component.mingleStore.state.mockReturnValue({ status: 'BREAK' });
    expect(component.membersPopupModel().headerBadgeTone).toBe('warning');
    component.setMingleLive(false);
    expect(component.membersPopupModel()).toMatchObject({ headerBadge: null, headerBadgeTone: 'neutral' });
  });

  it('leaves the live table context when an ordinary member list replaces it', () => {
    const component = popup();
    component.setMingleLive(false);
    expect(component.mingleLive()).toBe(false);
    expect(component.mingleStore.closeLiveView).toHaveBeenCalledTimes(1);
    component.setMingleLive(false);
    expect(component.mingleStore.closeLiveView).toHaveBeenCalledTimes(1);
  });

  it('stops the live table clock when the member popup is destroyed', () => {
    const component = popup();
    component.ngOnDestroy();
    expect(component.mingleStore.closeLiveView).toHaveBeenCalledTimes(1);
    expect(component.membersListPollScheduler.destroy).toHaveBeenCalledTimes(1);
  });

  it('preserves the pending filter for ordinary participants and hides it only in a read-only live table', () => {
    const component = popup();
    const actionIds = () => component.membersPopupModel().toolbarControls.map((action: { id: string }) => action.id);
    expect(actionIds()).not.toContain('pending-only');
    component.setMingleLive(false);
    expect(actionIds()).toContain('pending-only');
    component.setMingleLive(true);
    component.canManageMembers.set(true);
    expect(actionIds()).toContain('pending-only');
  });

  it('shares one roster summary across the parent counter, participant capacity and asset delta', () => {
    const component = popup();
    const membersChangeHandler = vi.fn();
    const activityStore = { emitActivityMembersSync: vi.fn(), emitActivityResourceMemberDeltaSync: vi.fn() };
    Object.assign(component, {
      ownerId: 'van', ownerRef: { ownerId: 'van', ownerType: 'asset' }, memberResourceType: 'Transport',
      memberEventId: 'trip', memberSubEventId: 'hike', memberAssetRequestId: '', memberResourceCapacityMin: 1,
      ownerRecord: signal(null), membersCacheByOwnerId: new Map(), membersChangeHandler,
      activityStore, capacityTotal: 4, applySummary: vi.fn(), cdr: { markForCheck: vi.fn() }
    });
    const organizer = { userId: 'bob', status: 'accepted', role: 'Admin', organizerOnly: true };
    const accepted = { userId: 'alice', status: 'accepted', role: 'Manager' };
    const pending = { userId: 'carol', status: 'pending' };
    const before = [organizer, accepted, pending];
    const change = { assetId: 'van', eventId: 'trip', subEventId: 'hike', userId: 'alice',
      acceptedMemberDelta: -1, pendingMemberDelta: 0 };
    component.applyCommittedMembers([organizer, pending], before, change);
    expect(component.applySummary).toHaveBeenCalledWith(0, 1, 4);
    expect(membersChangeHandler).toHaveBeenCalledWith([organizer, pending], change, { acceptedMembers: 1, pendingMembers: 1 }, undefined);
    expect(activityStore.emitActivityResourceMemberDeltaSync).toHaveBeenCalledWith(expect.objectContaining({
      assetId: 'van', acceptedMemberDelta: -1, pendingMemberDelta: 0
    }));
    expect(activityStore.emitActivityMembersSync).toHaveBeenCalledWith(expect.objectContaining({
      id: 'van', acceptedMembers: 0, pendingMembers: 1, memberStatusChange: change
    }));
    component.applyCommittedMembers([], [organizer, pending], { ...change, resourceAssignmentRemoved: true });
    expect(activityStore.emitActivityResourceMemberDeltaSync).toHaveBeenLastCalledWith(expect.objectContaining({
      pendingMemberDelta: -1, capacityMinDelta: -1, capacityMaxDelta: -4, resourceAssignmentRemoved: true
    }));
  });

  it('reads a 300-member roster once for report actions and refreshes roles after viewer or roster changes', () => {
    const component = popup();
    const read = vi.fn(() => 'accepted');
    const roster = Array.from({ length: 300 }, (_, i) => ({ userId: 'u' + i, status: 'accepted', role: 'Member' }));
    Object.defineProperty(roster[1], 'status', { get: read });
    roster[299] = { userId: 'alice', status: 'accepted', role: 'Admin' };
    Object.assign(component, { ownerId: 'trip', ownerRef: { ownerType: 'event' }, ownerRecord: signal(null),
      membersCacheByOwnerId: new Map([[component.membersCacheKey('trip'), roster]]) });
    component.syncCanManageMembers();
    const reads = read.mock.calls.length;
    expect(component.canManageMembers()).toBe(true);
    expect(component.canReportMember(roster[299])).toBe(false);
    expect(component.canReportMember(roster[298])).toBe(true);
    expect(component.isActiveUserEventAdmin()).toBe(true);
    expect(read).toHaveBeenCalledTimes(reads);
    component.userProfileStore.activeUserId.set('bob');
    expect(component.canReportMember(roster[0])).toBe(false);
    expect(component.isActiveUserEventAdmin()).toBe(false);
    component.membersCacheByOwnerId.set(component.membersCacheKey('trip'), [{ userId: 'bob', status: 'pending', role: 'Manager' }]);
    component.ownerRef = { ownerType: 'asset' };
    component.scopedBorrowAsset = true;
    component.syncCanManageMembers();
    expect(component.canManageMembers()).toBe(true);
    expect(component.canReportMember(roster[0])).toBe(false);
  });

  it('updates contact members in the current list without reloading or resetting the filter', () => {
    const component = popup();
    const first = { id: 'first', status: 'accepted' };
    const second = { id: 'second', status: 'accepted' };
    const replaceVisibleItems = vi.fn();
    const reload = vi.fn();
    Object.assign(component, { membersListReady: true, ownerId: 'contact-chat', lookupRef: { type: 'chat' },
      pendingOnly: signal(false), selectedMemberCount: 1,
      membersSmartList: { visibleItemCount: () => 1, replaceVisibleItems, reload } });
    component.syncVisibleMembers([first], [first, second]);
    expect(replaceVisibleItems).toHaveBeenLastCalledWith([first, second], { total: 2 });
    component.pendingOnly.set(true);
    component.syncVisibleMembers([first], [first, second]);
    expect(replaceVisibleItems).toHaveBeenLastCalledWith([], { total: 0 });
    expect(component.pendingOnly()).toBe(true);
    expect(reload).not.toHaveBeenCalled();
  });

  function pollingPopup() {
    const component = popup();
    const roster = Array.from({ length: 300 }, (_, i) => ({
      id: 'r' + i, userId: 'u' + i, status: 'accepted', revision: 'v1', role: 'Member'
    }));
    const list = { closeMenu: vi.fn(), visibleItemCount: () => 16, patchVisibleItemByKey: vi.fn().mockReturnValue(true),
      replaceVisibleItems: vi.fn(), reload: vi.fn() };
    const sync = vi.fn();
    Object.assign(component, { ownerId: 'trip', ownerRef: { ownerId: 'trip', ownerType: 'event' }, isOpen: true,
      activityMembersService: { syncMembersByOwner: sync }, membersListReady: true, ownerRecord: signal(null),
      membersSmartList: list, selectedMemberCount: 16, capacityTotal: 310, cdr: { markForCheck: vi.fn() },
      membersCacheByOwnerId: new Map([[component.membersCacheKey('trip'), roster]]), applySummary: vi.fn() });
    component.applySummaryFromMembers(roster);
    return { component, list, roster, sync };
  }

  it('patches just the loaded row and keeps revisions and counters current outside the loaded page', async () => {
    const { component, list, roster, sync } = pollingPopup();
    const original = component.membersListPollState();
    expect(component.membersListPollState().knownItems).toBe(original.knownItems);
    const read = vi.fn(() => 'accepted');
    Object.defineProperty(roster[17], 'status', { get: read });
    const updated = { ...roster[8], status: 'pending', revision: 'v2' };
    const last = { ...roster[299], status: 'pending', revision: 'v3' };
    sync.mockResolvedValueOnce({ upserts: [updated], removedIds: [] })
      .mockResolvedValueOnce({ upserts: [last], removedIds: [] });
    await component.pollMembersList(original);
    expect(list.patchVisibleItemByKey).toHaveBeenCalledExactlyOnceWith('r8', expect.any(Function));
    expect(list.patchVisibleItemByKey.mock.calls[0][1]()).toBe(updated);
    expect(component.applySummary).toHaveBeenLastCalledWith(299, 1, 310);
    const second = component.membersListPollState();
    expect(second.knownItems[8].revision).toBe('v2');
    expect(original.knownItems[8].revision).toBe('v1');
    await component.pollMembersList(second);
    expect(component.applySummary).toHaveBeenLastCalledWith(298, 2, 310);
    expect(component.membersListPollState().knownItems[299].revision).toBe('v3');
    expect(list.patchVisibleItemByKey).toHaveBeenCalledOnce();
    expect(list.replaceVisibleItems).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it('patches two existing IDs together and ignores replies for superseded stages', async () => {
    const { component, list, roster, sync } = pollingPopup();
    const reply = { upserts: [
      { ...roster[3], organizerOnly: true },
      { ...roster[11], status: 'pending' }
    ], removedIds: [] };
    sync.mockResolvedValue(reply);
    const state = component.membersListPollState();
    const pending = component.pollMembersList(state);
    component.memberSubEventId = 'another-stage';
    await pending;
    expect(list.patchVisibleItemByKey).not.toHaveBeenCalled();
    expect(component.currentOwnerMembers()).toEqual([]);
    component.memberSubEventId = state.subEventId;
    expect(component.currentOwnerMembers()).toBe(roster);
    await component.pollMembersList(component.membersListPollState());
    expect(component.applySummary).toHaveBeenLastCalledWith(298, 1, 310);
    expect(list.patchVisibleItemByKey.mock.calls.map(args => args[0])).toEqual(['r3', 'r11']);
    expect(list.replaceVisibleItems).not.toHaveBeenCalled();
  });

  it('reloads a pending roster when membership changes and ignores delayed revisions', async () => {
    const { component, list, roster, sync } = pollingPopup();
    component.pendingOnly.set(true);
    const previous = component.membersListPollState();
    const admin = { ...roster[0], userId: 'alice', role: 'Admin' };
    sync.mockResolvedValue({ upserts: [admin], removedIds: [] });
    await component.pollMembersList(previous);
    expect(component.canManageMembers()).toBe(true);
    await component.pollMembersList(previous);
    expect(list.reload).toHaveBeenCalledOnce();
    expect(list.patchVisibleItemByKey).not.toHaveBeenCalled();
  });

  it('replaces a loaded page only if the keyed patch misses or the list structure changes', async () => {
    const { component, list, roster, sync } = pollingPopup();
    list.patchVisibleItemByKey.mockReturnValue(false);
    const updated = { ...roster[12], revision: 'v2' };
    sync.mockResolvedValueOnce({ upserts: [updated], removedIds: [] })
      .mockResolvedValueOnce({ upserts: [roster[20], { id: 'new' }], removedIds: ['r0'] });
    await component.pollMembersList(component.membersListPollState());
    expect(list.replaceVisibleItems.mock.calls[0][0]).toHaveLength(16);
    expect(list.replaceVisibleItems.mock.calls[0][0][12]).toBe(updated);
    await component.pollMembersList(component.membersListPollState());
    expect(component.currentOwnerMembers()[0]).toBe(roster[1]);
    expect(component.currentOwnerMembers()[299].id).toBe('new');
    expect(list.replaceVisibleItems).toHaveBeenCalledTimes(2);
  });

  it('keeps an open community roster live through the shared member delta poll', async () => {
    const component = popup();
    const existing = { id: 'owner', status: 'accepted' };
    const joined = { id: 'applicant', status: 'pending' };
    const roster = [existing];
    const owner = { ownerType: 'community', ownerId: 'community-1' };
    const syncMembersByOwner = vi.fn().mockResolvedValue({ upserts: [joined], removedIds: [], total: 2 });
    const applyCommittedMembers = vi.fn();
    Object.assign(component, { isOpen: true, mingleLive: signal(false), membersListReady: true,
      runtimeStore: { isDataSourceAvailable: () => true }, ownerRef: owner, ownerId: owner.ownerId,
      activityMembersService: { syncMembersByOwner }, currentOwnerMembers: () => roster, applyCommittedMembers });
    expect(component.shouldPollMembersList()).toBe(true);
    await component.pollMembersList(component.membersListPollState());
    expect(applyCommittedMembers).toHaveBeenCalledWith([existing, joined], [existing]);
    component.isOpen = false;
    expect(component.shouldPollMembersList()).toBe(false);
    component.isOpen = true;
    component.ownerId = 'another-community';
    expect(component.shouldPollMembersList()).toBe(false);
  });

  it('recognizes an account invitation while another group profile is selected', () => {
    const component = popup();
    Object.assign(component, { ownerRef: { ownerType: 'community', ownerId: 'inviting-group' },
      userProfileStore: { activeUserId: () => 'selected-group-profile' },
      workspace: { accountId: () => 'account' }, viewOnlyMode: false, communityOwnerUserId: 'organizer' });
    const invitation = { userId: 'account', status: 'pending', requestKind: 'invite' };
    expect(component.canApproveMember(invitation)).toBe(true);
    expect(component.canDeleteMember(invitation)).toBe(true);
    component.ownerRef = { ownerType: 'event', ownerId: 'event' };
    expect(component.isCurrentUser(invitation)).toBe(false);
    expect(component.isCurrentUser({ userId: 'selected-group-profile' })).toBe(true);
  });

  function actions(ownerType = 'event', manager = true) {
    const { component, list } = pollingPopup();
    const self = { id: 'my-row', name: 'Alice', userId: 'alice', role: 'Member', status: 'accepted', statusText: '', actionAtIso: '2026-03-01' };
    const other = { ...self, id: 'their-row', userId: 'bob', name: 'Bob', actionAtIso: '2026-02-01' };
    const event = { stopPropagation: vi.fn() };
    const dialog = vi.fn();
    const roster = [self, other];
    const stage = vi.fn(() => ({ subEvents: [{ id: 'heat', stageStatus: 'P' }] }));
    component.ownerRef = { ownerType, ownerId: 'trip' };
    component.userProfileStore.activeUserId.set('alice');
    component.ownerRecord.set({ creatorUserId: 'alice', title: 'Hike' });
    component.canManageMembers.set(manager);
    Object.assign(component, {
      dialogStore: { open: dialog }, profileStore: { openReportUserPopup: vi.fn(), openProfileView: vi.fn() },
      i18n: { translate: (key: string) => key, translateParams: (key: string, params: { name: string }) => key + ':' + params.name },
      workspace: { accountId: (id: string) => id },
      communityOwnerUserId: signal('alice'), communityUnderReview: signal(false),
      memberAssetOwnerUserId: signal('alice'), scopedBorrowAsset: false, canTakeOverAssetResponsibility: signal(false),
      memberEventId: 'event', memberSubEventId: 'heat', eventsService: { peekKnownRecordById: stage },
      takeOverAssetHandler: null, viewOnlyMode: false, memberAssetRequestId: '',
      waitForMemberActionRender: vi.fn().mockResolvedValue(undefined),
      activityStore: { emitActivityMembersSync: vi.fn(), patchUserCounterDeltas: vi.fn() }
    });
    component.membersCacheByOwnerId.set(component.membersCacheKey('trip'), roster);
    const menu = (entry: typeof self) => component.memberActionMenuItems(entry) as Array<{
      label: string; palette: string; context: { action: string }
    }>;
    const select = (entry: typeof self, action: string) => {
      const item = menu(entry).find(item => item.context.action === action);
      expect(item, action).toBeDefined();
      component.onMemberActionMenuSelect({ item, context: item!.context, sourceEvent: event });
      return dialog.mock.lastCall?.[0];
    };
    return { component, list, roster, self, other, event, menu, select, dialog, stage };
  }

  it('does not resolve the tournament stage while rendering another member’s actions', () => {
    const { menu, other, stage } = actions('group');
    expect(menu(other).map(item => item.context.action)).toContain('promoteAdmin');
    expect(stage).not.toHaveBeenCalled();
  });

  it('reuses the roster summary when checking succession and transfers to the earliest other admin', () => {
    const { component, roster, self, other, select } = actions();
    const read = vi.fn(() => 'accepted');
    self.role = 'Admin';
    other.role = 'Admin';
    const oldest = { ...other, id: 'old', name: 'Chris', userId: 'chris', actionAtIso: '2026-01-01' };
    roster.push(oldest);
    Object.defineProperty(roster[1], 'status', { get: read });
    component.applySummaryFromMembers(roster);
    read.mockClear();
    expect(component.canLeaveEvent(self)).toBe(true);
    const dialog = select(self, 'leave');
    expect(dialog.message).toContain('transferred to Chris');
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    ['event', 'approve', 'accept', { status: 'pending', requestKind: 'join' }, 'success'],
    ['group', 'approve', 'accept', { status: 'pending', pendingSource: 'member' }, 'success'],
    ['event', 'promoteAdmin', 'promote-admin', {}, 'blue'],
    ['community', 'promoteAdmin', 'promote-admin', {}, 'blue'],
    ['community', 'grantVote', 'grant-vote', {}, 'violet'],
    ['community', 'revokeVote', 'revoke-vote', { votingEligible: true }, 'warning'],
    ['community', 'revokeManager', 'revoke-admin', { role: 'Admin', managerGrantedByUserId: 'alice' }, 'warning'],
    ['event', 'disqualify', 'disqualify', {}, 'danger'],
    ['event', 'reinstate', 'reinstate', { status: 'disqualified' }, 'success']
  ] as const)('confirms %s %s and submits only the selected membership', async (ownerType, action, command, changes, palette) => {
    const { component, self, other, select, list, roster } = actions(ownerType);
    Object.assign(other, changes);
    const save = vi.fn().mockResolvedValue([self]);
    component.activityMembersService.applyMemberAction = save;
    const dialog = select(other, action);
    expect(dialog.confirmPalette).toBe(palette);
    expect(save).not.toHaveBeenCalled();
    await dialog.onConfirm();
    expect(save).toHaveBeenCalledExactlyOnceWith(component.ownerRef, 'bob', command, null, {
      eventId: 'event', subEventId: 'heat', assetRequestId: '', targetMemberId: other.id
    });
    expect(component.currentOwnerMembers()).toEqual([self]);
    expect(roster).toEqual([self, other]);
    expect(list.replaceVisibleItems).toHaveBeenCalledWith([self], { total: 1 });
  });

  it.each([
    ['asset', true, { status: 'pending', requestKind: 'join' }, 'confirmation.cancel.join.request', 'request.cancel'],
    ['subEvent', true, {}, 'Leave sub event?', 'leave.resource'],
    ['community', true, { status: 'pending', requestKind: 'waitlist-invite' }, 'confirmation.reject.invitation', 'reject'],
    ['event', false, { status: 'pending', requestKind: 'approval' }, 'confirmation.reject.request', 'reject'],
    ['event', false, { role: 'Admin' }, 'confirmation.remove.admin', 'member.admin.remove'],
    ['asset', false, {}, 'confirmation.remove.member', 'remove'],
    ['event', false, { status: 'pending', requestKind: 'payment' }, 'confirmation.remove.member', 'delete'],
    ['event', false, { status: 'pending', requestKind: 'invite', invitedByActiveUser: true }, 'confirmation.delete.invitation', 'delete']
  ] as const)('keeps the %s removal prompt consistent with %j %j', async (ownerType, own, changes, title, confirmLabel) => {
    const { component, self, other, select } = actions(ownerType);
    const target = Object.assign(own ? self : other, changes);
    const save = vi.fn().mockResolvedValue([own ? other : self]);
    component.activityMembersService.applyMemberAction = save;
    const dialog = select(target, 'remove');
    expect(dialog).toMatchObject({ title, confirmLabel, confirmPalette: 'danger' });
    await dialog.onConfirm();
    expect(save).toHaveBeenCalledWith(component.ownerRef, target.userId, 'remove', null,
      expect.objectContaining({ targetMemberId: target.id }));
    expect(component.currentOwnerMembers()).not.toContain(target);
  });

  it.each([
    ['event', 'Admin', 'Member', 'admin'],
    ['group', 'Manager', 'Admin', 'manager'],
    ['subEvent', 'Admin', 'Manager', 'admin'],
    ['community', 'Admin', 'Member', 'admin']
  ])('steps down in %s without leaving the roster', async (scope, role, otherRole, label) => {
    const { component, self, other, select, roster } = actions(scope);
    self.role = role;
    other.role = otherRole;
    component.ownerRecord.set({ creatorUserId: 'bob' });
    const save = vi.fn().mockResolvedValue([{ ...self, role: 'Member' }, other]);
    component.activityMembersService.applyMemberAction = save;
    const dialog = select(self, 'stepDownAdmin');
    expect(dialog.title).toBe('Step down as ' + label + '?');
    await dialog.onConfirm();
    expect(save).toHaveBeenCalledWith(component.ownerRef, 'alice', 'step-down-admin', null, expect.anything());
    expect(component.currentOwnerMembers()[0].role).toBe('Member');
    expect(roster[0].role).toBe(role);
  });

  it.each([true, false])('saves the reverse of organizer-only %s while the stage is unlocked', async organizerOnly => {
    const { component, self, select, stage } = actions('group');
    Object.assign(self, { organizerOnly });
    const save = vi.fn().mockResolvedValue([{ ...self, organizerOnly: !organizerOnly }]);
    component.activityMembersService.applyMemberAction = save;
    const dialog = select(self, 'toggleOrganizerParticipation');
    expect(dialog.confirmPalette).toBe(organizerOnly ? 'success' : 'warning');
    await dialog.onConfirm();
    expect(save).toHaveBeenCalledWith(component.ownerRef, 'alice', organizerOnly ? 'set-participant' : 'set-organizer-only',
      null, expect.anything());
    expect(stage).toHaveBeenCalledWith('alice', 'event');
  });

  it('keeps stage participation locked when the stage is in play or missing', () => {
    const { component, self, stage } = actions('subEvent');
    const active = { id: 'heat', stageStatus: 'A', tournamentGroupCapacityMin: 1 };
    stage.mockReturnValueOnce({ subEvents: [active] }).mockReturnValueOnce({ subEvents: [] });
    expect(component.canToggleOrganizerParticipation(self)).toBe(false);
    expect(component.canToggleOrganizerParticipation(self)).toBe(false);
    component.eventsService.peekKnownRecordById = () => null;
    expect(component.canToggleOrganizerParticipation(self)).toBe(false);
    component.eventsService.peekKnownRecordById = () => ({});
    expect(component.canToggleOrganizerParticipation(self)).toBe(false);
  });

  it('keeps a second manager mandatory for group resignation and protects the other manager', () => {
    const { component, self, other } = actions('group');
    self.role = 'Manager';
    expect(component.canStepDownAdmin(self)).toBe(false);
    expect(component.canDeleteMember({ ...other, role: 'Manager' })).toBe(false);
    expect(component.canDeleteMember(other)).toBe(true);
    expect(component.canDeleteMember({ ...other, status: 'pending', pendingSource: 'admin' })).toBe(true);
    expect(component.canDeleteMember({ ...self, status: 'pending', requestKind: 'join' })).toBe(true);
    expect(component.canApproveMember({ ...self, status: 'pending', statusText: 'Needs Admin Approval' })).toBe(true);
  });

  it('rejects stale member menu clicks in read-only mode', () => {
    const { component, self, other, dialog, event } = actions();
    component.viewOnlyMode = true;
    const choose = (action: string) => component.onMemberActionMenuSelect({
      item: {}, context: { menu: 'member-action', action, member: self }, sourceEvent: event
    });
    component.onMemberActionMenuSelect({});
    ['approve', 'remove', 'leave', 'disqualify', 'reinstate', 'promoteAdmin', 'revokeManager', 'leaveAsset',
      'leaveScopedAsset', 'takeOverAsset', 'stepDownAdmin', 'toggleOrganizerParticipation', 'grantVote', 'involvement',
      'report'].forEach(choose);
    expect(dialog).not.toHaveBeenCalled();
    expect(component.canPromoteAdmin(other)).toBe(false);
    expect(component.profileStore.openReportUserPopup).not.toHaveBeenCalled();
  });

  it('presents the participation history for all scopes and closes the nested popup', () => {
    const { component, other, select, event } = actions();
    const rows = [
      ['chat', 'pending', 'chat', 'pending'], ['case', 'deleted', 'view_kanban', 'muted'],
      ['event', 'disqualified', 'event', 'muted'], ['subEvent', 'accepted', 'view_agenda', 'accepted'],
      ['group', 'accepted', 'groups', 'group'], ['community', 'accepted', 'groups', 'accepted'],
      ['asset', 'accepted', 'inventory_2', 'asset']
    ];
    const entry = { ...other, involvements: rows.map(([ownerType, status]) => ({ ownerType, status })) };
    select(entry, 'involvement');
    const popup = component.memberInvolvementPopup;
    expect(popup.model.subtitle).toBe('Bob');
    expect(popup.rows).toEqual(rows.map(([ownerType, status, icon, tone]) =>
      ({ ownerType, status, icon, toneClass: 'activity-members-involvement-row--' + tone })));
    popup.model.onClose(event);
    expect(component.memberInvolvementPopup).toBeNull();
    select(Object.assign(entry, { name: undefined }), 'involvement');
    expect(component.memberInvolvementPopup.model.subtitle).toBe('Member');
    component.closeMemberInvolvementPopup();
  });

  it('opens the selected profile and supplies the actual event to the report popup', () => {
    const { component, event, select, other } = actions();
    component.onMemberImageCardMediaAction(other, { action: { id: 'other' }, sourceEvent: event });
    component.viewMemberProfile({ userId: ' ' }, event);
    expect(component.profileStore.openProfileView).not.toHaveBeenCalled();
    component.onMemberImageCardMediaAction(other, { action: { id: 'view-profile' }, sourceEvent: event });
    expect(component.profileStore.openProfileView).toHaveBeenCalledWith({ userId: 'bob', label: 'Bob' });
    component.ownerRecord.set({ title: 'Hike', startAtIso: '2026-04-04', timeframe: 'weekend' });
    select(other, 'report');
    const report = component.profileStore.openReportUserPopup;
    expect(report).toHaveBeenCalledWith({ targetUserId: 'bob', targetName: 'Bob', memberEntryId: other.id, eventId: 'trip',
      eventTitle: 'Hike', eventStartAtIso: '2026-04-04', eventTimeframe: 'weekend', ownerType: 'event' });
    component.ownerRecord.set(null);
    component.ownerRef = null;
    component.reportMember(other, event);
    expect(report.mock.lastCall[0].eventTitle).toBe('Event');
    component.subtitle.set('');
    component.reportMember(other, event);
    expect(report.mock.lastCall[0].eventTitle).toBe('Event');
  });

  it('does not apply an old confirmation to a different roster or user', async () => {
    const { component, other, select } = actions();
    const save = vi.fn().mockResolvedValue([]);
    component.activityMembersService.applyMemberAction = save;
    const dialog = select(other, 'remove');
    component.ownerRef = { ownerType: 'event', ownerId: 'trip2' };
    component.ownerId = 'trip2';
    await dialog.onConfirm();
    const newDialog = select(other, 'remove');
    component.userProfileStore.activeUserId.set('charlie');
    await newDialog.onConfirm();
    expect(save).not.toHaveBeenCalled();
  });

  it('ignores a saved action returned after reopening the same asset in a different stage', async () => {
    const { component, other, select, list } = actions('asset');
    component.activityMembersService.applyMemberAction = vi.fn(async () => {
      component.memberSubEventId = 'new-stage';
      component.ownerRef = { ...component.ownerRef };
      return [other];
    });
    await select(other, 'remove').onConfirm();
    expect(component.currentOwnerMembers()).toEqual([]);
    expect(list.replaceVisibleItems).not.toHaveBeenCalled();
  });

  it('does not send an action if the viewer switches profile before the render finishes', async () => {
    const { component, other, select } = actions();
    component.waitForMemberActionRender.mockImplementation(() => component.userProfileStore.activeUserId.set('eve'));
    const save = vi.fn().mockResolvedValue([]);
    component.activityMembersService.applyMemberAction = save;
    await select(other, 'disqualify').onConfirm();
    expect(save).not.toHaveBeenCalled();
  });

  it('updates succession when polling changes the earliest admin or their display name', async () => {
    const { component, roster, other, self, select } = actions();
    self.role = 'Admin';
    other.role = 'Admin';
    const admin = { ...other, id: 'later', userId: 'chris', name: 'Chris' };
    roster.push(admin);
    const poll = vi.fn();
    component.activityMembersService.syncMembersByOwner = poll;
    const update = async (...upserts: typeof other[]) => {
      poll.mockResolvedValueOnce({ upserts, removedIds: [] });
      await component.pollMembersList(component.membersListPollState());
    };
    expect(select(self, 'leave').message).toContain('Bob');
    await update({ ...other, name: 'Robert' }, { ...admin, name: 'Christopher' });
    expect(select(self, 'leave').message).toContain('Robert');
    await update({ ...admin, actionAtIso: '2025-11-30' });
    expect(select(self, 'leave').message).toContain('Chris');
    await update({ ...admin, status: 'pending' }, { ...other, role: 'Member' });
    expect(component.canLeaveEvent(self)).toBe(false);
    await update(other);
    expect(component.canLeaveEvent(self)).toBe(true);
    await update({ ...other, role: 'Member' });
    expect(component.canLeaveEvent(self)).toBe(false);
    await update(admin);
    expect(select(self, 'leave').message).toContain('Chris');
  });

  it('hands off the event and updates counts including the underlying activity card and menu', async () => {
    const { component, self, other, roster, select } = actions();
    self.role = other.role = 'Admin';
    roster.push({ ...self, userId: 'guest', role: 'Member' }, { ...self, userId: 'applicant', status: 'pending' });
    const delta = { events: -1 };
    const counts = { events: 3 };
    component.userProfileStore.activeUserProfile = () => ({ activities: counts });
    const leave = vi.fn().mockResolvedValue({ changed: true, sourceId: 'base', acceptedMembers: 2, pendingMembers: 1,
      capacityTotal: 1, counterDelta: delta });
    component.eventsService.leaveEvent = leave;
    await select(self, 'leave').onConfirm();
    expect(leave).toHaveBeenCalledExactlyOnceWith('alice', 'trip', {
      removeMembershipOnly: true, checkoutState: 'cancelled', checkoutResultState: 'deleted'
    });
    expect(component.ownerRecord()).toMatchObject({ creatorUserId: 'bob', creatorName: 'Bob', adminIds: ['bob'] });
    expect(component.currentOwnerMembers()).toEqual(roster.slice(1));
    expect(component.activityStore.emitActivityMembersSync).toHaveBeenCalledWith({
      id: 'base', acceptedMembers: 2, pendingMembers: 1, capacityTotal: 2, viewerMembershipRemoved: true
    });
    expect(component.activityStore.patchUserCounterDeltas).toHaveBeenCalledWith('alice', delta, counts);
  });

  it.each([
    { changed: false, reason: 'already-applied' }, { changed: true, sourceId: ' ' }, { changed: true, counterDelta: { events: -1 } }
  ])('does not duplicate a leave adjustment for %j', async result => {
    const { component, self, other, select } = actions('event', false);
    component.ownerRecord.set(null);
    component.userProfileStore.activeUserProfile = () => null;
    component.eventsService.leaveEvent = vi.fn().mockResolvedValue(result);
    const dialog = select(self, 'leave');
    expect(dialog.message).toBe('event.leave.confirmation.description');
    expect(dialog.failureMessage).toBe('event.leave.error');
    await dialog.onConfirm();
    expect(component.currentOwnerMembers()).toEqual([other]);
    expect(component.activityStore.patchUserCounterDeltas).toHaveBeenCalledTimes('counterDelta' in result ? 1 : 0);
    expect(component.activityStore.emitActivityMembersSync).toHaveBeenCalledTimes('sourceId' in result ? 0 : 1);
  });

  it.each([null, { changed: false, reason: 'denied' }, { membershipStatus: 'unchanged' }])(
    'preserves membership when leaving fails with %j', async result => {
      const { component, self, select, roster } = actions();
      component.ownerRecord.set({ creatorUserId: 'bob' });
      component.eventsService.leaveEvent = vi.fn().mockResolvedValue(result);
      await expect(select(self, 'leave').onConfirm()).rejects.toThrow('Unable to leave event');
      expect(component.currentOwnerMembers()).toBe(roster);
    });

  it('does not carry suppression over to the next sync after a rejected action', async () => {
    const { component, other, select } = actions();
    component.activityMembersService.applyMemberAction = vi.fn().mockRejectedValue(new Error('expired'));
    await expect(select(other, 'remove').onConfirm()).rejects.toThrow('expired');
    expect(component.suppressedOwnerSyncId).toBeNull();
    component.activityMembersService.applyMemberAction = vi.fn(async () => {
      component.ownerRef = { ...component.ownerRef };
      component.suppressedOwnerSyncId = 'different';
      throw new Error('conflict');
    });
    await expect(select(other, 'remove').onConfirm()).rejects.toThrow('conflict');
    expect(component.suppressedOwnerSyncId).toBe('different');
  });

  function assetActions() {
    const state = actions('asset');
    const { component } = state;
    const assets = {
      makeAssetManager: vi.fn(), revokeAssetManager: vi.fn(), leaveOwnedAsset: vi.fn(),
      takeOverOwnedAsset: vi.fn(), applyMemberStatusChange: vi.fn()
    };
    const query = vi.fn();
    component.assetsService = assets;
    component.activityMembersService.queryMembersByOwner = query;
    return { ...state, assets, query };
  }

  it.each([true, false])('uses the server roster after changing manager status to %s and falls back on a stale read', async promote => {
    const { other, self, roster, assets, query, select, component } = assetActions();
    const action = promote ? 'promoteAdmin' : 'revokeManager';
    const save = promote ? assets.makeAssetManager : assets.revokeAssetManager;
    other.role = promote ? 'Member' : 'Manager';
    const role = promote ? 'Manager' : 'Member';
    save.mockResolvedValueOnce(null).mockResolvedValue({});
    const persisted = [{ ...other, role, name: 'Updated' }, self];
    query.mockResolvedValueOnce(roster).mockResolvedValueOnce(persisted);
    await expect(select(other, action).onConfirm()).rejects.toThrow(promote ? 'Unable to promote' : 'Unable to revoke');
    expect(query).not.toHaveBeenCalled();
    await select(other, action).onConfirm();
    expect(save).toHaveBeenCalledWith('alice', 'trip', 'bob');
    expect(component.currentOwnerMembers()).toEqual([self, expect.objectContaining({ role, managerGrantedByUserId: promote ? 'alice' : null })]);
    await select(other, action).onConfirm();
    expect(component.currentOwnerMembers()).toEqual(persisted);
  });

  it.each([true, false])('refreshes asset ownership and members after takeover %s', async takeOver => {
    const { self, other, select, component, assets, query } = assetActions();
    const action = takeOver ? 'takeOverAsset' : 'leaveAsset';
    const save = takeOver ? assets.takeOverOwnedAsset : assets.leaveOwnedAsset;
    if (takeOver) {
      component.memberAssetOwnerUserId.set('');
      component.canTakeOverAssetResponsibility.set(true);
    }
    const error = takeOver ? 'Unable to take over' : 'Unable to leave';
    save.mockResolvedValueOnce(null).mockResolvedValueOnce({ ownerUserId: 'alice', ownerReleasedAtIso: '2026-03-01' })
      .mockResolvedValue({ ownerUserId: 'alice', status: 'UR' });
    query.mockResolvedValue([other]);
    await expect(select(self, action).onConfirm()).rejects.toThrow(error);
    await expect(select(self, action).onConfirm()).rejects.toThrow(error);
    expect(query).not.toHaveBeenCalled();
    await select(self, action).onConfirm();
    expect(save).toHaveBeenCalledWith('alice', 'trip');
    expect(query).toHaveBeenCalledWith(component.ownerRef, { eventId: 'event', subEventId: 'heat', assetRequestId: '' });
    expect(component.currentOwnerMembers()).toEqual([other]);
    expect(component.memberAssetOwnerUserId()).toBe(takeOver ? 'alice' : '');
    expect(component.canTakeOverAssetResponsibility()).toBe(false);
  });

  it.each([true, false])('synchronizes borrower departure with assignment removed %s', async removed => {
    const { self, other, select, component, assets } = assetActions();
    component.scopedBorrowAsset = true;
    component.memberAssetOwnerUserId.set('bob');
    const result = { status: 'deleted', assetId: 'trip', eventId: 'event', subEventId: 'heat', userId: 'alice',
      acceptedMemberDelta: -1, pendingMemberDelta: 0, resourceAssignmentRemoved: removed };
    assets.applyMemberStatusChange.mockResolvedValueOnce({ status: 'accepted' }).mockResolvedValue(result);
    await expect(select(self, 'leaveScopedAsset').onConfirm()).rejects.toThrow('Unable to leave');
    await select(self, 'leaveScopedAsset').onConfirm();
    expect(assets.applyMemberStatusChange).toHaveBeenCalledWith({ assetId: 'trip', eventId: 'event', subEventId: 'heat',
      actorUserId: 'alice', action: 'leave' });
    expect(component.currentOwnerMembers()).toEqual(removed ? [] : [other]);
    expect(component.activityStore.emitActivityMembersSync).toHaveBeenCalledWith(expect.objectContaining({
      id: 'trip', memberStatusChange: result, acceptedMembers: removed ? 0 : 1
    }));
  });

  describe('popup navigation and list data', () => {
    const member = { id: 'm1', userId: 'alice', name: 'Alice', status: 'accepted', statusText: '', role: 'Admin' };
    const pending = { id: 'm2', userId: 'bob', name: 'Bob', status: 'pending', statusText: '', role: 'Member', requestKind: 'join' };
    const event = () => ({ stopPropagation: vi.fn(), preventDefault: vi.fn(), defaultPrevented: false });

    function setup(render = false) {
      const request = signal<unknown>(null);
      const sync = signal<unknown>(null);
      const chatSync = signal<unknown>(null);
      const group = signal<unknown>(null);
      const state = signal<unknown>(null);
      const activeUserId = signal('alice');
      const available = signal(true);
      const metrics = vi.fn();
      const navigate = vi.fn();
      const clear = vi.fn(() => request.set(null));
      const api = {
        usesLocalDataSource: vi.fn(() => true), queryMembersByOwner: vi.fn().mockResolvedValue([member, pending]),
        queryMembersByOwnerId: vi.fn().mockResolvedValue([member]), waitForMembersRouteDelay: vi.fn(),
        syncMembersByOwner: vi.fn().mockResolvedValue({ upserts: [], removedIds: [] }), pollIntervalMs: () => 1000
      };
      const events = { peekKnownRecordById: vi.fn(), queryKnownRecordById: vi.fn() };
      const invite = { openActivityInvitePopup: vi.fn(), activityInvitePopup: vi.fn(), applyInvites: vi.fn() };
      const dialog = vi.fn();
      const warm = vi.fn();
      const following = vi.fn().mockResolvedValue([member]);
      const chat = vi.fn();
      const register = vi.fn(() => vi.fn());
      TestBed.configureTestingModule({ providers: [
        { provide: ChangeDetectorRef, useValue: { markForCheck: vi.fn() } },
        { provide: MemberMenuStore, useValue: { activitiesNavigationRequest: request,
          clearActivitiesNavigationRequest: clear, chatMembersSync: chatSync } },
        { provide: ActivityStore, useValue: { activityMembersSync: sync, emitActivityChatMetricBucketPatch: metrics } },
        { provide: CommunityGroupChangesStore, useValue: { change: group } },
        { provide: WorkspaceUserProfileStore, useValue: { activeUserId } },
        { provide: GroupWorkspaceContextService, useValue: { accountId: (id: string) => id } },
        { provide: AppRuntimeStore, useValue: { isDataSourceAvailable: available } },
        { provide: ActivityMembersService, useValue: api },
        { provide: EventsService, useValue: events },
        { provide: DialogStore, useValue: { dialog } },
        { provide: I18nService, useValue: { revision: () => 1, currentLanguage: () => 'en',
          translate: (key: string) => key, translateParams: (key: string, params: { count: number }) => key + '=' + params.count } },
        { provide: ActivityInvitePopupStore, useValue: invite },
        { provide: ActivityInviteCandidatesService, useValue: invite },
        { provide: WorkspaceUsersService, useValue: { warmCachedUsers: warm } },
        { provide: EventChatsService, useValue: { queryChatMemberEntriesPage: chat } },
        { provide: ExplanationGuideService, useValue: { registerContext: register, popupOpen: signal(false) } },
        { provide: MingleStore, useValue: { state, openCurrentTable: navigate, closeLiveView: vi.fn(), countdown: () => '2:30' } },
        { provide: FollowingStore, useValue: { members: following } },
        { provide: AssetsService, useValue: {} }, { provide: WorkspaceProfileStore, useValue: {} },
        { provide: UiPollCoordinator, useValue: { run: (_priority: string, task: (context: object) => void, signal: AbortSignal) => task({ signal }) } }
      ] });
      const fixture = render ? TestBed.createComponent(EventMembersPopupComponent) : null;
      const component = (fixture?.componentInstance ?? TestBed.runInInjectionContext(() => new EventMembersPopupComponent())) as any;
      TestBed.tick();
      const send = (target: ReturnType<typeof signal<unknown>>, value: unknown) => {
        target.set(value);
        TestBed.tick();
      };
      const open = (params: object = {}) => send(request, { type: 'members', ownerId: 'trip', ...params });
      const ready = (items: unknown[] = []) => component.onMembersSmartListStateChange({ items, initialLoading: false });
      const page = (pendingOnly = false) => component.loadMembersPage({ filters: { ownerId: component.ownerId, pendingOnly } });
      return { component, fixture, state, group, request, chatSync, sync, send, open, ready, page, activeUserId, available, metrics,
        api, events, invite, chat, following, register, dialog, navigate, clear, warm };
    }

    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    });

    it('opens the editor member list and resolves the title and counts after hydration', async () => {
      const { component, open, request, send, clear, ready, events, register, available, api } = setup();
      expect(component.membersPopupZIndex()).toBe(3800);
      send(request, { type: 'other' });
      expect(clear).not.toHaveBeenCalled();
      open({ ownerId: ' ' });
      expect(component.isOpen).toBe(false);
      events.queryKnownRecordById.mockResolvedValue({ creatorUserId: 'alice', title: ' Hike ', acceptedMembers: 2, capacityTotal: 7 });
      open({ type: 'eventEditorMembers', title: 'Draft', canManage: true });
      expect(register).toHaveBeenCalledWith('event.members');
      expect(component.popupModel().subtitle).toBe('Draft');
      expect(component.membersSmartListQuery).toEqual({});
      await vi.advanceTimersByTimeAsync(0);
      expect(component.popupModel().subtitle).toBe('Hike');
      expect(component.membersSmartListQuery.filters).toEqual({ ownerId: 'trip', pendingOnly: false });
      component.onMembersSmartListStateChange({ items: [], initialLoading: true });
      expect(component.popupModel().headerBadge).toBeNull();
      ready();
      expect(component.popupModel().headerBadge).toBe('members.count=2');
      expect(component.capacityTotal).toBe(7);
      const config = component.membersSmartListConfig;
      expect(config.headerProgress.state()).toBe('active');
      expect(config.showGroupMarker()).toBe(false);
      expect(config.trackBy(1, pending)).toBe('m2');
      await vi.advanceTimersByTimeAsync(1000);
      expect(api.syncMembersByOwner).toHaveBeenCalledOnce();
      available.set(false);
      expect(config.headerProgress.state()).toBe('inactive');
      expect(component.shouldPollMembersList()).toBe(false);
      component.popupModel().onClose(event());
      expect(component.isOpen).toBe(false);
      expect(register.mock.results[0].value).toHaveBeenCalledOnce();
      component.ngOnDestroy();
    });

    it('loads one page per filter, forwards counts once and keeps the pending badge in sync', async () => {
      const { component, open, ready, api, events, metrics, warm, page } = setup();
      const change = vi.fn();
      events.peekKnownRecordById.mockReturnValue({ title: '', acceptedMembers: 7, capacityTotal: 10 });
      open({ subtitle: 'Trip', parentZIndex: 4200, acceptedMembers: 3, pendingMembers: 1, capacityTotal: 8,
        metricIdentity: 'bucket', onMembersChanged: change });
      expect(component.memberInvolvementPopupZIndex()).toBe(4340);
      await vi.advanceTimersByTimeAsync(0);
      expect(component.subtitle()).toBe('Trip');
      expect(events.queryKnownRecordById).not.toHaveBeenCalled();
      ready();
      expect(component.popupModel().headerBadge).toBe('members.count=3');
      const loaded = vi.fn();
      component.membersSmartListLoadPage({ filters: { ownerId: 'trip' }, pageSize: 1, page: 1 }).subscribe(loaded);
      await vi.advanceTimersByTimeAsync(0);
      expect(loaded).toHaveBeenCalledWith({ items: [pending], total: 2 });
      expect(warm).toHaveBeenCalledWith(['alice', 'bob']);
      expect(change).toHaveBeenCalledWith([member, pending], undefined, { acceptedMembers: 1, pendingMembers: 1 }, 'alice');
      ready([member, pending]);
      expect(metrics).toHaveBeenCalledTimes(2);
      expect(metrics).toHaveBeenLastCalledWith({ identity: 'bucket', bucketType: 'members',
        bucket: { accepted: 1, pending: 1, capacityMin: 0, capacityMax: 10 } });
      expect(component.popupModel().headerBadge).toBe('members.count=1 · pending.count=1');
      expect(component.popupModel().toolbarControls.at(-1).items[0].counter).toBe(1);
      const toggle = (id: string) => component.popupModel().onMenuSelect({ itemSelect: { id, sourceEvent: event() } });
      toggle('other');
      expect(component.pendingOnly()).toBe(false);
      toggle('pending-only');
      expect(component.popupModel().toolbarControls.at(-1).items[0].checked).toBe(true);
      api.queryMembersByOwner.mockResolvedValueOnce([pending]);
      expect(await page(true)).toEqual({ items: [pending], total: 1 });
      toggle('pending-only');
      expect(await page()).toEqual({ items: [member, pending], total: 2 });
      expect(api.queryMembersByOwner).toHaveBeenCalledTimes(2);
      expect(change).toHaveBeenCalledOnce();
      component.closeMembersPopup();
      component.togglePendingOnly(event());
      expect(component.pendingOnly()).toBe(false);
    });

    it('renders checked-in, pending and disqualified member cards and exposes the profile only for known users', () => {
      const { component, open } = setup();
      open({ canManage: true });
      const card = component.memberImageCard({ ...member, attendanceStatus: 'checked-in', checkedInAtIso: '2026-03-05' });
      expect(card.mediaActions[0].id).toBe('view-profile');
      expect(card.menu.id).toBe('activity-member:m1');
      expect(card.menu.trigger.palette).toBe('blue');
      expect(component.formatAttendanceDate('N/A')).toBe('N/A');
      component.membersSmartList = { isMenuOpen: () => true };
      expect(component.memberImageCard(pending).menu.trigger.palette).toBe('warning');
      const dq = component.memberImageCard({ ...pending, status: 'disqualified' });
      expect(dq.toneClass).toContain('menu-open');
      expect(dq.menu.trigger.palette).toBe('danger');
      component.membersSmartList = undefined;
      open({ snapshotOnly: true });
      const anonymous = component.memberImageCard({ ...pending, userId: undefined });
      expect(anonymous.menu).toBeUndefined();
      expect(anonymous.mediaActions).toBeUndefined();
      expect(component.canViewMemberProfile({ userId: '  ' })).toBe(false);
      component.membersItemTemplate = {};
      expect(component.membersItemTemplateRef).toEqual({});
      component.closeMembersPopup();
    });

    it('keeps community permissions current and closes when access ends', async () => {
      const { component, open, ready, send, group, page, warm, api } = setup();
      open({ ownerType: 'community', ownerUserId: 'alice', members: [member, pending, { ...pending, userId: null }] });
      const update = (id: string, lifecycleStatus: string, membershipStatus = 'accepted') =>
        send(group, { group: { id, lifecycleStatus, membershipStatus, ownerUserId: 'alice' } });
      ready();
      expect(component.pendingCount()).toBe(2);
      expect(warm).toHaveBeenCalledWith(['alice', 'bob']);
      expect((await page()).total).toBe(3);
      expect((await page(true)).total).toBe(2);
      expect(api.waitForMembersRouteDelay).toHaveBeenCalledOnce();
      update('another', 'deleted');
      expect(component.canManageMembers()).toBe(true);
      update('trip', 'under-review');
      expect(component.canManageMembers()).toBe(false);
      update('trip', 'active');
      expect(component.canManageMembers()).toBe(true);
      update('trip', 'deleted');
      expect(component.isOpen).toBe(false);
      open({ ownerType: 'community', members: [member] });
      update('trip', 'active', '');
      expect(component.isOpen).toBe(false);
    });

    it('switches live tables only for the current event until the game ends', async () => {
      const { component, open, state, send, navigate, page } = setup();
      open({ mingleLive: true, eventId: 'event', viewOnly: true });
      expect(component.popupModel().headerBadgeTone).toBe('neutral');
      const table = { eventId: 'event', tables: [{ tableNumber: 1, memberOwnerId: 'trip' }], tableNumber: 1, status: 'ROUND' };
      send(state, { ...table, eventId: 'else' });
      send(state, table);
      send(state, { ...table, tableNumber: 2, status: 'COMPLETED' });
      expect(navigate).not.toHaveBeenCalled();
      send(state, { ...table, tableNumber: 2, waitingForTable: true });
      expect(navigate).toHaveBeenCalledExactlyOnceWith('event');
      expect(await page()).toEqual({ items: [], total: 0 });
      await vi.advanceTimersByTimeAsync(0);
      component.closeMembersPopup();
    });

    it('does not repopulate the same event with a page from the previous opening', async () => {
      const { component, open, page, api, warm, events } = setup();
      open();
      let resolve!: (record: object) => void;
      events.queryKnownRecordById.mockReturnValue(new Promise(done => { resolve = done; }));
      await vi.advanceTimersByTimeAsync(0);
      const old = page();
      open({ subtitle: 'Reopened' });
      resolve({ title: 'Closed', acceptedMembers: 8, capacityTotal: 10 });
      expect((await old).total).toBe(0);
      expect(component.currentOwnerMembers()).toEqual([]);
      expect(component.subtitle()).toBe('Reopened');
      expect(warm).not.toHaveBeenCalled();
      expect(api.queryMembersByOwner).toHaveBeenCalledOnce();
      component.closeMembersPopup();
    });

    it('keeps chat rosters scoped to the current chat and contact invite handler', async () => {
      const { component, open, chat, page, send, chatSync, sync, ready, api } = setup();
      const onInvite = vi.fn();
      const lookup = { type: 'chat', id: 'trip' };
      open({ lookup, viewOnly: true, onInvite });
      chat.mockResolvedValue({ items: [member], total: 1 });
      expect(await page()).toEqual({ items: [member], total: 1 });
      send(sync, { id: 'trip', updatedMs: 1 });
      expect(api.queryMembersByOwner).not.toHaveBeenCalled();
      open({ lookup, viewOnly: true, onInvite, members: [member] });
      ready();
      expect(component.canManageMembers()).toBe(false);
      expect(component.canShowInviteButton()).toBe(true);
      component.popupModel().onAction({ action: { id: 'invite' }, sourceEvent: event() });
      expect(onInvite).toHaveBeenCalledOnce();
      const change = { chatId: 'trip', userId: 'alice', members: [member, pending] };
      send(chatSync, { ...change, chatId: 'old' });
      send(chatSync, { ...change, userId: 'bob' });
      expect(component.currentOwnerMembers()).toEqual([member]);
      send(chatSync, change);
      expect(component.currentOwnerMembers()).toEqual([member, pending]);
      expect(component.pendingCount()).toBe(1);
      expect(component.ownerScopeLabel()).toBe('chat');
      component.closeMembersPopup();
      send(chatSync, change);
      expect(component.currentOwnerMembers()).toEqual([]);
    });

    it('opens the invite picker with its parent and updates once on a successful change', async () => {
      const { component, open, invite, ready, api, send, sync } = setup();
      open({ ownerType: 'subEvent', eventId: 'base', subEventId: 'trip', canManage: true, subtitle: 'Stage' });
      ready();
      const click = (id: string) => component.popupModel().onAction({ action: { id }, sourceEvent: event() });
      click('other');
      expect(invite.openActivityInvitePopup).not.toHaveBeenCalled();
      click('invite');
      const picker = invite.openActivityInvitePopup.mock.calls[0][0];
      expect(picker).toMatchObject({ title: 'Stage', ownerId: 'trip', ownerType: 'subEvent',
        parentOwner: { ownerId: 'base', ownerType: 'event' }, closeOwnerPopupOnClose: false });
      expect((await picker.onApply([])).invitedUserIds).toEqual([]);
      const result = { members: [member, pending], invitedUserIds: ['bob'], rejections: [] };
      invite.applyInvites.mockRejectedValueOnce(new Error('denied')).mockResolvedValue(result);
      await expect(picker.onApply([pending])).rejects.toThrow('denied');
      expect(component.suppressedOwnerSyncId).toBeNull();
      expect(await picker.onApply([pending])).toEqual(result);
      expect(component.currentOwnerMembers()).toEqual(result.members);
      expect((await picker.onApply([pending])).invitedUserIds).toEqual([]);
      send(sync, { id: 'trip', updatedMs: 1 });
      expect(api.queryMembersByOwner).not.toHaveBeenCalled();
      expect(invite.applyInvites).toHaveBeenCalledTimes(2);
      component.closeMembersPopup();
      component.handleInvite(event());
      expect(invite.openActivityInvitePopup).toHaveBeenCalledOnce();
      expect((await picker.onApply([pending])).invitedUserIds).toEqual([]);
    });

    it('discards an old invite picker if a different event is opened', async () => {
      const { component, invite, open } = setup();
      open({ canManage: true });
      component.handleInvite(event());
      const picker = invite.openActivityInvitePopup.mock.calls[0][0];
      open({ ownerId: 'new', canManage: true });
      invite.applyInvites.mockResolvedValue({ members: [pending], invitedUserIds: ['bob'] });
      expect((await picker.onApply([pending])).invitedUserIds).toEqual([]);
      expect(invite.applyInvites).not.toHaveBeenCalled();
      component.closeMembersPopup();
    });

    it('keeps the following popup independent of event queries and ignores a late result on close', async () => {
      const { component, open, page, following, api, send, sync } = setup();
      open({ followedOrganizers: true });
      expect(component.membersPopupZIndex()).toBe(10120);
      expect(component.popupModel().toolbarControls).toEqual([]);
      expect(await page()).toEqual({ items: [member], total: 1 });
      send(sync, { id: 'trip', updatedMs: 5 });
      expect(component.memberImageCard(member).menu.items[0].context.action).toBe('unfollow');
      await page();
      expect(following).toHaveBeenCalledOnce();
      expect(api.queryMembersByOwner).not.toHaveBeenCalled();
      open({ followedOrganizers: true });
      const late = page();
      component.closeMembersPopup();
      expect(await late).toEqual({ items: [], total: 0 });
    });

    it('dismisses the topmost action on Escape, leaving the underlying popup intact', () => {
      const { component, open, invite, dialog } = setup();
      const key = event();
      component.onEscapePressed(key);
      open();
      component.onEscapePressed({ ...key, defaultPrevented: true });
      invite.activityInvitePopup.mockReturnValueOnce({ ownerId: 'trip' });
      component.onEscapePressed(key);
      dialog.mockReturnValueOnce({});
      component.onEscapePressed(key);
      expect(key.preventDefault).not.toHaveBeenCalled();
      const closeMenu = vi.fn();
      component.membersSmartList = { menuOpen: vi.fn().mockReturnValueOnce(true), closeMenu };
      component.memberInvolvementPopup = {};
      component.onEscapePressed(key);
      expect(component.memberInvolvementPopup).toBeNull();
      expect(closeMenu).not.toHaveBeenCalled();
      component.onEscapePressed(key);
      expect(closeMenu).toHaveBeenCalledOnce();
      expect(component.isOpen).toBe(true);
      component.onEscapePressed(key);
      expect(component.isOpen).toBe(false);
      open();
      component.membersSmartList = undefined;
      component.onEscapePressed(key);
      expect(component.isOpen).toBe(false);
    });

    it('applies the newest remote roster once and uses the reported counts only for unscoped failures', async () => {
      const { component, open, send, sync, api, ready } = setup();
      open({ ownerType: 'asset', eventId: 'event', subEventId: 'heat', parentOwnerId: 'group', parentOwnerType: 'group' });
      ready();
      const change = { id: 'trip', acceptedMembers: 4, capacityTotal: 5, updatedMs: 1 };
      send(sync, change);
      send(sync, { ...change });
      send(sync, { ...change, id: 'other', updatedMs: 2 });
      await vi.advanceTimersByTimeAsync(0);
      expect(api.queryMembersByOwner).toHaveBeenCalledOnce();
      expect(component.currentOwnerMembers()).toEqual([member, pending]);
      api.queryMembersByOwner.mockRejectedValue(new Error('offline'));
      send(sync, { ...change, updatedMs: 3 });
      await vi.advanceTimersByTimeAsync(0);
      expect(component.acceptedCount()).toBe(4);
      open({ ownerType: 'asset', assetRequestId: 'request', pendingMembers: 2 });
      ready();
      send(sync, { ...change, updatedMs: 4 });
      await vi.advanceTimersByTimeAsync(0);
      expect(component.pendingCount()).toBe(2);
      send(sync, { ...change, updatedMs: 5 });
      component.closeMembersPopup();
      await vi.advanceTimersByTimeAsync(0);
      expect(component.acceptedCount()).toBe(0);
    });

    it('does not restore old members from a sync after the same list is reopened', async () => {
      const { component, open, send, sync } = setup();
      open();
      send(sync, { id: 'trip', updatedMs: 1 });
      open();
      await Promise.resolve();
      expect(component.currentOwnerMembers()).toEqual([]);
      component.closeMembersPopup();
    });

    it('handles an unscoped asset and hands over a scoped takeover to its parent after closing', async () => {
      const { component, open, ready, page, api } = setup();
      open({ ownerType: 'asset', eventId: 'trip', acceptedMembers: 2, members: [member] });
      ready();
      expect(component.pendingCount()).toBe(0);
      const old = page();
      const handler = vi.fn(() => expect(component.isOpen).toBe(false));
      open({ ownerType: 'asset', eventId: 'trip', subEventId: 'heat', scopedBorrowAsset: true, canTakeOverAsset: true,
        assetOwnerUserId: 'bob', members: [member], onTakeOverAsset: handler });
      expect(await old).toEqual({ items: [], total: 0 });
      expect((await page()).total).toBe(2);
      expect(api.waitForMembersRouteDelay).toHaveBeenCalledOnce();
      const item = component.memberActionMenuItems({ ...member, role: 'Member' })
        .find((candidate: { label: string }) => candidate.label === 'take.over');
      component.onMemberActionMenuSelect({ item, context: item.context, sourceEvent: event() });
      expect(handler).toHaveBeenCalledOnce();
    });

    it('drops pending invitations from closed lists even when storage rejects the old request', async () => {
      const { component, open, invite } = setup();
      const submit = () => {
        open({ canManage: true });
        component.handleInvite(event());
        const promise = invite.openActivityInvitePopup.mock.lastCall![0].onApply([pending]);
        component.closeMembersPopup();
        return promise;
      };
      invite.applyInvites.mockRejectedValueOnce(new Error('closed')).mockResolvedValue({ members: [pending] });
      await expect(submit()).rejects.toThrow('closed');
      await submit();
      expect(component.currentOwnerMembers()).toEqual([]);
      expect(component.pendingCount()).toBe(0);
    });

    it('leaves time for the dialog to render with and without animation frames', async () => {
      const { component } = setup();
      const frame = vi.fn((run: FrameRequestCallback) => setTimeout(() => run(0), 16));
      vi.stubGlobal('requestAnimationFrame', frame);
      const done = vi.fn();
      const confirmation = component.waitForMemberActionRender().then(done);
      await vi.advanceTimersByTimeAsync(16);
      expect(done).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(16);
      await confirmation;
      expect(done).toHaveBeenCalledOnce();
      vi.stubGlobal('requestAnimationFrame', undefined);
      const fallback = component.waitForMemberActionRender();
      await vi.advanceTimersByTimeAsync(0);
      await fallback;
    });

    it('does not start a pending request for a closed member list', async () => {
      const { component, api, open, events, page } = setup();
      expect(await component.loadMembersPage({})).toEqual({ items: [], total: 0 });
      events.peekKnownRecordById.mockReturnValue({ title: '  ', acceptedMembers: 1 });
      component.openMembersPopup('trip');
      await vi.advanceTimersByTimeAsync(0);
      expect(component.subtitle()).toBe('event');
      component.closeMembersPopup();
      component.applyCommittedMembers([pending], []);
      expect(await page()).toEqual({ items: [], total: 0 });
      open({ snapshotOnly: true, members: [member] });
      expect((await page()).items).toEqual([member]);
      component.closeMembersPopup();
      expect(api.queryMembersByOwner).not.toHaveBeenCalled();
    });

    it('keeps new actions disabled before a user is available', () => {
      const { component, open, activeUserId, dialog } = setup();
      open({ canManage: true });
      activeUserId.set('');
      component.approveMember(pending, { sourceEvent: event() });
      expect(dialog).not.toHaveBeenCalled();
      component.closeMembersPopup();
    });

    it('releases pending hydration on destroy and never polls an unavailable source', async () => {
      const { component, open, available, events, api, register } = setup();
      open();
      available.set(false);
      component.membersListPollScheduler.restart();
      component.ngOnDestroy();
      await vi.advanceTimersByTimeAsync(1000);
      expect(register.mock.results[0].value).toHaveBeenCalledOnce();
      expect(events.peekKnownRecordById).not.toHaveBeenCalled();
      expect(api.syncMembersByOwner).not.toHaveBeenCalled();
      expect(component.isOpen).toBe(false);
    });

    it('does not fall back to event requests when a chat lookup does not match the displayed owner', async () => {
      const { component, page, open, api, chat, invite } = setup();
      open({ lookup: { type: 'chat', id: 'previous' }, viewOnly: true });
      expect(await page()).toEqual({ items: [], total: 0 });
      expect(chat).not.toHaveBeenCalled();
      expect(api.queryMembersByOwner).not.toHaveBeenCalled();
      component.canShowInviteButton.set(true);
      component.handleInvite(event());
      expect(invite.openActivityInvitePopup).not.toHaveBeenCalled();
      component.closeMembersPopup();
    });

    it('binds the row template and closes the mounted member popup on Escape', () => {
      const { component, fixture, open } = setup(true);
      fixture!.detectChanges();
      expect(component.membersItemTemplateRef).toBeUndefined();
      open({ snapshotOnly: true, members: [member] });
      fixture!.detectChanges();
      expect(component.membersItemTemplateRef).toBeDefined();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(component.isOpen).toBe(false);
      fixture!.detectChanges();
      expect(component.membersItemTemplateRef).toBeUndefined();
      fixture!.destroy();
    });
  });

  it('limits case management to membership changes and excludes event administration', () => {
    const { component, menu, self, other } = actions('case', false);
    expect(menu(self).map(item => item.context.action)).toEqual(['remove']);
    expect(component.canDeleteMember({ ...self, status: 'pending' })).toBe(true);
    expect(component.canDeleteMember({ ...self, status: 'deleted' })).toBe(false);
    expect(component.canDeleteMember(other)).toBe(false);
    component.canManageMembers.set(true);
    expect(component.canDeleteMember(other)).toBe(true);
    component.viewOnlyMode = true;
    expect(component.canDeleteMember(self)).toBe(false);
  });

  it('protects another asset manager unless the current viewer granted the role or owns the asset', () => {
    const { component, other } = assetActions();
    const manager = { ...other, role: 'Manager', managerGrantedByUserId: 'alice' };
    component.memberAssetOwnerUserId.set('owner');
    expect(component.canDeleteMember(manager)).toBe(false);
    expect(component.canDeleteMember(other)).toBe(true);
    expect(component.canRevokeAssetManager(manager)).toBe(true);
    expect(component.canRevokeAssetManager({ ...manager, managerGrantedByUserId: 'owner' })).toBe(false);
    component.userProfileStore.activeUserId.set('');
    expect(component.canRevokeAssetManager(manager)).toBe(false);
    expect(component.isActiveUserEventAdmin()).toBe(false);
    component.viewMemberProfile({}, { stopPropagation: vi.fn() });
    expect(component.profileStore.openProfileView).not.toHaveBeenCalled();
  });

  it('avoids publishing resource deltas when nothing changed or a different request was updated', () => {
    const { component, roster } = assetActions();
    component.memberResourceType = 'Transport';
    const store = component.activityStore;
    store.emitActivityResourceMemberDeltaSync = vi.fn();
    const summary = component.memberSummary(roster);
    component.emitResourceMemberDelta(roster, summary);
    expect(store.emitActivityResourceMemberDeltaSync).not.toHaveBeenCalled();
    const change = { assetId: 'trip', eventId: 'event', subEventId: 'heat', userId: 'alice' };
    Object.keys(change).forEach(key => component.emitScopedAssetMemberStatusSync({ ...change, [key]: 'other' }, summary));
    component.memberAssetRequestId = 'single';
    component.emitScopedAssetMemberStatusSync(change, summary);
    expect(store.emitActivityMembersSync).not.toHaveBeenCalled();
  });

  it('supports request-specific decisions when a member row has no server id', async () => {
    const { component, other, select } = assetActions();
    component.memberAssetRequestId = 'request-1';
    const save = vi.fn().mockResolvedValue([]);
    component.activityMembersService.applyMemberAction = save;
    await select({ ...other, id: ' ' }, 'remove').onConfirm();
    expect(save).toHaveBeenCalledWith(component.ownerRef, 'bob', 'remove', null,
      expect.objectContaining({ assetRequestId: 'request-1', targetMemberId: undefined }));
    expect(component.suppressedOwnerSyncId).toBeNull();
  });

  it.each(['leave', 'leaveAsset', 'leaveScopedAsset', 'promoteAdmin'])(
    'does not refresh the next popup after %s completes', async action => {
      const { component, self, other, assets, select, query, list } = assetActions();
      const close = () => { component.ownerRef = null; component.ownerId = ''; };
      if (action === 'leave') {
        component.ownerRef.ownerType = 'event';
        component.ownerRecord.set({ creatorUserId: 'bob' });
        component.eventsService.leaveEvent = async () => { close(); return { changed: true }; };
      } else if (action === 'leaveScopedAsset') {
        component.scopedBorrowAsset = true;
        component.memberAssetOwnerUserId.set('bob');
        assets.applyMemberStatusChange.mockImplementation(() => { close(); return { status: 'deleted' }; });
      } else {
        assets.leaveOwnedAsset.mockImplementation(() => { close(); return { status: 'UR' }; });
        assets.makeAssetManager.mockImplementation(() => { close(); return {}; });
      }
      await select(action === 'promoteAdmin' ? other : self, action).onConfirm();
      expect(query).not.toHaveBeenCalled();
      expect(list.replaceVisibleItems).not.toHaveBeenCalled();
      expect(component.activityStore.emitActivityMembersSync).not.toHaveBeenCalled();
    });

  it.each(['promoteAdmin', 'leaveAsset'])('discards the delayed asset roster after %s on profile change', async action => {
    const { component, self, other, assets, select, query, list } = assetActions();
    assets.makeAssetManager.mockResolvedValue({});
    assets.leaveOwnedAsset.mockResolvedValue({ status: 'UR' });
    query.mockImplementation(() => { component.userProfileStore.activeUserId.set('bob'); return [other]; });
    await select(action === 'promoteAdmin' ? other : self, action).onConfirm();
    expect(query).toHaveBeenCalledOnce();
    expect(list.replaceVisibleItems).not.toHaveBeenCalled();
  });

  it('rechecks availability before taking over a released asset', async () => {
    const { component, self, select, assets } = assetActions();
    component.canTakeOverAssetResponsibility.set(true);
    const dialog = select(self, 'takeOverAsset');
    component.canTakeOverAssetResponsibility.set(false);
    await dialog.onConfirm();
    expect(assets.takeOverOwnedAsset).not.toHaveBeenCalled();
  });

  it('skips polling when no owner is selected or the request has been cancelled', async () => {
    const { component, sync } = pollingPopup();
    const state = component.membersListPollState();
    await component.pollMembersList(state, AbortSignal.abort());
    await component.pollMembersList({ ...state, ownerId: '' });
    component.ownerRef = null;
    await component.pollMembersList(component.membersListPollState());
    expect(sync).not.toHaveBeenCalled();
  });

  it('adds a new membership only once when an update repeats the same id', async () => {
    const { component, roster, sync } = pollingPopup();
    const joined = { id: 'added', userId: 'john', status: 'pending' };
    sync.mockResolvedValue({ upserts: [joined, joined], removedIds: [] });
    await component.pollMembersList(component.membersListPollState());
    expect(component.currentOwnerMembers()).toEqual([...roster, joined]);
  });
});
