import { By } from '@angular/platform-browser';
import { UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { CommunityCasesStore } from '../../context/stores/community/community-cases.store';
import { WorkspaceDeploymentConfigurationService } from '../../../core/base/services/platform/workspace-deployment-configuration.service';
import { CommunityCaseQuotationsComponent } from './community-case-quotations.component';

describe('Community quotations', () => {
  const offer = { id:'first', providerAccountId:'staff', amount:20, currency:'EUR', status:'pending',
    note:'Estimate', workPolicy:'Legacy terms', refundPolicies:[{id:'p',title:'Refund'}] };
  const record = { title:'Doors', status:'open', canReviewOffers:true, canManage:true, membershipStatus:'accepted',
    members:[{accountId:'staff',name:'Alex'}], chatAccountIds:[], audienceAccountIds:[],
    support:[{accountId:'staff',status:'accepted'}], offers:[offer,{...offer,id:'next',providerAccountId:'unknown',status:'accepted'}] };
  function setup() {
    const store = {quotations:signal<any>(record), session:signal<any>({userId:'staff'}), quotationFocus:signal<string|null>(null),
      error:signal(''), busy:signal(false), command:vi.fn().mockResolvedValue(undefined), quotationCounters:()=>({all:2}),
      openChat:vi.fn(),showProviders:vi.fn()};
    const registerContext = vi.fn(()=>vi.fn());
    TestBed.configureTestingModule({providers: [
      { provide: UI_TRANSLATIONS, useValue: { revision: signal(0), translate: (key:string)=>key } },
      {provide:CommunityCasesStore,useValue:store},
      {provide:ExplanationGuideService,useValue:{popupOpen:()=>false,registerContext}},
      {provide:I18nService,useValue:{translate:(key:string)=>key}},
      {provide:WorkspaceDeploymentConfigurationService,useValue:{paymentCurrencies:()=>['EUR','USD']}}
    ]});
    const view = TestBed.runInInjectionContext(()=>new CommunityCaseQuotationsComponent()) as any;
    const event = (id:string, context:any=offer) => ({id,item:{id},context});
    return {view,store,registerContext,event};
  }

  it('keeps focus, filters, visible rows and invitation labels consistent', () => {
    const {view,store,event,registerContext} = setup();
    expect(view.config.trackBy(0,offer)).toBe('first');
    expect(view.config.cacheable.identity(offer)).toBe('first');
    expect(view.config.showGroupMarker()).toBe(false);
    expect(view.config.menuItems({})).toEqual([]);
    const row = view.rows()[0];
    expect(row.subtitle).toBe('Alex');
    expect(view.rows()[1].subtitle).toBe('');
    expect(view.config.menuItems({item:row}).map((i:any)=>i.id)).toEqual(['view','chat','edit','accept-offer','reject-offer','invite-chat']);
    const loaded = vi.fn();
    view.loadPage({pageSize:1}).subscribe(loaded);
    expect(loaded).toHaveBeenCalledWith({items:[row],total:2,nextCursor:'1'});
    view.loadPage({pageSize:1,cursor:'1'}).subscribe(loaded);
    expect(loaded).toHaveBeenLastCalledWith(expect.objectContaining({nextCursor:null}));
    const syncVisibleItems = vi.fn();
    view.list = signal({itemsSnapshot:()=>[],syncVisibleItems});
    store.quotationFocus.set('first');
    TestBed.tick();
    expect(syncVisibleItems).toHaveBeenCalledWith(view.rows(),{total:2,hasMore:false,nextCursor:null});
    expect(registerContext).toHaveBeenCalledWith('community.case.quotation.editor');
    expect(store.quotationFocus()).toBeNull();
    expect(view.editorModel().title).toBe('case.offer.view');
    expect(view.offer().workPolicies[0].description).toBe('Legacy terms');
    expect(view.offer().refundPolicies).not.toBe(offer.refundPolicies);
    view.editorModel().onAction();
    expect(store.command).not.toHaveBeenCalled();
    view.editorModel().onClose();
    const model = view.model();
    expect(model.toolbarControls[0].items[0].counter.value()).toBe(2);
    model.onMenuSelect({control:{id:'providers'}});
    expect(store.showProviders).toHaveBeenCalledWith(record);
    model.onMenuSelect({control:{id:'status'},itemSelect:{id:'pending'}});
    expect(view.query()).toEqual({filters:{status:'pending'}});
    expect(view.rows()).toHaveLength(1);
    view.action(event('chat'));
    expect(store.openChat).toHaveBeenCalledWith(record,offer.id);
    view.action(event('invite-chat'));
    expect(store.command).toHaveBeenCalledWith(record,{action:'invite-chat',memberAccountIds:['staff']},{id:'invite-chat'},'Alex');
    for (const id of ['accept-offer','reject-offer','pending-offer']) {
      view.action(event(id));
      expect(store.command).toHaveBeenLastCalledWith(record,{action:id,offerId:offer.id},{id},'Alex · 20 EUR');
    }
    model.onClose();
    expect(view.rows()).toEqual([]);
    expect(view.menu(offer)).toEqual([]);
    expect(view.model().subtitle).toBeUndefined();
    view.action(event('chat'));
    view.model().onMenuSelect({control:{id:'providers'}});
    expect(store.openChat).toHaveBeenCalledOnce();
  });

  it('shows only permitted actions and keeps accepted providers in member order', () => {
    const {view,store,event} = setup();
    const people = Array.from({length:25},(_,i)=>({accountId:String(i),name:'User '+i}));
    const support = people.map(p=>({accountId:p.accountId,status:'invited'}));
    store.quotations.set({...record,members:people,support,membershipStatus:'invited',offers:people.map(p=>({...offer,id:p.accountId})),canManage:false});
    store.session.set(null);
    const syncVisibleItems = vi.fn();
    view.list = signal({itemsSnapshot:()=>[],syncVisibleItems});
    store.quotationFocus.set('missing');
    TestBed.tick();
    expect(syncVisibleItems).toHaveBeenCalledWith(expect.any(Array),{total:25,hasMore:true,nextCursor:'20'});
    expect(view.model().headerControls[0].items[0].counter).toBe(21);
    expect(view.menu(offer).map((m:any)=>m.id)).toEqual(['view']);
    view.action(event('edit'));
    view.action(event('accept-offer'));
    view.action(event('chat',null));
    view.model().onAction();
    expect(view.editing()).toBe(false);
    expect(store.command).not.toHaveBeenCalled();
    view.action(event('view'));
    expect(view.readOnly()).toBe(true);
    store.quotations.set({...record,status:'trash',support:[]});
    expect(view.menu(offer).map((m:any)=>m.id)).toEqual(['view','chat']);
    expect(view.model().headerControls[0].items[0].layout).toBe('pill');
    expect(view.canSave()).toBe(false);
    view.action(event('unknown'));
    expect(store.command).not.toHaveBeenCalled();
  });

  it('validates amount and currency, retaining input on failure and clearing it after a successful edit', async () => {
    const {view,store,event} = setup();
    view.model().onAction();
    expect(view.editorModel().title).toBe('case.offer.create');
    expect(view.flow().steps[0].controls[1].config.items[0].checked).toBe(true);
    const draft = view.offer();
    for (const change of [{amount:NaN},{amount:-1},{currency:'eu'}]) {
      view.offer.set({...draft,...change});
      expect(view.editorModel().headerControls[0].disabled).toBe(true);
    }
    view.offer.set({...draft,amount:42});
    expect(view.editorModel().headerControls[0].disabled).toBe(false);
    store.error.set('failure');
    expect(view.model().errorMessage).toBeNull();
    view.editorModel().onAction();
    await Promise.resolve();
    expect(store.command).toHaveBeenCalledWith(record,expect.objectContaining({action:'offer',amount:42}));
    expect(view.editing()).toBe(true);
    store.error.set('');
    view.action(event('edit',{...offer,workPolicy:' '}));
    expect(view.offer().workPolicies).toEqual([]);
    expect(view.editorModel().title).toBe('case.offer.edit');
    view.editorModel().onAction();
    await Promise.resolve();
    expect(store.command).toHaveBeenLastCalledWith(record,expect.objectContaining({action:'edit-offer',offerId:'first'}));
    expect(view.editing()).toBe(false);
    expect(view.offer().amount).toBe(0);
    store.quotations.set({...record,canManage:false});
    view.editorModel().onAction();
    store.quotations.set(null);
    view.editorModel().onAction();
    expect(store.command).toHaveBeenCalledTimes(2);
  });

  it('renders the SmartList, quotation form and provider-only help in their respective states', async () => {
    const {store} = setup();
    const fixture = TestBed.createComponent(CommunityCaseQuotationsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-smart-list')).toBeTruthy();
    const list = fixture.debugElement.query(By.css('app-smart-list'));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelectorAll('single-row')).toHaveLength(2);
    });
    const row = fixture.debugElement.query(By.css('single-row'));
    const open = vi.spyOn(list.componentInstance,'openItemMenu');
    row.nativeElement.querySelector('[data-guide-field=card-actions]').click();
    expect(open).toHaveBeenCalledOnce();
    list.triggerEventHandler('menuItemSelect',{id:'edit',context:offer});
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-form-flow')).toBeTruthy();
    fixture.debugElement.query(By.css('app-form-flow')).triggerEventHandler('ngModelChange',{...offer,amount:42});
    expect(fixture.componentInstance['offer']().amount).toBe(42);
    store.quotations.set({...record, canReviewOffers:false});
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-guide-field=quotation-provider-help]')?.textContent).toContain('case.offers.provider-help');
  });
});
