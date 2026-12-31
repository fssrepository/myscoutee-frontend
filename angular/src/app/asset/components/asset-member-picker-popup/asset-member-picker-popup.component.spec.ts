import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { DialogStore } from '@fssrepository/myscoutee-components';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { ActivityInviteCandidatesService, ActivityMembersService } from '../../../shared/core';
import type { ActivityMemberDTO } from '../../../shared/core/contracts/common/activity.interface';
import { ActivityInvitePopupStore, type ActivityInvitePopupState } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import { AssetPopupStore } from '../../../shared/ui/context/stores/asset/asset-popup.store';
import { AssetStore } from '../../../shared/ui/context/stores/asset/asset.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AssetMemberPickerPopupComponent } from './asset-member-picker-popup.component';

function person(userId: string, day = 1): ActivityMemberDTO {
  const date = '2026-03-0' + day + 'T12:00:00Z';
  return {
    id: 'member-' + userId, userId, name: userId, initials: 'P', gender: 'man', city: 'Oslo', statusText: '',
    role: 'Member', status: 'pending', pendingSource: null, requestKind: 'invite', invitedByActiveUser: true,
    metAtIso: date, actionAtIso: date, metWhere: 'Park', avatarUrl: ''
  };
}

describe('Member picker', () => {
  const amy = person('Amy');
  const sam = person('Sam', 2);
  const tom = person('Tom', 3);

  function setup(render = false) {
    const activeUserId = signal('me');
    const online = signal(true);
    const members = { peekMembersByOwner: vi.fn(() => [] as ActivityMemberDTO[]), peekSummaryByOwner: vi.fn(),
      queryMembersByOwner: vi.fn().mockResolvedValue([]) };
    const query = vi.fn().mockResolvedValue({ items: [amy], total: 1 });
    const apply = vi.fn();
    const notice = vi.fn();
    const profile = vi.fn();
    const closeOwner = vi.fn();
    const unregister = vi.fn();
    const guide = vi.fn(() => unregister);
    TestBed.configureTestingModule({ providers: [
      { provide: ActivityMembersService, useValue: members },
      { provide: ActivityInviteCandidatesService, useValue: { queryCandidatesByOwner: query, applyInvites: apply } },
      { provide: AppRuntimeStore, useValue: { isDataSourceAvailable: online } },
      { provide: ExplanationGuideService, useValue: { registerContext: guide, popupOpen: signal(false) } },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserId } },
      { provide: WorkspaceProfileStore, useValue: { openProfileView: profile } },
      { provide: AssetStore, useValue: { closeAssetPopup: closeOwner } },
      { provide: DialogStore, useValue: { openNotice: notice } }
    ] });
    const store = TestBed.inject(ActivityInvitePopupStore);
    const fixture = render ? TestBed.createComponent(AssetMemberPickerPopupComponent) : null;
    const component = fixture?.componentInstance ?? TestBed.runInInjectionContext(() => new AssetMemberPickerPopupComponent());
    const view = component as any;
    const open = (options: Partial<ActivityInvitePopupState> = {}) => {
      store.openActivityInvitePopup({ ownerId: 'trip', ...options });
      TestBed.tick();
    };
    const page = (index = 0, pageSize = 16) => firstValueFrom(component['inviteSmartListLoadPage']({
      ...view.inviteSmartListQuery(), page: index, pageSize
    }));
    const action = (entry: ActivityMemberDTO, id = 'toggle') =>
      view.onInviteCandidateMediaAction(entry, { action: { id }, sourceEvent: new Event('click') });
    const select = (itemSelect: object) => view.invitePopupModel().onMenuSelect({ itemSelect });
    const buttons = () => view.invitePopupModel().headerControls[0].items;
    const sort = (index: number) => select(view.invitePopupModel().toolbarControls[0].items[index]);
    return { fixture, component, view, store, members, query, apply, activeUserId, online, notice, profile, closeOwner,
      guide, unregister, open, page, action, select, buttons, sort };
  }

  it('keeps a selected person across sorting when the new first page contains other people', async () => {
    const { view, query, open, page, action, sort, apply } = setup();
    open({ ownerType: 'chat' });
    await page();
    action(amy);
    query.mockResolvedValueOnce({ items: [sam], total: 1 });
    sort(1);
    await page();
    expect(view.selectedInviteChips()).toEqual([amy]);
    action(sam);
    await view.confirmSelection();
    expect(apply).toHaveBeenCalledWith('trip', [amy, sam], 'chat');
  });

  it('drops a delayed membership response before it starts a candidate request for another popup', async () => {
    const { open, page, members, query, view } = setup();
    let finish!: (rows: ActivityMemberDTO[]) => void;
    members.queryMembersByOwner.mockImplementationOnce(() => new Promise(resolve => finish = resolve));
    open();
    const old = page();
    open({ ownerId: 'group', initialCandidates: [sam], initialSelection: [sam] });
    finish([amy]);
    await old;
    expect(query).not.toHaveBeenCalled();
    expect(view.selectedInviteChips()).toEqual([sam]);
  });

  it.each([true, false])('keeps the replacement popup intact when the old confirmation finishes, accepted %s', async ok => {
    const { open, page, view, action, store, notice } = setup();
    let finish!: () => void;
    open({ initialCandidates: [amy], onApply: () => new Promise<void>((resolve, reject) => {
      finish = () => ok ? resolve() : reject(new Error('offline'));
    }) });
    await page();
    action(amy);
    const pending = view.confirmSelection();
    open({ ownerId: 'next', initialCandidates: [sam] });
    finish();
    await pending;
    expect(store.activityInvitePopup()?.ownerId).toBe('next');
    expect(view.confirmErrorMessage()).toBe('');
    expect(notice).not.toHaveBeenCalled();
  });

  it('requests exactly one page per sort through the rendered SmartList', async () => {
    const { fixture, open, query, sort } = setup(true);
    open({ ownerType: 'chat' });
    fixture!.detectChanges();
    await fixture!.whenStable();
    expect(query).toHaveBeenCalledOnce();
    sort(1);
    fixture!.detectChanges();
    await fixture!.whenStable();
    expect(query.mock.calls.map(call => call[1])).toEqual(['recent', 'relevant']);
  });


  it('uses the Dating Single and Pair limits and forwards only the final selection', async () => {
    const { open, page, action, buttons, view, query, members, store } = setup();
    const onApply = vi.fn();
    open({ ownerType: 'chat', headerTitle: 'game.type.met', initialSelection: [amy], selectionLimit: 1, onApply });
    await page();
    expect(view.invitePopupModel()).toMatchObject({ title: 'game.type.met', subtitle: null });
    expect(view.inviteCandidateCard(amy).mediaActions[0]).toMatchObject({
      selected: true, className: 'is-persisted', disabled: false
    });
    expect(buttons().at(-1).disabled).toBe(true);
    action(sam);
    expect(view.selectedInviteChips()).toEqual([sam]);
    await view.confirmSelection();
    expect(onApply).toHaveBeenCalledWith([sam]);
    expect(store.activityInvitePopup()).toBeNull();
    open({ ownerType: 'chat', selectionLimit: 2, allowSelectAll: true, onApply });
    query.mockResolvedValueOnce({ items: [amy, sam, tom], total: 3 });
    await page();
    action(amy);
    action(sam);
    expect(view.inviteCandidateCard(tom).mediaActions[0]).toMatchObject({ disabled: true, selected: false });
    action(tom);
    expect(view.selectedInviteChips()).toEqual([amy, sam]);
    action(amy);
    action(tom);
    expect(buttons().map((button: any) => button.id)).toEqual(['invite-basket', 'invite-confirm']);
    await view.confirmSelection();
    expect(onApply).toHaveBeenLastCalledWith([sam, tom]);
    expect(members.queryMembersByOwner).not.toHaveBeenCalled();
  });

  it('sorts the supplied contacts without mutating them, selects all across pages and removes one from the basket', async () => {
    const { open, page, action, buttons, view, sort, select, query, profile, online, guide, unregister } = setup();
    const contacts = [amy, sam, tom];
    open({ title: ' Trip ', ownerType: 'community', initialCandidates: contacts, allowSelectAll: true, parentZIndex: 14000 });
    expect(guide).toHaveBeenCalledWith('members.select');
    expect(view.invitePopupZIndex()).toBe(14100);
    expect(view.invitePopupModel().subtitle).toBe('Trip');
    const config = view.inviteSmartListConfig;
    expect(config.headerProgress.state()).toBe('active');
    online.set(false);
    expect(config.headerProgress.state()).toBe('inactive');
    expect(config.trackBy(0, sam)).toBe(sam.id);
    expect(config.showGroupMarker()).toBe(false);
    expect(await page(0, 2)).toEqual({ items: [tom, sam], total: 3 });
    expect(await page(1, 2)).toEqual({ items: [amy], total: 3 });
    expect(contacts[0]).toBe(amy);
    sort(1);
    expect(view.inviteSortMenuTrigger()).toMatchObject({ label: 'relevant', palette: 'violet', icon: 'auto_awesome' });
    expect(await page(0, 2)).toEqual({ items: [amy, sam], total: 3 });
    expect(query).not.toHaveBeenCalled();
    expect(view.inviteCandidateCard(sam).subtitle).toBe('Mar 2, 2026');
    select(buttons()[0]);
    expect(buttons()[0].checked).toBe(true);
    expect(buttons()[1].counter).toBe(3);
    const chip = buttons()[1].items[0];
    select(chip);
    expect(buttons()[1].counter).toBe(3);
    select({ ...chip, action: 'remove' });
    expect(buttons()[0].checked).toBe(false);
    expect(view.selectedInviteChips()).toEqual([sam, tom]);
    select(buttons()[0]);
    select(buttons()[0]);
    expect(view.selectedInviteChips()).toEqual([]);
    action(amy, 'view');
    action(amy, 'unknown');
    action({ ...amy, userId: undefined } as any, 'view');
    expect(profile).toHaveBeenCalledExactlyOnceWith({ userId: 'Amy', label: 'Amy' });
    view.invitePopupModel().onClose(new Event('click'));
    TestBed.tick();
    expect(unregister).toHaveBeenCalledOnce();
  });

  it('uses pending invitees once and keeps them distinct from existing and self rows across pages', async () => {
    const { members, query, open, page, buttons, view, sort } = setup();
    members.peekMembersByOwner.mockReturnValue([amy, person('me'), { ...sam, status: 'accepted' }, { ...tom, requestKind: 'join' }]);
    open({ ownerType: 'subEvent', parentOwner: { ownerId: ' parent ', ownerType: 'event' }, title: 'Walk' });
    await page();
    await page(1);
    expect(view.selectedInviteChips()).toEqual([amy]);
    expect(buttons().at(-1).disabled).toBe(true);
    expect(query).toHaveBeenLastCalledWith('trip', 'recent', 'Walk', 'subEvent', ['Amy', 'me', 'Sam', 'Tom'], ['Amy'],
      { ownerId: 'parent', ownerType: 'event' }, 1, 16, undefined);
    sort(1);
    await page();
    expect(members.peekMembersByOwner).toHaveBeenCalledOnce();
    expect(members.queryMembersByOwner).not.toHaveBeenCalled();
  });

  it('preserves explicit selection when loading membership and skips a known empty membership', async () => {
    const { members, query, open, page, view } = setup();
    open({ ownerType: 'group', initialSelection: [sam, sam, person(' ')] });
    members.queryMembersByOwner.mockResolvedValueOnce([amy]);
    await page();
    expect(view.selectedInviteChips()).toEqual([sam]);
    expect(query).toHaveBeenCalledWith('trip', 'recent', 'invite.members', 'group', ['Amy', 'Sam'], ['Amy'], null, 0, 16, undefined);
    members.peekSummaryByOwner.mockReturnValue({ total: 0 });
    open({ ownerType: 'asset' });
    await page();
    expect(members.queryMembersByOwner).toHaveBeenCalledOnce();
    open({ purpose: 'payment', ownerType: 'asset' });
    await page();
    expect(query).toHaveBeenLastCalledWith('trip', 'recent', 'invite.members', 'asset', [], [], null, 0, 16, 'payment');
  });

  it('ignores a cancelled page or a reply for a previous profile', async () => {
    const { open, view, page, activeUserId, query } = setup();
    const empty = { items: [], total: 0 };
    expect(await page()).toEqual(empty);
    open({ ownerType: 'chat' });
    expect(await firstValueFrom(view.inviteSmartListLoadPage({}))).toEqual(empty);
    expect(await firstValueFrom(view.inviteSmartListLoadPage(view.inviteSmartListQuery(), { signal: AbortSignal.abort() }))).toEqual(empty);
    const pending = page(0, 0);
    activeUserId.set('other');
    expect(await pending).toEqual(empty);
    expect(query).toHaveBeenCalledOnce();
  });


  it('disables repeated changes during save, shows an error on failure and permits a retry', async () => {
    const { open, page, action, buttons, view, select, sort, store } = setup();
    const onApply = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
    open({ initialCandidates: [amy], allowSelectAll: true, onApply, title: 'invite.members' });
    await page();
    await view.confirmSelection();
    expect(onApply).not.toHaveBeenCalled();
    select({});
    action(person(' '));
    action(amy);
    select(buttons().at(-1));
    expect(buttons().at(-1).progress.state).toBe('loading');
    expect(view.inviteSortMenuTrigger().disabled()).toBe(true);
    expect(view.inviteCandidateCard(amy).mediaActions[0].disabled).toBe(true);
    view.closeInvitePopup();
    action(amy);
    select(buttons()[0]);
    sort(1);
    expect(view.inviteSort()).toBe('recent');
    expect(view.selectedInviteChips()).toEqual([amy]);
    await vi.waitFor(() => expect(buttons().at(-1).progress.state).toBe('error'));
    expect(view.confirmErrorMessage()).toBe('event.members.invite.not.sent.message');
    await view.confirmSelection();
    expect(store.activityInvitePopup()).toBeNull();
    expect(onApply).toHaveBeenCalledTimes(2);
  });

  it.each([['capacity-full', 'warning', 'capacity.full'], ['blocked', 'danger', 'not.sent']])(
    'reports a %s rejection after the selection completes', async (reason, tone, suffix) => {
      const { view, open, action, apply, notice, store } = setup();
      open({ initialCandidates: [amy] });
      apply.mockResolvedValue({ rejections: [{ reason }] });
      action(amy);
      await view.confirmSelection();
      expect(store.activityInvitePopup()).toBeNull();
      expect(notice).toHaveBeenCalledWith('event.members.invite.' + suffix + '.message', {
        title: 'event.members.invite.' + suffix + '.title', confirmTone: tone
      });
    });

  it('closes the configured parent on Escape and otherwise leaves the stack alone', async () => {
    const { open, view, store, closeOwner, buttons, page } = setup(true);
    const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    window.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(false);
    open({ closeOwnerPopupOnClose: true, initialCandidates: [], allowSelectAll: true });
    const asset = TestBed.inject(AssetPopupStore);
    asset.primaryVisibleRef.set(true);
    expect(view.invitePopupZIndex()).toBe(12480);
    expect(buttons()[0]).toMatchObject({ checked: false, disabled: true });
    expect(await page()).toEqual({ items: [], total: 0 });
    const handled = new KeyboardEvent('keydown', { cancelable: true });
    handled.preventDefault();
    view.onEscapePressed(handled);
    expect(closeOwner).not.toHaveBeenCalled();
    window.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(closeOwner).toHaveBeenCalledOnce();
    expect(store.activityInvitePopup()).toBeNull();
    expect(asset.primaryVisibleRef()).toBe(false);
    expect(view.inviteMetLabel({ ...amy, metAtIso: '' })).toBe('Park');
  });

  it('reuses the two loaded invite components and ignores a blank owner', async () => {
    const { store, open } = setup();
    open({ ownerId: '  ' });
    expect(store.activityInvitePopup()).toBeNull();
    const load = vi.spyOn(store['popupAdapters'], 'load');
    await store.ensureAssetMemberPickerPopupLoaded();
    await store.ensureAssetMemberPickerPopupLoaded();
    expect(store.assetMemberPickerPopupComponent()).toBe(AssetMemberPickerPopupComponent);
    await store.openExternalInvitePopup('event', 'first', 'Walk', 'me');
    await store.openExternalInvitePopup('community', 'last', 'Trip', 'me');
    expect(store.externalInviteComponent()).toBeTruthy();
    expect(store.externalInvite()?.entityId).toBe('last');
    expect(load).toHaveBeenCalledTimes(2);
  });
});
