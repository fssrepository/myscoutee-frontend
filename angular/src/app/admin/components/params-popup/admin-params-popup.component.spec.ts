import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { AdminParamsService, I18nService, type AdminParamsSectionDto } from '../../../shared/core';
import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AdminParamsPopupComponent } from './admin-params-popup.component';

const section: AdminParamsSectionDto = {
  key: 'matching', label: 'Matching', version: 3, summary: 'Updated', changedBy: 'Admin',
  changedDate: '2026-03-04T12:00:00Z',
  fields: [
    { key: 'distance.strategy', group: 'Search', label: 'Strategy', valueType: 'text', textValue: 'linear',
      options: ['linear', 'exponential', 'bucketed'].map(value => ({ value, label: value.toUpperCase() })) },
    { key: 'radius', group: 'Search', label: 'Radius', valueType: 'number', numberValue: 25.123, unit: 'km' },
    { key: 'title', group: 'General', label: 'Title', valueType: 'text', textValue: 'Hello' }
  ]
};
const other = { ...section, key: 'date', labelKey: 'date', changedDate: 'unknown', fields: [] };
const state = { sections: [section, other], updatedDate: section.changedDate };
const older = { ...section, version: 2, active: false };
const active = { ...section, active: true };
const history = { sectionKey: section.key, label: section.label, versions: [active, older] };

describe('AdminParamsPopupComponent', () => {
  function setup() {
    const activePopup = signal('params');
    const activeUserId = signal(' admin ');
    const closePopup = vi.fn(() => activePopup.set(''));
    const translations = { revision: signal(0), translate: (key: string) => key };
    const api = {
      loadParamsState: vi.fn().mockResolvedValue(state),
      loadParamsHistory: vi.fn().mockResolvedValue(history),
      saveParamsSection: vi.fn().mockResolvedValue(state),
      revertParamsSection: vi.fn().mockResolvedValue(state)
    };
    TestBed.configureTestingModule({ providers: [
      { provide: ExplanationGuideService, useValue: { registerContext: () => vi.fn(), popupOpen: () => false } },
      { provide: UI_TRANSLATIONS, useValue: translations },
      { provide: I18nService, useValue: translations },
      { provide: AdminMenuStore, useValue: { activePopup, closePopup } },
      { provide: AdminParamsService, useValue: api },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserId } }
    ] });
    const fixture = TestBed.createComponent(AdminParamsPopupComponent);
    const c = fixture.componentInstance;
    const render = async () => {
      fixture.detectChanges();
      await Promise.resolve();
      fixture.detectChanges();
    };
    return { fixture, host: fixture.nativeElement as HTMLElement, c, api, activePopup, activeUserId, closePopup, render };
  }

  it('renders section labels, units and history dates, with an empty state while loading', async () => {
    const { c, host, render, closePopup, fixture } = setup();
    expect(c['paramsPopupModel']().subtitle).toBe('admin.params.platform · v1');
    expect(c['sections']()).toEqual([]);
    expect(c['sectionGroups']()).toEqual([]);
    expect(c['versionGroups']()).toEqual([]);
    expect(c['draftGroups']()).toEqual([]);
    expect(c['versions']()).toEqual([]);
    c['openEdit']();
    fixture.detectChanges();
    await c['openHistory'](section);
    await render();
    expect(c['paramsPopupModel']().subtitle).toBe('Matching · v3');
    expect(host.textContent).toContain('25.12 km');
    expect(c['sections']()[1].date).toBe('unknown');
    expect(c['sectionDate'](undefined)).toBe('');
    expect(c['fieldValueLabel']({ ...section.fields[1], numberValue: 5, unit: null })).toBe('5');
    c['toggleSection'](other);
    expect(c['paramsPopupModel']().subtitle).toBe('date · v3');
    c['toggleSection'](other);
    expect(c['openSectionKey']()).toBe('');
    c['paramsPopupModel']().onClose!(new Event('click'));
    expect(closePopup).toHaveBeenCalledOnce();
  });

  it('edits independent field copies, prevents duplicate saves and applies the response', async () => {
    const { c, render, api } = setup();
    await render();
    const sourceEvent = new Event('click', { cancelable: true });
    c['openEdit'](undefined, sourceEvent);
    const menu = c['draftGroups']()[0].fields[0].menu!;
    expect(menu.items.map(item => item.palette)).toEqual(['blue', 'purple', 'amber']);
    expect(menu.trigger).toMatchObject({ label: 'LINEAR', palette: 'blue' });
    const item = menu.items[1];
    const event = { item, id: item.id, sourceEvent, context: item.context };
    c['onTextFieldSelect']({ ...event, context: undefined });
    c['onTextFieldSelect'](event);
    expect(sourceEvent.defaultPrevented).toBe(true);
    expect(c['draftGroups']()[0].fields[0].menu!.trigger.label).toBe('EXPONENTIAL');
    const number = c['editDraft']()!.fields[1];
    c['updateNumberField'](number, 'invalid');
    expect(number.numberValue).toBe(0);
    c['updateNumberField'](number, '13');
    expect(section.fields[0].textValue).toBe('linear');
    expect(section.fields[1].numberValue).toBe(25.123);
    const edit = c['draftModel']()!;
    const control = edit.headerControls![0];
    if (!('kind' in control) || control.kind !== 'menu') throw new Error('Expected save menu');
    const save = control.items![0];
    const selection = { id: save.id, item: save, sourceEvent };
    edit.onMenuSelect!({ control, itemSelect: { ...selection, item: { ...save, context: undefined } } });
    expect(api.saveParamsSection).not.toHaveBeenCalled();
    edit.onMenuSelect!({ control, itemSelect: selection });
    expect(c['draftModel']()!.headerActions![0].disabled).toBe(true);
    expect(c['draftGroups']()[0].fields[0].menu!.trigger.disabled).toBe(true);
    c['cancelEdit']();
    c['openEdit'](other);
    c['onTextFieldSelect'](event);
    c['updateNumberField'](number, '22');
    expect(number.numberValue).toBe(13);
    expect(c['editDraft']()!.section.key).toBe('matching');
    await c['saveEdit']();
    expect(api.saveParamsSection).toHaveBeenCalledExactlyOnceWith('matching',
      [expect.objectContaining({ textValue: 'exponential' }), expect.objectContaining({ numberValue: 13 }), section.fields[2]],
      'Updated Matching parameters.', 'admin');
    expect(c['editDraft']()).toBeNull();
    expect(c['saving']()).toBe(false);
  });

  it('keeps read-only fields unchanged and preserves a rejected draft until cancelled', async () => {
    const { c, api, render } = setup();
    await render();
    const sourceEvent = new Event('click');
    const field = { ...section.fields[0], key: 'other', label: '', textValue: null, readOnly: true,
      options: [{ value: 'yes', label: 'Yes', labelKey: 'yes' }] };
    c['openEdit']({ ...other, fields: [field] });
    const menu = c['draftGroups']()[0].fields[0].menu!;
    expect(menu.trigger).toMatchObject({ label: '', ariaLabel: 'Options', palette: 'default', disabled: true });
    const item = menu.items[0];
    c['onTextFieldSelect']({ id: item.id, item, sourceEvent, context: item.context });
    expect(c['editDraft']()!.fields[0].textValue).toBeNull();
    api.saveParamsSection.mockRejectedValueOnce('offline');
    await c['saveEdit']();
    expect(c['error']()).toBe('Unable to save parameters.');
    const model = c['draftModel']()!;
    const action = model.headerActions![0];
    model.onAction!({ action: { ...action, id: 'other' }, sourceEvent });
    expect(c['editDraft']()).not.toBeNull();
    model.onAction!({ action, sourceEvent });
    expect(c['editDraft']()).toBeNull();
    c['openEdit']();
    c['draftModel']()!.onClose!(sourceEvent);
    await c['saveEdit']();
    expect(api.saveParamsSection).toHaveBeenCalledOnce();
  });

  it('restores a historical version, then inspects the active version', async () => {
    const { c, render, api } = setup();
    await render();
    const sourceEvent = new Event('click');
    await c['revertVersion'](older);
    await c['openHistory'](section, sourceEvent);
    expect(c['versions']().map(row => row.item.version)).toEqual([3, 2]);
    c['inspectVersion'](older, sourceEvent);
    expect(c['versionGroups']()[0].fields[0].valueLabel).toBe('LINEAR');
    c['inspectVersion'](older);
    expect(c['inspectedVersion']()).toBeNull();
    await c['revertVersion'](active);
    expect(api.revertParamsSection).not.toHaveBeenCalled();
    const pending = c['revertVersion'](older, sourceEvent);
    c['closeHistory']();
    void c['revertVersion'](older);
    expect(c['historyModel']()!.headerActions![0].disabled).toBe(true);
    await pending;
    expect(api.revertParamsSection).toHaveBeenCalledExactlyOnceWith('matching', 2, 'admin');
    expect(c['inspectedVersion']()).toEqual(active);
    expect(c['revertingVersion']()).toBeNull();
    api.loadParamsHistory.mockResolvedValueOnce({ ...history, versions: [older] });
    await c['revertVersion'](older);
    expect(c['inspectedVersion']()).toBeNull();
    api.revertParamsSection.mockRejectedValueOnce(new Error('Cannot restore'));
    await c['revertVersion'](older);
    expect(c['error']()).toBe('Cannot restore');
    const model = c['historyModel']()!;
    const action = model.headerActions![0];
    model.onAction!({ action: { ...action, id: 'other' }, sourceEvent });
    expect(c['history']()).not.toBeNull();
    model.onAction!({ action, sourceEvent });
    expect(c['history']()).toBeNull();
  });

  it('discards late history and its errors after the history closes', async () => {
    const { c, api, render } = setup();
    await render();
    const first = c['openHistory'](other);
    expect(c['historyModel']()!.title).toBe('date');
    c['historyModel']()!.onClose!(new Event('click'));
    await first;
    expect(c['history']()).toBeNull();
    api.loadParamsHistory.mockRejectedValueOnce('old').mockRejectedValueOnce('unavailable');
    const second = c['openHistory'](section);
    c['closeHistory']();
    await second;
    expect(c['error']()).toBe('');
    await c['openHistory'](section);
    expect(c['error']()).toBe('Unable to load parameter history.');
    expect(c['historyLoading']()).toBe(false);
  });

  it('ignores a stale load and supports an empty workspace after an error', async () => {
    const { c, api, fixture, activeUserId, render } = setup();
    fixture.detectChanges();
    activeUserId.set('second');
    api.loadParamsState.mockRejectedValueOnce('network');
    await render();
    expect(c['error']()).toBe('Unable to load parameters.');
    expect(c['state']()).toBeNull();
    api.loadParamsState.mockRejectedValueOnce(new Error('late')).mockResolvedValueOnce({ sections: [] });
    activeUserId.set('third');
    fixture.detectChanges();
    activeUserId.set('last');
    await render();
    expect(c['error']()).toBe('');
    expect(c['openSectionKey']()).toBe('');
  });

  it.each([true, false])('discards a late save on profile change, success %s', async success => {
    const { c, render, activeUserId, api } = setup();
    await render();
    c['openEdit'](other);
    if (!success) api.saveParamsSection.mockRejectedValueOnce(new Error('failed'));
    const pending = c['saveEdit']();
    activeUserId.set('next');
    await pending;
    expect(c['error']()).toBe('');
    expect(c['openSectionKey']()).toBe('matching');
    await render();
    expect(c['saving']()).toBe(false);
  });

  it.each(['revert', 'refresh', 'failure'])('ignores a late %s after the popup closes', async step => {
    const { c, render, fixture, api, activePopup } = setup();
    await render();
    await c['openHistory'](section);
    if (step === 'failure') api.revertParamsSection.mockRejectedValueOnce(new Error('failed'));
    const pending = c['revertVersion'](older);
    if (step === 'refresh') await Promise.resolve();
    activePopup.set('');
    fixture.detectChanges();
    await pending;
    expect(c['history']()).toBeNull();
    expect(c['reverting']()).toBe(false);
    expect(c['error']()).toBe('');
  });

  it('clears nested popups on dismissal and reloads for the next administrator', async () => {
    const { c, render, activePopup, activeUserId, api } = setup();
    await render();
    c['openEdit'](section);
    activePopup.set('');
    await render();
    expect(c['editDraft']()).toBeNull();
    activeUserId.set('new');
    activePopup.set('params');
    await render();
    expect(api.loadParamsState.mock.calls).toEqual([['admin'], ['new']]);
  });

  it('does not refresh old history under a different profile after a revert', async () => {
    const { c, render, activeUserId, api } = setup();
    await render();
    await c['openHistory'](section);
    const pending = c['revertVersion'](older);
    activeUserId.set('new');
    await pending;
    await render();
    expect(api.loadParamsHistory).toHaveBeenCalledExactlyOnceWith('matching', 'admin');
    expect(c['history']()).toBeNull();
  });
});
