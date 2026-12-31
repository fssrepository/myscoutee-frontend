import { PaymentMethodsService } from '../../../core/base/services/payments/payment-methods.service';
import { WorkspaceDeploymentConfigurationService } from '../../../core/base/services/platform/workspace-deployment-configuration.service';
import { By } from '@angular/platform-browser';
import type { CommunityCase } from '../../../core/contracts/community/community-case.interface';
import { CommunityCaseConverter } from '../../converters/community/community-case.converter';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { SmartListComponent, UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { CommunityCasesPopupComponent } from './community-cases-popup.component';
import { CommunityCasesStore } from '../../context/stores/community/community-cases.store';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';

describe('Case task board initial failure surface', () => {
  const store = {
    session: signal({ userId: 'actor', list: false, tasks: false }), board: signal(null),
    quotations: signal(null), editor: signal(null), error: signal('case.load.failed'),
    changed: signal<{ current: CommunityCase; previous?: CommunityCase } | null>(null), taskChanged: signal(null), close: vi.fn(),
    taskCounters: signal({active: 0, paused: 0, trash: 0, total: 0})
  };
  beforeEach(() => {
    store.changed.set(null);
    store.taskChanged.set(null);
    store.editor.set(null);
    store.quotations.set(null);
    store.board.set(null);
    store.session.set({userId:'actor',list:false,tasks:false});
    store.error.set('case.load.failed');
    TestBed.configureTestingModule({
      imports: [CommunityCasesPopupComponent, SmartListComponent],
      providers: [
        { provide: PaymentMethodsService, useValue:{displayTotal:()=>({amount:0,currency:'EUR'})} },
        { provide: WorkspaceDeploymentConfigurationService, useValue:{paymentCurrencies:()=>['EUR']} },
        { provide: CommunityCasesStore, useValue: store },
        { provide: I18nService, useValue: { translate: (key: string) => key, currentLanguage: () => 'en' } },
        { provide: ExplanationGuideService, useValue: { popupOpen: () => false, registerContext: () => () => {} } },
        { provide: UI_TRANSLATIONS, useValue: { revision: signal(0), translate: (key: string) => key } }
      ]
    });
  });
  afterEach(() => TestBed.resetTestingModule());

  it.each(['week', 'month'] as const)('invalidates both cached periods after a task move in %s view', view => {
    const component = TestBed.runInInjectionContext(() => new CommunityCasesPopupComponent());
    const reload = vi.fn();
    Object.assign(component, { list: { reload } });
    component['query'].set({ view, filters: { status: 'active' } });
    const make = (date: string) => ({
      id: 'case', title: 'Repair', status: 'open', caseType: 'fault',
      boardTasks: [{ id: 'task', title: 'Visit', status: 'todo', startAtIso: date }]
    } as CommunityCase);
    const previous = make('2027-01-03T09:00:00Z');
    const current = make('2027-02-08T09:00:00Z');
    const oldPeriod = { view, page: 1, pageSize: 10, rangeStart: view === 'week' ? '2026-12-28' : '2027-01-01',
      rangeEnd: view === 'week' ? '2027-01-03' : '2027-01-31' };
    const newPeriod = { ...oldPeriod, rangeStart: view === 'week' ? '2027-02-08' : '2027-02-01',
      rangeEnd: view === 'week' ? '2027-02-14' : '2027-02-28' };
    expect(CommunityCaseConverter.calendarCards(previous, oldPeriod)).toMatchObject([{ id: 'case:task' }]);
    expect(CommunityCaseConverter.calendarCards(current, oldPeriod)).toEqual([]);
    expect(CommunityCaseConverter.calendarCards(previous, newPeriod)).toEqual([]);
    expect(CommunityCaseConverter.calendarCards(current, newPeriod)).toMatchObject([{ id: 'case:task' }]);
    store.changed.set({ previous, current: make(previous.boardTasks[0].startAtIso!) });
    TestBed.tick();
    expect(reload).not.toHaveBeenCalled();
    store.changed.set({ previous, current });
    TestBed.tick();
    expect(reload).toHaveBeenCalledOnce();
    expect(CommunityCaseConverter.calendarChanged(current, { ...current, boardTasks: [] })).toBe(true);
    expect(CommunityCaseConverter.calendarChanged(undefined, current)).toBe(true);
  });

  it('shows the read error in the shared body card, without a form error or an underlying Cases list', () => {
    const fixture = TestBed.createComponent(CommunityCasesPopupComponent);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const card = element.querySelector('app-smart-list-empty-state');
    expect(card?.getAttribute('role')).toBe('alert');
    expect(card?.textContent).toContain('case.load.failed');
    expect(element.querySelector('app-smart-list')).toBeNull();
    expect(element.querySelector('.ui-popup__error')).toBeNull();
    expect(element.textContent).not.toContain('case.save.failed');
    fixture.destroy();
  });

  it('routes scheduled-list read errors to SmartList instead of the popup form alert', () => {
    store.error.set('case.tasks.load.failed');
    const fixture = TestBed.createComponent(CommunityCasesPopupComponent);
    expect(fixture.componentInstance['taskLoadError']()).toBe('case.tasks.load.failed');
    expect(fixture.componentInstance['tasksModel']().errorMessage).toBeNull();
    store.error.set('case.save.failed');
    expect(fixture.componentInstance['taskLoadError']()).toBeNull();
    expect(fixture.componentInstance['tasksModel']().errorMessage).toBe('case.save.failed');
    fixture.destroy();
  });

  it('preserves the ordinary SmartList empty card and start placement', () => {
    const fixture = TestBed.createComponent(SmartListComponent);
    fixture.componentRef.setInput('config', { emptyLabel: 'No tasks in this column.', emptyPlacement: 'start' });
    fixture.detectChanges();
    const card = fixture.nativeElement.querySelector('.smart-list__empty');
    expect(card?.textContent).toContain('No tasks in this column.');
    expect(card?.classList.contains('smart-list__empty--start')).toBe(true);
    expect(card?.classList.contains('smart-list__empty--error')).toBe(false);
    fixture.destroy();
  });

  const record = { id:'case', title:'Roof', status:'open', caseType:'fault', updatedAtIso:'2027-01-03T11:00:00Z',
    support:[], boardTasks:[{id:'survey',title:'Survey',status:'todo',startAtIso:'2027-01-03T11:00:00Z'}] } as unknown as CommunityCase;
  const task = { id:'clean', title:'Clean', status:'active', nextDueAtIso:'2027-01-04T11:00:00Z',frequency:'monthly',canManage:true };
  function popup() {
    const actions = { openChat:vi.fn(), view:vi.fn(), openQuotations:vi.fn(), openMembers:vi.fn(), edit:vi.fn(),
      chooseProvider:vi.fn(), command:vi.fn(), taskAction:vi.fn(),editTask:vi.fn(),showTasks:vi.fn(),activeGroup:signal<any>(null),
      counters:signal({total:1}), page:vi.fn().mockResolvedValue({items:[record],total:1}), tasks:vi.fn().mockResolvedValue({items:[task],total:1}) };
    Object.assign(store,actions);
    const view = TestBed.runInInjectionContext(() => new CommunityCasesPopupComponent()) as any;
    const select = (id:string, value:string) => view.model().onMenuSelect({control:{id},itemSelect:{id:value}});
    return {view,actions,select};
  }

  it('patches by key, inserts in range and removes rows that no longer belong to a filter', () => {
    const {view} = popup();
    const list = {patchVisibleItemByKey:vi.fn().mockImplementation((_id:string,create:()=>unknown)=>!!create()),
      reinsertVisibleItem:vi.fn(),removeVisibleItemByIdentity:vi.fn()};
    view.list = list;
    view.taskList = list;
    const change = (patch:object={}) => {
      store.changed.set({current:{...record,...patch}});
      TestBed.tick();
    };
    change();
    expect(list.patchVisibleItemByKey).toHaveBeenCalledWith('case',expect.any(Function));
    list.patchVisibleItemByKey.mockReturnValueOnce(false);
    change();
    expect(list.reinsertVisibleItem).toHaveBeenCalledWith(expect.objectContaining({id:'case'}),{loadedRange:'before-or-within'});
    view.query.set({view:'list',filters:{caseType:'maintenance',status:'completed'}});
    change();
    expect(list.removeVisibleItemByIdentity).toHaveBeenCalledWith('case');
    change({status:'completed',caseType:'maintenance'});
    expect(list.patchVisibleItemByKey).toHaveBeenCalledTimes(3);
    const taskChange = (status:string) => { store.taskChanged.set({...task,status} as any); TestBed.tick(); };
    taskChange('active');
    expect(list.patchVisibleItemByKey).toHaveBeenCalledWith('clean',expect.any(Function));
    list.patchVisibleItemByKey.mockReturnValueOnce(false);
    taskChange('active');
    expect(list.reinsertVisibleItem).toHaveBeenCalledTimes(2);
    taskChange('paused');
    expect(list.removeVisibleItemByIdentity).toHaveBeenLastCalledWith('clean');
    list.patchVisibleItemByKey.mockClear();
    view.taskQuery.set({filters:{status:'paused'}});
    TestBed.tick();
    expect(list.patchVisibleItemByKey).not.toHaveBeenCalled();
  });

  it('loads one case page as cards or scheduled calendar entries and routes date selections', async () => {
    const {view,actions} = popup();
    const config = view.config, calendar = config.calendar;
    const read = (viewMode:string) => new Promise<any>((resolve,reject) => view.loadPage({view:viewMode,
      rangeStart:'2027-01-01',rangeEnd:'2027-01-31'}).subscribe({next:resolve,error:reject}));
    const [card] = (await read('list')).items;
    expect(config.trackBy(0,card)).toBe('case');
    expect(config.sortable.sortKey(card)).toEqual([-Date.parse(record.updatedAtIso),'case']);
    expect(config.sortable.sortKey({id:'a'})[0]).toBeNaN();
    expect(config.groupBy(card)).toBeTruthy();
    expect(config.menuItems({})).toEqual([]);
    expect(config.menuItems({item:card})[0].id).toBe('view');
    expect(calendar.resolveDateRange(card)).toBeNull();
    view.selectCalendarCase({item:card,currentViewMode:'list'});
    view.selectCalendarCase({item:{},currentViewMode:'week'});
    expect(actions.view).not.toHaveBeenCalled();
    for (const mode of ['week','month']) {
      const result = await read(mode);
      expect(result).toMatchObject({total:1,nextCursor:null});
      const [entry] = result.items;
      expect(calendar.resolveDateRange(entry).end).toEqual(new Date(record.updatedAtIso));
      expect(calendar.resolveDateRange({...entry,calendarTask:{...entry.calendarTask,endAtIso:task.nextDueAtIso}}).end).toEqual(new Date(task.nextDueAtIso));
      expect(calendar.badgeLabel(entry)).toBe('Roof · Survey');
      expect(calendar.badgeColors.resolveKey(entry)).toBe('status:open');
      expect(calendar.badgeToneClass(entry)).toContain('calendar-badge-tone-');
      view.selectCalendarCase({item:entry,currentViewMode:mode});
      expect(actions.view).toHaveBeenCalledWith(record);
    }
    expect(actions.page).toHaveBeenCalledTimes(3);
  });

  it('uses the case and task toolbar selections without resetting other filters', () => {
    const {view,actions,select} = popup();
    expect(view.model().toolbarControls).toHaveLength(2);
    actions.activeGroup.set({groupId:'house'});
    expect(view.model().toolbarControls[2].id).toBe('create');
    expect(view.model().headerControls[0].trigger.icon).toBe('view_agenda');
    expect(view.model().headerControls[1].items[0].counter.value()).toBe(0);
    view.model().onAction();
    expect(actions.edit).toHaveBeenCalledWith();
    select('view','week');
    expect(view.model().headerControls[0].trigger.icon).toBe('view_week');
    select('status','completed');
    select('type','fault');
    expect(view.query()).toEqual({view:'week',filters:{caseType:'fault',status:'completed'}});
    select('type','');
    select('view','month');
    expect(view.model().headerControls[0].trigger.icon).toBe('calendar_month');
    expect(view.query().filters.caseType).toBeNull();
    select('tasks','tasks');
    select('other','other');
    expect(actions.showTasks).toHaveBeenCalledExactlyOnceWith(true);
    view.taskQuery.set({filters:{}});
    const tasks = view.tasksModel();
    expect(tasks.toolbarControls[0].items[0].counter.value()).toBe(0);
    tasks.onMenuSelect({itemSelect:{id:'trash'}});
    expect(view.taskQuery().filters.status).toBe('trash');
    tasks.onAction();
    expect(actions.editTask).toHaveBeenCalledWith();
    tasks.onClose();
    expect(actions.showTasks).toHaveBeenLastCalledWith(false);
    view.model().onClose();
    view.referenceErrorModel().onClose();
    expect(store.close).toHaveBeenCalled();
  });

  it('routes case and task actions using the selected item', () => {
    const {view,actions} = popup();
    const item = {id:'item'};
    for (const [id,fn] of Object.entries({view:actions.view, chat:actions.openChat, offers:actions.openQuotations,
        edit:actions.edit,members:actions.openMembers})) {
      view.action({id,item,context:record});
      expect(fn).toHaveBeenCalledWith(record);
    }
    view.action({id:'invite-provider',item,context:record});
    expect(actions.chooseProvider).toHaveBeenCalled();
    view.action({id:'complete',item,context:record});
    expect(actions.command).toHaveBeenCalledWith(record,{action:'complete'},item);
    view.taskAction({id:'edit',item,context:task});
    view.taskAction({id:'view',item,context:task});
    view.taskAction({id:'pause',item,context:task});
    expect(actions.editTask.mock.calls).toEqual([[task,false],[task,true]]);
    expect(actions.taskAction).toHaveBeenCalledWith(task,'pause',item);
  });

  it('loads personal and shared task rows with status-specific menus', async () => {
    const {view,actions} = popup();
    actions.tasks.mockResolvedValueOnce({items:[task,{...task,communityId:'id',communityName:'Home',affectedCount:5,status:'paused'},
      {...task,status:'trash'},{...task,canManage:false}]});
    const page = await new Promise<any>((resolve,reject) => view.loadTasks({page:0,pageSize:5}).subscribe({next:resolve,error:reject}));
    expect(page.items.map((row:any)=>row.menuActions)).toEqual([
      ['view','edit','pause','trash'],['view','edit','resume','trash'],['view','restore'],['view']]);
    expect(page.items[0].subtitle).toBe('case.task.personal');
    expect(page.items[1].badges[0].label).toBe('5');
    const config = view.taskConfig;
    expect(config.trackBy(0,page.items[0])).toBe('clean');
    expect(config.sortable.sortKey(page.items[0])).toEqual([task.nextDueAtIso,'clean']);
    expect(config.sortable.sortKey({id:'t'})).toEqual(['','t']);
    expect(config.groupBy(page.items[0])).toBeTruthy();
    expect(config.menuItems({})).toEqual([]);
    expect(config.menuItems({item:page.items[3]})).toHaveLength(1);
  });

  it('renders the case and scheduled lists and binds menu events to the right owner', async () => {
    const {actions} = popup();
    store.session.set({userId:'actor',list:true,tasks:true});
    const fixture = TestBed.createComponent(CommunityCasesPopupComponent);
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-info-card')).toBeTruthy();
      expect(fixture.nativeElement.querySelector('single-row')).toBeTruthy();
    });
    const cases=fixture.debugElement.query(By.css('[data-guide-field=case-list]'));
    const tasks=fixture.debugElement.query(By.css('[data-guide-field=task-list]'));
    for (const [list,selector] of [[cases,'app-info-card'],[tasks,'single-row']] as const) {
      const open = vi.spyOn(list.componentInstance,'openItemMenu');
      const row = list.query(By.css(selector));
      row.triggerEventHandler('menuRequest',{triggerElement:row.nativeElement});
      expect(open).toHaveBeenCalledOnce();
    }
    cases.triggerEventHandler('menuItemSelect',{id:'chat',context:record});
    cases.triggerEventHandler('itemSelect',{currentViewMode:'month',item:{eagerDetail:record}});
    tasks.triggerEventHandler('menuItemSelect',{id:'edit',context:task});
    expect(actions.view).toHaveBeenCalledWith(record);
    expect(actions.openChat).toHaveBeenCalledWith(record);
    expect(actions.editTask).toHaveBeenCalledWith(task,false);
    store.session.set(null as any);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-popup')).toBeNull();
    expect((fixture.componentInstance as any).config.menuItems({item:{eagerDetail:record}})[0].id).toBe('view');
  });

  it('mounts board, quotation and editor views over the same list', () => {
    popup();
    const detail = {...record,members:[],boardTasks:[],offers:[],chatAccountIds:[],audienceAccountIds:[],canReviewOffers:true};
    store.session.set({userId:'actor',list:true,tasks:false});
    Object.assign(store,{busy:signal(false),quotationFocus:signal(null),quotationCounters:()=>({all:0}),
      audienceMembers:signal([]), managedGroups:()=>[], audienceLoading:signal(false)});
    const fixture = TestBed.createComponent(CommunityCasesPopupComponent);
    fixture.detectChanges();
    const list = fixture.nativeElement.querySelector('[data-guide-field=case-list]');
    for (const [state,value,selector] of [
      [store.board,detail,'app-community-case-board'],
      [store.quotations,detail,'app-community-case-quotations'],
      [store.editor,{kind:'case',value:detail,readOnly:true},'app-community-case-editor']
    ] as const) {
      state.set(value as any);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector(selector)).toBeTruthy();
      expect(fixture.nativeElement.querySelector('[data-guide-field=case-list]')).toBe(list);
      state.set(null);
    }
  });
});
