import { LocalCaseAppointmentsRepository } from '../../repositories/community/case-appointments.repository';
import { PricingBuilder } from '../../../../base/builders/payments/pricing.builder';
import {LocalCommunityCasesRepository} from '../../repositories/community/community-cases.repository';
import {TestBed} from '@angular/core/testing';
import {WorkspaceLocalMemoryDb} from '../../../../common/workspace.db';
import {RouteDelayService} from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import {SeedUsersRepository} from '../../../seed/repositories/accounts/users-seed.repository';
import {SeedCommunityGroupsRepository} from '../../../seed/repositories/groups/community-groups-seed.repository';
import {SeedServiceOfferingsRepository} from '../../../seed/repositories/community/service-offerings-seed.repository';
import {SeedCommunityCasesRepository} from '../../../seed/repositories/community/community-cases-seed.repository';
import {LocalCaseAppointmentsService} from './case-appointments.service';
import {LocalCommunityCasesService} from './community-cases.service';
import {LocalServiceOfferingsService} from './service-offerings.service';
import {COMMUNITY_BASE_GROUP_ID} from '../../../../contracts/groups/group-type';
describe('Shared case appointment schedule and notifications',()=>{
 let db:WorkspaceLocalMemoryDb,service:LocalCaseAppointmentsService,cases:LocalCommunityCasesService,alex:string,maya:string,anna:string;
 const caseId='community-case-park-meters',serviceId='service-anna-meters';
 beforeEach(async()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-05T07:00:00Z'));
  TestBed.configureTestingModule({providers:[{provide:RouteDelayService,useValue:{waitForRouteDelay:async()=>undefined}}]});
  db=TestBed.inject(WorkspaceLocalMemoryDb);await db.resetStorage();const users=TestBed.inject(SeedUsersRepository).seedDefaults();TestBed.inject(SeedCommunityGroupsRepository).seedDefaults(users);
  TestBed.inject(SeedServiceOfferingsRepository).seedDefaults();TestBed.inject(SeedCommunityCasesRepository).seedDefaults();
  const id=(name:string)=>users.find(u=>u.name===name&&!u.workspaceGroupId)!.id;alex=id('Alex Turner');maya=id('Maya Stone');anna=id('Farkas Anna');
  // Appointment acceptance needs an invited provider, not the accepted general demo seed.
  const records=TestBed.inject(LocalCommunityCasesRepository),invited=structuredClone(records.findCase(caseId)!);
  invited.support.find(member=>member.accountId===anna)!.status='invited';invited.memberStates={...invited.memberStates,[anna]:'invited'};
  records.saveCase(invited,invited.version);
  const offerings=TestBed.inject(LocalServiceOfferingsService),offering=(await offerings.detail(anna,serviceId)).service;
  await offerings.save({...offering,userId:anna,slotsEnabled:true,startAtIso:'2026-10-12T09:00:00Z',endAtIso:'2026-10-31T18:00:00Z',frequency:'Weekly',durationMinutes:60,
    slotTemplates:[{id:'morning',startAt:'2026-10-12T09:00:00Z'},{id:'afternoon',startAt:'2026-10-12T14:00:00Z'}]});
  service=TestBed.inject(LocalCaseAppointmentsService);cases=TestBed.inject(LocalCommunityCasesService);
 });
 afterEach(()=>{TestBed.resetTestingModule();vi.useRealTimers();});
 const slots=()=>service.slots(caseId,serviceId,anna,{userId:alex,eventId:caseId,rangeStart:'2026-10-12',rangeEnd:'2026-10-12'});
 const accept=async()=>{const c=await cases.detail(anna,caseId);await cases.action(caseId,{userId:anna,action:'accept-invite',version:c.version});};
 it('checks personal blocks before showing an offer or booking a known slot', async () => {
  await accept();
  const available = await slots();
  const offerings = TestBed.inject(LocalServiceOfferingsService);
  const a = `group:${COMMUNITY_BASE_GROUP_ID}:${alex}`, b = `group:${COMMUNITY_BASE_GROUP_ID}:${anna}`;
  for (const outgoing of [true, false]) {
   db.write(state => ({ ...state, users: { ...state.users, byId: { ...state.users.byId,
    [a]: { ...state.users.byId[a], blockedUserIds: outgoing ? [b] : [] },
    [b]: { ...state.users.byId[b], blockedUserIds: outgoing ? [] : [a] }
   } } }));
   const page = await offerings.page(alex, {page:0,pageSize:1,filters:{scope:'discover',serviceIds:[serviceId]}});
   expect(page.total).toBe(0);
   await expect(offerings.detail(alex,serviceId)).rejects.toThrow('Service unavailable');
   const current = await cases.detail(alex, caseId);
   for (const action of ['recommend', 'invite-provider'] as const) {
    await expect(cases.action(caseId, {userId:alex, action, version:current.version, providerAccountId:anna, serviceId})).rejects.toThrow('Invalid provider');
   }
   await expect(slots()).rejects.toThrow('Forbidden');
   await expect(service.save(caseId,{ userId:alex,serviceId,providerAccountId:anna,
    slotIds:[available.result.slots[0].id],version:available.version,operationId:'blocked' })).rejects.toThrow('Forbidden');
   expect((await offerings.detail(anna,serviceId)).canManage).toBe(true);
  }
 });
 it('requires an accepted case provider, preserves external isolation and notifies others once per booking operation',async()=>{
  expect((await slots()).result.slots).toHaveLength(0);await accept();const page=await slots();expect(page.result.slots).toHaveLength(2);
  const request={userId:alex,serviceId,providerAccountId:anna,slotIds:[page.result.slots[0].id],version:page.version,operationId:'booking-1'};
  const saved=await service.save(caseId,request);expect(saved.appointments).toHaveLength(1);
  expect(await service.save(caseId,request)).toEqual(saved);
  expect((await service.calendar(anna,'2026-10-12','2026-10-12'))[0]).toMatchObject({caseId,caseType:'meter-replacement',caseStatus:'open'});
  const notifications=Object.values(db.read().notifications.byId).filter(n=>n.kind==='case-appointments-updated');
  expect(notifications.map(n=>n.recipientUserId)).toContain(anna);expect(notifications.map(n=>n.recipientUserId)).not.toContain(alex);
  expect(new Set(notifications.map(n=>n.id)).size).toBe(notifications.length);
  expect(Object.values(db.read().activityMembers.byId).some(m=>m.ownerId==='community-park-court'&&m.userId===anna)).toBe(false);
 });
 it('rejects stale writes and double booking across clients, and frees cancelled appointments',async()=>{
  await accept();const page=await slots(),slotId=page.result.slots[0].id;
  const first=await service.save(caseId,{userId:alex,serviceId,providerAccountId:anna,slotIds:[slotId],version:null,operationId:'first'});
  await expect(service.save(caseId,{userId:maya,serviceId,providerAccountId:anna,slotIds:[slotId],version:null,operationId:'stale'})).rejects.toThrow();
  await expect(service.save(caseId,{userId:maya,serviceId,providerAccountId:anna,slotIds:[slotId],version:first.version,operationId:'occupied'})).rejects.toThrow();
  const cancelled=await service.save(caseId,{userId:alex,serviceId,providerAccountId:anna,slotIds:[],version:first.version,operationId:'cancel'});
  expect(cancelled.appointments).toHaveLength(0);
  const next=await service.save(caseId,{userId:maya,serviceId,providerAccountId:anna,slotIds:[slotId],version:cancelled.version,operationId:'other'});expect(next.appointments).toHaveLength(1);
  await db.flushToIndexedDb();expect(db.read().serviceProviderCalendars.byId[anna].appointments.map(a=>a.status)).toEqual(['cancelled','booked']);
 });
 it('checks overlaps across different cases and services owned by the same provider',async()=>{
  await accept();const page=await slots();await service.save(caseId,{userId:alex,serviceId,providerAccountId:anna,slotIds:[page.result.slots[0].id],version:null,operationId:'first'});
  const offerings=TestBed.inject(LocalServiceOfferingsService),original=(await offerings.detail(anna,serviceId)).service;
  let other=await offerings.save({...original,userId:anna,id:undefined,version:undefined,title:'Another service'});other=await offerings.action(anna,other.service.id,'publish',other.service.version);
  let c=await cases.detail(maya,'community-case-riverside-leak');c=await cases.action(c.id,{userId:maya,action:'invite-provider',providerAccountId:anna,serviceId:other.service.id,version:c.version});
  c=await cases.action(c.id,{userId:anna,action:'accept-invite',version:c.version});
  const otherSlots=await service.slots(c.id,other.service.id,anna,{userId:alex,eventId:c.id,rangeStart:'2026-10-12',rangeEnd:'2026-10-12'});
  expect(otherSlots.result.slots[0].availableSlots).toBe(0);
  await expect(service.save(c.id,{userId:alex,serviceId:other.service.id,providerAccountId:anna,slotIds:[otherSlots.result.slots[0].id],version:otherSlots.version,operationId:'overlap'})).rejects.toThrow();
 });
 it('respects closed date overrides and keeps calendar data scoped to the provider',async()=>{
  await accept();const offerings=TestBed.inject(LocalServiceOfferingsService),s=(await offerings.detail(anna,serviceId)).service;
  await offerings.save({...s,userId:anna,slotTemplates:[...s.slotTemplates,{id:'closed',startAt:'2026-10-12T09:00:00Z',overrideDate:'2026-10-12',closed:true,subEventDefinitions:[]}]});
  expect((await slots()).result.slots).toHaveLength(0);
  await expect(service.slots('community-case-riverside-leak',serviceId,anna,{userId:anna,eventId:'x'})).rejects.toThrow();
  expect(await service.calendar(alex,'2026-10-01','2026-10-31')).toEqual([]);
 });

 it('prepares one catalog per request, groups same-day choices and retains appointment ids on edits', async () => {
  await accept();
  const prepare = vi.spyOn(PricingBuilder, 'prepareEventPricing');
  const generate = vi.spyOn(service as any, 'occurrences');
  try {
   const page = await slots();
   expect(page.result.days).toMatchObject([{slotCount: 2, availableSlots: 2, bookedByViewer: false}]);
   expect(prepare).toHaveBeenCalledTimes(1);
   prepare.mockClear();
   generate.mockClear();
   const [morning, afternoon] = page.result.slots;
   const request = {userId: alex, serviceId, providerAccountId: anna, slotIds: [afternoon.id, morning.id, morning.id]};
   const saved = await service.save(caseId, {...request, version: null, operationId: 'both'});
   expect(saved.appointments).toHaveLength(2);
   expect(generate).toHaveBeenCalledOnce();
   expect(prepare).toHaveBeenCalledOnce();
   const reserved = await slots();
   expect(reserved.result.days).toMatchObject([{slotCount: 2, availableSlots: 0, bookedByViewer: true}]);
   expect(reserved.result.slots.map(row => row.bookedByViewer)).toEqual([true, true]);
   const next = await service.save(caseId, {...request, slotIds: [morning.id], version: saved.version, operationId: 'one'});
   expect(next.appointments).toEqual(saved.appointments.filter(row => row.slotId === morning.id));
   expect((await slots()).result.slots.map(row => row.availableSlots)).toEqual([0, 1]);
  } finally {
   generate.mockRestore();
   prepare.mockRestore();
  }
 });

 it('treats touching endpoints as available and rejects overlapping selections before writing', async () => {
  await accept();
  const offerings = TestBed.inject(LocalServiceOfferingsService);
  const offering = (await offerings.detail(anna, serviceId)).service;
  await offerings.save({...offering, userId: anna, slotTemplates: [
   {id: 'early', startAt: '2026-10-12T09:00:00Z'}, {id: 'middle', startAt: '2026-10-12T09:30:00Z'},
   {id: 'late', startAt: '2026-10-12T10:00:00Z'}
  ]});
  const [early, middle, late] = (await slots()).result.slots;
  const request = {userId: alex, serviceId, providerAccountId: anna, version: null};
  await expect(service.save(caseId, {...request, slotIds: [middle.id, early.id], operationId: 'invalid'})).rejects.toThrow('Unavailable slot');
  expect((await slots()).appointments).toEqual([]);
  const saved = await service.save(caseId, {...request, slotIds: [early.id], operationId: 'early'});
  expect((await slots()).result.slots.map(row => [row.availableSlots, row.bookedByViewer])).toEqual([
   [0, true], [0, false], [1, false]
  ]);
  const next = await service.save(caseId, {...request, userId: maya, version: saved.version, slotIds: [late.id], operationId: 'late'});
  expect(next.appointments).toHaveLength(1);
  const updated = await slots();
  expect(updated.result.slots.map(row => row.availableSlots)).toEqual([0, 0, 0]);
  expect(updated.appointments.map(item => item.slotId)).toEqual([early.id]);
 });

 it('pages only future bookings and keeps daily counts independent of the page size', async () => {
  await accept();
  const page = await slots();
  const ids = page.result.slots.map(row => row.id);
  const saved = await service.save(caseId, {userId:alex, serviceId, providerAccountId:anna, slotIds:ids, version:null, operationId:'initial'});
  const request = {userId:alex, eventId:caseId, view:'basket', limit:1};
  const basket = await service.slots(caseId, serviceId, anna, request);
  expect(basket.result).toMatchObject({total:2, nextCursor:'1', days:[{slotCount:2, bookedByViewer:true}]});
  const next = await service.slots(caseId, serviceId, anna, {...request, cursor:basket.result.nextCursor});
  expect(next.result.nextCursor).toBeNull();
  expect(next.result.slots[0].id).not.toBe(basket.result.slots[0].id);
  expect((await service.slots(caseId, serviceId, anna, {...request, userId:maya})).result.total).toBe(0);
  vi.setSystemTime(new Date('2026-10-12T11:00:00Z'));
  expect((await service.slots(caseId, serviceId, anna, request)).result.total).toBe(1);
  expect(saved.appointments).toHaveLength(2);
 });

 it('checks cancellation permissions, keeps siblings intact and does not repeat the write', async () => {
  await accept();
  const ids = (await slots()).result.slots.map(row => row.id);
  const saved = await service.save(caseId, {userId:alex, serviceId, providerAccountId:anna, slotIds:ids, version:null, operationId:'book'});
  const [first, second] = saved.appointments;
  const before = db.read().serviceProviderCalendars.byId[anna];
  await expect(service.cancel(alex, caseId, anna, 'unknown')).rejects.toThrow('Forbidden');
  await expect(service.cancel(alex, caseId, 'absent', first.id)).rejects.toThrow('Forbidden');
  const outsider = vi.spyOn(cases, 'canManage').mockReturnValue(false);
  await expect(service.cancel(maya, caseId, anna, first.id)).rejects.toThrow('Forbidden');
  outsider.mockRestore();
  expect(db.read().serviceProviderCalendars.byId[anna].version).toBe(saved.version);
  await service.cancel(alex, caseId, anna, first.id);
  const changed = db.read().serviceProviderCalendars.byId[anna];
  expect(before.appointments[0].status).toBe('booked');
  expect(changed.appointments).toMatchObject([{status:'cancelled'}, second]);
  expect(changed.lastOperationId).toBeNull();
  await service.cancel(alex, caseId, anna, first.id);
  expect(db.read().serviceProviderCalendars.byId[anna].version).toBe(changed.version);
  await service.cancel(anna, caseId, anna, second.id);
  expect((await slots()).appointments).toEqual([]);
  const repo = TestBed.inject(LocalCaseAppointmentsRepository);
  expect(() => repo.save(before, before.version)).toThrow('case.appointments.changed');
 });

 it('validates cursors, calendar boundaries and unknown slot ids without saving an operation', async () => {
  const request = {userId:alex, serviceId, providerAccountId:anna, slotIds:['bad'], version:null, operationId:'check'};
  await expect(service.save(caseId, {...request, operationId:' '})).rejects.toThrow('Invalid selection');
  await expect(service.save(caseId, {...request, slotIds:Array(51).fill('id')})).rejects.toThrow('Invalid selection');
  await expect(service.save(caseId, request)).rejects.toThrow('Unavailable slot');
  await accept();
  await expect(service.save(caseId, request)).rejects.toThrow('Invalid slot');
  await expect(service.save(caseId, {...request, slotIds:['bad:2026-10-12T05:00:00Z']})).rejects.toThrow('Unavailable slot');
  await expect(service.calendar(alex, '2026-11-01', '2026-10-01')).rejects.toThrow('Invalid range');
  await expect(service.slots(caseId, serviceId, anna, {userId:alex, eventId:caseId, cursor:'-1'})).rejects.toThrow('Invalid cursor');
  const valid = {...request, slotIds:[(await slots()).result.slots[0].id]};
  await service.save(caseId, valid);
  await expect(service.save(caseId, {...valid, slotIds:[]})).rejects.toThrow('Conflict');
 });

 it('combines the provider schedule with assigned tasks spanning the day and excludes deleted tasks', async () => {
  await accept();
  const ids = (await slots()).result.slots.map(row => row.id);
  await service.save(caseId, {userId:alex, serviceId, providerAccountId:anna, slotIds:ids, version:null, operationId:'book'});
  const records = TestBed.inject(LocalCommunityCasesRepository);
  const c = structuredClone(records.findCase(caseId)!);
  const task = {id:'prep', title:'Prep', description:'', status:'todo' as const, assigneeAccountIds:[anna], dependsOnIds:[],
    startAtIso:'2026-10-11T12:00:00Z', endAtIso:'2026-10-12T07:00:00Z'};
  c.boardTasks = [task, {...task, id:'check', startAtIso:'2026-10-12T10:00:00Z', endAtIso:null},
   {...task, id:'gone', status:'deleted'}, {...task, id:'expired', endAtIso:'2026-10-11T16:00:00Z'},
   {...task, id:'undated', startAtIso:null}];
  records.saveCase(c, c.version);
  const entries = (await service.calendar(anna, '2026-10-12', '2026-10-12')).filter(entry => entry.caseId === caseId);
  expect(entries.map(entry => entry.task?.id ?? entry.appointment?.slotId)).toEqual(['prep', ids[0], 'check', ids[1]]);
 });

 it('requires active participation before returning appointment data even if the case is visible', async () => {
  const request = {userId:anna, eventId:caseId};
  await expect(service.slots(caseId, serviceId, maya, {...request, userId:alex})).rejects.toThrow('Forbidden');
  await expect(service.slots(caseId, serviceId, anna, request)).rejects.toThrow('Forbidden');
  await accept();
  expect((await service.slots(caseId, serviceId, anna, request)).result.total).toBeGreaterThan(0);
  const records = TestBed.inject(LocalCommunityCasesRepository);
  const c = structuredClone(records.findCase(caseId)!);
  c.memberStates = {...c.memberStates, [alex]:'left'};
  records.saveCase(c, c.version);
  await expect(slots()).rejects.toThrow('Forbidden');
 });

 it('ignores out-of-window occurrences and orders one-off slots that start together by id', async () => {
  await accept();
  const offerings = TestBed.inject(LocalServiceOfferingsService);
  const offering = (await offerings.detail(anna, serviceId)).service;
  const overrideDate = '2026-10-12';
  await offerings.save({...offering, userId:anna, slotTemplates:[
   {id:'z', startAt:overrideDate+'T09:00:00Z', overrideDate}, {id:'a', startAt:overrideDate+'T09:00:00Z', overrideDate},
   {id:'prior', startAt:overrideDate+'T08:30:00Z', overrideDate}
  ]});
  expect((await slots()).result.slots.map(slot => slot.slotTemplateId)).toEqual(['a','z']);
 });

 it('keeps older provider calendars readable and excludes tasks on a cancelled case', async () => {
  await accept();
  const [first] = (await slots()).result.slots;
  const saved = await service.save(caseId, {userId:alex, serviceId, providerAccountId:anna,
   slotIds:[first.id], version:null, operationId:'initial'});
  const [appointment] = saved.appointments;
  const records = TestBed.inject(LocalCommunityCasesRepository);
  const c = structuredClone(records.findCase(caseId)!);

  const old = {...appointment, serviceId:'missing', customerAccountId:'missing'};
  const calendar = {id:anna, appointments:[old, {...old, id:'invalid', startAtIso:'bad'}],
   lastOperationId:null, lastOperationSignature:null, version:null};
  db.write(state => ({...state, serviceProviderCalendars:{ids:[anna], byId:{[anna]:calendar}}}));
  expect((await slots()).result.slots[0].availableSlots).toBe(0);
  c.status = 'cancelled';
  records.saveCase(c, c.version);
  expect((await slots()).result.total).toBe(0);
  const entries = await service.calendar(anna, '2026-10-12','2026-10-12');
  expect(entries.filter(entry => entry.caseId === caseId)).toMatchObject([{customerName:'', serviceTitle:'', task:null}]);
  expect(await service.calendar(anna, '2026-10-13','2026-10-13')).toEqual([]);
  await service.cancel(anna, caseId, anna, old.id);
  expect(db.read().serviceProviderCalendars.byId[anna].version).toBe(0);
 });
});
