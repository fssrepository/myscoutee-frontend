import { LocalActivityMembersRepository } from '../../repositories/events/activity-members.repository';
import type { CaseCommand, SaveCommunityCase } from '../../../../contracts/community/community-case.interface';
import { LocalServiceOfferingsRepository } from '../../repositories/community/service-offerings.repository';
import { LocalCommunityAccessService } from './community-access.service';
import { vi } from 'vitest';
import { WorkspaceChatsRepository } from '../../repositories/chat/workspace-chats.repository';
import { CHATS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import { LocalCommunityCasesRepository } from '../../repositories/community/community-cases.repository';
import { WorkspaceLocalChatsService } from '../chat/workspace-chats.service';
import { WorkspaceUserProfileStore } from '../../../../../ui/context/stores/profile/workspace-user-profile.store';
import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { SeedUsersRepository } from '../../../seed/repositories/accounts/users-seed.repository';
import { SeedCommunityGroupsRepository } from '../../../seed/repositories/groups/community-groups-seed.repository';
import { SeedCommunityCasesRepository } from '../../../seed/repositories/community/community-cases-seed.repository';
import { LocalCommunityCasesService } from './community-cases.service';
import { COMMUNITY_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';

describe('Community shared cases and scheduled reminders', () => {
  let db: WorkspaceLocalMemoryDb, service: LocalCommunityCasesService;
  let alex: string, maya: string, provider: string;
  const query = { page: 0, pageSize: 20 };
  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [{ provide: RouteDelayService, useValue: { waitForRouteDelay: async () => undefined } }] });
    db = TestBed.inject(WorkspaceLocalMemoryDb); await db.resetStorage();
    const users = TestBed.inject(SeedUsersRepository).seedDefaults();
    TestBed.inject(SeedCommunityGroupsRepository).seedDefaults(users);
    TestBed.inject(SeedCommunityCasesRepository).seedDefaults();
    const account = (name: string) => users.find(u => u.name === name && !u.workspaceGroupId)!.id;
    alex = account('Alex Turner'); maya = account('Maya Stone'); provider = account('Farkas Anna');
    service = TestBed.inject(LocalCommunityCasesService);
  });
  afterEach(() => TestBed.resetTestingModule());
  const notifications = (db: WorkspaceLocalMemoryDb) => Object.values(db.read().notifications.byId);

  it('calendar ranges include visible task dates beyond list paging, without changing list counts or provider visibility', async () => {
    const month = {...query, pageSize: 1, view: 'month', rangeStart: '2026-10-01', rangeEnd: '2026-10-31'};
    const rows = await service.page(alex, month);
    expect(rows.items.map(c => c.id).sort()).toEqual(['community-case-park-meters', 'community-case-riverside-leak']);
    expect(rows.nextCursor).toBeNull();
    expect(rows.context?.total).toBe((await service.page(alex, query)).context?.total);
    expect((await service.page(provider, month)).items.map(c => c.id)).toEqual(['community-case-park-meters']);
    expect((await service.page(alex, {...month, rangeStart: '2026-10-09', rangeEnd: '2026-10-10'})).items).toHaveLength(0);
    expect((await service.page(alex, {...month, filters: {caseType: 'fault'}})).items.map(c => c.id)).toEqual(['community-case-riverside-leak']);
    await expect(service.page(alex, {...month, rangeEnd: '2027-10-01'})).rejects.toThrow('Invalid calendar range');
    const repository = TestBed.inject(LocalCommunityCasesRepository);
    const c = structuredClone(repository.findCase('community-case-park-meters')!);
    c.boardTasks = (c.boardTasks ?? []).map(t => ({...t, status: 'deleted'}));
    repository.saveCase(c, c.version);
    expect((await service.page(provider, month)).items).toHaveLength(0);
  });
  it('creates one shared case exactly 45 days ahead, includes its owner in the reminder and does not duplicate on retry', async () => {
    const due = Date.parse('2026-11-19T09:00:00.000Z');
    expect(await service.createScheduledCases(COMMUNITY_BASE_GROUP_ID, new Date(due - 45 * 86400000 - 1))).toBe(0);
    expect(await service.createScheduledCases('myscoutee-work', new Date(due))).toBe(0);
    expect(await service.createScheduledCases(COMMUNITY_BASE_GROUP_ID, new Date(due - 45 * 86400000))).toBe(1);
    const cases = (await service.page(alex, query)).items.filter(c => c.scheduledTaskId);
    expect(cases).toHaveLength(1); expect(cases[0].affectedCount).toBe(4);
    const reminder = notifications(db).filter(n => n.kind === 'case-reminder');
    expect(reminder).toHaveLength(4); expect(reminder.map(n => n.recipientUserId)).toContain(alex);
    expect(reminder.every(n => n.payload?.['workspaceGroupId'] === COMMUNITY_BASE_GROUP_ID && n.sourceId === cases[0].id)).toBe(true);
    expect(await service.createScheduledCases(COMMUNITY_BASE_GROUP_ID, new Date(due - 45 * 86400000))).toBe(0);
    expect(notifications(db).filter(n => n.kind === 'case-reminder')).toHaveLength(4);
  });
  it.each([
    ['monthly', '2026-01-31T09:00:00.000Z', '2026-02-28T09:00:00.000Z'],
    ['quarterly', '2026-11-30T09:00:00.000Z', '2027-02-28T09:00:00.000Z'],
    ['yearly', '2028-02-29T09:00:00.000Z', '2029-02-28T09:00:00.000Z']
  ] as const)('advances %s through short months without resetting progress on description edits', async (frequency, startAtIso, expectedNext) => {
    const form = { userId: alex, title: `Recurrence ${frequency}`, description: 'Initial description',
      communityId: null, caseType: 'maintenance' as const, audienceAll: false, audienceAccountIds: [], startAtIso, nextDueAtIso: startAtIso, frequency, enabled: true };
    const task = await service.saveTask(form);
    await service.createScheduledCases(COMMUNITY_BASE_GROUP_ID, new Date(Date.parse(startAtIso) - 45 * 86400000));
    const advanced = (await service.tasks(alex, {page: 0, pageSize: 20, filters: {status: 'active'}})).items.find(t => t.id === task.id)!;
    expect(advanced.startAtIso).toBe(startAtIso);
    expect(advanced.nextDueAtIso).toBe(expectedNext);
    const edited = await service.saveTask({...form, id: task.id, version: advanced.version, description: 'Edited description'});
    expect(edited.startAtIso).toBe(startAtIso);
    expect(edited.nextDueAtIso).toBe(expectedNext);
    const changed = await service.saveTask({...form, id: task.id, version: edited.version, startAtIso: '2030-03-31T09:00:00.000Z'});
    expect(changed.nextDueAtIso).toBe('2030-03-31T09:00:00.000Z');
  });
  it('applies all schedule commands to current worker progress while preserving editor and permission guards', async () => {
    const startAtIso = '2026-11-28T12:52:00.000Z';
    const form = {userId: alex, title: 'Current schedule', description: 'Current description', communityId: null,
      caseType: 'maintenance' as const, audienceAll: false, audienceAccountIds: [], startAtIso,
      nextDueAtIso: startAtIso, frequency: 'yearly' as const, enabled: true};
    const task = await service.saveTask(form);
    await service.createScheduledCases(COMMUNITY_BASE_GROUP_ID, new Date(Date.parse(startAtIso) - 45 * 86400000));
    for (const action of ['pause', 'resume', 'trash', 'restore'] as const) {
      await expect(service.taskAction(maya, task.id, action, task.version)).rejects.toThrow('Forbidden');
      const changed = await service.taskAction(alex, task.id, action, task.version);
      expect(changed.version).toBeGreaterThan(task.version);
      expect(changed.nextDueAtIso).toBe('2027-11-28T12:52:00.000Z');
      expect(changed.description).toBe(form.description);
      expect(changed.status).toBe(action === 'trash' ? 'trash' : action === 'pause' ? 'paused' : 'active');
      await expect(service.taskAction(alex, task.id, action, task.version)).rejects.toThrow('Invalid schedule action');
    }
    await expect(service.saveTask({...form, id: task.id, version: task.version, title: 'Stale overwrite'})).rejects.toThrow('case.changed');
  });
  it('aggregates assigned cases across communities without giving an external provider access to private groups', async () => {
    expect((await service.page(alex, query)).items).toHaveLength(2);
    const rows = (await service.page(provider, query)).items;
    expect(rows.map(c => c.id)).toEqual(['community-case-park-meters']);
    expect(rows[0].canManage).toBe(false);
    await expect(service.detail(provider, 'community-case-riverside-leak')).rejects.toThrow();
    expect(Object.values(db.read().activityMembers.byId).some(m => m.userId === provider && m.ownerId === 'community-park-court')).toBe(false);
    expect((await service.tasks(provider, query)).items).toHaveLength(0);
  });
  it('notifies the manager of a resident report, never its author, and rejects a resident choosing All', async () => {
    const before = (await service.page(alex, query)).context!.total;
    const form = { userId: maya, title: 'Broken light', description: 'The entrance light is out.', communityId: 'community-riverside',
      caseType: 'fault' as const, audienceAll: false, audienceAccountIds: [maya] };
    const c = await service.save(form);
    expect(notifications(db).filter(n => n.sourceId === c.id).map(n => n.recipientUserId)).toEqual([alex]);
    expect((await service.page(alex, query)).context?.total).toBe(before + 1);
    const read = await service.read(alex, c.id);
    expect(read.unread).toBe(false);
    expect((await service.page(alex, query)).context?.total).toBe(before + 1);
    await expect(service.save({ ...form, audienceAll: true })).rejects.toThrow('Forbidden');
  });
  it('keeps an open editor version valid when another member marks the case read', async () => {
    const created = await service.save({userId: alex, title: 'Read without a conflict', description: '',
      communityId: 'community-park-court', caseType: 'maintenance', audienceAll: false, audienceAccountIds: [maya]});
    const before = (await service.page(alex, query)).context;
    expect((await service.detail(maya, created.id)).unread).toBe(true);
    expect((await service.read(maya, created.id)).version).toBe(created.version);
    const again = await service.read(maya, created.id);
    expect(again.version).toBe(created.version);
    expect(again.unread).toBe(false);
    expect((await service.page(alex, query)).context).toEqual(before);
    const started = await service.action(created.id, {userId: alex, action: 'start', version: created.version});
    expect(started.status).toBe('in-progress');
    expect(started.version).toBe(created.version + 1);
    await expect(service.save({userId: alex, id: created.id, version: created.version, title: 'Stale editor',
      description: '', communityId: 'community-park-court', caseType: 'maintenance', audienceAll: false, audienceAccountIds: [maya]}))
      .rejects.toThrow('case.changed');
  });
  it('uses current membership for leave and takeover even when another member changed the case version', async () => {
    const created = await service.save({userId: alex, title: 'Independent membership commands', description: '',
      communityId: 'community-park-court', caseType: 'maintenance', audienceAll: false, audienceAccountIds: [maya]});
    const joined = await service.action(created.id, {userId: maya, action: 'join', version: created.version});
    const left = await service.action(created.id, {userId: alex, action: 'leave', version: created.version});
    expect(left.version).toBe(joined.version + 1);
    expect(left.ownerAccountId).toBeNull();
    expect(left.status).toBe('open');
    expect((await service.detail(maya, created.id)).membershipStatus).toBe('accepted');
    const claimed = await service.action(created.id, {userId: maya, action: 'take-over', version: joined.version});
    expect(claimed.ownerAccountId).toBe(maya);
    await expect(service.action(created.id, {userId: alex, action: 'start', version: created.version})).rejects.toThrow('Forbidden');
    const finalLeave = await service.action(created.id, {userId: maya, action: 'leave', version: joined.version});
    expect(finalLeave.status).toBe('trash');
    expect(finalLeave.ownerAccountId).toBeNull();
  });
  it('validates lifecycle against current state while rejecting stale editor snapshots', async () => {
    const created = await service.save({userId: alex, title: 'Current lifecycle', description: '',
      communityId: 'community-park-court', caseType: 'maintenance', audienceAll: false, audienceAccountIds: [maya]});
    await service.action(created.id, {userId: maya, action: 'join', version: created.version});
    expect((await service.action(created.id, {userId: alex, action: 'start', version: created.version})).status).toBe('in-progress');
    await expect(service.action(created.id, {userId: alex, action: 'start', version: created.version})).rejects.toThrow('case.changed');
    await expect(service.action(created.id, {userId: alex, action: 'save-board-task', version: created.version})).rejects.toThrow('case.changed');
    await expect(service.action(created.id, {userId: alex, action: 'edit-offer', version: created.version})).rejects.toThrow('case.changed');
    expect((await service.action(created.id, {userId: alex, action: 'cancel', version: created.version})).status).toBe('cancelled');
    await expect(service.action(created.id, {userId: alex, action: 'complete', version: created.version})).rejects.toThrow('case.changed');
    expect((await service.action(created.id, {userId: alex, action: 'reopen', version: created.version})).status).toBe('open');
  });
  it('synchronizes all quotation rooms once, retaining resident order and isolating providers', () => {
    const record = structuredClone(TestBed.inject(LocalCommunityCasesRepository).findCase('community-case-park-meters')!);
    record.participantAccountIds = [alex, provider, maya, 'missing'];
    record.ownerAccountId = alex;
    record.memberStates = {};
    record.support = [{ accountId: provider, serviceId: null, status: 'accepted' }];
    record.audienceAccountIds = [alex, maya];
    record.chatAccountIds = [provider];
    record.offers = [provider, 'missing', alex].map((providerAccountId, i) => ({
      id: String(i), providerAccountId, serviceId: null, amount: 20,
      currency: 'EUR', note: '', status: 'accepted', createdAtIso: ''
    }));
    const repo = TestBed.inject(WorkspaceChatsRepository);
    const writes = vi.spyOn(db, 'write');
    repo.syncCaseChat(record);
    expect(writes).toHaveBeenCalledTimes(1);
    const profile = (account: string) => `group:${COMMUNITY_BASE_GROUP_ID}:${account}`;
    const members = (offer: number) => Object.values(db.read()[CHATS_TABLE_NAME].byId)
      .filter(chat => chat.id === `c-case-offer-${record.id}-${offer}`);
    expect(members(0)).toHaveLength(3);
    expect(members(0)[0].memberIds).toEqual([alex, provider, maya].map(profile));
    expect(members(1)[0].memberIds).toEqual([alex, maya].map(profile));
    expect(members(2)[0].memberIds).toEqual([alex, maya].map(profile));
    const previousRevision = members(0)[0].revision ?? 0;
    record.memberStates[provider] = 'left';
    repo.syncCaseChat(record);
    expect(writes).toHaveBeenCalledTimes(2);
    expect(members(0)).toHaveLength(2);
    expect(members(0)[0].memberIds).toEqual([alex, maya].map(profile));
    expect(members(0)[0].revision).toBeGreaterThan(previousRevision);
  });

  it('requires acceptance and an explicit chat invitation, then revokes the external provider conversation on leave', async () => {
    // This scenario exercises a pending invitation; the general demo seed is already accepted.
    const records = TestBed.inject(LocalCommunityCasesRepository);
    const invited = structuredClone(records.findCase('community-case-park-meters')!);
    invited.support.find(member => member.accountId === provider)!.status = 'invited';
    invited.memberStates = {...invited.memberStates, [provider]: 'invited'};
    records.saveCase(invited, invited.version);
    const profile = TestBed.inject(WorkspaceUserProfileStore), chats = TestBed.inject(WorkspaceLocalChatsService);
    const providerProfile = `group:${COMMUNITY_BASE_GROUP_ID}:${provider}`;
    profile.setActiveUserId(providerProfile);
    let c = await service.detail(provider, 'community-case-park-meters');
    const chatRequest = { serviceContext: 'case' as const, caseId: c.id, targetUserId: '', title: '', lastMessage: '' };
    await expect(chats.ensureServiceChat(chatRequest)).rejects.toThrow('Case unavailable');
    c = await service.action(c.id, {userId: provider, version: c.version, action: 'accept-invite'});
    c = await service.action(c.id, {userId: alex, version: c.version, action: 'invite-chat', memberAccountIds: [provider]});
    const chat = (await chats.ensureServiceChat({ serviceContext: 'case', caseId: c.id, targetUserId: '', title: '', lastMessage: '' }))!;
    expect(chat.memberIds).toContain(`group:${COMMUNITY_BASE_GROUP_ID}:${alex}`);
    expect(chat.memberIds).toContain(providerProfile);
    await chats.sendChatMessage(chat, 'Which meters are involved?', 'case-question');
    const notices = notifications(db).filter(n => n.kind === 'chat-message');
    expect(notices).toHaveLength(3); expect(notices.some(n => n.recipientUserId === provider)).toBe(false);
    await service.action(c.id, { userId: provider, version: c.version, action: 'leave' });
    expect(await chats.queryChatById(chat.id)).toBeNull();
    await expect(chats.sendChatMessage(chat, 'Another message', 'after-leave')).rejects.toThrow('Chat unavailable');
    expect(Object.values(db.read().activityMembers.byId).some(m => m.userId === provider && m.ownerId === 'community-park-court')).toBe(false);
  });

  it('uses unique selected members for the scheduled count and rejects unauthorized or stale edits', async () => {
    const form = { userId: alex, communityId: 'community-riverside', title: 'A shared repair', description: '', caseType: 'maintenance' as const,
      audienceAll: false, audienceAccountIds: [maya, maya], startAtIso: '2026-12-01T09:00:00Z', nextDueAtIso: '2026-12-01T09:00:00Z', frequency: 'once' as const, enabled: true };
    const task = await service.saveTask(form);
    expect(task.affectedCount).toBe(1);
    expect(task.nextDueAtIso).toBe('2026-12-01T09:00:00.000Z');
    await expect(service.saveTask({ ...form, userId: maya })).rejects.toThrow('Forbidden');
    await service.saveTask({ ...form, id: task.id, version: task.version, title: 'Changed' });
    await expect(service.saveTask({ ...form, id: task.id, version: task.version })).rejects.toThrow('case.changed');
  });

  const park = 'community-case-park-meters';
  const date = '2026-03-15T12:00:00.000Z';
  const boardTask = {id:'estimate', title:'Estimate', description:'', status:'todo' as const,
    dependsOnIds:[], assigneeAccountIds:[], startAtIso:null, endAtIso:null};
  const form = () => ({userId:alex,communityId:'community-park-court',title:'Repair',description:'',
    caseType:'maintenance' as const,audienceAll:false,audienceAccountIds:[maya]});
  const schedule = () => ({...form(),startAtIso:date,nextDueAtIso:date,frequency:'once' as const,enabled:true});

  function command(action:CaseCommand['action'], values:Partial<CaseCommand>={}, id=park) {
    const current = TestBed.inject(LocalCommunityCasesRepository).findCase(id)!;
    return service.action(id,{action,userId:alex,version:current.version,...values});
  }

  it('retains task order and validates dates, assignees, offers and dependencies before persisting', async () => {
    const original = await service.detail(alex,park);
    const save = (patch:object) => command('save-board-task',{task:{...boardTask,...patch}});
    await expect(command('save-board-task',{userId:provider})).rejects.toThrow('Forbidden');
    await expect(command('save-board-task',{version:-1})).rejects.toThrow('case.changed');
    await expect(command('save-board-task')).rejects.toThrow('Invalid task');
    for (const patch of [{id:''},{id:'x'.repeat(101)},{title:' '},{title:'x'.repeat(121)},{description:null},
        {description:'x'.repeat(4001)},{status:'invalid'}, {assigneeAccountIds:null}, {dependsOnIds:null},
        {assigneeAccountIds:Array(101).fill(alex)}, {dependsOnIds:Array(201).fill('a')}]) {
      await expect(save(patch)).rejects.toThrow('Invalid task');
    }
    const accepted = 'meters-anna-quote';
    for (const offerIds of [['missing'],[accepted,accepted],Array(101).fill(accepted)]) {
      await expect(save({offerIds})).rejects.toThrow('Invalid task quotation');
    }
    for (const patch of [{startAtIso:'invalid'}, {endAtIso:'invalid'}, {endAtIso:date}, {startAtIso:date,endAtIso:date}]) {
      await expect(save(patch)).rejects.toThrow('Invalid time');
    }
    await expect(save({assigneeAccountIds:['nobody']})).rejects.toThrow('Invalid assignee');
    await expect(save({dependsOnIds:['missing']})).rejects.toThrow('case.task.dependencies.cycle');
    await expect(save({dependsOnIds:['estimate']})).rejects.toThrow('case.task.dependencies.cycle');
    expect((await service.detail(alex,park)).version).toBe(original.version);
    const assigned = await save({assigneeAccountIds:[alex],offerIds:[accepted],dependsOnIds:['meters-scope'],
      startAtIso:date,endAtIso:'2026-03-15T13:00:00Z'});
    expect(assigned.boardTasks.at(-1)).toMatchObject({title:'Estimate',assigneeAccountIds:[alex]});
    const edited = await save({title:'Updated',assigneeAccountIds:[alex]});
    expect(edited.boardTasks).toHaveLength(original.boardTasks.length+1);
    expect(edited.boardTasks.at(-1)?.title).toBe('Updated');
    await expect(command('delete-board-task',{taskId:'absent'})).rejects.toThrow('Task not found');
    expect((await command('delete-board-task',{taskId:'estimate'})).boardTasks.at(-1)?.status).toBe('deleted');
    await command('cancel');
    await expect(save({})).rejects.toThrow('case.changed');
  });

  it('enforces the board limit on additions while still permitting updates', async () => {
    const repo = TestBed.inject(LocalCommunityCasesRepository);
    const c = repo.findCase(park)!;
    repo.saveCase({...c,boardTasks:Array.from({length:200},(_,i)=>({...boardTask,id:String(i)}))},c.version);
    await expect(command('save-board-task',{task:boardTask})).rejects.toThrow('Too many tasks');
    const changed = await command('save-board-task',{task:{...boardTask,id:'0',title:'Updated'}});
    expect(changed.boardTasks).toHaveLength(200);
    expect(changed.boardTasks.at(-1)?.title).toBe('Updated');
  });

  it('validates provider offers and policies, then lets the manager edit and review the current quote', async () => {
    const policy = {id:'policy',title:'Refund',description:'Return',required:true};
    const price = {amount:25,currency:'EUR',note:'Quote'};
    const offer = (patch:object) => command('offer',{userId:provider,...price,...patch});
    await expect(command('offer',price)).rejects.toThrow('Forbidden');
    await expect(command('edit-offer',{userId:provider})).rejects.toThrow('Forbidden');
    await expect(command('edit-offer',{offerId:'absent'})).rejects.toThrow('case.changed');
    for (const patch of [{amount:null},{amount:NaN},{amount:-1},{amount:100000001},{note:null},{note:'x'.repeat(4001)},
        {workPolicy:'x'.repeat(4001)}, {refundPolicy:'x'.repeat(4001)}, {currency:''},{currency:'eur'}]) {
      await expect(offer(patch)).rejects.toThrow('Invalid offer');
    }
    for (const items of [{},Array(101).fill(policy),[null],[policy,policy],...[{id:''},{id:'x'.repeat(101)},{title:' '},
        {title:'x'.repeat(121)},{description:''},{description:'x'.repeat(4001)},{required:null}].map(patch=>[{...policy,...patch}])]) {
      await expect(offer({workPolicies:items})).rejects.toThrow('Invalid offer policy');
    }
    const submitted = await offer({workPolicies:[policy],refundPolicy:'Legacy'});
    const offerId = submitted.offers.at(-1)!.id;
    expect(submitted.offers.at(-1)).toMatchObject({status:'pending',workPolicies:[policy],providerAccountId:provider});
    const edited = await command('edit-offer',{...price,workPolicy:'terms',refundPolicies:[policy],offerId,amount:42});
    expect(edited.offers.at(-1)).toMatchObject({amount:42,workPolicy:'terms',refundPolicies:[policy]});
    await expect(command('accept-offer',{offerId,userId:provider})).rejects.toThrow('Forbidden');
    await expect(command('accept-offer',{offerId:'missing'})).rejects.toThrow('case.changed');
    for (const [action,status] of [['reject-offer','rejected'],['pending-offer','pending'],['accept-offer','accepted']] as const) {
      expect((await command(action,{offerId})).offers.at(-1)?.status).toBe(status);
    }
    await command('complete');
    await expect(offer({})).rejects.toThrow('case.changed');
    await command('trash');
    await expect(command('accept-offer',{offerId})).rejects.toThrow('case.changed');
    await expect(command('trash')).rejects.toThrow('case.changed');
    await expect(command('invalid' as any)).rejects.toThrow('Invalid case action');
  });

  it('uses the existing membership key and never clones a roster for an individual access check', () => {
    const access = TestBed.inject(LocalCommunityAccessService);
    const members = TestBed.inject(LocalActivityMembersRepository);
    const group = 'community-park-court';
    const scan = vi.spyOn(members,'peekRecordsByOwner');
    expect(access.admin(group,alex)).toBe(true);
    expect(access.member(group,provider)).toBeUndefined();
    const current = members.communityMembership(group,alex)!;
    vi.spyOn(members,'communityMembership').mockReturnValueOnce({...current,status:'pending'});
    expect(access.member(group,alex)).toBeUndefined();
    expect(access.managedGroups(alex)).toContain(group);
    expect(access.admin(null,alex)).toBe(false);
    expect(access.actor(access.profileId(alex))).toBe(alex);
    expect(() => access.actor('missing')).toThrow('Forbidden');
    expect(() => access.requireBaseMember('missing')).toThrow('Forbidden');
    expect(() => access.group('missing')).toThrow('Group not found');
    expect(() => access.group(COMMUNITY_BASE_GROUP_ID)).toThrow('Group not found');
    expect(() => access.requireMember(group,provider)).toThrow('Forbidden');
    expect(() => access.requireAdmin(null,alex)).toThrow('Forbidden');
    expect(scan).not.toHaveBeenCalled();
    expect(() => access.audience(group,false,['missing'])).toThrow('Invalid audience');
    expect(() => access.audience(group,false,Array(10001).fill(alex))).toThrow('Invalid audience');
  });

  it('validates case fields, filters, date windows, cursors and catches changes of ownership', async () => {
    for (const patch of [{title:''},{title:'x'.repeat(121)},{description:null},{description:'x'.repeat(121)},{caseType:'invalid'}]) {
      await expect(service.save({...form(),...patch} as SaveCommunityCase)).rejects.toThrow('Invalid case');
    }
    await expect(service.save({...form(),communityId:null})).rejects.toThrow('A community group is required');
    const created = await service.save(form());
    const edit = {...form(),id:created.id,version:created.version};
    await expect(service.save({...edit,userId:maya})).rejects.toThrow('Forbidden');
    expect((await service.save({...edit,title:'Revised'})).title).toBe('Revised');
    await command('trash',{},created.id);
    await expect(service.save(edit)).rejects.toThrow('Forbidden');
    for (const filters of [{status:'invalid'}, {caseType:'other-type'}]) {
      await expect(service.page(alex,{...query,filters:filters as any})).rejects.toThrow('Invalid case filter');
    }
    for (const cursor of ['-1','1.5','1000001']) await expect(service.page(alex,{...query,cursor})).rejects.toThrow('Invalid cursor');
    const page = await service.page(alex,{...query,pageSize:1,filters:{status:'active'}});
    expect(page.nextCursor).toBe('1');
    expect((await service.page(alex,{...query,filters:{status:'trash'}})).items.map(item=>item.id)).toContain(created.id);
    for (const [rangeStart,rangeEnd] of [['bad','bad'],['2026-03-15','bad'],['2026-03-15','2026-03-14']]) {
      await expect(service.page(alex,{...query,view:'week',rangeStart,rangeEnd})).rejects.toThrow('Invalid calendar range');
    }
    const repo = TestBed.inject(LocalCommunityCasesRepository);
    const c = repo.findCase(park)!;
    repo.saveCase({...c,boardTasks:[{...boardTask,startAtIso:date}]},c.version);
    const week = {...query,view:'week',rangeStart:'2026-03-12',rangeEnd:'2026-03-18'};
    expect((await service.page(alex,week)).items.map(i=>i.id)).toContain(park);
    repo.saveCase({...c,boardTasks:undefined},c.version);
    expect((await service.page(alex,week)).items).toHaveLength(0);
  });

  it('invites and removes distinct members, protects the owner and validates chat participants', async () => {
    const {id} = await service.save(form());
    const members = (action:CaseCommand['action'],memberAccountIds:string[],userId=alex) => command(action,{memberAccountIds,userId},id);
    await expect(command('take-over',{userId:maya},id)).rejects.toThrow('Forbidden');
    await expect(command('leave',{userId:maya},id)).rejects.toThrow('case.changed');
    expect((await command('decline',{userId:maya},id)).membershipStatus).toBe('declined');
    await expect(command('decline',{userId:maya},id)).rejects.toThrow('case.changed');
    for (const action of ['invite-members','invite-chat'] as const) {
      await expect(members(action,[],alex)).rejects.toThrow('Forbidden');
      await expect(members(action,[alex],maya)).rejects.toThrow('Forbidden');
      await expect(members(action,Array(101).fill(alex))).rejects.toThrow('Forbidden');
    }
    await expect(members('invite-chat',[provider])).rejects.toThrow('Forbidden');
    const invite = await members('invite-members',[alex,maya,provider,provider]);
    expect(invite.members.filter(m=>m.accountId===provider)).toHaveLength(1);
    expect(invite.membershipStatus).toBe('accepted');
    const joined = await command('join',{userId:provider},id);
    expect((await command('join',{userId:provider},id)).version).toBe(joined.version);
    await members('invite-chat',[provider]);
    await expect(members('remove-member',['missing'])).rejects.toThrow('Invalid member');
    await expect(members('remove-member',[alex])).rejects.toThrow('Invalid member');
    await members('remove-member',[provider]);
    await expect(service.detail(provider,id)).rejects.toThrow('Case not found');
    await command('trash',{},id);
    await expect(command('join',{},id)).rejects.toThrow('Forbidden');
    await expect(members('invite-members',[provider])).rejects.toThrow('Forbidden');
    await expect(members('invite-chat',[maya])).rejects.toThrow('Forbidden');
  });

  it('checks recommendations, staff and provider visibility before inviting or replacing a recommendation', async () => {
    const {id} = await service.save(form());
    const access = TestBed.inject(LocalCommunityAccessService);
    const repo = TestBed.inject(LocalServiceOfferingsRepository);
    const serviceId = 'repair';
    const published = {id:serviceId,ownerAccountId:alex,baseGroupId:COMMUNITY_BASE_GROUP_ID,status:'published',staffAccountIds:[provider]};
    const recommend = (userId:string,providerAccountId:string,offer?:string) => command('recommend',{userId,providerAccountId,serviceId:offer},id);
    await expect(recommend(alex,'')).rejects.toThrow('Invalid provider');
    const hidden = vi.spyOn(access,'isHiddenPeer').mockReturnValueOnce(true);
    await expect(recommend(alex,provider)).rejects.toThrow('Invalid provider');
    hidden.mockReturnValue(false);
    await expect(recommend(alex,provider,serviceId)).rejects.toThrow('Invalid service');
    const find = vi.spyOn(repo,'find');
    for (const patch of [{baseGroupId:'wrong'},{status:'draft'},{staffAccountIds:[]}]) {
      find.mockReturnValueOnce({...published,...patch} as any);
      await expect(recommend(alex,provider,serviceId)).rejects.toThrow('Invalid service');
    }
    find.mockReturnValue(published as any);
    await expect(recommend(maya,provider)).rejects.toThrow('Forbidden');
    await command('join',{userId:maya},id);
    await recommend(maya,provider);
    await recommend(maya,alex,serviceId);
    await recommend(alex,provider,serviceId);
    await recommend(maya,provider,serviceId);
    const invite = (userId:string,providerAccountId:string,serviceId?:string) => command('invite-provider',{userId,providerAccountId,serviceId},id);
    await expect(invite(maya,provider)).rejects.toThrow('Forbidden');
    const first = await invite(alex,provider,serviceId);
    expect(first.support[0].status).toBe('invited');
    expect((await invite(alex,provider,serviceId)).version).toBe(first.version);
    await command('decline-invite',{userId:provider},id);
    await expect(command('accept-invite',{userId:provider},id)).rejects.toThrow('Forbidden');
    await invite(alex,provider);
    await command('join',{userId:provider},id);
    const other = await invite(alex,maya);
    expect(other.support.map(s=>s.status)).toEqual(['accepted','accepted']);
    await command('trash',{},id);
    await expect(recommend(alex,provider)).rejects.toThrow('Invalid provider');
  });

  it('handles missing legacy names and optional chat lists while retaining shared access', async () => {
    const repo = TestBed.inject(LocalCommunityCasesRepository);
    const c = repo.findCase(park)!;
    repo.saveCase({...c,communityId:'missing',chatAccountIds:undefined,
      recommendations:[{accountId:alex,providerAccountId:'missing-provider',serviceId:null}]},c.version);
    expect((await service.detail(alex,park)).communityName).toBe('');
    expect((await command('invite-chat',{memberAccountIds:[provider]})).chatAccountIds).toContain(provider);
    expect(TestBed.inject(LocalCommunityAccessService).isHiddenPeer(alex,provider)).toBe(false);
  });

  it('validates schedules, group audiences and access to a private reminder', async () => {
    for (const patch of [{frequency:'bad'}, {startAtIso:'bad'}]) {
      await expect(service.saveTask({...schedule(),...patch} as any)).rejects.toThrow('Invalid schedule');
    }
    await expect(service.saveTask({...schedule(),id:'missing'})).rejects.toThrow('Task not found');
    await expect(service.saveTask({...schedule(),audienceAccountIds:[]})).rejects.toThrow('Invalid audience');
    await expect(service.taskAction(alex,'missing','resume',0)).rejects.toThrow('Task not found');
    await expect(service.tasks(alex,{...query,filters:{status:'bad' as any}})).rejects.toThrow('Invalid schedule status');
    const personal = {...schedule(),communityId:null,audienceAccountIds:[]};
    const created = await service.saveTask(personal);
    const edit = {...personal,id:created.id,version:created.version};
    await expect(service.saveTask({...edit,userId:maya})).rejects.toThrow('Forbidden');
    expect((await service.tasks(maya,query)).items.map(t=>t.id)).not.toContain(created.id);
    const repo = TestBed.inject(LocalCommunityCasesRepository);
    const row = repo.findTask(created.id)!;
    repo.saveTask({...row,startAtIso:undefined} as any,row.version);
    await service.saveTask(edit);
    expect(await service.createScheduledCases(COMMUNITY_BASE_GROUP_ID,new Date(date))).toBe(1);
    const generated = repo.cases().find(c=>c.scheduledTaskId===created.id)!;
    expect(generated.ownerAccountId).toBe(alex);
    expect((await service.save({...personal,id:generated.id,version:generated.version,title:'Personal'})).title).toBe('Personal');
    expect(repo.findTask(created.id)?.enabled).toBe(false);
    expect((await service.tasks(alex,{...query,filters:{status:'paused'}})).items.map(t=>t.id)).toContain(created.id);
    await service.taskAction(alex,created.id,'trash',created.version);
    expect((await service.tasks(alex,{...query,filters:{status:'trash'}})).items.map(t=>t.id)).toContain(created.id);
    await expect(service.saveTask(edit)).rejects.toThrow('Task not found');
  });

  it('isolates visible shared reminders, keeps equal dates ordered and recovers after an interrupted run', async () => {
    const repo = TestBed.inject(LocalCommunityCasesRepository);
    const all = await service.saveTask({...schedule(),audienceAll:true});
    const selected = await service.saveTask(schedule());
    const excluded = await service.saveTask({...schedule(),audienceAccountIds:[alex]});
    const visible = (await service.tasks(maya,query)).items.map(t=>t.id);
    expect(visible).toContain(all.id);
    expect(visible).toContain(selected.id);
    expect(visible).not.toContain(excluded.id);
    expect((await service.tasks(alex,query)).items.map(t=>t.id).slice(0,3)).toEqual([all.id,selected.id,excluded.id].sort());
    await expect(service.taskAction(maya,all.id,'pause',all.version)).rejects.toThrow('Forbidden');
    const snapshot = repo.findTask(selected.id)!;
    expect(await service.createScheduledCases(COMMUNITY_BASE_GROUP_ID,new Date(date))).toBe(3);
    repo.saveTask(snapshot,repo.findTask(selected.id)!.version);
    expect(await service.createScheduledCases(COMMUNITY_BASE_GROUP_ID,new Date(date))).toBe(0);
    expect(repo.cases().filter(c=>c.scheduledTaskId===selected.id)).toHaveLength(1);
    const read = vi.spyOn(repo,'tasks').mockReturnValue([
      {...snapshot,baseGroupId:'different'}, {...snapshot,communityId:'missing'}, {...snapshot,audienceAccountIds:['removed']}
    ]);
    expect(await service.createScheduledCases(COMMUNITY_BASE_GROUP_ID,new Date(date))).toBe(0);
    expect((await service.tasks(maya,query)).items).toHaveLength(0);
    read.mockRestore();
  });

  it('updates both counters from the group index only and preserves changes of membership', async () => {
    const repo = TestBed.inject(LocalCommunityCasesRepository);
    const created = await service.save(form());
    const task = await service.saveTask(schedule());
    const c = repo.findCase(created.id)!, t = repo.findTask(task.id)!;
    const state = db.read();
    const indexed = {...state,activityMembers:{...state.activityMembers,get ids():never {throw new Error('full roster scan');}}};
    expect(LocalCommunityCasesRepository.withCounterWrite(indexed,{...c,title:'Revised'}).users).toBe(state.users);
    expect(LocalCommunityCasesRepository.withTaskCounterWrite(indexed,{...t,title:'Revised'}).users).toBe(state.users);
    const updated = LocalCommunityCasesRepository.withCounterWrite(indexed,{...c,memberStates:{[maya]:'removed'}});
    const owners = updated.serviceCases.byId[c.id].counterOwners!;
    expect(owners[alex]).toBeDefined();
    expect(owners[maya]).toBeUndefined();
    const changed = LocalCommunityCasesRepository.withTaskCounterWrite(indexed,{...t,audienceAccountIds:[]});
    const taskOwners = changed.communityScheduledTasks.byId[t.id].counterOwners!;
    expect(taskOwners[alex]).toBeDefined();
    expect(taskOwners[maya]).toBeUndefined();
    expect(changed.users.byId[maya].menuCounters?.['communityTask_active']).toBe((state.users.byId[maya].menuCounters?.['communityTask_active'] ?? 0)-1);
    const before = repo.context(alex);
    repo.groupAdminsChanged(c.communityId!);
    expect(repo.context(alex)).toEqual(before);
    expect(repo.findTask(t.id)?.counterOwners).toEqual(t.counterOwners);
    repo.completeFeedbackWork('missing');
    expect(() => repo.saveCase(c,-1)).toThrow('case.changed');
    expect(() => repo.saveTask(t,-1)).toThrow('case.changed');
    expect(() => repo.saveCase({...c,participantAccountIds:['nobody']},c.version)).toThrow('Case account not found');
    expect(() => repo.saveTask({...t,communityId:null,ownerAccountId:'nobody'},t.version)).toThrow('Task account not found');
  });

  it('handles absent groups, empty rosters and historic counter snapshots without menu totals', async () => {
    const repo = TestBed.inject(LocalCommunityCasesRepository);
    const c = repo.findCase(park)!, task = repo.tasks()[0], state = db.read();
    expect(repo.context('unknown')).toEqual({total:0});
    const groupId = c.communityId!;
    const group = state.communityGroups.byId[groupId];
    for (const lifecycleStatus of ['under-review','deleted'] as const) {
      const inactive = {...state,communityGroups:{...state.communityGroups,byId:{...state.communityGroups.byId,[groupId]:{...group,lifecycleStatus}}}};
      const next = LocalCommunityCasesRepository.withTaskCounterWrite(inactive,{...task,communityId:groupId});
      expect(next.communityScheduledTasks.byId[task.id].counterOwners).toEqual({});
    }
    const empty = {...state,activityMembers:{...state.activityMembers,idsByOwnerKey:{}}};
    expect(LocalCommunityCasesRepository.withTaskCounterWrite(empty,{...task,communityId:groupId})
      .communityScheduledTasks.byId[task.id].counterOwners).toEqual({});
    db.write(s=>({...s,users:{...s.users,byId:{...s.users.byId,[alex]:{...s.users.byId[alex],menuCounters:undefined}}}}));
    expect((await service.tasks(alex,query)).context?.total).toBe(0);
    repo.saveCase({...c,status:'trash'},c.version);
    repo.saveTask({...task,deleted:true},task.version);
    expect(repo.context(alex).total).toBe(0);
    expect(Object.values(db.read().users.byId[alex].menuCounters!).every(value => value >= 0)).toBe(true);
    db.write(s=>({...s,users:{...s.users,byId:{...s.users.byId,[alex]:{...s.users.byId[alex],
      menuCounters:{communityCase_invalid:1,communityCases:2,communityCase_open__fault:2}}}}}));
    expect(repo.context(alex)).toEqual({total:2,'open:fault':2});
  });
});
