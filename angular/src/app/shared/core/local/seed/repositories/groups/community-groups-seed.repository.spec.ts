import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { WORK_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
import { groupProfileId } from '../../../source/entity/groups/community-group.entity';
import { demoAccountId } from '../../builders/accounts/demo-members';
import { SeedUsersRepository } from '../accounts/users-seed.repository';
import { SeedCampaignsRepository } from '../campaigns/campaigns-seed.repository';
import { SeedCommunityAnnouncementsRepository } from '../community/community-announcements-seed.repository';
import { SeedCommunityCasesRepository } from '../community/community-cases-seed.repository';
import { SeedServiceOfferingsRepository } from '../community/service-offerings-seed.repository';
import { SeedCommunityGroupsRepository } from './community-groups-seed.repository';

describe('Demo workspace identities', () => {
  let db: WorkspaceLocalMemoryDb;
  let users: SeedUsersRepository;
  let groups: SeedCommunityGroupsRepository;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    users = TestBed.inject(SeedUsersRepository);
    groups = TestBed.inject(SeedCommunityGroupsRepository);
    users.seedDefaults();
  });
  afterEach(() => TestBed.resetTestingModule());

  it('keeps the original group and service owners after renames and duplicate display names', () => {
    const alex = db.read().users.byId['u32'];
    expect(alex.name).toBe('Alex Turner');
    users.upsertUser({ ...alex, name: 'Updated name' });
    users.upsertUser({ ...db.read().users.byId['u1'], name: 'Changed name' });
    users.upsertUser({ ...alex, id: 'other', name: 'Alex Turner' });
    expect(groups.seedDefaults(users.seedDefaults())).toBe(true);
    const group = db.read().communityGroups.byId['community-park-court'];
    expect(group.ownerUserId).toBe(alex.id);
    expect(db.read().users.byId[groupProfileId(group.id, alex.id)].name).toBe('Updated name');
    expect(db.read().users.byId[groupProfileId(group.id, 'other')]).toBeUndefined();
    expect(TestBed.inject(SeedServiceOfferingsRepository).seedDefaults()).toBe(true);
    expect(db.read().serviceOfferings.byId['service-anna-meters'].ownerAccountId).toBe('u1');
    expect(TestBed.inject(SeedServiceOfferingsRepository).seedDefaults()).toBe(false);
  });

  it('rejects unknown fixture names and missing accounts instead of matching a namesake', () => {
    expect(() => demoAccountId('Unknown participant')).toThrow(/Unknown demo participant/);
    expect(() => groups.seedDefaults([])).toThrow(/Missing community seed account/);
    expect(() => TestBed.inject(SeedCampaignsRepository).seedDefaults()).toThrow(/Missing Work campaign owner/);
    db.write(state => ({ ...state, users: { ...state.users, ids: [], byId: {} } }));
    expect(() => TestBed.inject(SeedServiceOfferingsRepository).seedDefaults()).toThrow(/Missing Community actor/);
  });

  it('keeps only the account as a member when existing group profiles are also supplied', () => {
    const member = db.read().users.byId['u32'];
    const accounts = users.seedDefaults().map(user => user === member
      ? { ...user, images: undefined, locationCoordinates: undefined, profileDetails: undefined } : user);
    groups.seedDefaults([...accounts, { ...member, id: 'existing', workspaceGroupId: 'other' }]);
    const profile = db.read().users.byId[groupProfileId(WORK_BASE_GROUP_ID, member.id)];
    expect(profile.images).toEqual([]);
    expect(profile.locationCoordinates).toBeUndefined();
    expect(db.read().users.byId[groupProfileId(WORK_BASE_GROUP_ID, 'existing')]).toBeUndefined();
  });

  it('uses the original Work profile when its display name changes', () => {
    groups.seedDefaults(users.seedDefaults());
    const profileId = groupProfileId(WORK_BASE_GROUP_ID, 'u32');
    users.upsertUser({ ...db.read().users.byId[profileId], name: 'Work display name' });
    const campaigns = TestBed.inject(SeedCampaignsRepository);
    expect(campaigns.seedDefaults()).toBe(true);
    expect(db.read().campaigns.byId['work-campaign-product-team'].ownerUserId).toBe(profileId);
    expect(campaigns.seedDefaults()).toBe(false);
  });

  it('keeps Park Court cases and announcements attached to the original account', () => {
    groups.seedDefaults(users.seedDefaults());
    users.upsertUser({ ...db.read().users.byId['u32'], name: 'Updated name' });
    const cases = TestBed.inject(SeedCommunityCasesRepository);
    const announcements = TestBed.inject(SeedCommunityAnnouncementsRepository);
    expect(cases.seedDefaults()).toBe(true);
    expect(announcements.seedDefaults()).toBe(true);
    expect(db.read().serviceCases.byId['community-case-park-meters'].ownerAccountId).toBe('u32');
    expect(db.read().communityAnnouncements.byId['park-meter-notice'].authorAccountId).toBe('u32');
    expect(cases.seedDefaults()).toBe(false);
    expect(announcements.seedDefaults()).toBe(false);
    expect(groups.seedDefaults(users.seedDefaults())).toBe(false);
  });
});
