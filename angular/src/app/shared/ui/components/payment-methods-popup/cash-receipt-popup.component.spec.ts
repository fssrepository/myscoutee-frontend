import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { By } from '@angular/platform-browser';
import { TestBed } from '@angular/core/testing';

import { CashReceiptPopupComponent } from './cash-receipt-popup.component';
import { ActivityInvitePopupStore } from '../../context/stores/activity/activity-invite-popup.store';
import { PaymentMethodsService } from '../../../core/base/services/payments/payment-methods.service';
import { WorkspaceDeploymentConfigurationService } from '../../../core/base/services/platform/workspace-deployment-configuration.service';

describe('Manual receipt payer and currency', () => {
  const maya = { id: 'group:homes:maya', userId: 'group:homes:maya', name: 'Maya Stone' };
  let component: any;
  let picker: { activityInvitePopup: ReturnType<typeof vi.fn>; closeActivityInvitePopup: ReturnType<typeof vi.fn>; openActivityInvitePopup: ReturnType<typeof vi.fn>; ensureAssetMemberPickerPopupLoaded: ReturnType<typeof vi.fn> };
  let payments: { recordCashReceipt: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    picker = { activityInvitePopup: vi.fn(), closeActivityInvitePopup: vi.fn(), openActivityInvitePopup: vi.fn(), ensureAssetMemberPickerPopupLoaded: vi.fn().mockResolvedValue(undefined) };
    payments = { recordCashReceipt: vi.fn().mockResolvedValue({}) };
    TestBed.configureTestingModule({ providers: [
      { provide: ActivityInvitePopupStore, useValue: picker },
      { provide: PaymentMethodsService, useValue: payments },
      { provide: WorkspaceDeploymentConfigurationService, useValue: { paymentCurrencies: () => ['EUR', 'HUF'] } },
      { provide: ExplanationGuideService, useValue: { registerContext: () => () => {} } }
    ] });
    component = TestBed.runInInjectionContext(() => new CashReceiptPopupComponent());
    component.userId = 'group:homes:alex'; component.ngOnInit();
  });
  afterEach(() => { component.ngOnDestroy(); TestBed.resetTestingModule(); });

  it('preserves the selected payer when a pending form edit emits its older snapshot', async () => {
    const pendingFormEdit = { ...component.form(), amount: 12.34, note: 'Receipt' };
    await component.selectMember({ control: { id: 'payer' } });
    picker.openActivityInvitePopup.mock.calls[0][0].onApply([maya]);
    component.form.set(pendingFormEdit);
    expect(component.popupModel().headerControls[0].items[0].disabled).toBe(false);
    await component.save();
    expect(payments.recordCashReceipt).toHaveBeenCalledWith(component.userId,
      { ...pendingFormEdit, payerUserId: maya.userId });
  });

  it('reopens the picker with its selection and disables saving after clearing it', async () => {
    component.payer.set(maya); component.form.update((form: object) => ({ ...form, amount: 10 }));
    await component.selectMember({ control: { id: 'payer' } });
    const context = picker.openActivityInvitePopup.mock.calls[0][0];
    expect(context.initialSelection).toEqual([maya]);
    context.onApply([]);
    expect(component.payer()).toBeNull();
    expect(component.popupModel().headerControls[0].items[0].disabled).toBe(true);
    await component.save(); expect(payments.recordCashReceipt).not.toHaveBeenCalled();
  });

  it('uses supported cached currencies in the standard dropdown and submits the chosen one', async () => {
    const currency = () => component.formModel().steps[0].controls.find((control: { id: string }) => control.id === 'currency');
    expect(currency()).toMatchObject({ kind: 'menu', bind: 'currency', config: { kind: 'select' } });
    expect(currency().config.items.map((item: { id: string }) => item.id)).toEqual(['EUR', 'HUF']);
    component.payer.set(maya);
    component.form.update((form: object) => ({ ...form, amount: 4500, currency: 'HUF' }));
    expect(currency().config.trigger.label).toBe('HUF');
    expect(currency().config.items.find((item: { id: string }) => item.id === 'HUF').checked).toBe(true);
    await component.save();
    expect(payments.recordCashReceipt).toHaveBeenCalledWith(component.userId,
      expect.objectContaining({ payerUserId: maya.userId, amount: 4500, currency: 'HUF' }));
  });

  it.each([
    { amount: 0 }, { amount: NaN }, { amount: 1.234 }, { amount: 1_000_000_001 },
    { currency: 'HU' }, { note: 'x'.repeat(1001) }
  ])('does not send invalid input from a stale menu action %#', async patch => {
    component.payer.set(maya);
    component.form.update((form: object) => ({ ...form, amount: 10, ...patch }));
    await component.save();
    expect(payments.recordCashReceipt).not.toHaveBeenCalled();
    expect(component.popupModel().headerControls[0].items[0].disabled).toBe(true);
  });

  it('ignores a completed submission after a profile change', async () => {
    component.payer.set(maya);
    component.form.set({ ...component.form(), amount: 42 });
    const recorded = vi.spyOn(component.recorded, 'emit');
    const closed = vi.spyOn(component.closed, 'emit');
    const pending = component.save();
    component.userId = 'another';
    await pending;
    expect(recorded).not.toHaveBeenCalled();
    expect(closed).not.toHaveBeenCalled();
  });

  it('ignores pending picker callbacks when the receipt belongs to a different profile', async () => {
    await component.selectMember({ control: { id: 'payer' } });
    component.userId = 'another';
    picker.openActivityInvitePopup.mock.calls[0][0].onApply([maya]);
    expect(component.payer()).toBeNull();
  });

  it('does not repeat a save while pending and keeps a failed draft available for retry', async () => {
    const closed = vi.spyOn(component.closed, 'emit');
    const recorded = vi.spyOn(component.recorded, 'emit');
    component.payer.set(maya);
    component.form.set({ ...component.form(), method: 'bank-transfer', currency: ' huf ', amount: 42 });
    const controls = component.formModel().steps[0].controls;
    expect(controls[0].config.trigger.icon).toBe('account_balance');
    expect(controls[1].config.trigger.label).toBe(maya.name);
    payments.recordCashReceipt.mockRejectedValueOnce(new Error('offline'));
    const pending = component.save();
    const busy = component.popupModel();
    busy.onClose();
    busy.onMenuSelect();
    component.selectMember({ control: { id: 'payer' } });
    expect(picker.openActivityInvitePopup).not.toHaveBeenCalled();
    expect(busy.headerControls[0].items[0].progress.state).toBe('loading');
    await pending;
    expect(closed).not.toHaveBeenCalled();
    expect(component.popupModel().errorMessage).toBe('payment.cash.failed');
    expect(component.popupModel().headerControls[0].items[0].palette).toBe('danger');
    await component.save();
    expect(payments.recordCashReceipt).toHaveBeenCalledTimes(2);
    expect(payments.recordCashReceipt.mock.calls[1][1]).toEqual(payments.recordCashReceipt.mock.calls[0][1]);
    expect(payments.recordCashReceipt.mock.calls[1][1]).toMatchObject({ currency: 'HUF', method: 'bank-transfer' });
    expect(recorded).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledOnce();
  });

  it('does not send or close a destroyed receipt', async () => {
    const closed = vi.spyOn(component.closed, 'emit');
    component.payer.set(maya);
    component.form.set({ ...component.form(), amount: 10 });
    component.ngOnDestroy();
    await component.save();
    expect(payments.recordCashReceipt).not.toHaveBeenCalled();
    expect(closed).not.toHaveBeenCalled();
  });

  it('discards a delayed picker load after closure and avoids duplicate loads', async () => {
    const event = { control: { id: 'payer' } };
    let finish!: () => void;
    picker.ensureAssetMemberPickerPopupLoaded.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
    const pending = component.selectMember(event);
    expect(component.loading()).toBe(true);
    component.selectMember(event);
    await component.save();
    const closed = vi.spyOn(component.closed, 'emit');
    component.popupModel().onClose();
    finish();
    await pending;
    expect(closed).toHaveBeenCalledOnce();
    expect(picker.ensureAssetMemberPickerPopupLoaded).toHaveBeenCalledOnce();
    expect(picker.openActivityInvitePopup).not.toHaveBeenCalled();
    expect(payments.recordCashReceipt).not.toHaveBeenCalled();
  });

  it('allows picker retry after a load error and never selects the recipient as payer', async () => {
    const event = { control: { id: 'payer' } };
    await component.selectMember({ control: { id: 'note' } });
    expect(picker.ensureAssetMemberPickerPopupLoaded).not.toHaveBeenCalled();
    picker.ensureAssetMemberPickerPopupLoaded.mockRejectedValueOnce(new Error('offline'));
    await component.selectMember(event);
    expect(component.loading()).toBe(false);
    expect(component.error()).toBe('payment.cash.failed');
    await component.selectMember(event);
    const first = picker.openActivityInvitePopup.mock.calls[0][0];
    first.onApply([{ userId: component.userId }]);
    expect(component.payer()).toBeNull();
    expect(component.error()).toBe('');
    await component.selectMember(event);
    first.onApply([maya]);
    expect(component.payer()).toBeNull();
    picker.activityInvitePopup.mockReturnValue(picker.openActivityInvitePopup.mock.calls[1][0]);
    component.ngOnDestroy();
    expect(picker.closeActivityInvitePopup).toHaveBeenCalledOnce();
  });

  it.each(['save', 'picker'])('ignores a late %s error after destruction', async action => {
    component.payer.set(maya);
    component.form.set({ ...component.form(), amount: 10 });
    const target = action === 'save' ? payments.recordCashReceipt : picker.ensureAssetMemberPickerPopupLoaded;
    target.mockRejectedValueOnce(new Error('offline'));
    const pending = action === 'save' ? component.save() : component.selectMember({ control: { id: 'payer' } });
    component.ngOnDestroy();
    await pending;
    expect(component.error()).toBe('');
    expect(component.busy()).toBe(false);
    expect(component.loading()).toBe(false);
  });

  it('renders the cash form without a selected member and defaults a missing method to cash', async () => {
    component.form.set({ ...component.form(), method: undefined });
    const controls = component.formModel().steps[0].controls;
    expect(controls[0].config.trigger.icon).toBe('payments');
    expect(controls[1].config.trigger.label).toBe('payment.cash.select.member');
    const fixture = TestBed.createComponent(CashReceiptPopupComponent);
    fixture.componentRef.setInput('userId', 'alex');
    fixture.detectChanges();
    const flow = fixture.debugElement.query(By.css('app-form-flow'));
    const receipt = fixture.componentInstance;
    flow.triggerEventHandler('ngModelChange', { ...receipt['form'](), amount: 25 });
    flow.triggerEventHandler('action', { control: { id: 'payer' } });
    await fixture.whenStable();
    expect(picker.openActivityInvitePopup).toHaveBeenCalledOnce();
    picker.openActivityInvitePopup.mock.calls[0][0].onApply([maya]);
    expect(receipt['form']().amount).toBe(25);
    expect(receipt['receiptRequest']()).toMatchObject({ amount: 25, payerUserId: maya.userId });
    fixture.destroy();
  });
});
