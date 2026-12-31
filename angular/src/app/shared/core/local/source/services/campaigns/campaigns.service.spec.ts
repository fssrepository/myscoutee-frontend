import { WorkspaceLocalChatsService } from '../chat/workspace-chats.service';
import { WorkspaceUserProfileStore } from '../../../../../ui/context/stores/profile/workspace-user-profile.store';
import { RateOutboxRepository } from '../../../../base/repositories/affinity/rate-outbox.repository';
import { LocalEventsService } from '../events/events.service';
import { LocalActivityEventDetailsMapper } from '../../mappers/events/event.mapper';
import { SeedWorkActivityRepository } from '../../../seed/repositories/common/work-activity-seed.repository';
import { LocalEventsRepository } from '../../repositories/events/events.repository';
import { LocalRatesRepository } from '../../repositories/affinity/rates.repository';
import { BaseUserRatesMapper } from '../../../../base/mappers/affinity/rate.mapper';
import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { SeedUsersRepository } from '../../../seed/repositories/accounts/users-seed.repository';
import { SeedCommunityGroupsRepository } from '../../../seed/repositories/groups/community-groups-seed.repository';
import { SeedCampaignsRepository } from '../../../seed/repositories/campaigns/campaigns-seed.repository';
import { LocalCampaignsRepository } from '../../repositories/campaigns/campaigns.repository';
import { LocalCampaignMapper } from '../../mappers/campaigns/campaign.mapper';
import { LocalCampaignsService } from './campaigns.service';
import type { SaveCampaign } from '../../../../contracts/campaigns/campaign.interface';

describe('Independent Work campaigns', () => {
  let db: WorkspaceLocalMemoryDb;
  let service: LocalCampaignsService;
  let owner: string;
  let member: string;
  const draft = (): SaveCampaign => ({ userId: owner, title: 'Build a team', description: 'A practical idea', kind: 'business',
    category: 'technology', imageUrls: [], attachments: [] });
  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [{ provide: RouteDelayService, useValue: { waitForRouteDelay: async () => undefined } }] });
    db = TestBed.inject(WorkspaceLocalMemoryDb); await db.resetStorage();
    const users = TestBed.inject(SeedUsersRepository).seedDefaults();
    TestBed.inject(SeedCommunityGroupsRepository).seedDefaults(users);
    const profiles = Object.values(db.read().users.byId).filter(u => u.workspaceGroupId === 'myscoutee-work');
    owner = profiles.find(u => u.name === 'Alex Turner')!.id;
    member = profiles.find(u => u.name === 'Farkas Anna')!.id;
    service = TestBed.inject(LocalCampaignsService);
  });
  afterEach(() => TestBed.resetTestingModule());
  it('keeps its lifecycle independent of event records and attendee state', async () => {
    const events = structuredClone(db.read().events); const memberships = structuredClone(db.read().activityMembers);
    let campaign = await service.save(draft());
    expect(campaign.status).toBe('draft');
    await expect(service.detail(member, campaign.id)).rejects.toThrow();
    campaign = await service.action(owner, campaign.id, 'publish', campaign.version);
    expect((await service.detail(member, campaign.id)).status).toBe('published');
    expect((await service.page(member, { page: 0, pageSize: 10, filters: { scope: 'discover' } })).items.map(c => c.id)).toEqual([campaign.id]);
    await expect(service.action(member, campaign.id, 'trash', campaign.version)).rejects.toThrow();
    campaign = await service.action(owner, campaign.id, 'trash', campaign.version);
    await expect(service.detail(member, campaign.id)).rejects.toThrow();
    campaign = await service.action(owner, campaign.id, 'restore', campaign.version);
    expect(campaign.status).toBe('draft');
    expect(db.read().events).toEqual(events); expect(db.read().activityMembers).toEqual(memberships);
  });
  it('lets a regular member organize a campaign and participate in another without becoming an app admin', async () => {
    const profileBefore = structuredClone(db.read().users.byId[member]);
    const first = await service.save(draft());
    await service.action(owner, first.id, 'publish', first.version);
    const own = await service.save({ ...draft(), userId: member, title: 'My opportunity' });
    const published = await service.action(member, own.id, 'publish', own.version);
    expect(published.ownerUserId).toBe(member);
    expect((await service.page(member, { page: 0, pageSize: 20, filters: { scope: 'discover' } })).items.map(c => c.id)).toContain(first.id);
    const {menuCounters: beforeCounters, ...beforeProfile} = profileBefore;
    const {menuCounters: afterCounters, ...afterProfile} = db.read().users.byId[member];
    expect(afterProfile).toEqual(beforeProfile);
    expect(afterCounters?.['campaignsPublished']).toBe((beforeCounters?.['campaignsPublished'] ?? 0) + 1);
    expect(afterCounters?.['campaignsDrafts']).toBe(beforeCounters?.['campaignsDrafts'] ?? 0);
    expect(profileBefore.admin).not.toBe(true);
    await expect(service.save({ ...draft(), userId: member, id: first.id, version: 1 })).rejects.toThrow('Forbidden');
  });

  it('rejects stale edits and access from another workspace or the Dating base profile', async () => {
    const campaign = await service.save(draft());
    await service.save({ ...draft(), id: campaign.id, version: campaign.version, title: 'Updated' });
    await expect(service.save({ ...draft(), id: campaign.id, version: campaign.version })).rejects.toThrow('Campaign changed');
    const rootOwner = db.read().users.byId[owner].accountUserId!;
    await expect(service.detail(rootOwner, campaign.id)).rejects.toThrow('Forbidden');
    const other = Object.values(db.read().users.byId).find(u => u.workspaceGroupId && u.workspaceGroupId !== 'myscoutee-work')!;
    await expect(service.detail(other.id, campaign.id)).rejects.toThrow();
  });
  it('applies every lifecycle command to current data without weakening editor or transition guards', async () => {
    const original = await service.save(draft());
    const edited = await service.save({...draft(), id: original.id, version: original.version, title: 'Updated title'});
    for (const action of ['publish', 'unpublish', 'publish', 'trash', 'restore'] as const) {
      const changed = await service.action(owner, original.id, action, original.version);
      expect(changed.title).toBe(edited.title);
      expect(changed.version).toBeGreaterThan(edited.version);
      await expect(service.action(owner, original.id, action, original.version)).rejects.toThrow('Invalid campaign action');
    }
    await expect(service.save({...draft(), id: original.id, version: original.version})).rejects.toThrow('Campaign changed');
  });
  it('stores separate ratings per campaign and queries one person with campaign filtering before aggregation', async () => {
    TestBed.inject(SeedCampaignsRepository).seedDefaults();
    const rates = TestBed.inject(LocalRatesRepository);
    const first = 'work-campaign-product-team'; const second = 'work-campaign-company-introductions';
    const record = (from: string, to: string, campaignId: string, rating: number) => BaseUserRatesMapper.toRecord({
      kind: 'game-card', raterUserId: from, ratedUserId: to, campaignId, rating
    })!;
    const writes = [record(member, owner, first, 6), record(member, owner, second, 10), record(owner, member, first, 8)];
    expect(new Set(writes.map(r => r.id)).size).toBe(3);
    rates.upsertGameCardRatings(writes);
    const query = { ownerUserId: member, mode: 'single' as const, displayDirection: 'mutual' as const, sort: 'happenedAt' as const, limit: 10 };
    const aggregate = await rates.queryActivityRateItemsPage(query);
    expect(aggregate.total).toBe(1);
    expect(aggregate.items[0]).toMatchObject({ userId: owner, scoreGiven: 8, scoreReceived: 8, campaignId: null });
    const selected = await rates.queryActivityRateItemsPage({ ...query, campaignId: first });
    expect(selected.total).toBe(1);
    expect(rates.peekRateItemsByUserId(member, first).find(item => item.id === selected.items[0].id)?.campaignId).toBe(first);
    expect(selected.items[0]).toMatchObject({ userId: owner, scoreGiven: 6, scoreReceived: 8, campaignId: first });
    expect((await service.detail(member, first)).viewerRating).toBe(6);
    const history = await service.history(member, owner, { page: 0, pageSize: 10 });
    const firstPage = await service.history(owner, member, { page: 0, pageSize: 1 });
    expect(firstPage).toMatchObject({ total: 2, nextCursor: '1' });
    const secondPage = await service.history(owner, member, { page: 1, pageSize: 1, cursor: firstPage.nextCursor });
    expect(secondPage.items[0].campaign.id).not.toBe(firstPage.items[0].campaign.id);
    expect(secondPage.nextCursor).toBeNull();
    expect(history.items.find(item => item.campaign.id === first)?.campaign.viewerRating).toBe(6);
    expect(history.items.find(item => item.campaign.id === second)?.campaign.viewerRating).toBe(10);
    expect(BaseUserRatesMapper.toSyncPayload(writes[0])?.campaignId).toBe(first);
    rates.upsertGameCardRatings([record(member, owner, second, 4)]);
    expect((await rates.queryActivityRateItemsPage(query)).items[0].scoreGiven).toBe(5);
    expect((await service.detail(member, second)).viewerRating).toBe(4);
    expect(db.read().userRates.ids.length).toBe(3);
    expect(rates.upsertGameCardRatings([record(member, owner, 'work-campaign-alex-draft', 9)])).toEqual([]);
    expect(db.read().userRates.ids.length).toBe(3);
  });

  it('rejects dating criteria on a campaign even when the owner is the second endpoint', () => {
    TestBed.inject(SeedCampaignsRepository).seedDefaults();
    const rates = TestBed.inject(LocalRatesRepository);
    const vote = BaseUserRatesMapper.toRecord({ kind: 'game-card', raterUserId: member, ratedUserId: owner,
      campaignId: 'work-campaign-product-team', rating: 7 })!;
    const incoming = { ...vote, fromUserId: owner, toUserId: member };
    expect(rates.upsertGameCardRatings([{ ...incoming, ratingSnapshot: {
      version: 1, profileType: 'dating', average: 7, criteria: { attraction: 7, personality: 7, interests: 7, values: 7 }
    } }])).toEqual([]);
    expect(rates.upsertGameCardRatings([incoming])).toEqual([vote.id]);
  });

  it('notifies only the other person after a saved campaign rating, preserving its context and suppressing identical retries', async () => {
    TestBed.inject(SeedCampaignsRepository).seedDefaults();
    const outbox = TestBed.inject(RateOutboxRepository), rates = TestBed.inject(LocalRatesRepository);
    const record = BaseUserRatesMapper.toRecord({ kind: 'game-card', raterUserId: member, ratedUserId: owner,
      campaignId: 'work-campaign-product-team', rating: 8 })!;
    outbox.enqueueUserRateOutbox(record);
    await rates.flushPendingUserRatesOutboxBatch();
    const notifications = () => Object.values(db.read().notifications.byId).filter(n => n.kind === 'user-rated');
    expect(notifications()).toHaveLength(1);
    expect(notifications()[0].recipientUserId).toBe(db.read().users.byId[owner].accountUserId);
    expect(notifications()[0].payload).toMatchObject({ workspaceGroupId: 'myscoutee-work', campaignId: record.campaignId });
    expect(notifications()[0].actionPath).toContain('ratings=1');
    outbox.enqueueUserRateOutbox(record);
    await rates.flushPendingUserRatesOutboxBatch();
    expect(notifications()).toHaveLength(1);
  });

  it('opens a campaign conversation only after a persisted rating and delivers one peer notification per message', async () => {
    TestBed.inject(SeedCampaignsRepository).seedDefaults();
    const profile = TestBed.inject(WorkspaceUserProfileStore), chats = TestBed.inject(WorkspaceLocalChatsService);
    profile.setActiveUserId(member);
    const input = { serviceContext: 'campaign' as const, campaignId: 'work-campaign-product-team', targetUserId: owner, title: '', lastMessage: '' };
    await expect(chats.ensureServiceChat(input)).rejects.toThrow('Rate the campaign');
    const rates = TestBed.inject(LocalRatesRepository);
    TestBed.inject(RateOutboxRepository).enqueueUserRateOutbox(BaseUserRatesMapper.toRecord({ kind: 'game-card', raterUserId: member,
      ratedUserId: owner, campaignId: input.campaignId, rating: 8 })!);
    await rates.flushPendingUserRatesOutboxBatch();
    const chat = (await chats.ensureServiceChat(input))!;
    expect(chat.channelType).toBe('campaign');
    await chats.sendChatMessage(chat, 'Can we discuss the idea?', 'question-1');
    await chats.sendChatMessage(chat, 'Can we discuss the idea?', 'question-1');
    const repository = TestBed.inject(LocalCampaignsRepository);
    const campaign = repository.find(input.campaignId)!;
    expect(repository.interactionDates(owner, member, [campaign]).has(input.campaignId)).toBe(true);
    const original = db.read();
    const dated = Object.fromEntries(Object.entries(original.chats.byId).map(([id, room]) => [id, { ...room, dateIso: '2035-02-01T10:00:00Z' }]));
    vi.spyOn(db, 'read').mockReturnValueOnce({ ...original, chats: { ...original.chats, byId: dated } });
    expect(repository.interactionDates(owner, member, [campaign]).get(campaign.id)).toBe('2035-02-01T10:00:00.000Z');
    const undated = Object.fromEntries(Object.entries(original.chats.byId).map(([id, room]) => [id, { ...room, dateIso: undefined }]));
    vi.spyOn(db, 'read').mockReturnValueOnce({ ...original, chats: { ...original.chats, byId: undated } });
    expect(repository.interactionDates(member, owner, [campaign]).get(input.campaignId))
      .toBe(repository.interactionDates(member, owner, []).get(input.campaignId));
    expect(repository.interactionDates(member, owner, [campaign]).has(input.campaignId)).toBe(true);
    const notices = Object.values(db.read().notifications.byId).filter(n => n.kind === 'chat-message');
    expect(notices).toHaveLength(1); expect(notices[0].recipientUserId).toBe(db.read().users.byId[owner].accountUserId);
    expect(db.read().users.byId[owner].activities.chat?.campaign).toBe(1);
    expect(db.read().users.byId[member].activities.chat?.campaign ?? 0).toBe(0);
    profile.setActiveUserId(owner);
    const peer = (await chats.queryChatById(chat.id))!;
    expect(peer).toBeTruthy();
    const page = await chats.queryChatMessagesPage(peer, { page: 0, pageSize: 20 });
    expect(page.items.filter(m => m.id === 'question-1')).toHaveLength(1);
    expect(db.read().users.byId[owner].activities.chat?.campaign).toBe(0);
    expect(db.read().notifications.byId[notices[0].id].readAtIso).toBeTruthy();
  });

  it('skips missing campaigns and incomplete rosters and retains the complete campaign', () => {
    const seed = TestBed.inject(SeedWorkActivityRepository);
    seed.seedDefaults();
    expect(db.read().events.ids).toEqual([]);
    expect(db.read().userRates.ids).toEqual([]);
    TestBed.inject(SeedCampaignsRepository).seedDefaults();
    const peer = Object.values(db.read().users.byId).find(u =>
      u.workspaceGroupId === 'myscoutee-work' && u.name === 'Kiss Balázs')!;
    db.write(state => ({ ...state, users: { ...state.users, byId: {
      ...state.users.byId, [peer.id]: { ...peer, name: 'Updated name' },
      [member]: { ...state.users.byId[member], images: [] }
    } } }));
    seed.seedDefaults();
    expect(Object.values(db.read().events.byId).map(event => event.id)).toEqual(['work-event-company-introductions']);
    expect(db.read().userRates.ids).toHaveLength(3);
    const entry = db.read().activityMembers.byId['event:work-event-company-introductions:' + member];
    expect(entry.avatarUrl).toBe('');
  });

  it('seeds campaign events with a matching roster and preserves subsequent edits', () => {
    TestBed.inject(SeedCampaignsRepository).seedDefaults();
    const seed = TestBed.inject(SeedWorkActivityRepository); seed.seedDefaults();
    expect(db.read().users.byId[member].activities?.event).toEqual(TestBed.inject(LocalEventsRepository).queryUserEventCounterSnapshot(member).event);
    // A reload also runs the general stamp; retained records must keep the same list counters.
    seed.seedDefaults();
    const state = db.read();
    const events = Object.values(state.events.byId);
    expect(events).toHaveLength(3);
    const eventRepository = TestBed.inject(LocalEventsRepository);
    expect(eventRepository.queryItemsByUser(member).map(item => item.id).sort())
      .toEqual(events.map(item => item.id).sort());
    expect(state.users.byId[member].activities?.event).toEqual(eventRepository.queryUserEventCounterSnapshot(member).event);
    expect(state.users.byId[owner].activities?.hosting).toBe(eventRepository.queryUserEventCounterSnapshot(owner).hosting);
    for (const event of events) {
      const campaign = state.campaigns.byId[event.campaignId!];
      expect(campaign).toBeTruthy();
      expect(event.creatorUserId).toBe(campaign.ownerUserId);
      const roster = Object.values(state.activityMembers.byId).filter(m => m.ownerType === 'event' && m.ownerId === event.id && m.status === 'accepted');
      expect(roster.length).toBe(event.acceptedMembers);
      expect(roster.every(m => state.users.byId[m.userId]?.workspaceGroupId === campaign.workspaceGroupId)).toBe(true);
    }
    const before = structuredClone(db.read()); seed.seedDefaults();
    expect(db.read().events).toEqual(before.events);
    expect(db.read().activityMembers).toEqual(before.activityMembers);
    expect(db.read().userRates).toEqual(before.userRates);
  });

  it('allows a campaign organizer to attach an event, without granting participants that authority', async () => {
    TestBed.inject(SeedCampaignsRepository).seedDefaults();
    TestBed.inject(SeedWorkActivityRepository).seedDefaults();
    const events = TestBed.inject(LocalEventsService);
    const source = Object.values(db.read().events.byId).find(e => e.creatorUserId === owner)!;
    const payload = LocalActivityEventDetailsMapper.toDto(source);
    payload.id = 'new-campaign-event'; payload.userId = member; payload.creatorUserId = member;
    await expect(events.saveActivityEvent(payload)).rejects.toThrow('Forbidden');
    expect(Object.values(db.read().events.byId).some(record => record.id === payload.id)).toBe(false);
    payload.userId = owner; payload.creatorUserId = owner;
    expect((await events.saveActivityEvent(payload))?.campaignId).toBe(source.campaignId);
    const campaign = await service.detail(owner, source.campaignId!);
    await service.action(owner, campaign.id, 'unpublish', campaign.version);
    // An already linked event keeps its own lifecycle when the campaign is unpublished.
    expect((await events.saveActivityEvent(payload))?.campaignId).toBe(source.campaignId);
    payload.id = 'late-campaign-event';
    await expect(events.saveActivityEvent(payload)).rejects.toThrow('Forbidden');
  });

  it('filters opportunity kind and category before paging and keeps seed edits on reseeding', async () => {
    const seed = TestBed.inject(SeedCampaignsRepository); seed.seedDefaults();
    const first = await service.page(member, { page: 0, pageSize: 2, filters: { scope: 'all', kind: 'work' } });
    expect(first.items.length).toBe(2); expect(first.nextCursor).toBeTruthy();
    expect(first.items.every(c => ['work', 'both'].includes(c.kind))).toBe(true);
    const second = await service.page(member, { page: 1, pageSize: 2, cursor: first.nextCursor, filters: { scope: 'all', kind: 'work' } });
    expect(second.items.every(c => !first.items.some(a => a.id === c.id))).toBe(true);
    const creative = await service.page(member, { page: 0, pageSize: 50, filters: { scope: 'all', category: 'creative' } });
    expect(creative.items.length).toBeGreaterThan(0); expect(creative.items.every(c => c.category === 'creative')).toBe(true);
    const own = await service.detail(owner, 'work-campaign-alex-draft');
    await service.save({ ...own, userId: owner, title: 'My saved title' });
    expect(seed.seedDefaults()).toBe(false);
    expect((await service.detail(owner, own.id)).title).toBe('My saved title');
  });

  it('only converts the requested page, keeping owner scope, search and distance order', async () => {
    TestBed.inject(SeedCampaignsRepository).seedDefaults();
    const mine = await service.page(owner, { page: 0, pageSize: 50 });
    expect(mine.items.length).toBeGreaterThan(0);
    expect(mine.items.every(c => c.ownerUserId === owner && c.status === 'published')).toBe(true);
    const result = await service.page(member, { page: 0, pageSize: 50, filters: {
      scope: 'discover', search: ' ' + mine.items[0].title.toUpperCase() + ' '
    } });
    expect(result.items.map(item => item.id)).toContain(mine.items[0].id);
    const toDto = vi.spyOn(LocalCampaignMapper, 'toDto');
    try {
      const first = await service.page(member, { page: 0, pageSize: 1, sort: 'distance', filters: { scope: 'all' } });
      expect(first.total).toBeGreaterThan(1);
      expect(toDto).toHaveBeenCalledOnce();
      const next = await service.page(member, { page: 1, pageSize: 1, sort: 'distance', cursor: first.nextCursor, filters: { scope: 'all' } });
      expect(next.items[0].id).not.toBe(first.items[0].id);
      expect(next.items[0].distanceKm ?? Infinity).toBeGreaterThanOrEqual(first.items[0].distanceKm ?? Infinity);
    } finally { toDto.mockRestore(); }
  });

  it('rejects invalid pages and hidden owner or history profiles', async () => {
    const saved = await service.save(draft());
    await service.action(owner, saved.id, 'publish', saved.version);
    for (const cursor of ['-2', '1.1']) {
      const invalid = { page: 0, pageSize: 1, cursor };
      await expect(service.page(member, invalid)).rejects.toThrow('Invalid cursor');
      await expect(service.history(member, owner, invalid)).rejects.toThrow('Invalid cursor');
    }
    await expect(service.history(member, 'missing', { page: 0, pageSize: 1 })).rejects.toThrow('Profile not found');
    db.write(state => ({ ...state, users: { ...state.users, byId: { ...state.users.byId,
      [owner]: { ...state.users.byId[owner], workspaceGroupId: 'other' }
    } } }));
    await expect(service.detail(member, saved.id)).rejects.toThrow('Campaign not found');
    await expect(service.history(member, owner, { page: 0, pageSize: 1 })).rejects.toThrow('Profile not found');
    expect((await service.page(member, { page: 0, pageSize: 1, filters: { scope: 'discover' } })).total).toBe(0);
  });

  it('rejects malformed or oversized attachments before saving and isolates the returned files', async () => {
    const file = { name: 'note.txt', sizeBytes: 1, url: 'data:text/plain;base64,QQ==', mimeType: 'text/plain' };
    const asset = { ...file, url: '/assets/note.txt' };
    for (const invalid of [{ name: '' }, { name: 'x'.repeat(251) }, { sizeBytes: 0 }, { sizeBytes: 10485761 },
      { mimeType: '' }, { url: 'data:image/png;base64,QQ==' }]) {
      await expect(service.save({ ...draft(), attachments: [{ ...file, ...invalid }] })).rejects.toThrow('Invalid campaign');
    }
    await expect(service.save({ ...draft(), title: '' })).rejects.toThrow('Invalid campaign');
    const saved = await service.save({ ...draft(), attachments: [file, asset] });
    expect(saved.attachments).toEqual([file, asset]);
    saved.attachments[0].name = 'changed';
    expect((await service.detail(owner, saved.id)).attachments[0].name).toBe('note.txt');
  });

  it('orders missing coordinates after known distances and reads old attachments and ratings', async () => {
    TestBed.inject(SeedCampaignsRepository).seedDefaults();
    const profile = db.read().users.byId[owner];
    const record = db.read().campaigns.byId['work-campaign-product-team'];
    const point = { latitude: 48, longitude: 17 };
    const nearby = { ...profile, locationCoordinates: point };
    const other = { ...db.read().users.byId[member], locationCoordinates: { ...point, latitude: 49 }, images: [] };
    const rating = BaseUserRatesMapper.toRecord({ kind: 'game-card', raterUserId: member, ratedUserId: owner,
      campaignId: record.id, rating: 7 })!;
    const dto = LocalCampaignMapper.toDto({ ...record, attachments: undefined! }, other, nearby,
      { ...rating, scoreGiven: undefined, rate: 7 });
    expect(dto).toMatchObject({ ownerAvatarUrl: null, attachments: [], distanceKm: 111.2, viewerRating: 7 });
    db.write(state => ({ ...state, users: { ...state.users, byId: {
      ...state.users.byId, [owner]: nearby, [member]: other
    } } }));
    const page = await service.page(member, { page: 0, pageSize: 50, filters: { scope: 'all' }, sort: 'distance' });
    const distances = page.items.map(c => c.distanceKm ?? Infinity);
    expect(distances).toContain(111.2);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
    db.write(state => ({ ...state, users: { ...state.users, byId: {
      ...state.users.byId, [member]: { ...other, locationCoordinates: null! }
    } } }));
    const unknown = await service.page(member, { page: 0, pageSize: 50, filters: { scope: 'all' }, sort: 'distance' });
    expect(unknown.items.every(c => c.distanceKm === null)).toBe(true);
    expect(unknown.items.map(c => c.id)).toEqual(page.items.map(c => c.id).sort((a, b) => a.localeCompare(b)));
  });

  it('keeps counters scoped when ownership changes or cached versions arrive late', () => {
    TestBed.inject(SeedCampaignsRepository).seedDefaults();
    const repository = TestBed.inject(LocalCampaignsRepository);
    const campaign = repository.find('work-campaign-product-team')!;
    expect(repository.find('missing')).toBeNull();
    expect(repository.counts(undefined, 'missing')).toEqual({ published: 0, draft: 0, trash: 0 });
    expect(repository.counts('other', owner)).toEqual({ published: 0, draft: 0, trash: 0 });
    expect(() => repository.save(campaign, -1)).toThrow('Campaign changed');
    expect(() => repository.save({ ...campaign, id: 'foreign', workspaceGroupId: 'other' })).toThrow('Campaign owner');
    expect(() => repository.save({ ...campaign, id: 'missing', ownerUserId: 'missing' })).toThrow('Campaign owner');
    const user = db.read().users.byId[campaign.ownerUserId];
    const state = db.read();
    const next = LocalCampaignsRepository.withCounterWrite({
      ...state, users: { ...state.users, byId: { [user.id]: { ...user, menuCounters: {} } } },
      campaigns: { ...state.campaigns, byId: { [campaign.id]: { ...campaign, status: 'published', counterApplied: true } } }
    }, { ...campaign, status: 'draft' });
    expect(next.users.byId[user.id].menuCounters).toMatchObject({ campaignsPublished: 0, campaignsDrafts: 1 });
    expect(repository.ratingEvidenceByCampaign('missing').size).toBe(0);
    expect(repository.interactionDates('missing', member, []).size).toBe(0);
  });

  it('uses the latest interaction for the pair and ignores unrelated or undated ratings', () => {
    const repository = TestBed.inject(LocalCampaignsRepository);
    const rate = BaseUserRatesMapper.toRecord({ kind: 'game-card', raterUserId: member, ratedUserId: owner,
      campaignId: 'first', rating: 7 })!;
    const newer = { ...rate, id: 'newer', updatedAtIso: '2026-03-01T00:00:00Z' };
    const older = { ...rate, id: 'older', updatedAtIso: '', createdAtIso: '2026-01-01T00:00:00Z' };
    const rows = [newer, older, { ...rate, id: 'bad', campaignId: 'bad', updatedAtIso: 'invalid' },
      { ...rate, id: 'personal', campaignId: null }, { ...rate, id: 'other', toUserId: 'other', campaignId: 'other' }];
    db.write(state => ({ ...state, userRates: { ...state.userRates, ids: rows.map(row => row.id),
      byId: Object.fromEntries(rows.map(row => [row.id, row])) } }));
    expect(repository.interactionDates(member, owner, [])).toEqual(new Map([['first', '2026-03-01T00:00:00.000Z']]));
    expect(repository.ratingEvidenceByCampaign(member).get('first')?.id).toBe('newer');
  });
});
