import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { formFlowCompletionPercent } from '@fssrepository/myscoutee-components';
import { APP_STATIC_DATA } from '../../../shared/core/common/app-static-data';
import { UserDto } from '../../../shared/core/contracts/accounts/workspace-user.interface';
import { WorkspaceUsersService } from '../../../shared/core/base/services/accounts/workspace-users.service';
import { ProfileFormFlowConverter, ProfileFormFlowDataConverter } from '../../../shared/ui/converters/profile/profile-form-flow.converter';
import { ProfileOnboardingPopupComponent } from './profile-onboarding-popup.component';

function member(id = 'member') {
  return Object.assign(new UserDto(), {
    id, name: ' Chris ', city: ' Paris ', birthday: '1997-08-12', height: '175 cm',
    physique: 'Slim', languages: [' English ', 'English'], images: ['a', 'b', 'c']
  });
}

function setup(real = false) {
  const save = vi.fn<WorkspaceUsersService['saveUserProfileExt']>();
  TestBed.configureTestingModule({ providers: [
    { provide: WorkspaceUsersService, useValue: { saveUserProfileExt: save } }
  ] });
  if (!real) TestBed.overrideComponent(ProfileOnboardingPopupComponent, { set: { imports: [], template: '' } });
  const fixture = TestBed.createComponent(ProfileOnboardingPopupComponent);
  const popup = fixture.componentInstance;
  const completed = vi.fn(), dismissed = vi.fn();
  popup.completed.subscribe(completed);
  popup.dismissed.subscribe(dismissed);
  const update = (values: Record<string, unknown>) => {
    Object.entries(values).forEach(([name, value]) => fixture.componentRef.setInput(name, value));
    fixture.detectChanges();
  };
  const open = (user = member()) => update({ open: true, user });
  const action = (value: string) => popup['onOnboardingFlowAction']({ context: { menu: 'experienceSelector', value } } as never);
  return { popup, fixture, completed, dismissed, update, open, action, save };
}

describe('Profile onboarding', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('handles a detached document during startup and teardown', () => {
    const { popup, update } = setup(true);
    update({ open: false, user: null });
    const detached = { body: null, documentElement: null };
    Object.assign(popup, { document: detached });
    popup['lockDocumentScroll']();
    expect(popup['documentScrollLocked']).toBe(false);
    Object.assign(detached, { body: { style: {} } });
    popup['lockDocumentScroll']();
    expect(popup['documentScrollLocked']).toBe(false);
    Object.assign(detached, { documentElement: { style: {} } });
    popup['lockDocumentScroll']();
    expect(popup['documentScrollLocked']).toBe(true);
    Object.assign(detached, { body: null, documentElement: null });
    popup.ngOnDestroy();
    expect(popup['documentScrollLocked']).toBe(false);
    const user = member();
    Object.assign(user, { images: undefined });
    expect(popup['hasRequiredFields'](user)).toBe(false);
  });

  it('restores both scroll containers on close and destruction, including repeated locks', () => {
    const { popup, open, update, fixture } = setup();
    const doc = TestBed.inject(DOCUMENT);
    const previous = [doc.body, doc.documentElement].map(element => [element.style.overflow, element.style.overscrollBehavior]);
    try {
      doc.body.style.overflow = 'scroll';
      doc.documentElement.style.overscrollBehavior = 'contain';
      update({ open: true });
      popup['lockDocumentScroll']();
      expect(doc.documentElement.style.overflow).toBe('hidden');
      expect(doc.body.style.overscrollBehavior).toBe('none');
      update({ open: false });
      expect(doc.body.style.overflow).toBe('scroll');
      expect(doc.documentElement.style.overscrollBehavior).toBe('contain');
      open();
      fixture.destroy();
      expect(doc.body.style.overflow).toBe('scroll');
      expect(doc.documentElement.style.overscrollBehavior).toBe('contain');
    } finally {
      [doc.body, doc.documentElement].forEach((element, index) => {
        [element.style.overflow, element.style.overscrollBehavior] = previous[index];
      });
    }
  });

  it('retains the draft for the same user and resets the experience picker when a different user arrives', () => {
    const { popup, open, action, update, dismissed } = setup();
    popup['onExperienceManagerEntriesChange']([]);
    popup['onOnboardingFlowSave']();
    open();
    expect(popup['onboardingPopupModel']().subtitle).toBeNull();
    update({ mobile: true, message: 'Hello' });
    expect(popup['onboardingPopupModel']().subtitle).toBe('Hello');
    const original = popup['draft'];
    popup['onOnboardingFlowAction']({} as never);
    expect(popup['experienceManagerOpen']).toBe(false);
    action('School');
    expect(popup['experienceManagerFilter']).toBe('School');
    const entries = [{ id: 'id', title: 'Maths', org: 'Uni', type: 'School' as const, description: '', city: '', dateFrom: '', dateTo: 'Present' }];
    popup['onExperienceManagerEntriesChange'](entries);
    entries[0].title = 'Later';
    open(member());
    expect(popup['draft']).toBe(original);
    expect(original?.data.experienceEntries[0].title).toBe('Maths');
    popup['experienceManagerPopupModel'].onClose?.(new Event('close'));
    expect(popup['experienceManagerOpen']).toBe(false);
    action('Workspace');
    open(member('other'));
    expect(popup['draft']?.data.experienceEntries).toEqual([]);
    expect(popup['experienceManagerOpen']).toBe(false);
    popup['onboardingPopupModel']().onClose?.(new Event('close'));
    expect(dismissed).toHaveBeenCalledOnce();
    update({ open: false });
    expect(popup['draft']).toBeNull();
  });

  it('blocks incomplete submissions and double saves, then emits the saved user once', async () => {
    const { popup, open, completed, dismissed, action, save } = setup();
    for (const missing of [{ name: '' }, { birthday: '2000-02-31' }, { city: '' }, { height: '0' },
      { physique: ' ' }, { languages: [] }, { images: ['a', 'b'] }]) {
      open(Object.assign(member(JSON.stringify(missing)), missing));
      popup['onOnboardingFlowSave']();
    }
    expect(save).not.toHaveBeenCalled();
    const user = member();
    open(user);
    save.mockResolvedValue(user);
    popup['onOnboardingFlowSave']();
    popup['onOnboardingFlowSave']();
    popup['requestDismiss']();
    action('School');
    expect(popup['experienceManagerOpen']).toBe(false);
    expect(dismissed).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      profile: expect.objectContaining({ name: 'Chris', height: '175', languages: ['English'] })
    }));
    await Promise.resolve();
    expect(completed).toHaveBeenCalledExactlyOnceWith(user);
    expect(popup['saving']).toBe(true);
  });

  it('allows retry and ignores failures or completions that belong to a replaced draft', async () => {
    const { popup, open, update, completed, save } = setup();
    open();
    save.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error()).mockResolvedValueOnce(member());
    popup['onOnboardingFlowSave']();
    await Promise.resolve();
    expect(popup['saving']).toBe(false);
    expect(popup['saveError']).toContain('could not be saved');
    popup['onOnboardingFlowSave']();
    open(member('other'));
    await Promise.resolve();
    expect(popup['saveError']).toBe('');
    popup['onOnboardingFlowSave']();
    update({ open: false });
    open();
    await Promise.resolve();
    expect(completed).not.toHaveBeenCalled();
    expect(popup['saving']).toBe(false);
  });

  it('keeps normalized values and privacy in their own rows and matches the full form completion score', () => {
    const user = member();
    const draft = ProfileFormFlowDataConverter.convert(user);
    const details = draft.data.profile.profileDetails!;
    const name = details[0].rows[0];
    name.value = 'Custom';
    name.privacy = 'Hosts';
    const gender = details.flatMap(group => group.rows).find(row => row.labelKey === 'profile.gender')!;
    gender.privacy = 'Private';
    details[0].rows.push({ ...name, value: 'duplicate' });
    draft.data.experienceEntries = [
      { id: ' id ', title: ' Maths ', org: ' Uni ', type: 'School', description: '', city: '', dateFrom: '', dateTo: '' },
      { id: 'missing title' }, { id: 'missing org', title: 'Teacher' }
    ] as typeof draft.data.experienceEntries;
    const updated = ProfileFormFlowDataConverter.convert(draft);
    expect(updated.data.experienceEntries).toEqual([expect.objectContaining({ id: 'id', org: 'Uni', title: 'Maths', dateTo: 'Present' })]);
    expect(updated.data.profile.profileDetails![0].rows[0]).toMatchObject({ value: 'Custom', privacy: 'Private' });
    expect(updated.data.profile.profileDetails!.flatMap(group => group.rows).find(row => row.labelKey === 'profile.gender')?.privacy).toBe('Public');
    const full = ProfileFormFlowConverter.convert(updated, { privacy: { values: {}, experience: {} } });
    expect(updated.data.profile.completion).toBe(formFlowCompletionPercent(full, updated.data));
    expect(ProfileFormFlowConverter.convert(null).steps.length).toBe(3);
  });

  it('handles incomplete imported profiles and preserves optional counters and impressions', () => {
    const raw = {
      id: 'guest', gender: 'woman', profileStatus: 'friends only', languages: [null, ' French '],
      impressions: { host: { unreadCount: 2 }, member: { unreadCount: 1 } },
      activities: { event: { total: 3 }, asset: {}, feedbackCounts: {} }
    } as unknown as UserDto;
    const draft = ProfileFormFlowDataConverter.convert(raw);
    expect(draft.data.profile).toMatchObject({
      name: '', city: '', birthday: '', physique: '', height: '', images: [], languages: ['French'], profileStatus: 'friends only'
    });
    expect(draft.data.profile.impressions?.host).not.toBe(raw.impressions?.host);
    expect(draft.data.profile.activities.event).toEqual(raw.activities.event);
    expect(draft.data.profile.profileDetails!.flatMap(group => group.rows).find(row => row.labelKey === 'profile.gender')?.value).toBe('Woman');
    Object.assign(draft, { userId: undefined, currentStepId: undefined, skippedStepIds: undefined, completedStepIds: ['a', ' a ', null] });
    Object.assign(draft.data, { experienceEntries: undefined });
    Object.assign(draft.data.profile, {
      id: undefined, profileStatus: 'inactive', impressions: {}, profileDetails: [
        {}, { rows: [{ labelKey: null, value: null }, { labelKey: 'profile.city', value: null, privacy: 'unknown' }] }
      ]
    });
    const updated = ProfileFormFlowDataConverter.convert(draft);
    expect(updated).toMatchObject({ userId: '', currentStepId: 'basics', completedStepIds: ['a'], skippedStepIds: [] });
    expect(updated.data.profile.profileStatus).toBe('inactive');
    expect(updated.data.experienceEntries).toEqual([]);
  });

  it('uses the first row for a repeated binding and shows sorted experience and image summaries', () => {
    const draft = ProfileFormFlowDataConverter.convert(member());
    const make = (id: string, dateFrom: string, title: string, org = '', city = '') => ({
      id, dateFrom, title, org, city, description: '', dateTo: 'Present', type: 'Workspace' as const
    });
    draft.data.experienceEntries = [
      make('1', '2018-02', '', 'Office'), make('2', '2022-10', ''), make('3', '2023-01', '', '', 'London'),
      { ...make('4', '2010-01', 'BSc'), type: 'School' }
    ];
    const details = draft.data.profile.profileDetails!;
    details.push(details[0], {} as never);
    const model = ProfileFormFlowConverter.convert(draft, {
      privacy: { values: { 'profile.city': 'Hosts', 'profile.profession': 'Hosts' },
        lockedFields: ['profile.experience.school', 'profile.details.workout'], experience: { school: 'Private' } }
    });
    const controls = model.steps.flatMap(step => step.controls);
    function summary(label: string, data: unknown) {
      const field = controls.find(control => control.label === label || control.summary?.label === label);
      return (field?.summary?.value as (data: unknown) => string)(data);
    }
    expect(summary('profile.experience.workplace', draft.data)).toBe('London, Workspace, Office');
    expect(summary('profile.experience.school', draft.data)).toBe('BSc');
    expect(summary('profile.experience.school', null)).toBe('');
    expect(summary('profile.images', { profile: { images: ['image', null, ''] } })).toBe('1 / 8');
    expect(summary('profile.images', {})).toBe('0 / 8');
    expect(controls.find(control => control.label === 'profile.profession')?.bind).toEqual(['profile', 'profileDetails', 0, 'rows', 6, 'value']);
    expect(controls.find(control => control.label === 'profile.profession')?.accessory?.menu?.trigger).toMatchObject({ icon: 'stadium', palette: 'brown' });
    expect(controls.find(control => control.label === 'profile.experience.school')?.accessory?.menu?.trigger).toMatchObject({ disabled: true, icon: 'public' });
  });



  it('keeps new catalogue values readable before their icons and translations arrive', () => {
    const privacy = ProfileFormFlowConverter['privacyAccessory']('profile.newField', { values: {} });
    expect(privacy?.menu?.trigger).toMatchObject({ icon: 'public' });
    expect(ProfileFormFlowConverter['detailOptionIcon']('profile.newField', 'later')).toBe('radio_button_checked');
    const config = ProfileFormFlowConverter['groupedCheckboxMenuConfig'](
      'new', [{ title: 'New group', options: ['???'] }, { title: 'Second group', shortTitle: 'Short', options: ['Other'] }],
      'check', 'blue', 3, 'Choose'
    );
    expect(config.model?.groups?.map(group => group.label)).toEqual(['New group', 'Short']);
    expect(ProfileFormFlowConverter.languageMenuConfig(['??']).model?.groups?.[0].items?.at(-1)?.id).toMatch(/-item$/);
  });

  it('uses the stored privacy choice if the display key is missing', () => {
    const labels = APP_STATIC_DATA.profileOptionLabelKeys;
    try {
      APP_STATIC_DATA.profileOptionLabelKeys = {};
      const model = ProfileFormFlowConverter.convert(null, { privacy: { values: {}, experience: {} } });
      for (const label of ['profile.profession', 'profile.experience.school']) {
        const control = model.steps[0].controls.find(field => field.label === label);
        expect(control?.accessory?.menu?.items?.map(item => item.label)).toEqual(APP_STATIC_DATA.detailPrivacyOptions);
      }
    } finally { APP_STATIC_DATA.profileOptionLabelKeys = labels; }
  });
});
