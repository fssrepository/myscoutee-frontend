import { TestBed } from '@angular/core/testing';
import { NG_VALUE_ACCESSOR } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { DialogStore, UiDateUtils } from '@fssrepository/myscoutee-components';
import { UserExperiencesService } from '../../../../../../core';
import type { ExperienceEntry, UserExperienceImportDraft } from '../../../../../../core/contracts/accounts/profile.interface';
import { ProfileExperienceManagerComponent } from './profile-experience-manager.component';

const job: ExperienceEntry = {
  id: 'one', type: 'Workspace', title: 'Engineer', org: 'Company', city: 'Paris',
  dateFrom: '2021-01', dateTo: 'Present', description: 'Tools'
};
const degree: ExperienceEntry = { ...job, id: 'two', type: 'School', title: 'BSc', dateFrom: '2016-09', dateTo: '2020-05' };
const file = new File([], 'cv.txt');
function preview(rows: ExperienceEntry[]): UserExperienceImportDraft {
  return {
    nextEntries: [degree, ...rows], importedIds: rows.map(row => row.id), importedEntries: rows,
    warnings: ['review'], statistics: {
      detectedCount: rows.length, importedCount: rows.length, duplicateCount: 0,
      countsByType: { Workspace: rows.length, School: 0, 'Online Session': 0, 'Additional Project': 0 }
    }
  };
}

function setup() {
  const dialog = { open: vi.fn(), close: vi.fn() };
  const service = {
    createExperienceId: () => 'new',
    prepareUserExperienceImport: vi.fn<UserExperiencesService['prepareUserExperienceImport']>(),
    loadUserExperiences: vi.fn<UserExperiencesService['loadUserExperiences']>().mockResolvedValue([]),
    saveUserExperiences: vi.fn<UserExperiencesService['saveUserExperiences']>().mockImplementation(async (_, entries) => [...entries])
  };
  TestBed.configureTestingModule({ providers: [
    { provide: DialogStore, useValue: dialog }, { provide: UserExperiencesService, useValue: service }
  ] });
  const fixture = TestBed.createComponent(ProfileExperienceManagerComponent);
  const component = fixture.componentInstance;
  const page = (query: object = component['experienceSmartListQuery']) =>
    firstValueFrom(component['experienceSmartListLoadPage'](query as Parameters<typeof component['experienceSmartListLoadPage']>[0]));
  const select = (context?: object) => component['onProfileExperienceMenuSelect']({ context } as never);
  const action = (id: string, entry?: ExperienceEntry) =>
    component['onExperienceRowMenuSelect']({ id, context: entry && { card: { entry } } } as never);
  const form = component['experienceForm'];
  const overlay = vi.fn();
  component.overlayStateChange.subscribe(overlay);
  return { fixture, component, service, dialog, page, select, action, form, overlay };
}

describe('ProfileExperienceManagerComponent', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('projects only the requested page and reuses the sort while the input and filter are unchanged', async () => {
    const { component, page, service } = setup();
    expect(await page({})).toEqual({ items: [], total: 0 });
    const dates = vi.spyOn(UiDateUtils, 'toSortableDate');
    const entries = Array.from({ length: 300 }, (_, i) => ({ ...job, id: String(i), dateFrom: i === 299 ? '2024-01' : '2023-01' }));
    component.writeValue(entries);
    const first = await page();
    expect(first.total).toBe(300);
    expect(first.items).toHaveLength(50);
    expect(first.items[0]).toMatchObject({ id: '299', subtitle: 'Company · Paris', surfaceTone: 'danger' });
    expect(dates).toHaveBeenCalledTimes(entries.length);
    dates.mockClear();
    expect((await page({ page: 1, pageSize: 50 })).items[0].id).toBe('49');
    expect(dates).not.toHaveBeenCalled();
    expect(entries[0].id).toBe('0');
    expect(service.loadUserExperiences).not.toHaveBeenCalled();
    const config = component['experienceSmartListConfig'];
    expect(config.trackBy?.(0, first.items[0])).toBe('299');
    expect((config.emptyDescription as () => string)()).toBe(component.emptyHint);
    component.writeValue(null);
    expect(await page()).toEqual({ items: [], total: 0 });
  });

  it('uses the same type options and selection for filter, create menu, row and form', async () => {
    const { component, fixture, page, select, form } = setup();
    const items: ExperienceEntry[] = [job, degree, { ...job, id: 'online', type: 'Online Session' },
      { ...job, id: 'project', type: 'Additional Project' }];
    fixture.componentRef.setInput('entries', items);
    fixture.componentRef.setInput('initialFilter', 'All');
    fixture.detectChanges();
    expect(fixture.debugElement.injector.get(NG_VALUE_ACCESSOR)).toContain(component);
    expect(component['experienceFilterMenuTrigger']().icon).toBe('filter_alt');
    expect((await page({ filters: { type: 'School' } })).items.map(row => row.id)).toEqual(['two']);
    const menu = component['experienceFilterMenuItems']();
    expect(menu).toHaveLength(5);
    expect(component['experienceQuickActionMenuItems']()[0].items).toHaveLength(2);
    select();
    select({ kind: 'experienceQuickAction', action: 'create' });
    expect(form().type).toBe('Workspace');
    expect(component.closeActiveOverlay()).toBe(true);
    for (const [index, item] of items.entries()) {
      select(menu.find(option => option.label === item.type)!.context);
      expect(component['experienceFilterMenuTrigger']().label).toBe(item.type);
      expect((await page()).items[0].surfaceTone).toBe(['danger', 'info', 'success', 'accent'][index]);
      select({ kind: 'experienceQuickAction', action: 'create' });
      expect(form().type).toBe(item.type);
      expect(component['experienceFormFlowModel']().tone).toBe(['orange', 'blue', 'green', 'default'][index]);
    }
    select({ kind: 'experienceFilter', value: 'unknown' });
    expect(component['experienceFilter']()).toBe('All');
    select({ kind: 'experienceType', value: 'School' });
    expect(form().type).toBe('School');
    component['experienceFormPopupModel']().onClose?.(new Event('close'));
    expect(component.closeActiveOverlay()).toBe(false);
  });

  it('validates required fields, converts dates, and emits trimmed edits through the form control', async () => {
    const { component, form, page, action, overlay } = setup();
    const change = vi.fn(), touched = vi.fn();
    component.registerOnChange(change);
    component.registerOnTouched(touched);
    component.openCreate();
    const popup = component['experienceFormPopupModel']();
    expect(popup.title).toContain('.add.');
    popup.onAction?.({ action: { id: 'other' } } as never);
    await component['saveExperienceEntry']();
    expect(change).not.toHaveBeenCalled();
    form.set({ ...form(), title: ' Job ', org: ' Company ', dateFrom: '2020-05-19', dateTo: '' });
    expect(component['canSaveExperienceEntry']()).toBe(true);
    component['experienceFormPopupModel']().onAction?.({ action: { id: 'experience-form-save' } } as never);
    await vi.waitFor(() => expect(change).toHaveBeenCalledTimes(1));
    expect(touched).toHaveBeenCalledOnce();
    expect(change.mock.calls[0][0][0]).toMatchObject({ id: 'new', title: 'Job', org: 'Company', dateFrom: '2020/05/19', dateTo: 'Present' });
    component.writeValue([job, degree]);
    action('edit', degree);
    expect(component['experienceFormPopupModel']().title).toContain('.edit.');
    expect(form().dateTo).toBe('2020-05-01');
    form.set({ ...form(), title: 'MSc', dateFrom: '2019-01', dateTo: '2022-10' });
    await component['saveExperienceEntry']();
    expect((await page()).items.map(row => row.title)).toEqual(['Engineer', 'MSc']);
    expect(degree.title).toBe('BSc');
    expect(overlay.mock.calls.flat()).toEqual([true, false, true, false]);
    action('edit', { ...job, dateFrom: 'n/a' });
    expect(form().dateFrom).toBe('');
    expect(form().dateTo).toBe('');
    form.set({ ...form(), dateFrom: null as never });
    expect(component['canSaveExperienceEntry']()).toBe(false);
  });

  it('removes only the confirmed item and preserves the list on cancel or disabled controls', async () => {
    const { component, dialog, action, page } = setup();
    component.writeValue([job, degree]);
    action('delete');
    action('other', job);
    expect(dialog.open).not.toHaveBeenCalled();
    action('delete', degree);
    dialog.open.mock.lastCall![0].onCancel();
    expect(dialog.close).toHaveBeenCalledOnce();
    await component['confirmExperienceDelete']();
    action('delete', job);
    expect(component.closeActiveOverlay()).toBe(true);
    component['onExperienceRowMenuSelect']({ id: 'delete', context: { card: { eagerDetail: job } } } as never);
    component.setDisabledState(true);
    await dialog.open.mock.lastCall![0].onConfirm();
    action('delete', degree);
    component.openCreate();
    await component['saveExperienceEntry']();
    expect((await page()).total).toBe(2);
    component.setDisabledState(false);
    await dialog.open.mock.lastCall![0].onConfirm();
    expect((await page()).items.map(row => row.id)).toEqual(['two']);
  });

  it('uses the same picker for an upload action and clears the file input on cancellation', () => {
    const { component, fixture, select, service } = setup();
    component.openImport();
    const input = document.createElement('input');
    const click = vi.spyOn(input, 'click');
    component['experienceImportInput'] = { nativeElement: input };
    select({ kind: 'experienceQuickAction', action: 'upload' });
    fixture.componentRef.setInput('allowImport', false);
    component.openImport();
    component.setDisabledState(true);
    component.openImport();
    expect(click).toHaveBeenCalledOnce();
    component['onExperienceImportFileChange']({ target: input } as unknown as Event);
    expect(service.prepareUserExperienceImport).not.toHaveBeenCalled();
  });

  it('shows progress, waits for confirmation and switches both the filter and the list to All', async () => {
    const { component, service, page } = setup();
    component.writeValue([degree]);
    component.setFilter('School');
    const output = vi.fn();
    component.entriesChange.subscribe(output);
    const dialog = component['experienceImportDialog'];
    expect(component['canSubmitExperienceImport']()).toBe(false);
    await component['submitExperienceImport']();
    service.prepareUserExperienceImport.mockImplementation(async (_, entries, report) => {
      expect(entries).toEqual([degree]);
      report?.({ stage: 'extracting', label: 'reading', percent: 30 });
      expect(dialog().progress.percent).toBe(30);
      return preview([job]);
    });
    const target = { files: [file], value: 'cv.txt' };
    component['onExperienceImportFileChange']({ target } as unknown as Event);
    expect(target.value).toBe('');
    expect(component['canSubmitExperienceImport']()).toBe(false);
    await vi.waitFor(() => expect(component['canSubmitExperienceImport']()).toBe(true));
    expect(component['experienceImportPopupModel']().subtitle).toBe(file.name);
    expect(dialog().warnings).toEqual(['review']);
    expect(output).not.toHaveBeenCalled();
    component.setDisabledState(true);
    await component['submitExperienceImport']();
    expect(output).not.toHaveBeenCalled();
    component.setDisabledState(false);
    await component['submitExperienceImport']();
    expect(output).toHaveBeenCalledWith({ entries: [degree, job], highlightedIds: ['one'] });
    expect(component['experienceSmartListQuery'].filters?.type).toBe('All');
    expect((await page()).total).toBe(2);
    expect(dialog().visible).toBe(false);
    expect(service.saveUserExperiences).not.toHaveBeenCalled();
  });

  it('ignores late progress, results and errors after dismissing previews', async () => {
    const { component, service } = setup();
    const state = component['experienceImportDialog'];
    service.prepareUserExperienceImport.mockImplementationOnce(async (_, __, report) => {
      expect(component.closeActiveOverlay()).toBe(true);
      report?.({ stage: 'reading', label: 'late', percent: 20 });
      return preview([job]);
    }).mockImplementationOnce(async () => {
      component['experienceImportPopupModel']().onClose?.(new Event('close'));
      throw new Error('late');
    });
    await component['prepareExperienceImport'](file);
    await component['prepareExperienceImport'](file);
    expect(state()).toMatchObject({ visible: false, draft: null, error: null });
    service.prepareUserExperienceImport.mockResolvedValueOnce(preview([]));
    await component['prepareExperienceImport'](file);
    await component['submitExperienceImport']();
    expect(state().progress.label).toContain('.empty.');
    for (const reason of [new Error(' invalid '), new Error(' '), 'unknown']) {
      service.prepareUserExperienceImport.mockRejectedValueOnce(reason);
      await component['prepareExperienceImport'](file);
      expect(state().error).toBe(reason instanceof Error && reason.message.trim() ? 'invalid'
        : 'Invalid document. Please upload a PDF, DOC, DOCX, ODT, RTF, or TXT file.');
      expect(component['canSubmitExperienceImport']()).toBe(false);
    }
  });

  it('loads the configured adapter and seeds only changed entries', async () => {
    const { component, service, page, action } = setup();
    component.userId = ' actor ';
    component.experienceRouteConfig = { mode: 'local' };
    service.loadUserExperiences.mockResolvedValue([job]);
    expect((await page()).total).toBe(1);
    expect((await page()).total).toBe(1);
    expect(service.saveUserExperiences).not.toHaveBeenCalled();
    component.writeValue([degree]);
    expect((await page()).items[0].id).toBe('two');
    expect(service.saveUserExperiences).toHaveBeenCalledWith('actor', [degree], { mode: 'local' });
    action('delete', degree);
    await component['confirmExperienceDelete']();
    expect(service.saveUserExperiences).toHaveBeenLastCalledWith('actor', [], { mode: 'local' });
  });

  it('does not seed a previous profile or replace newer form values when an adapter completes late', async () => {
    const { component, service, page, action } = setup();
    component.userId = 'actor';
    component.experienceRouteConfig = { mode: 'http' };
    service.loadUserExperiences.mockResolvedValue([job]);
    const old = page();
    component.userId = 'new';
    component.ngOnChanges({ userId: { currentValue: 'new' } as never });
    component.writeValue([degree]);
    expect((await old).items[0].id).toBe('two');
    expect(service.saveUserExperiences).not.toHaveBeenCalled();
    service.saveUserExperiences.mockImplementation(async () => {
      component.writeValue([job]);
      return [degree];
    });
    expect((await page()).items[0].id).toBe('one');
    const change = vi.fn();
    component.registerOnChange(change);
    action('delete', job);
    await component['confirmExperienceDelete']();
    expect(change).not.toHaveBeenCalled();
  });
});
