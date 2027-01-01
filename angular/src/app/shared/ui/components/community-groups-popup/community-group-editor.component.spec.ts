import { signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { FORM_FLOW_CONTROLS, FormFlowComponent, UI_IMAGE_UPLOAD, UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { TestBed } from '@angular/core/testing';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { GroupWorkspaceContextService } from '../../../core/base/services/groups/group-workspace-context.service';
import { CommunityGroupsStore } from '../../context/stores/community/community-groups.store';
import { MYSCOUTEE_FORM_FLOW_CONTROLS } from '../core/form/flow/form-flow-controls';
import { CommunityGroupEditorComponent } from './community-group-editor.component';

function editor(kind = 'work') {
  const store = { openUserId: signal<string | null>('alex'), error: signal(''), busy: signal(false), save: vi.fn(), closeEditor: vi.fn() };
  const unregister = vi.fn();
  const registerContext = vi.fn(() => unregister);
  TestBed.configureTestingModule({ providers: [
    { provide: FORM_FLOW_CONTROLS, useValue: {
      renderers: {
        'group-mode': MYSCOUTEE_FORM_FLOW_CONTROLS.renderers['group-mode'],
        'group-members': MYSCOUTEE_FORM_FLOW_CONTROLS.renderers['group-members']
      }
    } },
    { provide: UI_IMAGE_UPLOAD, useValue: {} },
    { provide: UI_TRANSLATIONS, useExisting: I18nService },
    { provide: CommunityGroupsStore, useValue: store },
    { provide: GroupWorkspaceContextService, useValue: { groupType: () => kind } },
    { provide: ExplanationGuideService, useValue: { registerContext } },
    { provide: I18nService, useValue: { translate: (key: string) => key, translateParams: (key: string) => key, currentLanguage: () => 'en', revision: signal(1) } }
  ] });
  const fixture = TestBed.createComponent(CommunityGroupEditorComponent);
  const view = fixture.componentInstance as any;
  const toggle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return vi.waitFor(() => {
      const input = fixture.nativeElement.querySelector('app-group-members-input [role="switch"]') as HTMLInputElement;
      expect(input).toBeTruthy();
      return input;
    });
  };
  const select = (id: string, value?: string) => view.popupModel().onMenuSelect({ control: { id }, itemSelect: { id: value } });
  const action = (id: string) => view.action({sourceEvent: {id}});
  return { fixture, view, toggle, select, action, store, registerContext, unregister };
}

describe('Community group editor', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('binds the mode switch to the new Community subgroup without changing the product', async () => {
    const {fixture,view,store,select}=editor('community');
    const mode=()=>view.flowModel().steps[0].controls[0];
    expect(view.form().policy.memberMatching).toBe(true);
    view.form.set({...view.form(),name:'Local'});
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const slider = () => fixture.nativeElement.querySelector('app-group-mode-input input') as HTMLInputElement;
    await vi.waitFor(() => expect(slider()?.getAttribute('aria-valuetext')).toBe('groups.home.matching'));
    expect(slider().value).toBe('0');
    select('save');
    expect(store.save).toHaveBeenCalledWith(expect.objectContaining({groupType:'community',policy:expect.objectContaining({memberMatching:true})}));
    slider().value = '1';
    slider().dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(slider().getAttribute('aria-valuetext')).toBe('groups.home.voting');
    select('save');
    expect(store.save).toHaveBeenLastCalledWith(expect.objectContaining({policy:expect.objectContaining({memberMatching:false})}));
    view.form.set({...view.form(),id:'group'});
    expect(mode().disabled).toBe(true);
  });

  it('switches Open or Blind Group inline without changing access or category', async () => {
    const { fixture, view, toggle, select, store } = editor();
    const input = await toggle();
    const label = input.closest('label')!;
    expect(input.checked).toBe(true);
    expect(label.textContent).toContain('groups.show.members');
    expect(label.querySelector('mat-icon')?.textContent).toBe('visibility');
    select('save');
    expect(store.save).not.toHaveBeenCalled();
    label.click();
    fixture.detectChanges();
    expect(input.checked).toBe(false);
    expect(label.textContent).toContain('groups.hide.members');
    expect(label.querySelector('mat-icon')?.textContent).toBe('visibility_off');
    expect(label.closest('section')!.childElementCount).toBe(1);
    expect(view.form()).toMatchObject({ visibility: 'private', category: 'friends', hideMembers: true });
    view.form.set({ ...view.form(), name: 'Friends', visibility: 'public' });
    select('save');
    expect(store.save).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Friends', groupType: 'work', visibility: 'public', userId: 'alex', hideMembers: true, imageUrl: null
    }));
    view.popupModel().onClose();
    expect(store.closeEditor).toHaveBeenCalledOnce();
  });

  it('shows disabled settings and required profile fields only while the group is read-only', async () => {
    const { fixture, toggle } = editor();
    fixture.componentRef.setInput('group', {
      id: 'existing', name: 'Friends', visibility: 'public', hideMembers: false,
      policy: { enabled: true, requiredFields: [] }
    });
    const host: HTMLElement = fixture.nativeElement;
    for (const readOnly of [true, false]) {
      fixture.componentRef.setInput('readOnly', readOnly);
      const members = await toggle();
      expect(members.checked).toBe(true);
      expect(members.disabled).toBe(readOnly);
      const panel = getComputedStyle(members.closest('section')!);
      expect(Number(panel.opacity || 1)).toBe(readOnly ? 0.66 : 1);
      expect(panel.filter || 'none').toBe(readOnly ? 'saturate(0.66)' : 'none');
      expect(getComputedStyle(members.closest('label')!).cursor).toBe(readOnly ? 'default' : 'pointer');
      for (const selector of [
        '[data-control-id="visibility"] button',
        '[data-control-id="category"] button',
        '[data-step-id="policy"] .form-flow__group-header button'
      ]) {
        expect(host.querySelector<HTMLButtonElement>(selector)?.disabled, selector).toBe(readOnly);
      }
      expect(host.querySelector<HTMLButtonElement>('[data-control-id="rules-open"] button')?.disabled).toBe(false);
      const styles = getComputedStyle(host);
      for (const prefix of ['--app-menu-disabled', '--app-menu-on-off-disabled']) {
        expect(styles.getPropertyValue(prefix + '-opacity')).toBe('');
        expect(styles.getPropertyValue(prefix + '-filter')).toBe('');
      }
    }
  });

  it('preserves the group in read-only mode and hides actions while loading', async () => {
    const { fixture, view, toggle, select, store } = editor();
    fixture.componentRef.setInput('group', { id: 'existing', name: 'Private', imageUrl: 'existing.png', hideMembers: true });
    fixture.componentRef.setInput('readOnly', true);
    view.ngOnChanges();
    expect(view.popupModel().title).toBe('groups.edit');
    const input = await toggle();
    expect(input.disabled).toBe(true);
    expect(input.checked).toBe(false);
    input.click();
    select('visibility', 'public');
    select('save');
    expect(view.form()).toMatchObject({ hideMembers: true, visibility: 'private', images: ['existing.png'] });
    expect(store.save).not.toHaveBeenCalled();
    expect(view.flowModel().steps.map((s: {id: string}) => s.id)).toEqual(['settings', 'basics', 'policy']);
    fixture.componentRef.setInput('loading', true);
    expect(view.popupModel().headerControls).toEqual([]);
  });

  it('applies optional profile rules only on Done and restores the group guide on close', () => {
    const { view, action, registerContext, unregister } = editor();
    view.ngOnInit();
    const available = view.policyFlowModel().steps.flatMap((step: {controls: unknown[]}) => step.controls);
    const field = available[0].id;
    view.form.set({ ...view.form(), policy: { ...view.form().policy, enabled: true } });
    action('rules-open');
    expect(registerContext).toHaveBeenLastCalledWith('community.group.policy');
    view.policyDraft.set({ fields: [field] });
    expect(view.policyFlowModel().steps.flatMap((s: any) => s.controls)[0].config.items[0].checked).toBe(true);
    view.policyPopupModel().onClose();
    expect(view.form().policy.requiredFields).toEqual([]);
    action('rules-open');
    view.policyDraft.set({ fields: [field] });
    view.policyPopupModel().onMenuSelect();
    expect(view.flowModel().steps[2].controls[1].config.rows).toEqual([expect.objectContaining({ label: field })]);
    expect(view.policyDraft()).toBeNull();
    expect(registerContext).toHaveBeenLastCalledWith('community.group.editor');
    action('rules-open');
    expect(view.policyDraft().fields).toEqual([field]);
    view.ngOnDestroy();
    expect(unregister).toHaveBeenCalledTimes(registerContext.mock.calls.length);
  });

  it('passes form and rule changes through both popups and preserves saved policies', async () => {
    const { view, fixture, store, select } = editor();
    store.openUserId.set(null);
    fixture.componentRef.setInput('group', {
      id: 'existing', name: 'Group', groupType: 'dating',
      policy: { enabled: true, requiredFields: [], policiesEnabled: true, policies: [{ id: 'rule', title: 'Conduct' }] }
    });
    fixture.detectChanges();
    await fixture.whenStable();
    const flow = fixture.debugElement.query(By.directive(FormFlowComponent));
    expect(view.form().userId).toBe('');
    expect(view.flowModel().steps.at(-1).id).toBe('policies');
    flow.triggerEventHandler('ngModelChange', { ...view.form(), name: 'Friends', images: ['image'] });
    expect(view.form().name).toBe('Friends');
    flow.triggerEventHandler('action', { sourceEvent: { id: 'rules-open' } });
    fixture.detectChanges();
    const rules = fixture.debugElement.queryAll(By.directive(FormFlowComponent))[1];
    const fields = view.policyFlowModel().steps.flatMap((step: any) => step.controls);
    rules.triggerEventHandler('ngModelChange', { fields: [fields[0].id] });
    view.policyPopupModel().onMenuSelect();
    expect(view.form().policy.requiredFields).toEqual([fields[0].id]);
    const current = view.flowModel();
    view.form.set({ ...view.form(), policy: structuredClone(view.form().policy) });
    expect(view.flowModel()).toBe(current);
    view.form.set({ ...view.form(), policy: { ...view.form().policy, requiredFields: [fields[1].id] } });
    expect(view.flowModel().steps[2].controls[1].config.rows[0].label).toBe(fields[1].id);
    view.policyPopupModel().onMenuSelect();
    select('save');
    expect(store.save).toHaveBeenCalledWith(expect.objectContaining({ groupType: 'dating', imageUrl: 'image' }));
    store.busy.set(true);
    expect(view.popupModel().headerControls.at(-1).items[0]).toMatchObject({ disabled: true, progress: { state: 'loading' } });
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();
    expect(flow.componentInstance.disabled).toBeTruthy();
  });

  it('does not apply pending rule changes after the editor becomes read-only', () => {
    const { fixture, view, action } = editor();
    action('rules-open');
    view.policyDraft.set({ fields: ['field'] });
    fixture.componentRef.setInput('readOnly', true);
    view.policyPopupModel().onMenuSelect();
    expect(view.form().policy.requiredFields).toEqual([]);
  });
});
