import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, expect, it, vi } from 'vitest';
import { UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { EventPromoCodePopupComponent } from './event-promo-code-popup.component';
import { EventPromoCodePopupStore } from './event-promo-code-popup.store';

describe('Checkout promo codes', () => {
  const valid = { valid:true,code:' save ',promoCode:{action:{kind:'decrease_percent',value:15}} };
  const failed = 'event.checkout.promo.verify.failed';
  const event = () => new Event('click',{cancelable:true});
  function setup() {
    const translations = {revision:signal(0),translate:(key:string)=>key,currentLanguage:()=> 'en'};
    TestBed.configureTestingModule({providers:[
      {provide:I18nService,useValue:translations},{provide:UI_TRANSLATIONS,useValue:translations}
    ]});
    const store = TestBed.inject(EventPromoCodePopupStore);
    const fixture = TestBed.createComponent(EventPromoCodePopupComponent);
    const view = fixture.componentInstance as any;
    const set = (key:string,value:unknown) => fixture.componentRef.setInput(key,value);
    const verify = vi.fn().mockResolvedValue(valid), added=vi.fn(), removed=vi.fn(), closed=vi.fn();
    view.addSelect.subscribe(added);
    view.removeSelect.subscribe(removed);
    view.closeSelect.subscribe(closed);
    set('validatePromoCode',verify);
    set('availablePromoCodes',new Map());
    set('open',true);
    fixture.detectChanges();
    const add = (context:any=view.popupModel.headerControls[0].items[0].context) => {
      const sourceEvent=event();
      view.popupModel.onMenuSelect({itemSelect:{context,sourceEvent}});
      fixture.detectChanges();
      return sourceEvent;
    };
    const request = (code:string) => {
      store.requestAddPopupVerification(view.ownerId,code);
      fixture.detectChanges();
    };
    return {store,fixture,view,set,verify,added,removed,closed,add,request,translations};
  }

  it('uses the parent index for badges and removes only the requested code', () => {
    const {fixture,view,set,removed,translations} = setup();
    expect(fixture.nativeElement.textContent).toContain('event.checkout.promo.empty');
    const kinds = ['decrease_percent','increase_percent','decrease_amount','increase_amount','set_amount'];
    const map = new Map(kinds.map((kind,i)=>['K'+i,{code:'K'+i,action:{kind,value:i===4?0:12.345}}]));
    const get = vi.spyOn(map,'get');
    set('availablePromoCodes',map);
    set('appliedPromoCodes',[...map.keys(),'UNKNOWN']);
    fixture.detectChanges();
    expect(view.promoCodeRows().map((row:any)=>row.badges[0].label))
      .toEqual(['-12.35%','+12.35%','-12.35','+12.35','= 0','event.checkout.promo.applied']);
    expect(get).toHaveBeenCalledTimes(6);
    translations.revision.set(1);
    expect(view.promoCodeRows()[5].eagerDetail).toBeNull();
    const row = fixture.debugElement.query(By.css('single-row'));
    const toggle = vi.spyOn(view.rowMenus,'toggle').mockImplementation(()=>undefined);
    row.triggerEventHandler('menuRequest',{triggerElement:row.nativeElement});
    expect(toggle).toHaveBeenCalledWith(expect.objectContaining({panelAlign:'auto'}),row.nativeElement);
    const menu = fixture.debugElement.query(By.css('app-menu-outlet'));
    for (const [id,context] of [['view',null],['delete',null],['delete',{card:{id:' '}}],['delete',{card:{id:' k1 '}}]]) {
      menu.triggerEventHandler('itemSelect',{id,context});
    }
    expect(removed).toHaveBeenCalledExactlyOnceWith('K1');
  });

  it('opens the lazy form once and passes its validated result to checkout', async () => {
    const {fixture,add,store,verify,added,view,set} = setup();
    add(null);
    add({menu:'promo-code-setup',action:'other'});
    expect(store.addPopup()).toBeNull();
    const load = vi.spyOn(store,'ensureAddPopupLoaded');
    expect(add().defaultPrevented).toBe(true);
    expect(fixture.nativeElement.querySelector('[aria-busy=true]')).toBeTruthy();
    add();
    expect(load).toHaveBeenCalledOnce();
    await store.ensureAddPopupLoaded();
    await store.ensureAddPopupLoaded();
    fixture.detectChanges();
    const child = fixture.debugElement.query(By.css('app-event-promo-code-add-popup'));
    const verifyCode = (id='promo-code-add-verify') => child.componentInstance.popupModel().onMenuSelect({itemSelect:{id,sourceEvent:event()}});
    const form = fixture.debugElement.query(By.css('app-form-flow'));
    expect(child.componentInstance.popupModel().headerControls[0].items[0].disabled).toBe(true);
    form.triggerEventHandler('ngModelChange',null);
    verifyCode();
    expect(child.componentInstance.errorMessageKey).toBe('event.checkout.promo.required');
    set('appliedPromoCodes',['OLD']);
    fixture.detectChanges();
    form.triggerEventHandler('ngModelChange',{code:' old '});
    verifyCode();
    expect(child.componentInstance.errorMessageKey).toBe('event.checkout.promo.duplicate');
    form.triggerEventHandler('ngModelChange',{code:' save '});
    verifyCode('other');
    expect(verify).not.toHaveBeenCalled();
    verifyCode();
    fixture.detectChanges();
    expect(store.addPopup()?.busy).toBe(true);
    expect(child.componentInstance.popupModel().closeOnBackdrop).toBe(false);
    child.componentInstance.popupModel().onClose(event());
    verifyCode();
    expect(verify).toHaveBeenCalledExactlyOnceWith('SAVE');
    await vi.waitFor(()=>expect(added).toHaveBeenCalledExactlyOnceWith({...valid,code:'SAVE'}));
    expect(store.addPopup()).toBeNull();
    expect(view.addPopupComponent()).toBeNull();
  });

  it('handles loading cancellation, Escape, closed windows and owner-specific actions', async () => {
    const {fixture,add,view,store,closed,set,request,verify} = setup();
    add();
    const previous = store.addPopup()!;
    view.addPopupLoadingModel.onClose(event());
    await store.ensureAddPopupLoaded();
    expect(store.addPopup()).toBeNull();
    store.updateAddPopup(previous);
    expect(store.addPopup()).toBeNull();
    request('unused');
    expect(verify).not.toHaveBeenCalled();
    add();
    store.requestAddPopupClose('different');
    fixture.detectChanges();
    expect(store.addPopup()).toBeTruthy();
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    expect(store.addPopup()).toBeNull();
    expect(closed).not.toHaveBeenCalled();
    add();
    const child = fixture.debugElement.query(By.css('app-event-promo-code-add-popup'));
    child.componentInstance.popupModel().onClose(event());
    fixture.detectChanges();
    expect(store.addPopup()).toBeNull();
    view.handleEscape(event());
    view.popupModel.onClose(event());
    expect(closed).toHaveBeenCalledTimes(2);
    set('open',false);
    fixture.detectChanges();
    view.handleEscape(event());
    add();
    expect(store.addPopup()).toBeNull();
    expect(closed).toHaveBeenCalledTimes(2);
    store.openAddPopup({...previous,ownerId:'another'});
    store.updateAddPopup(previous);
    fixture.destroy();
    expect(store.addPopup()?.ownerId).toBe('another');
  });

  it('does not reapply a delayed verification to another popup or a reopened checkout', async () => {
    const {fixture,view,add,set,request,verify,added,store,closed} = setup();
    let finish!: (value:unknown)=>void;
    verify.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
    add();
    request('save');
    request('save');
    view.handleEscape(event());
    view.addPopupLoadingModel.onClose(event());
    view.popupModel.onClose(event());
    expect(closed).not.toHaveBeenCalled();
    expect(store.addPopup()?.busy).toBe(true);
    expect(verify).toHaveBeenCalledOnce();
    set('open',false);
    fixture.detectChanges();
    set('open',true);
    add();
    finish(valid);
    await Promise.resolve();
    expect(added).not.toHaveBeenCalled();
    expect(store.addPopup()?.busy).toBe(false);
    request('retry');
    store.openAddPopup({...store.addPopup()!,ownerId:'different',busy:false});
    finish(valid);
    await Promise.resolve();
    expect(added).not.toHaveBeenCalled();
    expect(store.addPopup()?.ownerId).toBe('different');
    add();
    request('retry');
    fixture.destroy();
    finish(valid);
    await Promise.resolve();
    expect(added).not.toHaveBeenCalled();
  });

  it('recovers from missing validators, incomplete responses, and localized server errors', async () => {
    const {fixture,add,set,request,verify,store,added} = setup();
    add();
    request(' ');
    expect(store.addPopup()?.validationErrorKey).toBe(failed);
    set('validatePromoCode',null);
    fixture.detectChanges();
    request('save');
    expect(verify).not.toHaveBeenCalled();
    set('validatePromoCode',verify);
    fixture.detectChanges();
    for (const [response,key] of [[null,'event.checkout.promo.invalid'],[{valid:true,code:''},'event.checkout.promo.invalid'],
        [{valid:true,code:'SAVE'},'event.checkout.promo.invalid'],[{messageKey:' custom '},'custom']] as const) {
      verify.mockResolvedValueOnce(response);
      request('save');
      await Promise.resolve();
      expect(store.addPopup()?.validationErrorKey).toBe(key);
    }
    for (const [error,key,message] of [
      [null,failed,''],[{},failed,''],[{error:{messageKey:'nested'}},'nested',''],
      [{error:{message:'unavailable'}},'','unavailable'],[{error:{},messageKey:'top'},'top',''],
      [{message:'temporarily unavailable'},'','temporarily unavailable'],
      [{message:'A promo code is invalid or no longer active.'},'event.checkout.promo.invalid','A promo code is invalid or no longer active.']
    ]) {
      verify.mockRejectedValueOnce(error);
      request('save');
      await Promise.resolve();
      expect(store.addPopup()).toMatchObject({busy:false,validationErrorKey:key,validationError:message});
    }
    expect(added).not.toHaveBeenCalled();
  });
});
