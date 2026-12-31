import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { MYSCOUTEE_UI_PROVIDERS } from '../../../shared/ui/context/ui.providers';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { AssetsService, I18nService } from '../../../shared/core';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { AssetStore } from '../../../shared/ui/context/stores/asset/asset.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AssetEditorPopupComponent } from './asset-editor-popup.component';

function editor(stubChildren = false) {
  const save = vi.fn(async (_user, card) => card);
  const count = vi.fn();
  const dispose = vi.fn();
  const guide = vi.fn(() => dispose);
  TestBed.configureTestingModule({ providers: [
    AssetStore,
    { provide: I18nService, useValue: { revision: () => 0, translate: (text: string) => text, translateParams: (key: string) => key } },
    { provide: GroupWorkspaceContextService, useValue: { accountId: (id: string) => id } },
    { provide: ExplanationGuideService, useValue: { registerContext: guide } },
    { provide: AssetsService, useValue: { saveOwnedAsset: save } },
    { provide: ActivityStore, useValue: { signalUserAssetBucketCount: count } },
    { provide: WorkspaceUserProfileStore, useValue: {
      getActiveUserId: () => 'alice', activeUserProfile: () => ({ name: 'Alice' }), getUserProfile: () => null
    } }
  ] });
  if (stubChildren) {
    TestBed.overrideComponent(AssetEditorPopupComponent, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } });
  }
  const store = TestBed.inject(AssetStore);
  store.setActiveOwnerUserId('alice');
  const view = TestBed.runInInjectionContext(() => new AssetEditorPopupComponent()) as any;
  const form = { ...store.assetForm(), title: 'Car', city: 'Paris', category: 'Van' as const };
  const edit = { cardId: 'car', form, visibility: 'Public' as const, loading: false };
  return { view, store, form, edit, save, count, guide, dispose };
}

afterEach(() => {
  vi.useRealTimers();
  TestBed.resetTestingModule();
});

describe('Asset editor', () => {
  it('renders the selected visibility and keeps it when toggling lending policies', async () => {
    TestBed.configureTestingModule({ providers: [...MYSCOUTEE_UI_PROVIDERS, provideRouter([]), provideHttpClient()] });
    const store = TestBed.inject(AssetStore);
    const fixture = TestBed.createComponent(AssetEditorPopupComponent);
    store.openAssetEditorEdit({
      cardId: 'tent', visibility: 'Friends only', loading: false,
      form: { ...store.assetForm(), title: 'Tent', type: 'Supplies', category: 'Camping', policiesEnabled: false }
    });
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const toggle = '.event-policies-panel-head app-menu button';
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector(toggle)).toBeTruthy();
    });
    expect(root.querySelector('[data-control-id="visibility"] button')?.textContent).toContain('friends.only');
    root.querySelector<HTMLButtonElement>(toggle)!.click();
    fixture.detectChanges();
    expect(store.assetForm().policiesEnabled).toBe(true);
    expect(store.assetFormVisibility()).toBe('Friends only');
  });

  it('updates category, visibility and image signals and leaves the original form untouched', () => {
    const { view, store, form, guide, dispose } = editor();
    store.openAssetEditorCreate(form, 'first');
    TestBed.tick();
    expect(guide).toHaveBeenCalledWith('assets');
    expect(view.assetEditorPopupZIndex()).toBe(4200);
    expect(view.title).toMatch(/^add /);
    expect(view.assetImageUploadEntity()).toBe('first');
    expect(view.assetImageUploadOwnerId).toBe('alice');
    expect(view.assetCategoryMenuItems()).toContainEqual(expect.objectContaining({ id: 'Van', active: true }));
    expect(view.assetEditorPopupModel().headerControls.map((control: any) => control.id)).toEqual(['asset-editor-save']);
    const [settings, basics] = view.assetEditorFlowModel().steps;
    expect(settings.wrapControlsOnMobile).toBeFalsy();
    expect(settings.controls.map((control: any) => control.id)).toEqual(['visibility', 'category']);
    expect(basics.controls[0].id).toBe('imageUrls');
    expect(settings.controls[0].config.trigger.label).toBe('public');
    view.assetEditorFlowBinding = { ...view.assetEditorFlowBinding, category: 'Bus' };
    expect(view.assetCategoryMenuItems()).toContainEqual(expect.objectContaining({ id: 'Bus', active: true }));
    view.assetEditorFlowBinding = { ...view.assetEditorFlowBinding, visibility: settings.controls[0].config.items[1].id };
    expect(store.assetFormVisibility()).toBe('Friends only');
    expect(view.assetEditorFlowModel().steps[0].controls[0].config.trigger.label).toBe('friends.only');
    view.onAssetImageUrlsChange([' photo.jpg ', 'ignored']);
    expect(view.assetImageUrls()).toEqual(['photo.jpg']);
    expect(form).toMatchObject({ category: 'Van', imageUrl: '' });
    expect(view.assetEditorFlowBinding).toBe(view.assetEditorFlowBinding);
    view.assetEditorFlowBinding = { ...view.assetEditorFlowBinding, quantity: 3, topics: ['travel'] };
    expect(store.assetForm()).toMatchObject({ quantity: 3, topics: ['travel'] });
    view.onAssetImageUrlsChange(null);
    expect(view.assetImageUrls()).toEqual([]);
    view.assetEditorPopupModel().onClose();
    TestBed.tick();
    expect(dispose).toHaveBeenCalledOnce();
    expect(store.showAssetForm()).toBe(false);
  });

  it.each(['resolve', 'reject'])('protects the next draft when the previous save completes with %s', async outcome => {
    const { view, store, form, save, count } = editor();
    store.openAssetEditorCreate(form, 'first');
    if (outcome === 'reject') save.mockRejectedValueOnce(new Error('offline'));
    const saving = view.saveAssetCard();
    expect(view.assetEditorSaveMenuItems()[0].progress.state).toBe('loading');
    view.requestClose();
    expect(store.showAssetForm()).toBe(true);
    store.openAssetEditorCreate({ ...form, title: 'Next' }, 'second');
    store.setActiveOwnerUserId('bob');
    store.beginAssetEditorSave();
    await saving;
    expect(store.assetFormDraftId()).toBe('second');
    expect(store.assetFormSavePending()).toBe(true);
    expect(store.assetForm().title).toBe('Next');
    expect(count).not.toHaveBeenCalled();
  });

  it('saves normalized route and quantity once and leaves a replacement editor open', async () => {
    vi.useFakeTimers();
    const { view, store, edit } = editor();
    const onSave = vi.fn();
    const onChange = vi.fn();
    store.openAssetEditorEdit({ ...edit, readOnly: true, parentZIndex: 900,
      runtimeAssignment: { editable: true, quantity: 1, quantityMax: 3, onSave, onChange },
      runtimeRoute: { routes: ['A'], routeEnabled: true, editable: true }
    });
    expect(view.assetEditorPopupZIndex()).toBe(1000);
    expect(view.assetImageUploadEntity()).toBe('car');
    expect(view.assetEditorPopupModel().headerControls).toHaveLength(1);
    expect(view.canSaveRuntimeRoute()).toBe(false);
    view.onAssetEditorFlowValueChange({ runtimeRoutes: [' A ', null, '', ' B '] });
    expect(view.canSaveRuntimeRoute()).toBe(true);
    expect(view.runtimeRouteSaveMenuItems()[0].disabled).toBe(false);
    view.onAssetEditorFlowValueChange({ runtimeRoutes: ['A', 'B'], quantity: 9, title: 'Ignore' });
    expect(store.assetForm().title).toBe('Car');
    expect(onChange).toHaveBeenCalledExactlyOnceWith(3);
    const saving = view.saveRuntimeRouteAssignment();
    await view.saveRuntimeRouteAssignment();
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ quantity: 3, routeEnabled: true, routes: ['A', 'B'] });
    expect(view.runtimeRouteSaveMenuItems()[0].progress.state).toBe('loading');
    store.openAssetEditorEdit({ ...edit, cardId: 'next' });
    await vi.advanceTimersByTimeAsync(550);
    await saving;
    expect(store.editingAssetId()).toBe('next');
  });

  it('keeps unsaved assignment changes available after failure and closes after a successful retry', async () => {
    vi.useFakeTimers();
    const { view, store, edit } = editor();
    const onSave = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
    store.openAssetEditorEdit({ ...edit, readOnly: true,
      runtimeAssignment: { editable: true, quantity: 1, quantityMax: 5, onSave }
    });
    view.onAssetEditorFlowValueChange({ quantity: 2 });
    await view.saveRuntimeRouteAssignment();
    expect(store.showAssetForm()).toBe(true);
    expect(view.canSaveRuntimeRoute()).toBe(true);
    const retry = view.saveRuntimeRouteAssignment();
    await vi.advanceTimersByTimeAsync(550);
    await retry;
    expect(onSave).toHaveBeenLastCalledWith({ quantity: 2, routeEnabled: false, routes: [] });
    expect(store.showAssetForm()).toBe(false);
  });

  it('only applies edits from enabled runtime controls and keeps checkout actions scoped to the current review', () => {
    const { view, store, edit } = editor();
    expect(view.checkoutPaymentBasketItems()).toEqual([]);
    expect(view.checkoutFooterItems()).toEqual([]);
    expect(view.checkoutPaymentTimeframe()).toBe('');
    expect(view.checkoutPaymentCurrency()).toBe('USD');
    expect(view.checkoutPaymentTotal()).toBe(0);
    const onDateRangeChange = vi.fn();
    const onPaymentMethodChange = vi.fn();
    const onPolicyToggle = vi.fn();
    const onFooterItemSelect = vi.fn();
    const onClose = vi.fn();
    const dateRange = { startAt: '2031-07-14T09:00:00', endAt: '2031-07-14T12:00:00', precision: 'time' };
    const checkout = {
      sourceId: 'trip', mode: 'borrow', phase: 'review', title: 'Book car', subtitle: ' Amsterdam ',
      dateRange, dateRangeModel: {}, availableQuantity: 3, acceptedPolicyIds: ['terms'],
      pricingPreview: { totalAmount: 18, currency: ' EUR ', rows: [{ id: 'tax' }] },
      footerItems: [{ id: 'book', label: 'Book' }, { id: 'back' }], pendingFooterItemId: 'book', pendingFooterLabel: 'Working',
      onDateRangeChange, onPaymentMethodChange, onPolicyToggle, onFooterItemSelect, onClose
    };
    store.openAssetEditorEdit({ ...edit, readOnly: true, checkout: checkout as any,
      runtimeRoute: { editable: false, routeEnabled: true, routes: ['A'] },
      runtimeAssignment: { editable: false, quantity: 2, quantityMax: 3 }
    });
    const model = view.assetEditorPopupModel();
    expect(model.title).toBe('Book car');
    expect(model.headerControls).toEqual([]);
    const steps = view.assetEditorFlowModel().steps;
    expect(steps[0].id).toBe('checkout-window');
    expect(steps.some((step: any) => step.id === 'settings')).toBe(false);
    const route = steps.find((step: any) => step.id === 'runtime-route').controls[0];
    expect(route.disabled).toBe(true);
    expect(route.config.model.editable()).toBe(false);
    expect(route.config.model.enabled()).toBe(true);
    expect(route.config.model.parentZIndex()).toBe(4200);
    expect(view.assetEditorFlowBinding.checkoutDateRange).toEqual(dateRange);
    view.onAssetEditorFlowValueChange({ quantity: 1, runtimeRoutes: ['B'], checkoutDateRange: dateRange });
    expect(store.assetForm().quantity).toBe(2);
    expect(store.assetFormRuntimeRoute()?.routes).toEqual(['A']);
    expect(onDateRangeChange).not.toHaveBeenCalled();
    const later = { ...dateRange, endAt: '2031-07-14T15:00:00' };
    view.onAssetEditorFlowValueChange({ checkoutDateRange: later });
    expect(onDateRangeChange).toHaveBeenCalledExactlyOnceWith(later);
    expect(view.checkoutPaymentBasketItems()).toMatchObject([{ title: 'Car', amount: 18, currency: 'EUR', detail: 'quantity: 2' }]);
    expect(view.checkoutPaymentPricingRows()).toEqual([{ id: 'tax' }]);
    expect(view.checkoutPaymentTotal()).toBe(18);
    expect(view.checkoutPaymentContextTitle()).toBe('Amsterdam');
    expect(view.checkoutPaymentContextMeta()).toBe('Paris');
    expect(view.assetPoliciesInputConfig.approval.enabled()).toBe(true);
    expect(view.assetPoliciesInputConfig.approval.acceptedPolicyIds()).toEqual(['terms']);
    view.assetPoliciesInputConfig.approval.onToggle('terms');
    view.onCheckoutPaymentMethodChange({ id: 'card' });
    expect(onPaymentMethodChange).toHaveBeenCalledWith({ id: 'card' });
    const action = { id: 'book', sourceEvent: new Event('click') };
    expect(view.checkoutFooterItems()).toHaveLength(2);
    view.onCheckoutFooterItemSelect(action);
    store.setAssetEditorCheckoutPending(true);
    expect(view.checkoutFooterItems()).toMatchObject([
      { disabled: true, label: 'Working', progress: { state: 'loading' } }, { disabled: true }
    ]);
    view.onCheckoutFooterItemSelect(action);
    view.toggleCheckoutPolicy('other');
    expect(onPolicyToggle).toHaveBeenCalledExactlyOnceWith('terms');
    expect(onFooterItemSelect).toHaveBeenCalledExactlyOnceWith('book', action.sourceEvent);
    model.onClose();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('requires an address for accommodation, rejects empty inputs and publishes only valid saves', async () => {
    const { view, store, form, save } = editor();
    store.openAssetEditorCreate({ ...form, type: 'Accommodation', category: undefined, routes: [] }, 'room');
    const flow = view.assetEditorFlowModel();
    expect(flow.steps.flatMap((step: any) => step.controls)).toContainEqual(
      expect.objectContaining({ id: 'routeLocation', required: true }));
    expect(view.assetEditorSaveMenuItems()[0].disabled).toBe(true);
    view.submitForm();
    expect(save).not.toHaveBeenCalled();
    view.onAssetEditorFlowValueChange({ title: 'Room', routeLocation: ' Central ', imageUrls: [] });
    expect(store.assetForm().routes).toEqual(['Central']);
    expect(view.assetEditorSaveMenuItems()[0].disabled).toBe(false);
    store.setAssetEditorLoading(true);
    view.onAssetEditorFlowValueChange({ title: 'Late' });
    expect(view.assetEditorSaveMenuItems()[0].disabled).toBe(true);
    expect(store.assetForm().title).toBe('Room');
    store.setAssetEditorLoading(false);
    view.assetEditorFlowBinding = { ...view.assetEditorFlowBinding, visibility: 'Invitation only' };
    expect(view.assetEditorFlowModel().tone).toBe('orange');
    view.onAssetEditorFlowValueChange({ quantity: 0 });
    await view.saveAssetCard();
    expect(save).not.toHaveBeenCalled();
    view.onAssetEditorFlowValueChange({ quantity: 1, imageUrls: ['  ', 'a.jpg'] });
    expect(store.assetForm().imageUrl).toBe('a.jpg');
    await view.saveAssetCard();
    expect(save).toHaveBeenCalledExactlyOnceWith('alice', expect.objectContaining({
      type: 'Accommodation', visibility: 'Invitation only', city: 'Central'
    }));
  });

  it('keeps read-only stock and routes unchanged while a save is pending', () => {
    const { store, view, edit } = editor();
    store.openAssetEditorEdit({ ...edit, readOnly: true,
      runtimeAssignment: { quantityReadOnly: true, editable: true, quantity: 2, quantityMax: 3 },
      runtimeRoute: { editable: true, routes: ['A'], routeEnabled: false }
    });
    const steps = view.assetEditorFlowModel().steps;
    const route = steps.find((step: any) => step.id === 'runtime-route').controls[0];
    const config = route.config.model;
    expect(config.editable()).toBe(true);
    expect(config.stopCountLabel(1)).toMatch(/one/);
    expect(config.stopCountLabel(2)).toMatch(/many/);
    config.onEnabledChange(true);
    expect(config.enabled()).toBe(true);
    view.onAssetEditorFlowValueChange({ quantity: 1 });
    expect(store.assetForm().quantity).toBe(2);
    store.beginAssetEditorRuntimeAssignmentSave();
    view.onAssetEditorFlowValueChange({ runtimeRoutes: ['changed'] });
    expect(store.assetFormRuntimeRoute()?.routes).toEqual(['A']);
    expect(view.assetEditorPopupModel().headerControls[0].items[0].disabled).toBe(true);
  });

  it('keeps the previous form when an edited card is not in the local catalog and the server fails', async () => {
    const { store, view, edit, save } = editor();
    store.openAssetEditorEdit(edit);
    expect(view.title).toMatch(/^edit /);
    save.mockRejectedValueOnce(new Error('offline'));
    await view.saveAssetCard();
    expect(store.assetCards()).toEqual([]);
    expect(store.assetFormSavePending()).toBe(false);
    expect(store.showAssetForm()).toBe(true);
    await view.saveAssetCard();
    expect(store.findAsset('car')?.title).toBe('Car');
    expect(store.showAssetForm()).toBe(false);
  });

  it('opens the actual popup with its loading indicator and releases it on close', () => {
    const { store, edit } = editor();
    const fixture = TestBed.createComponent(AssetEditorPopupComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-popup')).toBeNull();
    store.openAssetEditorEdit({ ...edit, loading: true });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-indicator')).toBeTruthy();
    store.closeAssetEditor();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-popup')).toBeNull();
  });

  it('switches the editor template from loading through review to payment and closes cleanly', () => {
    const { store, edit, guide } = editor(true);
    const fixture = TestBed.createComponent(AssetEditorPopupComponent);
    const root = fixture.nativeElement as HTMLElement;
    const detect = () => {
      fixture.componentRef.changeDetectorRef.markForCheck();
      fixture.detectChanges();
    };
    detect();
    expect(root.querySelector('app-popup')).toBeNull();
    store.openAssetEditorEdit({ ...edit, loading: true, readOnly: true });
    detect();
    expect(root.querySelector('[aria-busy]')).toBeTruthy();
    store.setAssetEditorLoading(false);
    detect();
    expect(root.querySelector('app-form-flow')).toBeTruthy();
    root.querySelector('app-form-flow')!.dispatchEvent(new CustomEvent('ngModelChange'));
    const checkout = {
      title: 'Review', sourceId: 'trip', mode: 'borrow', phase: 'review', dateRange: {}, dateRangeModel: {},
      pricingPreview: { totalAmount: 0, rows: [] }, acceptedPolicyIds: [], footerItems: []
    };
    store.setAssetEditorCheckoutState(checkout as any);
    detect();
    expect(guide).toHaveBeenCalledWith('assets.checkout');
    expect(root.querySelector('app-payment-refund-policy')).toBeNull();
    store.setAssetEditorCheckoutState({ ...checkout, phase: 'payment', error: 'Declined',
      pricingPreview: { totalAmount: 7 }, footerItems: [{ id: 'retry' }] } as any);
    detect();
    expect(root.querySelector('app-form-flow')).toBeNull();
    expect(root.querySelector('app-payment-refund-policy')).toBeTruthy();
    expect(root.querySelector('app-event-payment-input')).toBeTruthy();
    expect(root.querySelector('.asset-editor-checkout-error')?.textContent).toContain('Declined');
    expect(root.querySelector('app-menu')).toBeTruthy();
    fixture.destroy();
  });

  it('tracks signals for all editor menus while loading and during a save', async () => {
    const { view, store, form, save } = editor();
    expect(view.assetPricingEditorConfig.runtimePreview()).toBeNull();
    expect(view.assetPoliciesInputConfig.approval.acceptedPolicyIds()).toEqual([]);
    expect(view.assetPoliciesInputConfig.approval.disabled()).toBe(false);
    expect(view.assetImageUploadEntity()).toBe('asset-draft');
    expect(view.checkoutPaymentPricingRows()).toEqual([]);
    expect(view.checkoutPaymentContextTitle()).toBe('');
    store.openAssetEditorCreate({ ...form, type: 'Supplies', category: 'Camping', imageUrl: 'camp.jpg' }, 'kit');
    const trigger = view.assetCategoryMenuTrigger();
    expect(trigger.palette).toBe('brown');
    expect(trigger.disabled()).toBe(false);
    expect(view.assetLocationInputConfig.routeStops()).toEqual([]);
    expect(view.assetEditorFlowBinding.routeLocation).toBe('');
    expect(view.assetImageUrls()).toEqual(['camp.jpg']);
    store.setAssetEditorImageUrl('');
    expect(view.assetImageUrls()).toEqual([]);
    view.onAssetEditorMenuSelect({});
    store.setAssetEditorLoading(true);
    expect(trigger.disabled()).toBe(true);
    view.assetEditorFlowBinding = { ...view.assetEditorFlowBinding, visibility: 'Friends only' };
    expect(store.assetFormVisibility()).toBe('Public');
    store.setAssetEditorLoading(false);
    const popup = view.assetEditorPopupModel();
    const item = popup.headerControls[0].items[0];
    expect(item.id).toBe('asset-editor-save');
    popup.onMenuSelect({ itemSelect: { id: item.id, item, context: item.context, sourceEvent: new Event('click') } });
    expect(trigger.disabled()).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    view.submitForm();
    expect(save).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(store.showAssetForm()).toBe(false));
    store.openAssetEditorEdit({ cardId: 'kit', form, visibility: 'Public', loading: false, readOnly: true });
    expect(trigger.disabled()).toBe(true);
    expect(view.assetEditorPopupModel().headerControls).toEqual([]);
    const [basics, details] = view.assetEditorFlowModel().steps;
    expect(basics.id).toBe('basics');
    expect(details.controls).toContainEqual(expect.objectContaining({ id: 'category', disabled: true }));
    view.submitForm();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('supports local drafts without an owner and ignores responses after switching accounts', async () => {
    const { view, store, form, edit, save } = editor();
    const profile = TestBed.inject(WorkspaceUserProfileStore);
    vi.spyOn(profile, 'getActiveUserId').mockReturnValue('');
    store.setActiveOwnerUserId('');
    expect(view.assetImageUploadOwnerId).toBe('');
    store.openAssetEditorCreate(form, 'kit');
    await view.saveAssetCard();
    expect(store.findAsset('kit')).toMatchObject({ title: 'Car' });
    store.openAssetEditorEdit({ ...edit, cardId: 'kit' });
    await view.saveAssetCard();
    expect(save).not.toHaveBeenCalled();
    store.setActiveOwnerUserId('alice');
    store.openAssetEditorEdit(edit);
    const pending = view.saveAssetCard();
    store.setActiveOwnerUserId('bob');
    await pending;
    expect(store.findAsset('car')).toBeNull();
  });

  it('handles partial checkout data and a pending footer action without custom labels', () => {
    const { view, store, edit } = editor();
    const checkout = {
      sourceId: 'new', title: 'Book', phase: 'review', dateRange: {}, dateRangeModel: {},
      acceptedPolicyIds: [], pricingPreview: { currency: ' ' }, footerItems: [{ id: 'buy', label: 'Buy' }]
    };
    store.openAssetEditorEdit({ ...edit, form: { ...edit.form, title: '', city: '' }, checkout: checkout as any });
    store.setAssetEditorCheckoutPending(true);
    expect(view.checkoutPaymentBasketItems()).toMatchObject([{ title: 'asset', detail: 'quantity: 1', amount: 0, currency: 'USD' }]);
    expect(view.checkoutFooterItems()).toEqual([{ id: 'buy', label: 'Buy', disabled: true }]);
    store.setAssetEditorCheckoutState({ ...checkout, pendingFooterItemId: 'buy' } as any);
    expect(view.checkoutFooterItems()[0]).toMatchObject({ label: 'Buy', disabled: true, progress: { state: 'loading' } });
  });

  it('keeps normalized quantities stable when the form echoes the same value', () => {
    const { view, store, edit } = editor();
    const onChange = vi.fn();
    store.openAssetEditorEdit({ ...edit, readOnly: true, runtimeAssignment: {
      quantity: 3, quantityMax: 3, editable: true, onChange, onSave: vi.fn()
    } });
    view.onAssetEditorFlowValueChange({ quantity: 9 });
    expect(onChange).not.toHaveBeenCalled();
    expect(view.canSaveRuntimeRoute()).toBe(false);
    view.onAssetEditorMenuSelect({ context: { menu: 'runtime-route-save' } });
    expect(store.assetFormSavePending()).toBe(false);
  });

  it('retains the policy toggle across partial input, cleans incomplete drafts and ignores a late save click', async () => {
    const { view, store, form, save } = editor();
    store.openAssetEditorCreate({ ...form, policiesEnabled: true, policies: [{ id: 'terms' } as any] }, 'draft');
    view.onAssetEditorFlowValueChange(null);
    expect(store.assetForm().policiesEnabled).toBe(true);
    view.onAssetEditorFlowValueChange({ imageUrls: [null, ' icon '], topics: [null, 'cycling'], policiesEnabled: false });
    expect(store.assetForm()).toMatchObject({ imageUrl: 'icon', topics: ['', 'cycling'], policiesEnabled: false });
    expect(view.assetEditorFlowBinding.policies[0]).not.toBe(store.assetForm().policies?.[0]);
    store.closeAssetEditor();
    await view.saveAssetCard();
    expect(save).not.toHaveBeenCalled();
    const incomplete = { type: 'Transport', routes: [], capacityTotal: 0 };
    store.openAssetEditorCreate(incomplete as any, 'empty');
    expect(view.assetImageUrls()).toEqual([]);
    view.onAssetEditorFlowValueChange({ routes: ['A'], capacityTotal: 'invalid' });
    expect(store.assetForm()).toMatchObject({
      title: '', subtitle: '', city: '', details: '', sourceLink: '', imageUrl: '', routes: ['A'], capacityTotal: 0
    });
    expect(view.assetEditorSaveMenuItems()[0].disabled).toBe(true);
    store.openAssetEditorEdit({ cardId: 'old', visibility: 'Public', loading: false, form: incomplete as any,
      checkout: { title: '', sourceId: 'trip', pricingPreview: {}, acceptedPolicyIds: [], dateRangeModel: {} } as any });
    expect(view.checkoutPaymentContextMeta()).toBe('');
    expect(view.checkoutPaymentBasketItems()[0].title).toBe('asset');
  });
});
