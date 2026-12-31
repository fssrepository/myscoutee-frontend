import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { SeedUsersRepository } from '../../../seed/repositories/accounts/users-seed.repository';
import { SeedCommunityGroupsRepository } from '../../../seed/repositories/groups/community-groups-seed.repository';
import { SeedCommunityAnnouncementsRepository } from '../../../seed/repositories/community/community-announcements-seed.repository';
import { ACTIVITY_MEMBERS_TABLE_NAME } from '../../entity/common/activity.entity';
import { LocalCommunityAnnouncementsRepository } from '../../repositories/community/community-announcements.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalCommunityAnnouncementsService } from './community-announcements.service';
import { LocalCommunityGroupsService } from '../groups/community-groups.service';
import { WorkspaceLocalChatsService } from '../chat/workspace-chats.service';
import { WorkspaceUserProfileStore } from '../../../../../ui/context/stores/profile/workspace-user-profile.store';
import { COMMUNITY_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';

describe('Community announcements, member voting and notifications', () => {
  let db:WorkspaceLocalMemoryDb, service:LocalCommunityAnnouncementsService, alex:string, maya:string, provider:string;
  const group='community-riverside', vote='riverside-roof-vote';
  const notices=()=>Object.values(db.read().notifications.byId);
  beforeEach(async()=>{
    vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-05T10:00:00Z'));
    TestBed.configureTestingModule({providers:[{provide:RouteDelayService,useValue:{waitForRouteDelay:async()=>undefined}}]});
    db=TestBed.inject(WorkspaceLocalMemoryDb);await db.resetStorage();
    const users=TestBed.inject(SeedUsersRepository).seedDefaults();TestBed.inject(SeedCommunityGroupsRepository).seedDefaults(users);
    TestBed.inject(SeedCommunityAnnouncementsRepository).seedDefaults();
    const id=(name:string)=>users.find(u=>u.name===name&&!u.workspaceGroupId)!.id;
    alex=id('Alex Turner');maya=id('Maya Stone');provider=id('Farkas Anna');service=TestBed.inject(LocalCommunityAnnouncementsService);
  });
  afterEach(()=>{TestBed.resetTestingModule();vi.useRealTimers();});
  it('keeps base announcements, voting roles and matching subgroups separate', async () => {
    const base = COMMUNITY_BASE_GROUP_ID;
    const groups = TestBed.inject(LocalCommunityGroupsService);
    const query = {page:0,pageSize:20,filters:{communityId:base,status:'published' as const}};
    expect((await service.page(maya, query)).items).toEqual([]);
    const input = {...await service.detail(alex,vote),id:undefined,communityId:base,userId:alex};
    await expect(service.save({...input,userId:maya})).rejects.toThrow('Forbidden');
    const created = await service.save(input);
    await service.action(created.id,{userId:alex,action:'publish',version:created.version});
    expect((await service.page(maya, query)).items.map(item => item.id)).toEqual([created.id]);
    await groups.action(alex,base,maya,'grant-vote');
    expect((await service.action(created.id,{userId:maya,action:'vote',choice:'yes',version:created.version})).castVotes).toBe(1);
    const groupData = await groups.detail(alex,group);
    const voting = await groups.save({...groupData,id:undefined,userId:alex,policy:{...groupData.policy,memberMatching:false}});
    expect((await service.page(alex,{...query,filters:{...query.filters,communityId:voting.id}})).total).toBe(0);
    const saved = await groups.save({...groupData,id:undefined,userId:alex,policy:{...groupData.policy,memberMatching:undefined}});
    const updated = await groups.save({...saved,userId:alex,policy:{...saved.policy,memberMatching:false}});
    expect((await groups.resolveWorkspace(alex,updated.id)).workspace?.policy.memberMatching).toBe(true);
    await expect(service.page(alex,{...query,filters:{...query.filters,communityId:saved.id}})).rejects.toThrow('Group not found');
  });
  it('keeps private drafts and voting rights admin-only and denies external providers',async()=>{
    const query={page:0,pageSize:20,filters:{communityId:group,status:'draft' as const}};
    expect((await service.page(alex,query)).items).toHaveLength(1);
    await expect(service.page(maya,query)).rejects.toThrow();
    await expect(service.detail(provider,vote)).rejects.toThrow();
    await expect(TestBed.inject(LocalCommunityGroupsService).action(maya,group,maya,'grant-vote')).rejects.toThrow();
  });
  it('records one final vote per eligible member and notifies only other managers',async()=>{
    const a=await service.detail(maya,vote);
    const result=await service.action(a.id,{userId:maya,version:a.version,action:'vote',choice:'yes'});
    expect(result.results).toEqual({yes:1,no:0,abstain:0});expect(result.castVotes).toBe(1);expect(result.eligibleMembers).toBe(3);
    expect(result.canVote).toBe(true);expect(result.myBallot).toBe('yes');
    expect(notices().filter(n=>n.kind==='announcement-voted').map(n=>n.recipientUserId)).toEqual([alex]);
    expect(notices()[0].payload?.['workspaceGroupId']).toBe(group);
    await expect(service.action(a.id,{userId:maya,version:result.version,action:'vote',choice:'no'})).rejects.toThrow();
    await expect(service.action(a.id,{userId:maya,version:result.version,action:'vote',choice:'yes'})).rejects.toThrow();
  });
  it('accepts independent votes and lifecycle commands from an older view without losing ballots',async()=>{
    const original=await service.detail(alex,vote);
    await service.action(vote,{userId:maya,version:original.version,action:'vote',choice:'yes'});
    const second=await service.action(vote,{userId:alex,version:original.version,action:'vote',choice:'no'});
    expect(second.results).toEqual({yes:1,no:1,abstain:0});
    await expect(service.action(vote,{userId:maya,version:original.version,action:'vote',choice:'no'})).rejects.toThrow();
    await expect(service.action(vote,{userId:maya,version:original.version,action:'close'})).rejects.toThrow('Forbidden');
    for(const action of ['close','unpublish','publish','trash','restore'] as const){
      const result=await service.action(vote,{userId:alex,version:original.version,action});
      expect(result.results).toEqual({yes:1,no:1,abstain:0});
      expect(result.version).toBeGreaterThan(second.version);
    }
    await expect(service.save({...original,userId:alex,title:'Stale overwrite'})).rejects.toThrow('announcement.changed');
  });
  it('preserves final ballots after revocation and reopening, and sends one automatic closure notification per recipient',async()=>{
    let a=await service.detail(maya,vote);
    a=await service.action(a.id,{userId:maya,version:a.version,action:'vote',choice:'yes'});
    await TestBed.inject(LocalCommunityGroupsService).action(alex,group,maya,'revoke-vote');
    expect((await service.detail(maya,vote)).canVote).toBe(false);
    expect(await service.closeDue('myscoutee-work',new Date('2026-11-02'))).toBe(0);
    expect(await service.closeDue(COMMUNITY_BASE_GROUP_ID,new Date('2026-11-02'))).toBe(2);
    expect([...new Set(notices().filter(n=>n.kind==='announcement-closed').map(n=>n.sourceId))].sort())
      .toEqual(['park-meter-vote', vote].sort());
    expect(notices().filter(n=>n.kind==='announcement-closed'&&n.sourceId===vote)).toHaveLength(4);
    expect(notices().filter(n=>n.kind==='announcement-closed').some(n=>n.recipientUserId===alex)).toBe(true);
    expect(await service.closeDue(COMMUNITY_BASE_GROUP_ID,new Date('2026-11-02'))).toBe(0);
    const closed=await service.detail(alex,vote);
    const reopened=await service.save({...closed,userId:alex,deadlineIso:'2099-01-01T18:00:00Z'});
    expect(reopened.closed).toBe(false);expect(reopened.results.yes).toBe(1);expect(reopened.eligibleMembers).toBe(3);
    expect(notices().filter(n=>n.kind==='announcement-reopened').some(n=>n.recipientUserId===alex)).toBe(false);
    await expect(service.save({...reopened,userId:alex,voting:false})).rejects.toThrow();
  });
  it('publishes to accepted members only and does not notify the publishing admin',async()=>{
    const a=await service.detail(alex,'riverside-draft');
    await service.action(a.id,{userId:alex,version:a.version,action:'publish'});
    const recipients=notices().filter(n=>n.sourceId===a.id).map(n=>n.recipientUserId);
    expect(recipients).toHaveLength(3);expect(recipients).toContain(maya);expect(recipients).not.toContain(alex);expect(recipients).not.toContain(provider);
  });
  it('opens the existing group support conversation without creating app support or a notification until a message is sent',async()=>{
    const profile=TestBed.inject(WorkspaceUserProfileStore),chats=TestBed.inject(WorkspaceLocalChatsService);
    const user=`group:${group}:${maya}`,admin=`group:${group}:${alex}`;profile.setActiveUserId(user);
    const chat=(await chats.ensureServiceChat({serviceContext:'groupSupport',announcementId:vote,targetUserId:'',title:'',lastMessage:''}))!;
    expect(chat.id).toBe(`c-moderation-group-${user}`);expect(chat.memberIds).toEqual([user,admin]);expect(chat.channelType).toBe('groupSupport');expect(notices()).toHaveLength(0);
    await chats.sendChatMessage(chat,'Could you explain the roof proposal?','feedback-1');
    expect(notices().filter(n=>n.kind==='chat-message').map(n=>n.recipientUserId)).toEqual([alex]);
    expect(notices()[0].payload?.['workspaceGroupId']).toBe(group);
  });
  it('persists final ballots without overwriting them during demo reseeding',async()=>{
    const a=await service.detail(maya,vote);
    await service.action(a.id,{userId:maya,version:a.version,action:'vote',choice:'abstain'});
    await db.flushToIndexedDb();
    const snapshot=db.read();expect(snapshot.communityAnnouncements.byId[vote].ballots).toHaveLength(1);
    // Re-seeding never replaces an edited or voted record.
    TestBed.inject(SeedCommunityAnnouncementsRepository).seedDefaults();
    expect((await service.detail(maya,vote)).myBallot).toBe('abstain');
  });

  const draft = () => ({
    userId: alex,
    communityId: group,
    title: 'Meeting',
    body: 'Agenda',
    attachments: [],
    deadlineIso: null,
    voting: false
  });
  const file = {
    name: 'one.txt',
    url: 'data:text/plain;base64,YQ==',
    mimeType: 'text/plain',
    sizeBytes: 1
  };
  it('creates drafts, sorts ties deterministically and pages by notice and vote', async () => {
    const first = await service.save({
      ...draft(),
      attachments: [file, { ...file, url: '/assets/file.txt' }]
    });
    const second = await service.save(draft());
    const drafts = await service.page(alex, {
      page: 0,
      pageSize: 5,
      filters: { communityId: group, status: 'draft' }
    });
    expect(drafts.items.slice(0, 2).map(a => a.id)).toEqual([first.id, second.id].sort());
    expect(first.attachments).toHaveLength(2);
    const query = { page: 0, pageSize: 1, filters: { communityId: group, status: 'published' as const } };
    const page = await service.page(maya, query);
    expect(page.nextCursor).toBe('1');
    const next = await service.page(maya, { ...query, cursor: page.nextCursor });
    expect(next.items[0].id).not.toBe(page.items[0].id);
    for (const voting of [true, false]) {
      const filtered = await service.page(maya, { ...query, filters: { ...query.filters, voting } });
      expect(filtered.items.map(a => a.voting)).toEqual([voting]);
      expect(filtered.total).toBe(1);
    }
    await expect(service.page(maya, { ...query, cursor: '-1' })).rejects.toThrow('Invalid cursor');
    await expect(service.page(maya, { ...query, filters: undefined })).rejects.toThrow();
    await expect(service.detail(maya, first.id)).rejects.toThrow('Announcement not found');
    await expect(service.detail(alex, 'absent')).rejects.toThrow('Announcement not found');
  });
  it('validates document metadata, deadline and lifecycle transitions', async () => {
    for (const invalid of [
      { title: ' ' },
      { title: 'a'.repeat(161) },
      { body: 'a'.repeat(12001) },
      { attachments: Array(11).fill(file) },
      ...[
        { name: '' },
        { name: 'a'.repeat(251) },
        { url: '' },
        { mimeType: '' },
        { sizeBytes: 0 },
        { sizeBytes: 10485761 },
        { url: 'not-an-asset' }
      ].map(patch => ({ attachments: [{ ...file, ...patch }] }))
    ]) {
      await expect(service.save({ ...draft(), ...invalid })).rejects.toThrow('Invalid announcement');
    }
    await expect(service.save({ ...draft(), voting: true })).rejects.toThrow();
    await expect(
      service.action(vote, { userId: alex, version: 0, action: 'other' as never })
    ).rejects.toThrow('Invalid action');
    await expect(
      service.action('riverside-draft', { userId: alex, version: 0, action: 'close' })
    ).rejects.toThrow('Invalid vote');
    await TestBed.inject(LocalCommunityGroupsService).action(alex, group, maya, 'revoke-vote');
    await expect(
      service.action(vote, { userId: maya, version: 0, action: 'vote', choice: 'no' })
    ).rejects.toThrow('Forbidden');
    const current = await service.detail(alex, vote);
    const updated = await service.save({ ...current, userId: alex, title: 'New proposal' });
    expect(updated.title).toBe('New proposal');
    expect(notices().some(n => n.kind === 'announcement-updated')).toBe(true);
    const close = { userId: alex, version: updated.version, action: 'close' as const };
    await service.action(vote, close);
    await service.action(vote, close);
    expect(notices().filter(n => n.kind === 'announcement-closed')).toHaveLength(3);
  });
  it('recovers a closed ballot still awaiting notification and expires overdue counters', async () => {
    db.write(state => {
      const table = state.communityAnnouncements;
      return {
        ...state,
        communityAnnouncements: {
          ...table,
          byId: { ...table.byId, [vote]: { ...table.byId[vote], closedAtIso: new Date().toISOString() } }
        }
      };
    });
    expect(await service.closeDue(COMMUNITY_BASE_GROUP_ID)).toBe(1);
    expect(await service.closeDue(COMMUNITY_BASE_GROUP_ID)).toBe(0);
    vi.setSystemTime(new Date('2026-12-01'));
    await service.expireVoteCounters();
    expect(db.read().communityAnnouncements.byId['park-meter-vote'].voteCounterOwners).toEqual([]);
  });

  it('uses the owner index for vote counters without traversing unrelated memberships', () => {
    const snapshot = db.read(),
      table = snapshot[ACTIVITY_MEMBERS_TABLE_NAME];
    const record = snapshot.communityAnnouncements.byId[vote];
    const indexed = {
      ...table,
      get ids(): string[] {
        throw new Error('full membership scan');
      }
    };
    const updated = LocalCommunityAnnouncementsRepository.withVoteCounterWrite(
      { ...snapshot, [ACTIVITY_MEMBERS_TABLE_NAME]: indexed },
      record
    );
    expect(updated.communityAnnouncements.byId[vote].voteCounterOwners).toEqual(record.voteCounterOwners);
    const empty = LocalCommunityAnnouncementsRepository.withVoteCounterWrite(
      { ...snapshot, [ACTIVITY_MEMBERS_TABLE_NAME]: { ...table, idsByOwnerKey: {} } },
      record
    );
    expect(empty.communityAnnouncements.byId[vote].voteCounterOwners).toEqual([]);
    expect(empty.users.byId[`group:${group}:${maya}`].menuCounters?.['votes']).toBe(0);
  });
  it('reads the group counters once per page and handles an uninitialised profile', async () => {
    const users = TestBed.inject(WorkspaceUsersRepository);
    const read = vi.spyOn(users, 'queryUserById');
    const query = { page: 0, pageSize: 5, filters: { communityId: group, status: 'published' as const } };
    expect((await service.page(maya, query)).items).toHaveLength(2);
    const id = `group:${group}:${maya}`;
    expect(read.mock.calls.filter(([key]) => key === id)).toHaveLength(1);
    read.mockRestore();
    db.write(state => ({
      ...state,
      users: {
        ...state.users,
        byId: { ...state.users.byId, [id]: { ...state.users.byId[id], menuCounters: undefined } }
      }
    }));
    expect((await service.detail(maya, vote)).votesCount).toBe(0);
    expect(
      (
        await service.page(maya, {
          ...query,
          filters: { communityId: group, status: 'published', voting: false }
        })
      ).total
    ).toBe(0);
  });

  it('removes pending and inactive group counters without making missing counters negative', () => {
    const snapshot = db.read(),
      table = snapshot[ACTIVITY_MEMBERS_TABLE_NAME],
      record = snapshot.communityAnnouncements.byId[vote];
    const id = `group:${group}:${maya}`;
    const memberId = table.idsByOwnerKey['community:' + group].find(
      key => table.byId[key].userId === maya
    )!;
    const pending = LocalCommunityAnnouncementsRepository.withVoteCounterWrite(
      {
        ...snapshot,
        [ACTIVITY_MEMBERS_TABLE_NAME]: {
          ...table,
          byId: { ...table.byId, [memberId]: { ...table.byId[memberId], status: 'pending' } }
        }
      },
      record
    );
    expect(pending.communityAnnouncements.byId[vote].voteCounterOwners).not.toContain(id);
    const inactive = LocalCommunityAnnouncementsRepository.withVoteCounterWrite(
      {
        ...snapshot,
        communityGroups: { ids: [], byId: {} },
        users: {
          ...snapshot.users,
          byId: { ...snapshot.users.byId, [id]: { ...snapshot.users.byId[id], menuCounters: {} } }
        }
      },
      record
    );
    expect(inactive.communityAnnouncements.byId[vote].voteCounterOwners).toEqual([]);
    expect(inactive.users.byId[id].menuCounters).toMatchObject({
      votes: 0,
      announcement_published_votes: 0
    });
  });
  it('leaves live counters and concurrent writes intact on an early expiry pass', async () => {
    const repo = TestBed.inject(LocalCommunityAnnouncementsRepository);
    const record = repo.find(vote)!;
    expect(() => repo.save(record, record.version - 1)).toThrow('announcement.changed');
    repo.expireVotes();
    expect(repo.find(vote)).toEqual(record);
  });
});
