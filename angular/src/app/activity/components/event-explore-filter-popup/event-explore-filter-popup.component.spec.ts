import { GameService } from '../../../shared/core/base/services/accounts/game.service';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { vi } from 'vitest';
import { FollowingStore } from '../../../shared/ui/context/stores/activity/following.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { ActivityInvitePopupStore, type ActivityInvitePopupState } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import type { ActivityMemberDTO } from '../../../shared/core/contracts/common/activity.interface';
import { TestBed } from '@angular/core/testing';
import { EventExploreFilterPopupComponent } from './event-explore-filter-popup.component';
import type { AppMenuItemSelectEvent } from '@fssrepository/myscoutee-components';
import type { EventExploreFilterDraft } from '../../../shared/core/contracts/common/activity.interface';

function createFilter(filters?: EventExploreFilterDraft) {
  const following = { memberCount: () => 4, state: () => ({ organizerIds: ['a', 'm', 'e', 'b'] }), members: vi.fn() };
  const profiles = { openProfileView: vi.fn(), profileViewOpen: () => false };
  const picker = { activityInvitePopup: vi.fn(), ensureAssetMemberPickerPopupLoaded: vi.fn(), openActivityInvitePopup: vi.fn() };
  const getGameCardUserById = vi.fn((id: string) => id === 'a' ? { images: ['/alex'] } : null);
  TestBed.configureTestingModule({providers: [
    { provide: GameService, useValue: { getGameCardUserById } },
    { provide: WorkspaceUserProfileStore, useValue: { activeUserProfile: () => ({ images: ['/viewer'] }) } },
    { provide: FollowingStore, useValue: following }, { provide: WorkspaceProfileStore, useValue: profiles },
    { provide: ActivityInvitePopupStore, useValue: picker }, { provide: I18nService, useValue: {currentLanguage: () => 'en', revision: () => 1, translate: (key: string) => key, translateParams: (_key: string, values: {count: number}) => String(values.count)} }
  ]});
  const fixture = TestBed.createComponent(EventExploreFilterPopupComponent);
  const component = fixture.componentInstance;
  fixture.componentRef.setInput('ownerId', 'viewer');
  if (filters) {
    fixture.componentRef.setInput('filters', filters);
    component.ngOnInit();
  }
  return {
    fixture, component, following, profiles, picker, getGameCardUserById,
    choose: () => component['chooseOrganizers'](),
    closed: component.closed,
    changeMode: (id: string) => component['selectMode']({ id } as AppMenuItemSelectEvent),
    changeFriends: () => component['toggle']({ id: 'friendsOnly' } as AppMenuItemSelectEvent),
    popupModel: component['model'],
    apply: () => component['model']().onMenuSelect!({} as never),
    cancel: () => component['model']().onClose!(new Event('close')),
    saving: (value: boolean) => fixture.componentRef.setInput('saving', value)
  };
}

describe('Explore filter draft', () => {
  it('resolves just the preview IDs on demand, retaining the current profile fallback', () => {
    const { component, following, getGameCardUserById } = createFilter();
    following.state = () => ({ organizerIds: ['a', 'viewer', 'missing', 'b'] });
    expect(getGameCardUserById).not.toHaveBeenCalled();
    expect(component['preview']()).toEqual([{ id: 'a', url: '/alex' }, { id: 'viewer', url: '/viewer' }]);
    expect(getGameCardUserById.mock.calls).toEqual([['a'], ['viewer'], ['missing']]);
  });

  it('keeps the common mode, topic and toggle menus in sync with the unsaved draft', () => {
    const { component, changeMode, saving } = createFilter({ friendsOnly: false, openSpotsOnly: true, mode: '', topic: '' });
    expect(component['toggles']().map(item => item.checked)).toEqual([false, true]);
    component['toggle']({ id: 'openSpotsOnly' } as AppMenuItemSelectEvent);
    component['toggle']({ id: 'unknown' } as AppMenuItemSelectEvent);
    expect(component['toggles']().map(item => item.checked)).toEqual([false, false]);
    expect(component['modeItems']().map(item => item.id)).toContain('Tournament');
    for (const mode of ['Casual', 'Tournament', 'Mingle', '']) {
      changeMode(mode);
      expect(component['draft']().mode).toBe(mode);
    }
    changeMode('unknown');
    expect(component['draft']().mode).toBe('');
    const first = component['topics']().groups![0].items![0];
    const topic = first.context as string;
    expect(first.label).toBe('#' + topic.replace(/^#+\s*/, ''));
    const select = (context: unknown, action = 'select') =>
      component['selectTopic']({ context, action } as AppMenuItemSelectEvent);
    select(topic);
    expect(component['draft']().topic).toBe(topic);
    expect(component['topics']().groups![0].items![0].checked).toBe(true);
    select(topic);
    expect(component['draft']().topic).toBe('');
    select(topic);
    select(topic, 'remove');
    select(null);
    saving(true);
    select(topic);
    component['toggle']({ id: 'friendsOnly' } as AppMenuItemSelectEvent);
    expect(component['draft']()).toMatchObject({ topic: '', friendsOnly: false });
    expect(component['modeTrigger']().disabled).toBe(true);
    expect(component['chooseItems']()[0].disabled).toBe(true);
  });

  it('lets the top popup handle Escape first and cancels just the filter otherwise', () => {
    const { fixture, component, profiles, picker, closed } = createFilter({
      friendsOnly: false, openSpotsOnly: false, mode: '', topic: ''
    });
    fixture.detectChanges();
    const dismiss = vi.fn();
    closed.subscribe(dismiss);
    const key = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    profiles.profileViewOpen = () => true;
    window.dispatchEvent(key);
    profiles.profileViewOpen = () => false;
    picker.activityInvitePopup.mockReturnValueOnce({});
    window.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(false);
    window.dispatchEvent(key);
    window.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(true);
    expect(dismiss).toHaveBeenCalledExactlyOnceWith(null);
  });

  it.each(['destroy', 'saving', 'unfollow'])('discards the organizer picker after %s while loading', async action => {
    const { component, fixture, picker, following, choose, saving } = createFilter({
      friendsOnly: false, openSpotsOnly: false, mode: '', topic: '', followedOnly: true
    });
    following.members.mockResolvedValue([]);
    expect(component['organizerItems']()).toEqual([]);
    expect(component['chooseItems']()[0].progress).toBeNull();
    picker.ensureAssetMemberPickerPopupLoaded.mockImplementation(() => {
      if (action === 'destroy') fixture.destroy();
      if (action === 'saving') saving(true);
      if (action === 'unfollow') component['toggleFollowed']();
    });
    const selecting = choose();
    expect(component['chooseItems']()[0].progress).toMatchObject({ state: 'loading' });
    await choose();
    await selecting;
    expect(picker.openActivityInvitePopup).not.toHaveBeenCalled();
    expect(following.members).toHaveBeenCalledOnce();
  });

  it('ignores a selection when the filter has already closed', async () => {
    const { component, fixture, picker, following, choose } = createFilter({
      friendsOnly: false, openSpotsOnly: false, mode: '', topic: '', followedOnly: true
    });
    following.members.mockResolvedValue([{ userId: 'm' }]);
    await choose();
    const request = picker.openActivityInvitePopup.mock.calls[0][0] as ActivityInvitePopupState;
    fixture.destroy();
    await request.onApply!([]);
    expect(component['draft']().followedOrganizers).toBeUndefined();
  });

  it('uses a content-sized compact popup with a dim backdrop on desktop and mobile', () => {
    expect(createFilter().popupModel()).toMatchObject({
      size: 'small', height: 'auto', mobilePresentation: 'compact', backdropTone: 'dim'
    });
  });
  it('keeps edits private until the header tick is clicked, and cancels without applying', () => {
    const filters: EventExploreFilterDraft = { friendsOnly: false, openSpotsOnly: false, mode: '', topic: '' };
    const popup = createFilter(filters);
    const results: (EventExploreFilterDraft | null)[] = [];
    popup.closed.subscribe(value => results.push(value));
    popup.changeMode('Mingle');
    popup.changeFriends();
    expect(results).toEqual([]);
    expect(filters.mode).toBe('');
    expect(filters.friendsOnly).toBe(false);
    popup.cancel();
    expect(results).toEqual([null]);
    popup.apply();
    expect(results[1]).toEqual({ ...filters, mode: 'Mingle', friendsOnly: true });
  });

  it('opens saved names without loading candidates and applies only confirmed organizer changes', async () => {
    const maya = { userId: 'm', name: 'Maya', initials: 'M', avatarUrl: '/maya' } as ActivityMemberDTO;
    const alex = { userId: 'a', name: 'Alex' } as ActivityMemberDTO;
    const original = { friendsOnly: false, openSpotsOnly: false, mode: '' as const, topic: '', followedOnly: true, followedOrganizers: [maya] };
    const popup = createFilter(original);
    const { component, following, picker } = popup;
    expect(component['organizerItems']()).toMatchObject([{ id: 'm', label: 'Maya', trailingIcon: 'chevron_right' }]);
    expect(following.members).not.toHaveBeenCalled();
    following.members.mockResolvedValue([maya, alex]);
    const changes = vi.fn();
    popup.closed.subscribe(changes);
    const first = popup.choose();
    await popup.choose();
    await first;
    expect(following.members).toHaveBeenCalledTimes(1);
    const request: ActivityInvitePopupState = picker.openActivityInvitePopup.mock.calls[0][0];
    expect(request).toMatchObject({ initialCandidates: [maya, alex], initialSelection: [maya], allowSelectAll: true });
    await request.onApply!([alex]);
    expect(original.followedOrganizers).toEqual([maya]);
    expect(changes).not.toHaveBeenCalled();
    popup.apply();
    expect(changes).toHaveBeenCalledWith({ ...original, followedOrganizers: [alex] });
    await request.onApply!([maya, alex]);
    expect(component['organizerItems']()).toEqual([]);
    expect(component['allLabel']()).toBe('4');
    expect(component['preview']()).toEqual([{ id: 'a', url: '/alex' }]);
  });

  it('opens the organizer profile without changing the selection or saving', () => {
    const maya = { userId: 'm', name: 'Maya' } as ActivityMemberDTO;
    const popup = createFilter({ friendsOnly: false, openSpotsOnly: false, mode: '', topic: '', followedOnly: true, followedOrganizers: [maya] });
    const closed = vi.fn();
    popup.closed.subscribe(closed);
    popup.component['openOrganizer']({ id: 'm' } as AppMenuItemSelectEvent);
    expect(popup.profiles.openProfileView).toHaveBeenCalledWith({ userId: 'm' });
    expect(popup.component['draft']().followedOrganizers).toEqual([maya]);
    expect(closed).not.toHaveBeenCalled();
    popup.component['toggleFollowed']();
    expect(popup.component['draft']().followedOnly).toBe(false);
    expect(popup.following.members).not.toHaveBeenCalled();
  });

  it('keeps filters usable on failure and discards a late organizer response after closing', async () => {
    const popup = createFilter({ friendsOnly: false, openSpotsOnly: false, mode: '', topic: '', followedOnly: true });
    popup.following.members.mockRejectedValueOnce(new Error('offline'));
    await popup.choose();
    expect(popup.component['loadFailed']()).toBe(true);
    popup.following.members.mockResolvedValue([]);
    const late = popup.choose();
    popup.changeFriends();
    popup.fixture.destroy();
    await late;
    expect(popup.picker.openActivityInvitePopup).not.toHaveBeenCalled();
  });

  it('prevents double submission and cancellation during a save', () => {
    const popup = createFilter({ friendsOnly: false, openSpotsOnly: false, mode: 'Tournament', topic: '' });
    let emissions = 0;
    popup.closed.subscribe(() => emissions++);
    popup.saving(true);
    popup.changeMode('Mingle');
    popup.apply();
    popup.cancel();
    expect(emissions).toBe(0);
    popup.saving(false);
    popup.closed.subscribe(value => expect(value?.mode).toBe('Tournament'));
    popup.apply();
  });
});
