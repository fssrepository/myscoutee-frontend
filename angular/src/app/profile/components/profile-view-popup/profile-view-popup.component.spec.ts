import { TestBed } from '@angular/core/testing';
import { ContactsService } from '../../../shared/core';
import { UserDto } from '../../../shared/core/contracts/accounts/workspace-user.interface';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { ProfileViewPopupComponent } from './profile-view-popup.component';

describe('Visible contact profile', () => {
  const loadContactProfile = vi.fn();
  const contact = (values: Partial<UserDto> = {}) => Object.assign(new UserDto(), {
    id: 'guest', name: 'Jo', city: 'Paris', age: 30
  }, values);
  const detail = (labelKey: string, value: string) => ({ labelKey, value, privacy: 'Public' as const, options: [] });
  let profiles: WorkspaceProfileStore;

  beforeEach(() => {
    loadContactProfile.mockReset();
    TestBed.configureTestingModule({ providers: [{ provide: ContactsService, useValue: { loadContactProfile } }] });
    TestBed.inject(WorkspaceUserProfileStore).setActiveUserId('viewer');
    profiles = TestBed.inject(WorkspaceProfileStore);
  });

  async function render(embedded = false) {
    profiles.openProfileView({ userId: 'guest' });
    const fixture = TestBed.createComponent(ProfileViewPopupComponent);
    fixture.componentRef.setInput('embedded', embedded);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, view: fixture.componentInstance as any, root: fixture.nativeElement as HTMLElement };
  }

  it('leaves absent facts empty for a named account without profile answers', async () => {
    loadContactProfile.mockResolvedValue({ user: contact(), experiences: [] });
    const { view } = await render();
    expect(view.detailGroups().map((g: any) => g.title)).toEqual([]);
    expect(view.profileViewPopupModel().title).toBe('Jo, 30');
    expect(loadContactProfile).toHaveBeenCalledExactlyOnceWith('guest');
  });

  it('keeps only saved visible details and never fills in a missing answer', async () => {
    const user = contact({ profileDetails: [{ title: 'Saved', rows: [
      detail('profile.profession', 'Engineer'), detail('profile.profession', 'Other'),
      Object.assign(detail('', ''), { labelKey: undefined }), detail('profile.details.interest', 'Hiking, Painting'),
      detail('profile.details.children', ''), detail('profile.details.values', 'Private value')
    ] }] });
    loadContactProfile.mockResolvedValue({ user, experiences: [], hiddenFields: ['profile.details.values'] });
    const { view, root } = await render();
    expect(view.detailGroups().flatMap((g: any) => g.rows.map((r: any) => r.value))).toEqual(['Hiking, Painting']);
    expect(root.textContent).toContain('Engineer');
    expect(root.textContent).not.toContain('Private value');
  });

  it('starts on the first photo on switching to another profile', async () => {
    loadContactProfile.mockResolvedValueOnce({ user: contact({ images: ['one', 'two'] }), experiences: [] })
      .mockResolvedValueOnce({ user: contact({ id: 'second', images: ['three', 'four'] }), experiences: [] });
    const { view, fixture } = await render();
    view.selectPhoto(1, new Event('click'));
    expect(view.activePhoto()).toBe('two');
    profiles.openProfileView({ userId: 'second' });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(view.activePhoto()).toBe('three');
  });

  it('renders incomplete imported contacts with missing captions and a custom family answer', async () => {
    const user = contact({ profileDetails: [{ title: 'Details', rows: [
      detail('profile.details.children', 'Not disclosed')
    ] }] });
    Object.assign(user, { name: null, city: null, height: null, birthday: null, languages: [null, 'French'] });
    loadContactProfile.mockResolvedValue({ user, experiences: [] });
    const { view } = await render();
    expect(view.detailGroups()[0].rows[0].displayValue).toBe('Not disclosed');
    expect(view.profileViewPopupModel().title).not.toContain('null');
    expect(view.profileViewPopupModel().subtitle).not.toContain('null');
    expect(view.basicsRows().find((row: any) => row.labelKey === 'profile.languages').badges).toHaveLength(1);
    expect(view.listLabel(undefined)).toBeTruthy();
  });

  it('displays the dated experiences, unique schools and workplaces in the returned order', async () => {
    const user = contact({ gender: 'woman', birthday: '1997-08-03', height: '175', languages: ['English', 'French'],
      physique: 'Slim', initials: 'JK', profileDetails: [{ title: 'Saved', rows: [
        detail('profile.details.children', 'yes'), detail('profile.details.values', 'Custom, English'),
        detail('profile.details.religion', 'Custom')
      ] }] });
    const experiences = [
      { type: 'School', title: 'Design', dateTo: '2010' },
      { type: 'Workspace', org: 'Firm', dateFrom: '2012', dateTo: '2013' },
      { type: 'Online Session', title: 'Online' },
      { type: 'Additional Project', dateFrom: '2015' },
      { type: 'Workspace', org: 'Firm' }
    ].map((row, id) => ({ ...row, id: String(id) }));
    loadContactProfile.mockResolvedValue({ user, experiences });
    const { view } = await render();
    expect(view.experienceRows().map((entry: any) => entry.icon))
      .toEqual(['school', 'apartment', 'videocam', 'rocket_launch', 'apartment']);
    expect(view.experienceRows()[1].dates).toBe('2012 - 2013');
    const values = Object.fromEntries(view.basicsRows().map((row: any) => [row.labelKey, row.value]));
    expect(values).toMatchObject({ 'profile.experience.school': 'Design', 'profile.experience.workplace': 'Firm',
      'profile.height': '175 cm' });
    expect(values['profile.birthday']).toContain('1997');
    expect(view.avatar().classes).toEqual(['user-color-woman']);
    expect(view.detailGroups()[1].rows[1].badges[0]).toBe('Custom');
  });

  it('shows an unavailable response without old photos, details or report actions', async () => {
    loadContactProfile.mockRejectedValue(new Error('Unavailable'));
    const { view, root, fixture } = await render();
    expect(root.querySelector('.profile-view-empty-state')).toBeTruthy();
    expect(view.profileViewPopupModel().headerControls).toEqual([]);
    expect(view.basicsRows()).toEqual([]);
    expect(view.aboutRows()).toEqual([]);
    expect(view.experiences()).toEqual([]);
    expect(view.activePhoto()).toBe('');
    expect(view.profilePhotos(null)).toEqual([]);
    expect(view.initials(null)).toBeTruthy();
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    fixture.detectChanges();
    expect(profiles.profileViewOpen()).toBe(false);
    expect(view.targetUserId()).toBeUndefined();
    const closed = new Event('keydown', { cancelable: true });
    view.onEscape(closed);
    expect(closed.defaultPrevented).toBe(false);
  });

  it('leaves Escape and report actions with the embedding popup', async () => {
    const user = contact({ images: [' portrait ', 'portrait', '', null] as any });
    loadContactProfile.mockResolvedValue({ user, experiences: [] });
    const { view } = await render(true);
    expect(view.photos()).toEqual(['portrait']);
    view.selectPhoto(3, new Event('click'));
    expect(view.activePhoto()).toBe('portrait');
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(view.profileViewPopupModel().headerControls).toEqual([]);
    view.profileViewPopupModel().onMenuSelect({ itemSelect: { id: 'report-user' } });
    expect(profiles.settingsPopup()).toBeNull();
  });

  it('keeps the selected contact open beneath a report and uses the supplied name as fallback', async () => {
    const user = contact({ name: '', birthday: 'unknown', height: '180 cm', city: '' });
    loadContactProfile.mockResolvedValue({ user, experiences: [] });
    const { fixture, view } = await render();
    expect(view.profileViewPopupModel().title).not.toContain('undefined');
    expect(view.avatar().initials).toBeTruthy();
    profiles.openProfileView({ userId: 'guest', label: 'Friend' });
    fixture.detectChanges();
    const model = view.profileViewPopupModel();
    expect(model.title).toBe('Friend, 30');
    model.onMenuSelect({ itemSelect: { id: 'other' } });
    expect(profiles.settingsPopup()).toBeNull();
    model.onMenuSelect({ itemSelect: { id: 'report-user' } });
    expect(profiles.reportUserContext()?.targetName).toBe('Friend');
    view.onEscape(new Event('keydown'));
    expect(profiles.profileViewOpen()).toBe(true);
    profiles.closeSettingsPopup();
    model.onClose(new Event('click'));
    expect(profiles.profileViewOpen()).toBe(false);
    expect(loadContactProfile).toHaveBeenCalledOnce();
  });

  it.each([true, false])('focuses details with reduced motion set to %s', reduced => {
    const view = TestBed.createComponent(ProfileViewPopupComponent).componentInstance as any;
    const body = {
      ownerDocument: { defaultView: { matchMedia: () => ({ matches: reduced }) } },
      scrollTo: vi.fn(), scrollTop: 18, getBoundingClientRect: () => ({ top: 40 })
    };
    const details = { getBoundingClientRect: () => ({ top: 100 }), focus: vi.fn() };
    view.scrollToDetails(body, details);
    expect(body.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 78, behavior: reduced ? 'instant' : 'smooth' });
    expect(details.focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });
});
