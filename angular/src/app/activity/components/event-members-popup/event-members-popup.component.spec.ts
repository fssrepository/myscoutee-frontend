import { signal } from '@angular/core';
import { EventMembersPopupComponent } from './event-members-popup.component';

describe('Event member popup mode isolation', () => {
  function popup() {
    const component = Object.create(EventMembersPopupComponent.prototype);
    Object.assign(component, { mingleLive: signal(true), title: signal('Members'), subtitle: signal('Event'),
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

  it('updates contact members in the current list without reloading or resetting the filter', () => {
    const component = popup();
    const first = { id: 'first', status: 'accepted' };
    const second = { id: 'second', status: 'accepted' };
    const replaceVisibleItems = vi.fn();
    const reload = vi.fn();
    Object.assign(component, { membersListReady: true, ownerId: 'contact-chat', lookupRef: { type: 'chat' },
      pendingOnly: signal(false), selectedMembersVisible: [first],
      membersSmartList: { itemsSnapshot: () => [first], replaceVisibleItems, reload } });
    component.syncVisibleMembers([first], [first, second]);
    expect(replaceVisibleItems).toHaveBeenLastCalledWith([first, second], { total: 2 });
    component.pendingOnly.set(true);
    component.syncVisibleMembers([first], [first, second]);
    expect(replaceVisibleItems).toHaveBeenLastCalledWith([], { total: 0 });
    expect(component.pendingOnly()).toBe(true);
    expect(reload).not.toHaveBeenCalled();
  });

  it('keeps an open community roster live through the shared member delta poll', async () => {
    const component = popup();
    const existing = { id: 'owner', status: 'accepted' };
    const joined = { id: 'applicant', status: 'pending' };
    const owner = { ownerType: 'community', ownerId: 'community-1' };
    const syncMembersByOwner = vi.fn().mockResolvedValue({ upserts: [joined], removedIds: [], total: 2 });
    const applyCommittedMembers = vi.fn();
    Object.assign(component, { isOpen: true, mingleLive: signal(false), membersListReady: true,
      runtimeStore: { isDataSourceAvailable: () => true }, ownerRef: owner, ownerId: owner.ownerId,
      activityMembersService: { syncMembersByOwner }, currentOwnerMembers: () => [existing], applyCommittedMembers });
    expect(component.shouldPollMembersList()).toBe(true);
    await component.pollMembersList({ owner, ownerId: owner.ownerId, knownItems: [] });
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
});
