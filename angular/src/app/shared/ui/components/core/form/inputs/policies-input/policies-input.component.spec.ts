import { By } from '@angular/platform-browser';
import { NG_VALUE_ACCESSOR } from '@angular/forms';
import { FormFlowPopupStore } from '../../flow/form-flow-popup.store';
import { PoliciesInputPopupComponent } from './policies-input-popup/policies-input-popup.component';
import { EventPolicySingleRowConverter } from '../../../../../converters/event/event-policy-single-row.converter';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PoliciesInputComponent } from './policies-input.component';

describe('Policies input', () => {
  it('updates optional consent in a locked checkout without making mandatory policies editable', () => {
    const fixture = TestBed.createComponent(PoliciesInputComponent);
    const acceptedPolicyIds = signal<readonly string[]>([]);
    const disabled = signal(false);
    const onToggle = vi.fn();
    fixture.componentRef.setInput('config', { approval: { enabled: true, acceptedPolicyIds, disabled, onToggle } });
    fixture.componentRef.setInput('readOnly', true);
    fixture.componentRef.setInput('enabled', true);
    fixture.componentInstance.writeValue([
      { id: 'terms', title: 'Terms', description: 'Required', required: true },
      { id: 'news', title: 'News', description: 'Optional', required: false }
    ]);
    fixture.detectChanges();
    const inputs = fixture.nativeElement.querySelectorAll('input[type="checkbox"]');
    expect(inputs).toHaveLength(1);
    const checkbox = inputs[0] as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    checkbox.click();
    expect(onToggle).toHaveBeenCalledWith('news');
    acceptedPolicyIds.set(['news']);
    disabled.set(true);
    fixture.detectChanges();
    expect(checkbox.checked).toBe(true);
    expect(checkbox.disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('input[type="checkbox"]')).toBe(checkbox);
    fixture.componentInstance.writeValue([]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.event-policies-panel')).toBeNull();
  });


  const terms = { id: 'terms', title: 'Terms', description: 'Agreement', required: true };
  const news = { id: 'news', title: 'News', description: 'Newsletter', required: false };
  function form(values = [terms, news]) {
    const fixture = TestBed.createComponent(PoliciesInputComponent);
    const input = fixture.componentInstance;
    const store = TestBed.inject(FormFlowPopupStore);
    const change = vi.fn();
    const touch = vi.fn();
    input.registerOnChange(change);
    input.registerOnTouched(touch);
    fixture.componentRef.setInput('enabled', true);
    input.writeValue(values);
    fixture.detectChanges();
    const open = () => {
      fixture.nativeElement.querySelector('[data-guide-field="policies-read"]').click();
      fixture.detectChanges();
    };
    const edit = (index: number) => {
      fixture.debugElement
        .queryAll(By.css('single-row'))
        [index].triggerEventHandler('rowClick', new MouseEvent('click'));
      fixture.detectChanges();
    };
    const escape = () => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      document.dispatchEvent(event);
      fixture.detectChanges();
      return event.defaultPrevented;
    };
    return { fixture, input, change, touch, store, open, edit, escape };
  }

  it('does not rewrite the model on closing an unchanged list or a read-only preview', () => {
    const { fixture, input, change, open, touch, escape } = form();
    expect(fixture.debugElement.injector.get(NG_VALUE_ACCESSOR)).toContain(input);
    expect(escape()).toBe(false);
    open();
    expect(touch).toHaveBeenCalledOnce();
    expect(escape()).toBe(true);
    fixture.componentRef.setInput('readOnly', true);
    fixture.componentRef.setInput('config', { showReadOnlyPopup: true });
    fixture.detectChanges();
    open();
    expect(input['policySetupPopupModel']().headerControls).toEqual([]);
    input['policySetupPopupModel']().onClose!(new Event('close'));
    expect(change).not.toHaveBeenCalled();
  });

  it('does not apply an obsolete draft to another row after the parent replaces the value', () => {
    const { fixture, input, store, open, edit, change } = form();
    open();
    edit(0);
    const owner = store.policyEditorPopupRef()!.ownerId;
    input.writeValue([news]);
    store.requestPolicyEditorPopupSave(owner, { ...terms, title: 'Obsolete' });
    fixture.detectChanges();
    expect(change).not.toHaveBeenCalled();
    expect(input['workingRows']().map(r => r.id)).toEqual(['news']);
    expect(store.policyEditorPopupRef()).toBeNull();
  });

  it('rejects stale menus when the displayed policy was replaced with the same id', () => {
    const { fixture, input, open, change } = form();
    open();
    const old = input['workingRows']()[0];
    input.writeValue([{ ...terms, title: 'Updated' }]);
    fixture.detectChanges();
    input['onPolicyRowMenuSelect']({ id: 'delete', context: { card: old } } as never);
    expect(change).not.toHaveBeenCalled();
    expect(input['workingRows']()[0].title).toBe('Updated');
  });

  it('ignores a queued save after Escape and only closes its own popup', () => {
    const { input, store, open, edit, escape, change } = form();
    open();
    edit(0);
    const popup = store.policyEditorPopupRef()!;
    store.requestPolicyEditorPopupSave(popup.ownerId, terms);
    expect(escape()).toBe(true);
    expect(input['showPoliciesPopup']).toBe(true);
    expect(change).not.toHaveBeenCalled();
    store.openPolicyEditorPopup({ ...popup, ownerId: 'another' });
    expect(escape()).toBe(true);
    expect(store.policyEditorPopupRef()?.ownerId).toBe('another');
  });

  it('uses the editor form to create and update one policy, preserving its id', async () => {
    const { fixture, input, store, open, edit, change } = form();
    await store.ensurePolicyEditorPopupLoaded();
    open();
    const model = input['policySetupPopupModel']();
    model.onMenuSelect!({ itemSelect: {} } as never);
    expect(store.policyEditorPopupRef()).toBeNull();
    model.onMenuSelect!({
      itemSelect: { context: { menu: 'policy-setup', action: 'add' }, sourceEvent: new Event('click') }
    } as never);
    fixture.detectChanges();
    const popup = () =>
      fixture.debugElement.query(By.directive(PoliciesInputPopupComponent))
        .componentInstance as PoliciesInputPopupComponent;
    const save = (editor: PoliciesInputPopupComponent) =>
      editor['header'].onMenuSelect!({
        itemSelect: { id: 'policy-save', sourceEvent: new Event('click') }
      } as never);
    const editor = popup();
    expect(editor['header'].title).toBe('event.editor.policy.create');
    const id = editor['draftValue'].id;
    expect(id).toBeTruthy();
    save(editor);
    expect(change).not.toHaveBeenCalled();
    editor['updateDraft']({ title: 'Parking', description: '   ' });
    save(editor);
    expect(change).not.toHaveBeenCalled();
    editor['updateDraft']({ title: ' Parking ', description: ' Outside ', required: false });
    save(editor);
    fixture.detectChanges();
    expect(change).toHaveBeenCalledWith([
      terms,
      news,
      { id, title: 'Parking', description: 'Outside', required: false }
    ]);
    expect(store.policyEditorPopupRef()).toBeNull();
    edit(1);
    expect(popup()['header'].title).toBe('event.editor.policy.edit');
    popup()['updateDraft']({ ...news, title: 'New title' });
    save(popup());
    fixture.detectChanges();
    expect(change.mock.lastCall![0][1]).toEqual({ ...news, title: 'New title' });
    expect(change.mock.lastCall![0][0]).toEqual(terms);
    input['closePoliciesPopup']();
    expect(change).toHaveBeenCalledTimes(2);
  });

  it('closes the nested form without changing the model, including on destroy', async () => {
    const { fixture, input, store, open, edit, change } = form();
    await store.ensurePolicyEditorPopupLoaded();
    open();
    edit(0);
    const popup = fixture.debugElement.query(By.directive(PoliciesInputPopupComponent)).componentInstance;
    expect(input['policyEditorPopupOutletInputs']().popup).toEqual(store.policyEditorPopupRef());
    popup.header.onClose(new Event('close'));
    fixture.detectChanges();
    expect(store.policyEditorPopupRef()).toBeNull();
    expect(input['policyEditorPopupOutletInputs']().popup).toBeNull();
    expect(change).not.toHaveBeenCalled();
    edit(0);
    fixture.destroy();
    expect(store.policyEditorPopupRef()).toBeNull();
  });

  it('removes just the requested row and leaves the original form value intact', () => {
    const { fixture, input, change, open } = form();
    open();
    const row = input['workingRows']()[1];
    const outlet = fixture.debugElement.query(By.css('app-menu-outlet'));
    outlet.triggerEventHandler('itemSelect', { id: 'other', context: { card: row } });
    outlet.triggerEventHandler('itemSelect', { id: 'delete' });
    expect(change).not.toHaveBeenCalled();
    outlet.triggerEventHandler('itemSelect', { id: 'delete', context: { card: row } });
    expect(change).toHaveBeenCalledWith([terms]);
    change.mock.lastCall![0][0].title = 'mutated externally';
    expect(input['summaries']()[0].policy.title).toBe('Terms');
  });

  it('respects disabled and read-only state for both menus and consent', async () => {
    const { fixture, input, open, edit, store, change } = form();
    const onToggle = vi.fn();
    fixture.componentRef.setInput('config', {
      showReadOnlyPopup: true,
      approval: { enabled: true, onToggle }
    });
    input.setDisabledState(true);
    fixture.detectChanges();
    await store.ensurePolicyEditorPopupLoaded();
    open();
    const event = new Event('click', { cancelable: true });
    input['togglePolicyApproval'](news, event);
    input['togglePoliciesEnabled'](event);
    input['onPolicyRowMenuSelect']({
      id: 'delete',
      context: { card: input['workingRows']()[0] }
    } as never);
    expect(input.enabled()).toBe(true);
    expect(onToggle).not.toHaveBeenCalled();
    edit(0);
    const popup = store.policyEditorPopupRef()!;
    expect(popup).toMatchObject({ title: 'event.editor.policy.view', readOnly: true });
    const editor = fixture.debugElement.query(By.directive(PoliciesInputPopupComponent)).componentInstance;
    expect(editor.header.headerControls).toEqual([]);
    store.requestPolicyEditorPopupSave(popup.ownerId, terms);
    fixture.detectChanges();
    input.setDisabledState(false);
    store.requestPolicyEditorPopupSave(popup.ownerId, terms);
    fixture.detectChanges();
    expect(change).not.toHaveBeenCalled();
    input['togglePolicyApproval'](terms, event);
    input['togglePolicyApproval']({ ...news, id: '  ' }, event);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('enables an empty list through the menu and discards an unsaved draft when turned off', () => {
    const { fixture, input, store, change } = form([]);
    input.writeValue(null);
    input['openPolicyEditor']();
    expect(store.policyEditorPopupRef()).toBeNull();
    fixture.debugElement.query(By.css('app-menu')).triggerEventHandler('itemSelect', {});
    fixture.detectChanges();
    expect(input['panel']().enabled).toBe(false);
    input['togglePoliciesEnabled']();
    input['openPoliciesPopup']();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.event-policy-empty-state')).toBeTruthy();
    input['openPolicyEditor'](12);
    expect(store.policyEditorPopupRef()).toBeNull();
    input['openPolicyEditor']();
    expect(store.policyEditorPopupRef()).toBeTruthy();
    input['togglePoliciesEnabled']();
    expect(store.policyEditorPopupRef()).toBeNull();
    expect(input['showPoliciesPopup']).toBe(false);
    expect(change).not.toHaveBeenCalled();
  });

  it('does not replace another policy with an invalid or foreign draft', () => {
    const { fixture, store, open, edit, change } = form();
    open();
    edit(0);
    const popup = store.policyEditorPopupRef()!;
    store.requestPolicyEditorPopupClose('different');
    fixture.detectChanges();
    for (const invalid of [news, { ...terms, title: ' ' }, { ...terms, description: ' ' }]) {
      store.requestPolicyEditorPopupSave(popup.ownerId, invalid);
      fixture.detectChanges();
    }
    expect(store.policyEditorPopupRef()).toBe(popup);
    expect(change).not.toHaveBeenCalled();
  });
  it('uses configured labels and the correct fallback for empty descriptions', () => {
    const { fixture, input } = form([
      { ...terms, description: '' },
      { ...news, description: ' ' }
    ]);
    fixture.componentRef.setInput('config', {
      toggleable: false,
      title: () => 'Rules',
      subtitle: () => null,
      requiredPreview: 'Required preview',
      optionalPreview: 'Optional preview',
      requiredApprovalLabel: 'Mandatory',
      optionalPolicyLabel: 'Optional'
    });
    fixture.detectChanges();
    expect(input['panel']()).toMatchObject({
      enabled: true,
      title: 'Rules',
      toggle: null,
      subtitle: 'event.editor.policies.enabled.description'
    });
    expect(input['summaries']()).toMatchObject([
      { label: 'Mandatory', description: 'Required preview' },
      { label: 'Optional', description: 'Optional preview' }
    ]);
    expect(input['workingRows']().map(row => row.detail)).toEqual([
      'Required preview',
      'Optional preview'
    ]);
  });

  it('keeps the editor identity for an empty FormFlow value and unbinds an absent popup', () => {
    const fixture = TestBed.createComponent(PoliciesInputPopupComponent);
    const editor = fixture.componentInstance;
    fixture.componentRef.setInput('popup', {
      ownerId: 'owner',
      index: 0,
      value: terms,
      title: 'Edit',
      subtitle: '',
      zIndex: 12,
      requiredCheckboxLabel: 'Required',
      readOnly: false
    });
    fixture.detectChanges();
    editor['updateDraft'](null);
    expect(editor['draftValue']).toEqual({ id: 'terms', title: '', description: '', required: true });
    fixture.componentRef.setInput('popup', null);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-form-flow')).toBeNull();
  });

  it('assigns stable display positions and fallback labels to incomplete policies', () => {
    const records = JSON.parse(
      '[{"required":true},{"title":" ", "description":"", "id":"", "required":false}]'
    );
    const rows = EventPolicySingleRowConverter.convertList(records);
    expect(rows).toMatchObject([
      {
        id: 'policy-1',
        policyIndex: 0,
        title: 'Policy 1',
        detail: 'Attendees must approve this policy before joining.',
        badges: [{ label: 'Required approval' }]
      },
      {
        id: 'policy-2',
        policyIndex: 1,
        title: 'Policy 2',
        detail: 'Optional policy shown during join or checkout.',
        badges: [{ label: 'Optional policy' }]
      }
    ]);
    expect(EventPolicySingleRowConverter.convertList(JSON.parse('null'))).toEqual([]);
  });

  it('can remove a policy before a parent form registers its callbacks', () => {
    const fixture = TestBed.createComponent(PoliciesInputComponent);
    const input = fixture.componentInstance;
    input.writeValue([terms]);
    input['openPoliciesPopup']();
    input['onPolicyRowMenuSelect']({ id: 'delete', context: { card: input['workingRows']()[0] } } as never);
    expect(input['summaries']()).toEqual([]);
  });
});
