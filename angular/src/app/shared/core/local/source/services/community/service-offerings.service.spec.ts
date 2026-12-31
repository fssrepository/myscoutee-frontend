import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { SeedUsersRepository } from '../../../seed/repositories/accounts/users-seed.repository';
import { SeedCommunityGroupsRepository } from '../../../seed/repositories/groups/community-groups-seed.repository';
import { SeedServiceOfferingsRepository } from '../../../seed/repositories/community/service-offerings-seed.repository';
import { LocalServiceOfferingsService } from './service-offerings.service';
import { LocalServiceOfferingsRepository } from '../../repositories/community/service-offerings.repository';
import { LocalFeedbackService } from '../feedback/feedback.service';
import { LocalFeedbackEvaluationsRepository } from '../../repositories/feedback/feedback-evaluations.repository';
import { COMMUNITY_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
describe('Community service ownership, discovery and submitted feedback',()=>{
 let db:WorkspaceLocalMemoryDb,service:LocalServiceOfferingsService,alex:string,anna:string;
 beforeEach(async()=>{
  TestBed.configureTestingModule({providers:[{provide:RouteDelayService,useValue:{waitForRouteDelay:async()=>undefined}}]});
  db=TestBed.inject(WorkspaceLocalMemoryDb);await db.resetStorage();
  const users=TestBed.inject(SeedUsersRepository).seedDefaults();TestBed.inject(SeedCommunityGroupsRepository).seedDefaults(users);
  TestBed.inject(SeedServiceOfferingsRepository).seedDefaults();
  alex=users.find(u=>u.name==='Alex Turner'&&!u.workspaceGroupId)!.id;anna=users.find(u=>u.name==='Farkas Anna'&&!u.workspaceGroupId)!.id;
  service=TestBed.inject(LocalServiceOfferingsService);
 });
 afterEach(()=>TestBed.resetTestingModule());
 it('resolves a selection by ID and preserves discovery visibility and order', async () => {
  const page = (serviceIds?: string[]) => service.page(alex,{page:0,pageSize:20,filters:{scope:'discover',serviceIds}});
  const ids = (await page()).items.map(item => item.service.id);
  expect(ids.length).toBeGreaterThan(0);
  const selected = await page(['missing', ...ids.slice().reverse(), ids[0]]);
  expect(selected.items.map(item => item.service.id)).toEqual(ids);
  expect((await page([])).items).toEqual([]);
 });
 it('separates own drafts from published discovery and never notifies on publication alone',async()=>{
  const original=await service.detail(anna,'service-anna-meters');
  await expect(service.save({...original.service,userId:alex,title:'Hijack'})).rejects.toThrow();
  const draft=await service.action(anna,original.service.id,'unpublish',original.service.version);
  await expect(service.detail(alex,original.service.id)).rejects.toThrow();
  expect((await service.page(anna,{page:0,pageSize:20,filters:{scope:'own',status:'draft'}})).items.map(i=>i.service.id)).toContain(original.service.id);
  await service.action(anna,draft.service.id,'publish',draft.service.version);
  expect((await service.page(alex,{page:0,pageSize:20,filters:{scope:'discover',category:'plumbing'}})).items.map(i=>i.service.id)).toEqual([original.service.id]);
  expect(Object.values(db.read().notifications.byId)).toHaveLength(0);
 });
 it('keeps revisions and staff ownership through save and reseeding',async()=>{
  const item=await service.detail(anna,'service-anna-meters');
  const edited=await service.save({...item.service,userId:anna,title:'Scheduled meter service'});
  await expect(service.save({...item.service,userId:anna,title:'Stale'})).rejects.toThrow();
  await expect(service.save({...edited.service,userId:anna,staffAccountIds:['outsider']})).rejects.toThrow();
  await db.flushToIndexedDb();TestBed.inject(SeedServiceOfferingsRepository).seedDefaults();
  expect((await service.detail(anna,item.service.id)).service.title).toBe('Scheduled meter service');
 });
 it('uses current service data for every lifecycle command but protects editor saves and ownership',async()=>{
  const original=await service.detail(anna,'service-anna-meters');
  await service.save({...original.service,userId:anna,title:'Updated title'});
  for(const action of ['unpublish','publish','trash','restore'] as const){
   await expect(service.action(alex,original.service.id,action,original.service.version)).rejects.toThrow();
   const result=await service.action(anna,original.service.id,action,original.service.version);
   expect(result.service.title).toBe('Updated title');
   expect(result.service.version).toBeGreaterThan(original.service.version);
   expect(result.service.status).toBe(action==='publish'?'published':action==='trash'?'trash':'draft');
   await expect(service.action(anna,original.service.id,action,original.service.version)).rejects.toThrow('Invalid transition');
  }
  await expect(service.save({...original.service,userId:anna})).rejects.toThrow('service.changed');
 });
  it('rejects invalid filters, cursors and stale service writes before listing results', async () => {
    const page = { page: 0, pageSize: 5 };
    for (const filters of [
      { scope: 'unknown' as never },
      { status: 'unknown' as never },
      { maxDistanceKm: NaN },
      { maxDistanceKm: 0 },
      { maxDistanceKm: 20001 }
    ]) {
      await expect(service.page(anna, { ...page, filters })).rejects.toThrow('Invalid filters');
    }
    for (const serviceIds of ['bad' as never, Array(101).fill('a')]) {
      await expect(service.page(anna, { ...page, filters: { serviceIds } })).rejects.toThrow(
        'Invalid service selection'
      );
    }
    for (const cursor of ['invalid', '-1', '1000001']) {
      await expect(service.page(anna, { ...page, cursor })).rejects.toThrow('Invalid cursor');
    }
    await expect(service.detail(alex, 'missing')).rejects.toThrow('Service unavailable');
    const repo = TestBed.inject(LocalServiceOfferingsRepository);
    expect(() => repo.save(repo.find('service-anna-meters')!, -1)).toThrow('service.changed');
  });

  it('filters discovery before paging and clones only the selected services', async () => {
    const repo = TestBed.inject(LocalServiceOfferingsRepository);
    const item = repo.find('service-anna-meters')!;
    const viewer = `group:${COMMUNITY_BASE_GROUP_ID}:${alex}`,
      provider = `group:${COMMUNITY_BASE_GROUP_ID}:${anna}`;
    const point = { latitude: 48, longitude: 16 };
    db.write(s => ({
      ...s,
      users: {
        ...s.users,
        byId: {
          ...s.users.byId,
          [viewer]: { ...s.users.byId[viewer], locationCoordinates: point, languages: ['en'] },
          [provider]: {
            ...s.users.byId[provider],
            locationCoordinates: { ...point, latitude: 49 },
            images: []
          }
        }
      }
    }));
    const serviceIds = ['a', 'b', 'c', 'd', 'e'];
    for (const id of serviceIds)
      repo.save({
        ...item,
        id,
        title: 'Room ' + id,
        updatedAtIso: '2026-01-01',
        languages: id === 'd' ? ['de'] : ['en'],
        maxDistanceKm: id === 'c' ? 10 : 200,
        ownerAccountId: id === 'e' ? 'absent' : anna
      });
    const filters = { scope: 'discover' as const, search: ' ROOM ', serviceIds, maxDistanceKm: 200 };
    const result = await service.page(alex, { page: 0, pageSize: 1, filters });
    expect(result).toMatchObject({
      total: 2,
      nextCursor: '1',
      items: [{ service: { id: 'a' }, ownerAvatarUrl: null, distanceKm: 111.2 }]
    });
    result.items[0].service.title = 'edit';
    expect(repo.find('a')?.title).toBe('Room a');
    expect(
      (await service.page(alex, { page: 1, pageSize: 1, filters, cursor: '1' })).items[0].service.id
    ).toBe('b');
    expect(
      (await service.page(alex, { page: 0, pageSize: 5, filters: { ...filters, maxDistanceKm: 1 } })).total
    ).toBe(0);
    expect((await service.page(anna, { page: 0, pageSize: 50 })).total).toBeGreaterThan(1);
    db.write(s => ({
      ...s,
      users: {
        ...s.users,
        byId: { ...s.users.byId, [provider]: { ...s.users.byId[provider], locationCoordinates: null! } }
      }
    }));
    expect((await service.page(alex, { page: 0, pageSize: 5, filters })).total).toBe(0);
    expect(
      (await service.page(alex, { page: 0, pageSize: 5, filters: { ...filters, maxDistanceKm: null } }))
        .total
    ).toBe(0);
    expect(
      (
        await service.page(alex, {
          page: 0,
          pageSize: 5,
          filters: { ...filters, scope: 'all', maxDistanceKm: null }
        })
      ).total
    ).toBe(4);
  });

  it('validates field limits and rejects malformed or duplicate slots', async () => {
    const original = (await service.detail(anna, 'service-anna-meters')).service;
    const input = {
      ...original,
      userId: anna,
      maxDistanceKm: 200,
      slotsEnabled: true,
      startAtIso: '2026-01-01T10:00:00Z',
      endAtIso: '2026-01-01T11:00:00Z'
    };
    for (const invalid of [
      { title: '' },
      { title: 'x'.repeat(121) },
      { description: null! },
      { description: 'x'.repeat(121) },
      { category: 'bad' as never },
      { imageUrls: Array(5).fill('url') },
      { languages: Array(21).fill('en') },
      { staffAccountIds: [] },
      { staffAccountIds: Array(101).fill(anna) },
      { maxDistanceKm: NaN },
      { maxDistanceKm: 0 },
      { maxDistanceKm: 20001 },
      { frequency: 'never' },
      { durationMinutes: 5.5 },
      { durationMinutes: 4 },
      { durationMinutes: 1441 },
      { slotTemplates: Array(367).fill({}) }
    ]) {
      await expect(service.save({ ...input, ...invalid })).rejects.toThrow('Invalid service');
    }
    const slot = { id: 'a', startAt: input.startAtIso, overrideDate: '2026-01-01' };
    for (const invalid of [
      { endAtIso: null },
      { startAtIso: null },
      { slotTemplates: [] },
      { slotTemplates: [slot, slot] },
      { slotTemplates: [{ ...slot, id: '' }] },
      { slotTemplates: [{ ...slot, startAt: null! }] },
      { slotTemplates: [{ ...slot, subEventDefinitions: [{} as never] }] },
      ...['wrong', '2026-13-01', '2026-02-31'].map(overrideDate => ({
        slotTemplates: [{ ...slot, overrideDate }]
      }))
    ]) {
      await expect(service.save({ ...input, slotTemplates: [slot], ...invalid })).rejects.toThrow(
        'Invalid slots'
      );
    }
    expect((await service.save({ ...input, slotTemplates: [slot] })).service.slotTemplates).toEqual([
      slot
    ]);
  });

  it('creates a draft and hides unavailable providers from other accounts', async () => {
    const original = (await service.detail(anna, 'service-anna-meters')).service;
    const added = await service.save({
      ...original,
      userId: anna,
      id: undefined,
      version: undefined,
      title: 'New service'
    });
    expect(added.service).toMatchObject({ status: 'draft', version: 0, title: 'New service' });
    expect(added.service.id).not.toBe(original.id);
    const id = `group:${COMMUNITY_BASE_GROUP_ID}:${anna}`;
    db.write(s => ({
      ...s,
      users: {
        ...s.users,
        byId: { ...s.users.byId, [id]: { ...s.users.byId[id], profileStatus: 'blocked' as const } }
      }
    }));
    await expect(service.reviews(alex,original.id,{page:0,pageSize:5})).rejects.toThrow('Service unavailable');
    await expect(service.detail(alex, original.id)).rejects.toThrow('Service unavailable');
    expect(
      (
        await service.page(alex, {
          page: 0,
          pageSize: 5,
          filters: { scope: 'discover', serviceIds: [original.id] }
        })
      ).total
    ).toBe(0);
  });

  it('groups submitted reviews by service across staff and reviewers before pagination', async () => {
    const first = (await service.detail(alex,'service-anna-meters')).service;
    const other = { ...first, id:'other-service', version:1 };
    TestBed.inject(LocalServiceOfferingsRepository).save(other);
    const feedback = TestBed.inject(LocalFeedbackEvaluationsRepository);
    const review = (id:string, serviceId:string, score:number, providerAccountId=anna) => ({
      id, serviceId, baseGroupId:COMMUNITY_BASE_GROUP_ID, caseId:id, caseTitle:'private', providerAccountId,
      viewerAccountId:id, average:score, status:'feedbacked' as const, submittedAtIso:'2026-01-0'+id, createdAtIso:'',
      criteria:{quality:score, reliability:score, communication:score, value:score}, comment:'private'
    });
    feedback.save('cases',[review('1',first.id,8),review('3',first.id,6,alex),review('2',other.id,10),
      {...review('4',first.id,2),status:'removed'}, {...review('5',other.id,2),status:'pending'},
      {...review('6',other.id,2),baseGroupId:'different'},review('7','other',2)]);
    const read=vi.spyOn(feedback,'submittedForServices');
    const page=(sort:string,cursor='')=>service.page(alex,{page:0,pageSize:1,cursor,sort,filters:{scope:'all'}});
    expect((await page('recent')).items[0].feedback).toMatchObject({count:2,average:7,criteria:{quality:7}});
    expect(read).toHaveBeenCalledTimes(1);
    expect((await page('relevant')).items[0].service.id).toBe(other.id);
    expect((await page('relevant','1')).items[0].service.id).toBe(first.id);
    expect((await page('recent','2')).items[0].feedback).toBeUndefined();
    await expect(page('wrong')).rejects.toThrow();
    const view=await service.reviews(alex,first.id,{page:0,pageSize:1});
    expect(view.nextCursor).toBe('1');
    expect(view.items[0]).toMatchObject({providerName:'Alex Turner',average:6});
    expect(view.items[0]).not.toHaveProperty('caseId');
    expect((await service.reviews(alex,first.id,{page:1,pageSize:1,cursor:'1'})).nextCursor).toBeNull();
    expect((await service.detail(alex,other.id)).feedback?.count).toBe(1);
    feedback.save('cases',[review('3',other.id,8,'gone'),review('1',other.id,10),{...review('2',other.id,6),submittedAtIso:'2026-01-03'}]);
    const updated=await service.reviews(anna,other.id,{page:0,pageSize:3});
    expect(updated.items.map(r=>r.providerName)).toEqual(['Farkas Anna','','Farkas Anna']);
    expect((await service.detail(anna,other.id)).feedback).toMatchObject({count:3,average:8,latestAtIso:'2026-01-03'});
    expect((await service.detail(alex,first.id)).feedback).toBeUndefined();
    const pending = { ...review('8',first.id,8),viewerAccountId:alex,status:'pending' as const };
    feedback.save('8',[pending]);
    const rates = structuredClone(db.read().userRates);
    await TestBed.inject(LocalFeedbackService).action(pending,{userId:alex,action:'submit',criteria:pending.criteria});
    expect(db.read().userRates).toEqual(rates);
    expect((await service.detail(anna,first.id)).feedback).toMatchObject({count:1,average:8});
    expect((await service.detail(anna,other.id)).feedback?.count).toBe(3);
    const profile = `group:${COMMUNITY_BASE_GROUP_ID}:${alex}`;
    const owner = `group:${COMMUNITY_BASE_GROUP_ID}:${anna}`;
    db.write(s=>({...s,users:{...s.users,byId:{...s.users.byId,[profile]:{...s.users.byId[profile],blockedUserIds:[owner]}}}}));
    expect((await service.detail(anna,first.id)).feedback).toBeUndefined();
    expect((await service.reviews(anna,first.id,{page:0,pageSize:5})).items).toEqual([]);
  });
});
