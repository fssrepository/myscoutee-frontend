import { By } from '@angular/platform-browser';
import { UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { CommunityCasesStore } from '../../context/stores/community/community-cases.store';
import { CommunityCaseEditorComponent } from './community-case-editor.component';

describe('Community case and scheduled task forms', () => {
  const members = [{userId:'one',name:'Alex',initials:'AX'},{userId:'two',name:'Jane'}];
  const record = { id:'case', version:2, title:'Paint', description:'',caseType:'fault',communityId:'house',
    audienceAll:false,audienceAccountIds:['two'],canManage:true };
  function setup() {
    const store = {session:signal<any>({userId:'actor'}),activeGroup:signal<any>({groupId:'house'}),newTaskGroupId:vi.fn(()=>'house'),
      managedGroups:signal([{groupId:'house'}]), audienceMembers:signal(members), chooseMembers:vi.fn(), openMemberProfile:vi.fn(),
      error:signal(''),busy:signal(false),closeEditor:vi.fn(),save:vi.fn(),audienceLoading:signal(false)};
    const unregister = vi.fn();
    TestBed.configureTestingModule({providers: [
      { provide: UI_TRANSLATIONS, useValue: { revision: signal(0), translate: (key:string)=>key } },
      {provide:CommunityCasesStore,useValue:store},
      {provide:I18nService,useValue:{translate:(key:string)=>key}},
      {provide:ExplanationGuideService,useValue:{registerContext:()=>unregister}}
    ]});
    const fixture = TestBed.createComponent(CommunityCaseEditorComponent);
    const view = fixture.componentInstance as any;
    const set = (kind:string, value:any=null, readOnly=false) => {
      fixture.componentRef.setInput('editor',{kind,value,readOnly});
      view.ngOnChanges();
    };
    const action = (id:string, item:any=null) => view.audienceAction({control:{id},sourceEvent:{item}});
    const save = () => view.popupModel().headerControls[0].disabled;
    return {view,store,fixture,unregister,set,action,save};
  }

  it('prepares an empty case, keeps save disabled until a group and title exist and opens chosen profiles', () => {
    const {view,store,set,action,save,fixture,unregister} = setup();
    set('case');
    expect(view.form()).toMatchObject({communityId:'house',audienceAll:false,userId:'actor'});
    expect(save()).toBe(true);
    const empty = view.flowModel().steps[0].controls[0];
    expect(empty.summary.value()).toBe('case.audience.empty');
    store.audienceLoading.set(true);
    expect(empty.summary.value()).toBe('loading');
    set('case',record);
    expect(save()).toBe(false);
    const items = view.flowModel().steps[0].controls[0].config.items;
    expect(items).toMatchObject([{id:'two',label:'Jane'}]);
    action('audience-list',items[0]);
    expect(store.openMemberProfile).toHaveBeenCalledWith(items[0]);
    action('audience');
    expect(store.chooseMembers).toHaveBeenCalledWith('house',['two'],expect.any(Function));
    store.chooseMembers.mock.calls[0][2](['one']);
    expect(view.form().audienceAccountIds).toEqual(['one']);
    view.popupModel().onAction();
    expect(store.save).toHaveBeenCalledWith(expect.objectContaining({id:'case',audienceAccountIds:['one']}));
    store.session.set(null);
    store.activeGroup.set(null);
    set('case');
    expect(view.form().userId).toBe('');
    expect(view.flowModel().steps[0].id).toBe('case');
    set('case',{...record,communityId:null});
    expect(save()).toBe(true);
    action('audience');
    expect(store.chooseMembers).toHaveBeenCalledOnce();
    set('case',{...record,communityId:null,scheduledTaskId:'s'});
    expect(save()).toBe(false);
    view.popupModel().onClose();
    expect(store.closeEditor).toHaveBeenCalledOnce();
    fixture.destroy();
    expect(unregister).toHaveBeenCalledOnce();
  });

  it('keeps the selected audience accessible in read-only mode', () => {
    const {view,store,set,action} = setup();
    set('case',{...record,audienceAll:true},true);
    expect(view.popupModel()).toMatchObject({title:'case.view',headerControls:[]});
    const [audience, fields] = view.flowModel().steps;
    expect(audience.headerControl).toBeNull();
    expect(audience.controls[0].disabled).toBe(false);
    expect(fields.controls[0].disabled).toBe(true);
    action('audience');
    action('other');
    expect(store.chooseMembers).not.toHaveBeenCalled();
    set('case',{...record,canManage:false});
    expect(view.canSelectMembers()).toBe(false);
  });

  it('validates recurring tasks and passes schedule changes through the existing input', () => {
    const {view,store,set,action,save} = setup();
    set('task');
    expect(view.form().audienceAll).toBe(true);
    expect(view.flowModel().steps[2].id).toBe('schedule');
    action('audience');
    expect(store.chooseMembers).toHaveBeenCalledWith('house',['one','two'],expect.any(Function));
    const input = view.scheduleInput = {openScheduleEditor:vi.fn()};
    action('schedule-frequency');
    expect(input.openScheduleEditor).toHaveBeenCalledOnce();
    const config = view.scheduleConfig;
    expect(config.startAtIso()).toBe(view.form().startAtIso);
    expect(config.frequency()).toBe('once');
    expect(config.frequencyLabel('One-time')).toBe('case.frequency.once');
    expect(config.frequencyLabel('Monthly')).toBe('case.frequency.monthly');
    const startAtIso = '2027-01-03T11:00:00.000Z';
    config.scheduleChange({startAtIso,frequency:'Monthly'});
    expect(view.form()).toMatchObject({frequency:'monthly',startAtIso});
    config.scheduleChange({startAtIso,frequency:'One-time'});
    expect(config.frequency()).toBe('once');
    set('task',{...record,nextDueAtIso:startAtIso,frequency:'yearly',enabled:false});
    expect(view.form()).toMatchObject({startAtIso,frequency:'yearly',enabled:false});
    expect(save()).toBe(false);
    set('task',{...record,audienceAccountIds:[],startAtIso});
    expect(save()).toBe(true);
    set('task',{...record,startAtIso:'invalid'});
    expect(save()).toBe(true);
    set('task',{...record,communityId:null});
    expect(save()).toBe(false);
    set('task',record,true);
    expect(view.popupModel().title).toBe('case.task.edit');
    expect(view.flowModel().steps[0].id).toBe('case');
  });

  it('renders the schedule input only for a task', () => {
    const {fixture} = setup();
    for (const kind of ['case','task']) {
      fixture.componentRef.setInput('editor',{kind,value:record,readOnly:false});
      fixture.detectChanges();
      const form = fixture.debugElement.query(By.css('app-form-flow'));
      form.triggerEventHandler('ngModelChange',{...record,title:'Updated'});
      expect(fixture.componentInstance['form']().title).toBe('Updated');
      form.triggerEventHandler('action',{control:{id:'audience'}});
      expect(!!fixture.nativeElement.querySelector('app-slots-input')).toBe(kind==='task');
    }
  });
});
