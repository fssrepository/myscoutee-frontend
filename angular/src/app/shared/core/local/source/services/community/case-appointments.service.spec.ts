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
});
