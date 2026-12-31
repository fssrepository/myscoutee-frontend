import { By } from '@angular/platform-browser';
import { UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { PaymentMethodsService } from '../../../core/base/services/payments/payment-methods.service';
import { CommunityCasesStore } from '../../context/stores/community/community-cases.store';
import { CommunityCaseBoardComponent } from './community-case-board.component';

function setup() {
  const members = Array.from({ length: 300 }, (_, id) => ({ accountId: String(id), name: 'Provider ' + id }));
  const offers = members.map(({ accountId }) => ({
    id: accountId, providerAccountId: accountId, amount: 10, currency: 'EUR', note: '', status: 'accepted'
  }));
  const boardTasks = members.map(({ accountId }, i) => ({
    id: accountId, title: 'Task ' + i, status: i === 299 ? 'deleted' : 'todo',
    dependsOnIds: [], offerIds: [accountId], assigneeAccountIds: [accountId]
  }));
  const board = signal<any>({ members, offers, boardTasks, status: 'open', canManage: true });
  const store = { board, busy: signal(false), error: signal(''), closeBoard: vi.fn(), openQuotations:vi.fn(), openMemberProfile:vi.fn(),
    chooseTaskMembers:vi.fn(),showTaskMembers:vi.fn(),command:vi.fn().mockResolvedValue(undefined) };
  TestBed.configureTestingModule({ providers: [
      { provide: UI_TRANSLATIONS, useValue: { revision: signal(0), translate: (key:string)=>key } },
    { provide: CommunityCasesStore, useValue: store },
    { provide: PaymentMethodsService, useValue: { displayTotal: () => ({ amount: 10, currency: 'EUR' }) } },
    { provide: ExplanationGuideService, useValue: { popupOpen: () => false, registerContext: () => () => {} } },
    { provide: I18nService, useValue: { translate: (key: string) => key, currentLanguage: () => 'en' } }
  ] });
  const fixture = TestBed.createComponent(CommunityCaseBoardComponent);
  const view = fixture.componentInstance as any;
  return { fixture, view, store, board, members, offers, boardTasks };
}

describe('Community board selections', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('uses the current board for providers, selection labels, task dependencies and stage rows', () => {
    const { view, board, members, offers, boardTasks } = setup();
    const scans = [vi.spyOn(members, 'find'), vi.spyOn(offers, 'find'), vi.spyOn(boardTasks, 'find')];
    view.task.set({ ...boardTasks[0], dependsOnIds: ['299'], offerIds: ['299'] });
    view.toggleOffer('299');
    view.toggleOffer('absent');
    view.toggleDependency('299');
    const basket = (model: any) => model.headerControls[0].items[0].items;
    expect(basket(view.offerSelectionModel())).toMatchObject([{ label: 'Provider 299 · 10 EUR' }]);
    expect(basket(view.dependencyModel())).toMatchObject([{ label: 'Task 299' }]);
    expect(view.taskFlow().steps.find((step: any) => step.id === 'offers').controls[0].config.items[0].title)
      .toBe('Provider 299');
    expect(view.offerRows()[299].subtitle).toBe('Provider 299');
    const loaded = vi.fn();
    view.columns[2].load().subscribe(loaded);
    expect(loaded).toHaveBeenCalledWith(expect.objectContaining({ total: 1, items: [expect.objectContaining({ id: '299' })] }));
    expect(scans.every(scan => scan.mock.calls.length === 0)).toBe(true);
    board.set({ ...board(), offers: [], boardTasks: [] });
    expect(basket(view.offerSelectionModel())).toMatchObject([{ label: '' }]);
    expect(basket(view.dependencyModel())).toMatchObject([{ label: '' }]);
    view.columns[2].load().subscribe(loaded);
    expect(loaded).toHaveBeenLastCalledWith({ items: [], total: 0, nextCursor: null });
  });

  it('renders the task, offer and dependency pickers with the shared SmartLists', async () => {
    const {fixture,view,board,offers,boardTasks} = setup();
    board.set({...board(),title:'Meter',offers:offers.slice(0,2),boardTasks:boardTasks.slice(0,3)});
    fixture.detectChanges();
    view.task.set(boardTasks[0]);
    view.offerSelection.set(['0']);
    view.dependencySelection.set(['2']);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('app-smart-list').length).toBeGreaterThanOrEqual(3);
    const form = fixture.debugElement.query(By.css('app-form-flow'));
    form.triggerEventHandler('ngModelChange',{...view.taskForm(),title:'Changed'});
    form.triggerEventHandler('action',{control:{id:'members'}});
    expect(view.task().title).toBe('Changed');
    const offerList = fixture.debugElement.query(By.css('[data-guide-field=board-offer-selection]'));
    const dependencies = fixture.debugElement.query(By.css('[data-guide-field=board-dependency-selection]'));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(offerList.queryAll(By.css('app-text-card'))).toHaveLength(2);
      expect(dependencies.queryAll(By.css('app-text-card'))).toHaveLength(2);
      expect(fixture.nativeElement.querySelector('.case-board-column')).toBeTruthy();
    });
    offerList.query(By.css('app-text-card')).triggerEventHandler('selectionToggle');
    dependencies.query(By.css('app-text-card')).triggerEventHandler('selectionToggle');
    offerList.triggerEventHandler('menuItemSelect',{context:offers[0]});
    const column = fixture.debugElement.query(By.css('.case-board-column app-smart-list'));
    column.triggerEventHandler('menuItemSelect',{id:'task-view',context:boardTasks[1]});
    expect(view.task().id).toBe('1');
    board.set(null);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-popup')).toBeNull();
  });

  it('updates only the current task assignees and ignores obsolete picker results', () => {
    const {view,board,boardTasks,store} = setup();
    const context = boardTasks[0];
    board.set({...board(),id:'current',version:1});
    view.taskAction({id:'task-members',context});
    const apply = store.chooseTaskMembers.mock.calls[0][2];
    const changed = {...context,title:'Changed',status:'done'};
    board.set({...board(),version:2,boardTasks:[changed]});
    apply(['2']);
    expect(store.command).toHaveBeenCalledWith(board(),{action:'save-board-task',task:{...changed,assigneeAccountIds:['2']}});
    board.set({...board(),canManage:false});
    apply([]);
    board.set({...board(),canManage:true,boardTasks:[]});
    apply([]);
    board.set({...board(),id:'other',boardTasks:[context]});
    apply([]);
    board.set(null);
    apply([]);
    expect(store.command).toHaveBeenCalledOnce();
  });

  it('groups dated and unpriced work with converted prices and dependencies', () => {
    const {view,board,boardTasks} = setup();
    const [one,two,three] = boardTasks;
    const startAtIso = '2027-01-03T11:00:00Z';
    const endAtIso = '2027-01-03T12:00:00Z';
    view.paymentMethods.displayTotal = vi.fn().mockReturnValueOnce({amount:null,currency:'USD'}).mockReturnValue({amount:42,currency:'EUR',converted:true});
    board.set({...board(),boardTasks:[{...one,startAtIso,dependsOnIds:['1','missing'],assigneeAccountIds:['absent']},
      {...two,status:'in-progress',startAtIso,endAtIso},{...three,status:'done',offerIds:undefined}]});
    const rows = view.rowsByStage();
    expect(rows.todo[0]).toMatchObject({badge:{label:'— USD'},meta:''});
    expect(rows.todo[0].detail[0]).toContain(two.title);
    expect(rows['in-progress'][0].badge.label).toBe('≈ 42 EUR');
    expect(rows['in-progress'][0].subtitle).toBeTruthy();
    expect(rows.done[0].badge.label).toBe('');
    for (const config of [view.config,view.dependencyConfig,view.boardConfig,view.offerConfig]) {
      expect(config.trackBy(0,one)).toBe('0');
      expect(config.showGroupMarker()).toBe(false);
    }
    expect(view.config.cacheable.identity(one)).toBe('0');
    const page = vi.fn();
    view.loadColumns().subscribe(page);
    expect(page).toHaveBeenCalledWith({items:view.columns,total:3,nextCursor:null});
    board.set({...board(),status:'completed'});
    expect(view.rowsByStage().todo[0].menu.items[0].label).toBe('view');
    board.set(null);
    expect(view.rowsByStage().todo).toEqual([]);
    expect(view.offerRows()).toEqual([]);
    view.loadDependencies().subscribe(page);
    expect(page).toHaveBeenLastCalledWith({items:[],total:0,nextCursor:null});
  });

  it('passes task titles to confirmations and respects permissions on progress and member actions', () => {
    const {view,board,boardTasks,store} = setup();
    const context = boardTasks[0];
    const item = {id:'task-delete'};
    view.taskAction({id:item.id,item,context});
    expect(store.command).toHaveBeenCalledWith(board(),{action:'delete-board-task',taskId:'0'},item,context.title);
    for (const [status,next] of [['todo','in-progress'],['in-progress','done'],['done','todo']]) {
      view.taskAction({id:'task-progress',context:{...context,status},item});
      expect(store.command.mock.calls.at(-1)![1].task.status).toBe(next);
    }
    board.set({...board(),canManage:false});
    view.taskAction({id:'task-delete',context});
    view.taskAction({id:'task-progress',context});
    view.taskAction({id:'task-members',context});
    expect(store.showTaskMembers).toHaveBeenCalledWith(board(),['0']);
    view.model().onAction();
    expect(view.task()).toBeNull();
    view.taskAction({id:'task-view',context});
    expect(view.task()).not.toBe(context);
    expect(view.editorModel().headerControls).toEqual([]);
    view.editorModel().onAction();
    expect(store.command).toHaveBeenCalledTimes(4);
    view.taskFormAction({control:{id:'members'}});
    expect(store.chooseTaskMembers).not.toHaveBeenCalled();
    expect(view.taskFlow().steps[0].headerControl).toBeNull();
    view.editorModel().onClose();
    view.model().onClose();
    expect(store.closeBoard).toHaveBeenCalledOnce();
    board.set({...board(),canManage:true,status:'completed'});
    view.model().onAction();
    expect(view.task()).toBeNull();
    board.set(null);
    view.taskAction({id:'task-view',context});
    expect(view.task()).toBeNull();
  });

  it('keeps task drafts after failures and preserves dates until explicitly cleared', async () => {
    const {view,store} = setup();
    expect(view.taskForm()).toBeNull();
    view.taskFormAction({control:{id:'members'}});
    view.model().onAction();
    expect(view.model().errorMessage).toBeNull();
    expect(view.editorModel().headerControls[0].disabled).toBe(true);
    const steps = view.taskFlow().steps;
    for (const index of [0,3,4]) expect(steps[index].controls[0].summary.value()).toContain('none');
    view.taskFormChanged({...view.taskForm(), title:'Repair', dateRange:{startAt:'2027-01-03T11:00',endAt:'2027-01-03T12:00'}});
    expect(view.taskForm().dateRange.startAt).toContain('2027-01-03');
    expect(view.taskForm().dateRange.endAt).toContain('2027-01-03');
    store.error.set('failure');
    view.editorModel().onAction();
    await Promise.resolve();
    expect(view.task().title).toBe('Repair');
    view.taskFormChanged({...view.taskForm(),dateRange:{startAt:'',endAt:''}});
    store.error.set('');
    view.editorModel().onAction();
    await Promise.resolve();
    expect(store.command.mock.calls[1][1].task).toMatchObject({title:'Repair',startAtIso:null,endAtIso:null});
    expect(view.task()).toBeNull();
  });

  it('uses the clicked profile, opens only attached offers, and maintains picker selection', () => {
    const {view,board,boardTasks,offers,store} = setup();
    const item = {id:'1',label:'Provider 1'};
    const action = (id:string, option?:string, context?:string) => view.taskFormAction({control:{id},sourceEvent:{id:option,item},context});
    const pick = (id:string, action?:string) => ({itemSelect:{id,action}});
    view.task.set({...boardTasks[0],dependsOnIds:['1','missing'],assigneeAccountIds:['1','missing'],offerIds:['0','missing']});
    expect(view.taskFlow().steps[4].controls[0].config.rows).toHaveLength(1);
    expect(view.taskFlow().steps[0].controls[0].config.items).toHaveLength(1);
    expect(view.taskFlow().steps[3].controls[0].config.items).toHaveLength(1);
    action('member-list');
    expect(store.openMemberProfile).toHaveBeenCalledWith(item);
    action('offer-list','view','0');
    action('offer-list','view','other');
    expect(store.openQuotations).toHaveBeenCalledExactlyOnceWith(board(),'0');
    action('offer-list','remove','0');
    expect(view.task().offerIds).toEqual(['missing']);
    action('members');
    store.chooseTaskMembers.mock.calls[0][2](['2']);
    expect(view.task().assigneeAccountIds).toEqual(['2']);
    action('dependencies');
    view.dependencyModel().onMenuSelect(pick('1','remove'));
    view.dependencyModel().onMenuSelect(pick('other'));
    view.toggleDependency('3');
    view.dependencyModel().onMenuSelect(pick('confirm'));
    expect(view.task().dependsOnIds).toEqual(['missing','3']);
    view.dependencyModel().onClose();
    expect(view.selectedDependencies()).toBeNull();
    view.task.set({...boardTasks[0],offerIds:undefined});
    action('offer-list','view');
    action('offer-list','remove');
    action('other');
    view.task.set({...boardTasks[0],offerIds:undefined});
    action('offers');
    expect(view.offerSelection()).toEqual([]);
    view.toggleOffer('0');
    view.offerSelectionModel().onMenuSelect(pick('0','remove'));
    view.offerSelectionModel().onMenuSelect(pick('ignored'));
    view.toggleOffer('1');
    view.offerSelectionModel().onMenuSelect(pick('confirm'));
    expect(view.task().offerIds).toEqual(['1']);
    view.offerSelectionModel().onClose();
    expect(view.selectedOffers()).toBeNull();
    const page = vi.fn();
    view.loadDependencies().subscribe(page);
    expect(page.mock.calls[0][0].total).toBe(299);
    view.loadOffers({pageSize:20}).subscribe(page);
    expect(page.mock.calls[1][0].nextCursor).toBe('20');
    view.loadOffers({pageSize:20,cursor:'280'}).subscribe(page);
    expect(page.mock.calls[2][0].nextCursor).toBeNull();
    view.offerAction({context:offers[1]});
    expect(store.openQuotations).toHaveBeenCalledWith(board(),'1');
    view.offerAction({});
    board.set({...board(),canManage:false, members:[]});
    expect(view.taskFlow().steps[3].controls[0].config.items[0].title).toBe('case.offer.view');
    action('offer-list','remove','1');
    view.toggleOffer('1');
    expect(view.offerSelectionModel().headerControls[0].items[0].items[0].label).toBe(' · 10 EUR');
    view.offerSelectionModel().onMenuSelect(pick('confirm'));
    expect(view.offerSelection()).toEqual(['1']);
  });
});
