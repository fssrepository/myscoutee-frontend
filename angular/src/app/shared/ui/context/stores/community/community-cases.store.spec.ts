import { TestBed } from '@angular/core/testing';
import { POPUP_ADAPTERS } from '../../popup-adapter-loaders';
import { CommunityCaseChangesStore } from './community-case-changes.store';
import { ServiceOfferingsStore } from '../services/service-offerings.store';
import { EventChatsService } from '../../../../core/base/services/chat/event-chats.service';
import { ActivitiesPopupStore } from '../activity/activities-popup.store';
import { ActivityStore } from '../activity/activity.store';
import { CommunityCasesService } from '../../../../core/base/services/community/community-cases.service';
import { ActivityMembersService } from '../../../../core/base/services/events/activity-members.service';
import { GroupWorkspaceContextService } from '../../../../core/base/services/groups/group-workspace-context.service';
import { COMMUNITY_BASE_GROUP_ID } from '../../../../core/contracts/groups/group-type';
import { DialogStore } from '@fssrepository/myscoutee-components';
import { WorkspaceProfileStore } from '../profile/workspace-profile.store';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { GroupWorkspaceStore } from './group-workspace.store';
import { ActivityInvitePopupStore } from '../activity/activity-invite-popup.store';
import { MemberMenuStore } from '../app/member-menu.store';
import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { CommunityCasesStore } from './community-cases.store';

describe('Case read errors', () => {
  function setup() {
    const store = Object.assign(Object.create(CommunityCasesStore.prototype), {
      session: signal({ userId: 'actor', list: false, tasks: false }),
      board: signal(null), quotations: signal(null), quotationFocus: signal(null),
      busy: signal(false), error: signal(''), generation: 0,
      service: { read: vi.fn() }, publish: vi.fn(), open: vi.fn()
    });
    store.open.mockResolvedValue(store.session());
    return store;
  }

  it.each(['reference', 'board', 'quotations'])('identifies a failed %s read as loading, not saving', async surface => {
    const store = setup();
    store.service.read.mockRejectedValue({ status: 503 });
    if (surface === 'reference') await store.openReference('case', false);
    else if (surface === 'board') await store.view({ id: 'case' });
    else await store.openQuotations({ id: 'case' });
    expect(store.error()).toBe('case.load.failed');
    expect(store.busy()).toBe(false);
    expect(store.publish).not.toHaveBeenCalled();
  });

  it.each([{ status: 403 }, { status: 404 }, new Error('Case not found'), new Error('Forbidden')])(
    'uses the same unavailable state for HTTP and local access failures: %s', async error => {
      const store = setup();
      store.service.read.mockRejectedValue(error);
      await store.openReference('case', false);
      expect(store.error()).toBe('case.load.unavailable');
      expect(store.board()).toBeNull();
    }
  );

  it('clears a failed read when the user opens it successfully again, using one read', async () => {
    const store = setup();
    store.error.set('case.load.failed');
    const detail = { id: 'case', boardTasks: [] };
    store.service.read.mockResolvedValue(detail);
    await store.openReference('case', false);
    expect(store.service.read).toHaveBeenCalledExactlyOnceWith('actor', 'case');
    expect(store.error()).toBe('');
    expect(store.board()).toBe(detail);
  });

  it('ignores a failed request after its session was closed', async () => {
    const store = setup();
    let fail!: (error: unknown) => void;
    store.service.read.mockReturnValue(new Promise((_, reject) => { fail = reject; }));
    const read = store.view({ id: 'case' });
    store.generation++;
    fail({ status: 503 });
    await read;
    expect(store.error()).toBe('');
  });

  it.each([[403, 'case.save.forbidden'], [409, 'case.changed'], [503, 'case.save.failed']])(
    'preserves mutation error semantics for status %s', async (status, message) => {
      const store = setup();
      await store.mutate(async () => { throw { status }; });
      expect(store.error()).toBe(message);
    }
  );
});

describe('Community cases', () => {
  const members = [
    { accountId: 'owner', name: 'Owner', status: 'accepted' },
    { accountId: 'other', name: 'Other', status: 'invited' },
    { accountId: 'staff', name: 'Staff', status: 'accepted' }
  ];
  const record = { id: 'case', title: 'Meter', version: 3, communityId: 'house', caseType: 'repair', status: 'open',
    members, audienceAccountIds: ['other'], support: [], offers: [], boardTasks: [], canManage: true };
  const task = { id: 'task', title: 'Survey', version: 1, communityId: 'house', status: 'active', canManage: true };
  const query = { page: 0, pageSize: 10 };
  const menu = { label: 'Save', palette: 'green' };
  const totals = { total: 1, active: 1, paused: 0, trash: 0 };
  const candidates = members.map(({accountId, name, status}) => ({ userId: accountId, name, status }));
  const listing = { ownerName: 'Owner', service: { id: 'svc', title: 'Plumber', description: 'Pipes', staffAccountIds: ['staff'], imageUrls: [] } };
  const attachment = { type: 'service', ownerUserId: 'staff', entityId: 'svc' };

  function setup(tick = true) {
    const actor = signal('actor'), community = signal(true);
    const group = { groupType: 'community', groupId: 'house', role: 'Admin', membershipStatus: 'accepted' };
    const active = signal<{ groupId: string } | null>(group);
    const profile = signal<any>(null);
    const service = {
      read: vi.fn().mockResolvedValue(record), detail: vi.fn().mockResolvedValue(record),
      page: vi.fn().mockResolvedValue({ items: [record], context: { total: 1, 'open:repair': 1 } }),
      tasks: vi.fn().mockResolvedValue({ items: [task], context: totals }),
      saveTask: vi.fn().mockResolvedValue(task), taskAction: vi.fn().mockResolvedValue({ ...task, status: 'paused' }),
      save: vi.fn().mockResolvedValue(record), action: vi.fn().mockResolvedValue({ ...record, version: 4 })
    };
    const adapters = { load: vi.fn().mockResolvedValue({ CommunityCasesPopupComponent: class Popup {} }) };
    const activity = { getUserCounterOverrides: vi.fn(), patchUserCounterOverrides: vi.fn() };
    const workspaces = { select: vi.fn().mockResolvedValue(true), workspaces: signal([group, { ...group, role: 'Member', groupId: 'flat' },
      { ...group, groupType: 'work' }, { ...group, membershipStatus: 'pending' }, { ...group, groupId: COMMUNITY_BASE_GROUP_ID }]) };
    const audience = { queryMembersByOwner: vi.fn().mockResolvedValue(candidates) };
    const activities = { ensureEventMembersPopupLoaded: vi.fn(), openEventChat: vi.fn() };
    const chats = { ensureServiceChat: vi.fn().mockResolvedValue({ id: 'chat', title: 'Case' }) };
    const nav = vi.fn(), profileView = vi.fn(), dialog = vi.fn();
    const picker = { ensureAssetMemberPickerPopupLoaded: vi.fn(), openActivityInvitePopup: vi.fn() };
    const offerings = { open: vi.fn(), openProviders: vi.fn() };
    TestBed.configureTestingModule({providers: [
      { provide: POPUP_ADAPTERS, useValue: adapters },
      { provide: ActivityStore, useValue: activity },
      { provide: ServiceOfferingsStore, useValue: offerings },
      { provide: CommunityCasesService, useValue: service },
      { provide: EventChatsService, useValue: chats },
      { provide: ActivitiesPopupStore, useValue: activities },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserId: actor, activeUserProfile: profile } },
      { provide: WorkspaceProfileStore, useValue: { openProfileView: profileView } },
      { provide: GroupWorkspaceContextService, useValue: { active, isCommunity: community, accountId: (id: string) => id } },
      { provide: GroupWorkspaceStore, useValue: workspaces },
      { provide: ActivityMembersService, useValue: audience },
      { provide: DialogStore, useValue: {open: dialog} },
      { provide: ActivityInvitePopupStore, useValue: picker },
      { provide: MemberMenuStore, useValue: {requestActivitiesNavigation: nav} }
    ]});
    const store = TestBed.inject(CommunityCasesStore) as any;
    const changes = TestBed.inject(CommunityCaseChangesStore);
    if (tick) TestBed.tick();
    const selection = () => picker.openActivityInvitePopup.mock.calls.at(-1)![0];
    const confirm = () => dialog.mock.calls.at(-1)![0].onConfirm();
    return { store, actor, community, active, profile, service, adapters, activity, workspaces, audience, activities,
      chats, nav, profileView, dialog, picker, offerings, changes, selection, confirm };
  }

  it('discards a reference when a second window opens before the component is ready', async () => {
    const {store, adapters, service} = setup();
    let finish!: () => void;
    adapters.load.mockReturnValueOnce(new Promise(resolve => {finish = () => resolve({CommunityCasesPopupComponent: class Old {}});}));
    const first = store.openReference('old');
    await store.open(false);
    const current = store.component();
    finish();
    await first;
    expect(service.read).not.toHaveBeenCalled();
    expect(store.component()).toBe(current);
    expect(store.board()).toBeNull();
  });

  it('ignores task counts and errors from the previous window even for the same account', async () => {
    const {store, service} = setup();
    await store.open(false);
    const success = store.tasks(query);
    service.tasks.mockRejectedValueOnce(new Error('offline'));
    const failed = store.tasks(query);
    const results = Promise.allSettled([success, failed]);
    await store.open(false);
    expect((await results)[0]).toMatchObject({status: 'rejected', reason: {name: 'AbortError'}});
    expect(store.taskCounters().total).toBe(0);
    expect(store.error()).toBe('');
  });

  it('does not publish an aborted page or task snapshot', async () => {
    const {store, activity} = setup();
    await store.open(false);
    const controller = new AbortController();
    const results = Promise.allSettled([store.tasks(query, controller.signal), store.page(query, controller.signal)]);
    controller.abort();
    for (const result of await results) expect(result).toMatchObject({reason:{name:'AbortError'}});
    expect(activity.patchUserCounterOverrides).not.toHaveBeenCalled();
    expect(store.taskCounters().total).toBe(0);
  });

  it('reports an editor read failure before a save can be attempted', async () => {
    const {store, service, audience} = setup();
    await store.open(false);
    service.read.mockRejectedValueOnce({status:404});
    await store.edit(record);
    expect(store.error()).toBe('case.load.unavailable');
    audience.queryMembersByOwner.mockRejectedValueOnce(new Error('offline'));
    await store.edit();
    await vi.waitFor(() => expect(store.audienceLoading()).toBe(false));
    expect(store.error()).toBe('case.load.failed');
  });


  it('scopes groups and menu counters to the active community account', async () => {
    const {store, active, activity, profile, community, actor, changes} = setup();
    expect(store.count()).toBe(0);
    expect(store.managedGroups().map((g: any) => g.groupId)).toEqual(['house']);
    expect(store.groups()).toHaveLength(2);
    expect(store.newTaskGroupId()).toBe('house');
    active.set({groupId: 'flat'});
    expect(store.newTaskGroupId()).toBeNull();
    active.set(null);
    expect(store.activeGroup()).toBeNull();
    await store.edit();
    expect(store.editor()).toBeNull();
    profile.set({activities:{menuCounters:{communityCases:5}}});
    expect(store.count()).toBe(5);
    activity.getUserCounterOverrides.mockReturnValue({menuCounters:{communityCases:2}});
    profile.set(null);
    expect(store.count()).toBe(2);
    await store.openReference('case');
    await store.loadChatContext('case');
    expect(store.board()).toBe(record);
    expect(store.taskCounters()).toEqual(totals);
    changes.publish('other', record as any);
    TestBed.tick();
    expect(store.changed().previous).toBeUndefined();
    changes.publish('actor', {...record, status:'trash'} as any);
    TestBed.tick();
    expect(store.board().status).toBe('trash');
    expect(store.chatContext().status).toBe('trash');
    expect(activity.patchUserCounterOverrides).toHaveBeenLastCalledWith('actor', {menuCounters:{communityCases:1}});
    actor.set('other');
    TestBed.tick();
    expect(store.session()).toBeNull();
    expect(store.chatContext()).toBeNull();
    expect(store.changed()).toBeNull();
    actor.set('actor');
    TestBed.tick();
    expect(store.changed()).toBeNull();
    await store.open(false);
    community.set(false);
    TestBed.tick();
    await store.openReference('case');
    expect(store.session()).toBeNull();
  });

  it('rejects closed views without asking the server or opening pickers', async () => {
    const {store, service, picker, audience, dialog, offerings, nav} = setup();
    await expect(store.page(query)).rejects.toMatchObject({name:'AbortError'});
    await expect(store.tasks(query)).rejects.toMatchObject({name:'AbortError'});
    store.showTasks(true);
    await store.edit(record);
    await store.view(record);
    await store.openQuotations(record);
    await store.openMembers(record);
    await store.save(record);
    await store.command(record, {action:'close'});
    store.taskAction(task, 'pause', menu);
    await store.chooseMembers('house', [], vi.fn());
    await store.chooseTaskMembers(record, [], vi.fn());
    await store.showTaskMembers(record, []);
    await store.chooseProvider(record);
    expect(store.session()).toBeNull();
    for (const fn of [...Object.values(service), picker.ensureAssetMemberPickerPopupLoaded, audience.queryMembersByOwner, dialog, offerings.open, nav]) {
      expect(fn).not.toHaveBeenCalled();
    }
  });

  it('returns to the list or closes a standalone board and invalidates obsolete pages', async () => {
    const {store, adapters, service, activity} = setup();
    await store.openReference('case');
    store.closeBoard();
    expect(store.board()).toBeNull();
    expect(store.session().list).toBe(true);
    const late = store.page(query);
    store.showTasks(true);
    await expect(late).rejects.toMatchObject({name:'AbortError'});
    expect(activity.patchUserCounterOverrides).not.toHaveBeenCalled();
    store.showTasks(false);
    await store.page(query);
    expect(store.counters().total).toBe(1);
    service.page.mockResolvedValueOnce({items:[]});
    await store.page(query);
    expect(store.counters()).toEqual({total:0});
    await store.openReference('case', false);
    store.closeBoard();
    expect(store.session()).toBeNull();
    expect(adapters.load).toHaveBeenCalledOnce();
  });

  it('keeps task errors separate from cancellation and resets them on retry', async () => {
    const {store, service} = setup();
    await store.open(false);
    service.tasks.mockRejectedValueOnce(new DOMException('abort','AbortError')).mockRejectedValueOnce(null).mockRejectedValueOnce(new Error());
    await expect(store.tasks(query)).rejects.toMatchObject({name:'AbortError'});
    await expect(store.tasks(query, AbortSignal.abort())).rejects.toBeNull();
    expect(store.error()).toBe('');
    await expect(store.tasks(query)).rejects.toThrow();
    expect(store.error()).toBe('case.tasks.load.failed');
    service.tasks.mockResolvedValueOnce({items:[]});
    await store.tasks(query);
    expect(store.error()).toBe('');
    expect(store.taskCounters().total).toBe(0);
  });

  it('uses the editor audience request for the picker and saves a new case once', async () => {
    const {store, audience, service, selection, activity} = setup();
    await store.open(false);
    await store.save({});
    await store.edit();
    const apply = vi.fn();
    await store.chooseMembers('house', ['staff', 'other'], apply);
    expect(audience.queryMembersByOwner).toHaveBeenCalledExactlyOnceWith({ownerType:'community', ownerId:'house'});
    expect(store.audienceMembers()).toEqual([candidates[0], candidates[2]]);
    expect(selection().initialSelection).toEqual([candidates[2]]);
    selection().onApply([candidates[2]]);
    expect(apply).toHaveBeenCalledWith(['staff']);
    const save = store.save({title:'Meter'});
    await store.save({title:'Again'});
    await save;
    expect(service.save).toHaveBeenCalledExactlyOnceWith({title:'Meter',userId:'actor'});
    expect(activity.patchUserCounterOverrides).toHaveBeenCalledWith('actor',{menuCounters:{communityCases:1}});
    expect(store.counters()).toEqual({total:1,'open:repair':1});
    expect(store.editor()).toBeNull();
    expect(store.audienceMembers()).toEqual([]);
    selection().onApply([]);
    expect(apply).toHaveBeenCalledOnce();
    await store.edit(record);
    await store.save(record);
    expect(store.changed()).toEqual({current:record,previous:record});
  });

  it('keeps the read-only audience and tasks local', async () => {
    const {store, service, audience, profileView} = setup();
    await store.open(false);
    service.read.mockResolvedValueOnce({...record, canManage:false});
    await store.edit(record);
    expect(store.audienceMembers()).toMatchObject([{userId:'other',status:'pending'}]);
    store.openMemberProfile({id:'other',label:'Other'});
    expect(profileView).toHaveBeenCalledWith({userId:'other',label:'Other'});
    store.openMemberProfile({id:'staff',label:()=>undefined});
    expect(profileView).toHaveBeenCalledWith({userId:'staff',label:''});
    await store.save(record);
    expect(service.save).not.toHaveBeenCalled();
    for (const value of [{...task,canManage:false}, {...task,status:'trash'}]) {
      store.editTask(value);
      expect(store.editor().readOnly).toBe(true);
    }
    store.editTask(task,true);
    await store.save(task);
    expect(service.saveTask).not.toHaveBeenCalled();
    expect(audience.queryMembersByOwner).not.toHaveBeenCalled();
  });

  it('keeps task totals current when creating, editing and confirming a transition', async () => {
    const {store, service, dialog, confirm} = setup();
    await store.open(false);
    store.editTask();
    await store.save({title:'Survey'});
    expect(store.taskCounters()).toEqual(totals);
    store.editTask(task);
    await store.save(task);
    expect(store.taskCounters()).toEqual(totals);
    store.taskAction(task,'pause',{label:()=>null});
    expect(dialog.mock.calls[0][0]).toMatchObject({title:'confirm',message:'Survey',warningMessage:'case.task.confirm.pause'});
    await confirm();
    expect(service.taskAction).toHaveBeenCalledWith('actor','task','pause',1);
    expect(store.taskCounters()).toEqual({...totals, active:0, paused:1});
    expect(store.taskChanged().status).toBe('paused');
    store.taskAction({...task,canManage:false},'pause',menu);
    expect(dialog).toHaveBeenCalledOnce();
  });



  it.each(['task','case'])('rejects a stale %s confirmation across view, account, editor and workspace changes', async kind => {
    const {store, dialog, service, confirm, actor, community} = setup();
    await store.open(false);
    const command = async () => {
      if (kind === 'task') store.taskAction(task,'pause',menu);
      else await store.command(record,{action:'delete-board-task',taskId:'task'},menu,task.title);
    };
    store.busy.set(true);
    await command();
    expect(dialog).not.toHaveBeenCalled();
    store.busy.set(false);
    for (const change of [() => store.showTasks(true), () => store.closeEditor(), () => store.busy.set(true),
        () => actor.set('other'), () => community.set(false)]) {
      await command();
      change();
      await expect(confirm()).rejects.toThrow('case.changed');
      actor.set('actor');
      community.set(true);
      store.busy.set(false);
    }
    expect(service.action).not.toHaveBeenCalled();
    expect(service.taskAction).not.toHaveBeenCalled();
  });

  it('uses the supplied task and provider labels without looking up other rows', async () => {
    const {store, service, confirm, dialog} = setup();
    await store.open(false);
    const c = { ...record, get offers(): never {throw Error('offers');}, get boardTasks(): never {throw Error('tasks');} };
    await store.command(c,{action:'delete-board-task',taskId:task.id},menu,task.title);
    expect(dialog.mock.calls[0][0]).toMatchObject({title:'Save',message:'Meter · Survey'});
    await confirm();
    expect(service.action).toHaveBeenCalledWith('case',{action:'delete-board-task',taskId:'task',userId:'actor',version:3});
    const edit = {action:'save-board-task',task:{...task,status:'done'}};
    await store.command(c, edit, {label:()=>undefined});
    edit.task.status = 'todo';
    expect(dialog.mock.calls[1][0]).toMatchObject({title:'confirm',message:'Meter · Survey',warningMessage:'case.board.confirm.done'});
    await confirm();
    expect(service.action.mock.calls[1][1].task.status).toBe('done');
    await store.command(c, {action:'accept-offer',offerId:'offer'},menu,'Staff · 23 EUR');
    expect(dialog.mock.calls[2][0].message).toBe('Meter · Staff · 23 EUR');
  });

  it('publishes the new version to existing views after a failed confirmation and retry', async () => {
    const {store, service, confirm} = setup();
    expect(store.quotationCounters().all).toBe(0);
    await store.openReference(record.id,false);
    await store.edit(record,true);
    await store.openQuotations(record);
    expect(store.quotationFocus()).toBeNull();
    await store.openQuotations(record, 'q');
    expect(store.quotationFocus()).toBe('q');
    await store.command(record, {action:'accept-offer', offerId:'q'},menu);
    service.action.mockRejectedValueOnce(new Error('case.changed')).mockResolvedValueOnce({
      ...record, version: 5, offers: [{status:'accepted'}, {status:'pending'}, {status:'pending'}]
    });
    await expect(confirm()).rejects.toThrow('case.changed');
    expect(store.board().version).toBe(3);
    await confirm();
    expect(store.quotationCounters()).toEqual({all:3, accepted:1, pending:2, rejected:0});
    expect(store.quotations()).toBe(store.board());
    expect(store.editor().value.version).toBe(5);
    expect(store.editor().readOnly).toBe(true);
  });

  it.each([[new Error('Forbidden'),'case.save.forbidden'],[new Error('case.task.dependencies.cycle'),'case.task.dependencies.cycle'],
    [null,'case.save.failed']])('reports a local write error without publishing %s', async (error, message) => {
    const {store, service} = setup();
    await store.open(false);
    service.action.mockRejectedValueOnce(error);
    await store.command(record,{action:'save-board-task',task});
    expect(store.error()).toBe(message);
    expect(store.changed()).toBeNull();
  });

  it('discards late successes and stale confirmation errors after close', async () => {
    const {store, service, confirm} = setup();
    await store.open(false);
    const read = store.view(record);
    store.close();
    await read;
    expect(store.board()).toBeNull();
    await store.open(false);
    store.taskAction(task,'pause',menu);
    service.taskAction.mockRejectedValueOnce({status:403});
    const result = confirm();
    store.close();
    await expect(result).rejects.toThrow('case.save.failed');
    expect(store.error()).toBe('');
  });

  it('shares accepted candidates with the task picker and exposes a read-only snapshot', async () => {
    const {store, selection, nav, picker} = setup();
    await store.open(false);
    const apply = vi.fn();
    await store.chooseTaskMembers(record,['owner','other'],apply);
    expect(selection().initialCandidates).toHaveLength(2);
    expect(selection().initialSelection).toMatchObject([{userId:'owner'}]);
    selection().onApply(selection().initialCandidates);
    expect(apply).toHaveBeenCalledWith(['owner','staff']);
    await store.showTaskMembers(record, ['other']);
    expect(nav.mock.calls[0][0]).toMatchObject({snapshotOnly:true,viewOnly:true,members:[{userId:'other'}]});
    const memberView = store.showTaskMembers(record, []);
    const select = store.chooseTaskMembers(record,[],apply);
    const membersView = store.openMembers(record);
    store.close();
    await Promise.all([memberView, select, membersView]);
    selection().onApply([]);
    expect(apply).toHaveBeenCalledOnce();
    expect(nav).toHaveBeenCalledOnce();
    expect(picker.openActivityInvitePopup).toHaveBeenCalledOnce();
  });

  it('routes invitations through the latest case version for a manager only', async () => {
    const {store, service, nav, selection, audience} = setup();
    await store.fromChat(record.id,'members');
    const invite = nav.mock.calls[0][0].onInvite;
    invite();
    await vi.waitFor(() => expect(selection().initialCandidates).toHaveLength(2));
    selection().onApply([candidates[2]]);
    expect(service.action).toHaveBeenCalledWith(record.id,{action:'invite-members',memberAccountIds:['staff'],version:3,userId:'actor'});
    await store.openMembers({...record,canManage:false});
    expect(nav.mock.calls[1][0].onInvite).toBeUndefined();
    store.close();
    invite();
    expect(audience.queryMembersByOwner).toHaveBeenCalledOnce();
  });

  it('drops picker callbacks after closing the editor or the case list', async () => {
    const {store, picker, audience} = setup();
    await store.open(false);
    const old = store.chooseMembers('house',[],vi.fn());
    store.closeEditor();
    await old;
    picker.ensureAssetMemberPickerPopupLoaded.mockImplementationOnce(() => store.closeEditor());
    await store.chooseMembers('house',[],vi.fn());
    picker.ensureAssetMemberPickerPopupLoaded.mockImplementationOnce(() => store.close());
    await store.chooseMembers('house',[],vi.fn());
    expect(picker.openActivityInvitePopup).not.toHaveBeenCalled();
    await store.open(false);
    audience.queryMembersByOwner.mockRejectedValueOnce(new Error('late'));
    await store.edit();
    store.closeEditor();
    await store.edit();
    store.closeEditor();
    await store.editTask({...task, communityId:''});
    expect(store.audienceMembers()).toEqual([]);
    expect(store.error()).toBe('');
  });



  it('only opens a case chat after successful workspace selection and creation', async () => {
    const {store, workspaces, chats, activities, actor} = setup();
    await store.open(false);
    workspaces.select.mockResolvedValueOnce(false);
    await store.openChat(record);
    const stale = store.openChat(record);
    actor.set('second');
    await stale;
    expect(chats.ensureServiceChat).not.toHaveBeenCalled();
    await store.openChat(record,'quote');
    expect(chats.ensureServiceChat).toHaveBeenCalledWith(expect.objectContaining({caseId:record.id,caseOfferId:'quote'}));
    expect(activities.openEventChat).toHaveBeenCalledWith(expect.objectContaining({chatId:'chat'}),expect.objectContaining({title:'Case'}));
    chats.ensureServiceChat.mockResolvedValueOnce(null).mockImplementationOnce(() => {actor.set('third');return {id:'late'};})
      .mockImplementationOnce(() => {store.close();return {id:'late'};});
    for (let i=0;i<3;i++) await store.openChat(record);
    expect(activities.openEventChat).toHaveBeenCalledOnce();
    chats.ensureServiceChat.mockRejectedValueOnce(new Error('offline'));
    await store.openChat(record);
    expect(store.error()).toBe('case.chat.failed');
  });

  it('discards stale chat context, errors and late members when the case or account changes', async () => {
    const {store, actor, service, nav, chats} = setup();
    service.detail.mockResolvedValueOnce({...record,id:'old'}).mockRejectedValueOnce(new Error());
    await Promise.all([store.loadChatContext('old'),store.loadChatContext('new')]);
    expect(store.chatContext()).toBeNull();
    const context = store.loadChatContext('case');
    actor.set('other');
    await context;
    expect(store.chatContext()).toBeNull();
    service.detail.mockRejectedValueOnce({status:403});
    await store.fromChat('case','members');
    expect(store.error()).toBe('case.load.unavailable');
    const read = store.fromChat('case','members');
    store.close();
    await read;
    service.detail.mockRejectedValueOnce(new Error());
    const fail = store.fromChat('case','members');
    actor.set('next');
    await fail;
    expect(nav).not.toHaveBeenCalled();
    expect(store.error()).toBe('');
    chats.ensureServiceChat.mockImplementationOnce(() => {store.close();throw Error();});
    await store.openChat(record);
    expect(store.error()).toBe('');
  });

  it('checks recommendations against current permissions, service and provider status', async () => {
    const {store, service} = setup();
    await store.inviteRecommendation(attachment);
    expect(store.canInviteRecommendation(attachment)).toBe(false);
    await store.loadChatContext('case');
    for (const invalid of [{type:'image'}, {entityId:''}, {ownerUserId:undefined}]) {
      expect(store.canInviteRecommendation({...attachment,...invalid})).toBe(false);
    }
    const staff = {accountId:'staff',serviceId:'svc',status:'accepted'};
    for (const invalid of [{canManage:false}, {status:'trash'}, {support:[staff]}]) {
      store.chatContext.set({...record,...invalid});
      expect(store.canInviteRecommendation(attachment)).toBe(false);
      await store.inviteRecommendation(attachment);
    }
    expect(service.action).not.toHaveBeenCalled();
    store.chatContext.set({...record,support:[{...staff,status:'declined'},{...staff,serviceId:'two'},{...staff,accountId:'owner'}]});
    expect(store.canInviteRecommendation(attachment)).toBe(true);
    await store.inviteRecommendation(attachment);
    expect(service.action).toHaveBeenCalledWith('case',{action:'invite-provider',providerAccountId:'staff',serviceId:'svc',version:3,userId:'actor'});
    await store.inviteRecommendation(attachment);
    expect(service.action.mock.calls[1][1].version).toBe(4);
  });

  it('sends a recommendation attachment only on confirmed success', async () => {
    const {store, service, offerings} = setup();
    const send = vi.fn();
    await store.fromChat('case','recommend',send);
    const choose = offerings.open.mock.calls[0][0];
    store.busy.set(true);
    choose(listing);
    expect(service.action).not.toHaveBeenCalled();
    store.busy.set(false);
    service.action.mockRejectedValueOnce({status:409});
    choose(listing);
    await vi.waitFor(() => expect(store.error()).toBe('case.changed'));
    expect(send).not.toHaveBeenCalled();
    choose(listing);
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    expect(send).toHaveBeenCalledWith(expect.objectContaining({...attachment,previewUrl:null,status:'available'}));
    choose(listing);
    store.close();
    choose(listing);
    await vi.waitFor(() => expect(store.busy()).toBe(false));
    expect(send).toHaveBeenCalledOnce();
    expect(service.action).toHaveBeenCalledTimes(3);
  });

  it('restricts a service invitation to one accepted member of staff', async () => {
    const {store, offerings, picker, selection, service} = setup();
    await store.open(false);
    await store.showProviders({...record,support:[{status:'declined',serviceId:'no'}, {}, {serviceId:'svc'}]});
    expect(offerings.openProviders).toHaveBeenCalledWith('Meter',['svc']);
    await store.chooseProvider(record);
    const choose = offerings.open.mock.calls[0][0];
    const team = {...listing,service:{...listing.service, staffAccountIds:['staff','other']}};
    choose(team);
    await vi.waitFor(() => expect(picker.openActivityInvitePopup).toHaveBeenCalledOnce());
    expect(selection()).toMatchObject({selectionLimit:1,initialSelection:[],initialCandidates:[candidates[2]]});
    selection().onApply([]);
    selection().onApply([candidates[2]]);
    expect(service.action).toHaveBeenCalledExactlyOnceWith('case',expect.objectContaining({action:'invite-provider',providerAccountId:'staff'}));
    await vi.waitFor(() => expect(store.busy()).toBe(false));
    selection().onApply([candidates[2]]);
    choose(team);
    store.closeEditor();
    await vi.waitFor(() => expect(picker.ensureAssetMemberPickerPopupLoaded).toHaveBeenCalledTimes(2));
    store.close();
    selection().onApply([candidates[2]]);
    expect(service.action).toHaveBeenCalledOnce();
    expect(picker.openActivityInvitePopup).toHaveBeenCalledOnce();
  });



  it('handles an initial task counter failure and discards an audience arriving after close', async () => {
    const {store, service, nav, picker, selection} = setup();
    service.tasks.mockRejectedValueOnce(new Error('offline'));
    await store.open();
    await vi.waitFor(() => expect(store.error()).toBe('case.tasks.load.failed'));
    const edit = store.edit();
    store.closeEditor();
    await edit;
    expect(store.audienceMembers()).toEqual([]);
    await store.openMembers(record);
    nav.mock.calls[0][0].onInvite();
    await vi.waitFor(() => expect(picker.openActivityInvitePopup).toHaveBeenCalledOnce());
    selection().onApply([candidates[0]]);
    expect(service.action).toHaveBeenCalledWith('case',expect.objectContaining({version:3,memberAccountIds:['owner']}));
  });

  it('keeps the first chat context when loaded before initial effects run', async () => {
    const {store} = setup(false);
    const loading = store.loadChatContext(record.id);
    TestBed.tick();
    await loading;
    expect(store.chatContext()).toBe(record);
  });
});
