import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { SeedUsersRepository } from '../../../seed/repositories/accounts/users-seed.repository';
import { SeedCommunityGroupsRepository } from '../../../seed/repositories/groups/community-groups-seed.repository';
import { SeedServiceOfferingsRepository } from '../../../seed/repositories/community/service-offerings-seed.repository';
import { LocalServiceOfferingsService } from './service-offerings.service';
import { LocalServiceOfferingsRepository } from '../../repositories/community/service-offerings.repository';
import { BaseUserRatesMapper } from '../../../../base/mappers/affinity/rate.mapper';
import { COMMUNITY_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
describe('Community service ownership, discovery and provider priorities',()=>{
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
 it('uses the existing person rating for every service offered by that provider',async()=>{
  const from=`group:${COMMUNITY_BASE_GROUP_ID}:${alex}`,to=`group:${COMMUNITY_BASE_GROUP_ID}:${anna}`;
  const rate=BaseUserRatesMapper.toRecord({kind:'game-card',raterUserId:from,ratedUserId:to,rating:7})!;
  db.write(s=>({...s,userRates:{...s.userRates,ids:[...s.userRates.ids,rate.id],byId:{...s.userRates.byId,[rate.id]:rate}}}));
  expect(TestBed.inject(LocalServiceOfferingsRepository).ratingsByProvider(from).get(to)).toBe(7);
  expect((await service.detail(alex,'service-anna-meters')).viewerRating).toBe(7);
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

  it('uses the newest personal score and ignores reverse and campaign ratings', () => {
    const repo = TestBed.inject(LocalServiceOfferingsRepository);
    const vote = BaseUserRatesMapper.toRecord({
      kind: 'game-card',
      raterUserId: alex,
      ratedUserId: anna,
      rating: 8
    })!;
    const old = { ...vote, id: 'old', scoreGiven: 2, happenedAtIso: '2025-01-02T00:00:00Z' };
    const rows = [
      old,
      { ...vote, id: 'new', scoreGiven: undefined, rate: 8, happenedAtIso: '2026-02-02T00:00:00Z' },
      { ...vote, id: 'reverse', fromUserId: anna, toUserId: alex },
      { ...vote, id: 'campaign', campaignId: 'work', toUserId: 'another' }
    ];
    db.write(s => ({
      ...s,
      userRates: {
        ...s.userRates,
        ids: rows.map(row => row.id),
        byId: Object.fromEntries(rows.map(row => [row.id, row]))
      }
    }));
    expect(repo.ratingsByProvider(alex)).toEqual(new Map([[anna, 8]]));
  });
});
