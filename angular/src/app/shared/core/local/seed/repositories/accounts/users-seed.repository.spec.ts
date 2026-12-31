import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { AccountProfile, UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import { SeedProfileExperienceBuilder } from '../../builders/accounts/profile-experience-seed.builder';
import { SeedUserBuilder } from '../../builders/accounts/user-seed.builder';
import { SeedUsersRepository } from './users-seed.repository';
import { SeedProfileExperiencesRepository } from './profile-experiences-seed.repository';
import { PROFILE_EXPERIENCES_TABLE_NAME } from '../../../source/entity/accounts/workspace-profile.entity';
import { USER_RATES_TABLE_NAME, USER_RATES_OUTBOX_TABLE_NAME } from '../../../source/entity/affinity/rate.entity';
import { FEEDBACK_STATES_TABLE_NAME } from '../../../source/entity/feedback/feedback.entity';
import { EVENT_TICKETS_TABLE_NAME } from '../../../source/entity/events/event-ticket.entity';

describe('Seed account projections', () => {
  let db: WorkspaceLocalMemoryDb;
  let repo: SeedUsersRepository;
  beforeEach(async () => {
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    repo = TestBed.inject(SeedUsersRepository);
    await repo.whenReady();
  });
  afterEach(() => TestBed.resetTestingModule());

  function table(records: Record<string, unknown>) {
    return { byId: records, ids: Object.keys(records) } as any;
  }

  it('updates both ticket counts for the whole selector from a single pass over ticket ids', () => {
    const [guest] = repo.seedDefaults();
    db.write(state => ({ ...state, [EVENT_TICKETS_TABLE_NAME]: table({
      a: { holderUserId: guest.id, status: 'A' }, b: { holderUserId: guest.id, status: 'D' }
    }) }));
    const read = vi.fn(() => guest.id);
    Object.defineProperty(db.read()[EVENT_TICKETS_TABLE_NAME].byId['a'], 'holderUserId', { get: read, configurable: true });
    const [updated] = repo.seedDefaults();
    expect(updated.activities).toMatchObject({ tickets: 1, asset: { tickets: 1 } });
    expect(read).toHaveBeenCalledOnce();
    expect(repo.seedDefaults()[0]).toBe(updated);
  });

  it('derives event, asset, feedback and rate badges without rereading the event table for each metric', () => {
    const [guest] = repo.seedDefaults();
    const id = guest.id;
    const event = { creatorUserId: 'host', status: 'A', acceptedMemberUserIds: [id], endAtIso: '2021-01-01' };
    const request = { status: 'pending', requestKind: 'invite' };
    const asset = { status: 'A', ownerUserId: id, requests: [request, { ...request, recordStatus: 'D' },
      { ...request, requestKind: 'manual' }, { ...request, status: 'accepted' }] };
    db.write(state => ({ ...state,
      events: table({
        guest: { ...event, id: 'guest' },
        other: { ...event, id: 'other', acceptedMemberUserIds: [] },
        private: { ...event, id: 'guest', generated: true },
        pending: { id: 'pending', pendingRequestMemberUserIds: [' ' + id] },
        invite: { ...event, id: 'invite', invitedMemberUserIds: [id] },
        second: { ...event, id: 'invite', creatorUserId: id },
        third: { ...event, id: 'invite' },
        invited: { id: 'invited', invitedMemberUserIds: [id], status: 'I' },
        draft: { id: 'draft', adminIds: [id], status: 'DR' },
        finished: { ...event, id: 'finished' },
        removed: { ...event, id: 'removed' },
        running: { ...event, id: 'running', endAtIso: '2099-12-01' },
        invalid: { ...event, id: 'invalid', endAtIso: null },
        trashed: { ...event, id: 'trashed', status: 'T' },
        blank: { ...event, id: ' ' }
      }),
      [FEEDBACK_STATES_TABLE_NAME]: table({
        [id + '::finished']: { eventId: 'finished', submittedAtIso: '2024' },
        [id + '::removed']: { eventId: 'removed', removed: true },
        submitted: { eventId: 'invite', submittedAtIso: '2024' },
        removed: { eventId: 'invite', removed: true, submittedAtIso: '2023' },
        empty: { eventId: 'draft' }
      }),
      [USER_RATES_TABLE_NAME]: { ...state[USER_RATES_TABLE_NAME], idsByRelevantUserId: { [id]: ['a'] } },
      [USER_RATES_OUTBOX_TABLE_NAME]: table({
        outgoing: { payload: { id: 'a', fromUserId: id } }, incoming: { payload: { id: 'b', toUserId: id } },
        unrelated: { payload: { id: 'c', fromUserId: 'other' } }
      }),
      assets: { ...table({
        car: { ...asset, type: 'Transport' }, stay: { ...asset, type: 'Accommodation' },
        item: { ...asset, type: 'Supplies' }, legacy: { ...asset, type: 'Other' }, hidden: { ...asset, type: 'Transport', status: 'T' }
      }), idsByOwnerUserId: {} }
    }));
    const read = vi.fn(() => 'host');
    Object.defineProperty(db.read().events.byId['other'], 'creatorUserId', { get: read, configurable: true });
    expect(repo.stampSeededActivityCountsForUser(id)).toBe(true);
    expect(repo.queryUserById(id)?.activities).toMatchObject({
      game: 2, events: 6, hosting: 2, invitations: 1, feedback: 2,
      event: { active: 6, drafts: 1, hosting: 2, invitations: 1 },
      asset: { cars: 1, supplies: 1, accommodation: 1, carsPending: 1, suppliesPending: 1, accommodationPending: 1 },
      feedbackCounts: { ownEvents: 1, pending: 1 }
    });
    expect(read).toHaveBeenCalledOnce();
    expect(repo.stampSeededActivityCountsForUser(id)).toBe(false);
  });

  it('corrects stale onboarding chat and watchlist counters even when top-level counts already match', () => {
    const empty = Object.assign(new UserDto(), { id: 'empty' });
    expect(empty).toBeInstanceOf(AccountProfile);
    repo.upsertUser(empty as any);
    expect(repo.stampSeededActivityCountsForUser('empty')).toBe(true);
    const user = repo.queryUserById('empty')!;
    const counters = user.activities;
    repo.upsertUser({ ...user, activities: { ...counters, chat: { ...counters.chat!, campaign: 1, cases: 2 },
      event: { ...counters.event!, watchlist: 4 } } });
    expect(repo.stampSeededActivityCountsForUser(user.id)).toBe(true);
    expect(repo.queryUserById('empty')?.activities).toEqual(counters);
  });

  it('keeps edits on migration and fills only absent details of existing accounts', () => {
    const [guest, old, partial, missingLanguages] = SeedUserBuilder.buildExpandedDemoUsers(4);
    const migrated = { ...old, name: 'Updated', locationCoordinates: undefined, partitionKey: undefined,
      profileDetails: undefined, profileFormVersion: 0, paymentTotals: undefined };
    repo.upsertUser(guest);
    repo.upsertUser(migrated);
    repo.upsertUser({ ...partial, profileFormVersion: 0, birthday: '' });
    repo.upsertUser({ ...missingLanguages, profileFormVersion: 0, languages: undefined } as any);
    db.write(state => ({ ...state, users: { ...state.users, ids: [...state.users.ids, 'missing'] } }));
    const rows = repo.seedDefaults();
    expect(rows).toHaveLength(50);
    expect(repo.queryUserById(guest.id)?.profileDetails).toEqual(guest.profileDetails);
    expect(repo.queryUserById(old.id)).toMatchObject({
      name: 'Updated', profileFormVersion: old.profileFormVersion, partitionKey: old.partitionKey,
      locationCoordinates: old.locationCoordinates, profileDetails: old.profileDetails, paymentTotals: old.paymentTotals
    });
    expect(repo.queryUserById(partial.id)?.profileFormVersion).toBe(0);
    expect(repo.queryUserById(missingLanguages.id)?.profileFormVersion).toBe(0);
    const fresh = TestBed.runInInjectionContext(() => new SeedUsersRepository());
    const write = vi.spyOn(db, 'write');
    expect(fresh.seedDefaults()).toEqual(rows);
    expect(write).not.toHaveBeenCalled();
  });

  it('sets the opposite gender for every seeded demo profile', () => {
    const profiles = repo.seedDefaults();
    expect(profiles.length).toBeGreaterThan(0);
    repo.seedDefaultUserFilterPreferencesForUsers(profiles.map(profile => profile.id));
    const filters = db.read().userFilterPreferences.byId;
    for (const profile of profiles) {
      expect(filters[profile.id].genders, profile.id).toEqual([profile.gender === 'man' ? 'woman' : 'man']);
    }
  });

  it('normalizes keys and skips missing or empty accounts without writing seed data', () => {
    const [guest] = SeedUserBuilder.buildExpandedDemoUsers(1);
    expect(repo.upsertUser({ ...guest, id: ' user ' }).id).toBe('user');
    expect(repo.queryUserById(' user ')?.name).toBe(guest.name);
    const write = vi.spyOn(db, 'write');
    for (const id of ['  ', 'missing']) {
      expect(repo.queryUserById(id)).toBeNull();
      expect(repo.stampSeededActivityCountsForUser(id)).toBe(false);
      expect(repo.stampSeededImpressionsForUser(id)).toBe(false);
    }
    const invalid = { ...guest, id: undefined } as any;
    expect(repo.upsertUser(invalid)).toBe(invalid);
    expect(repo.queryUserById(invalid.id)).toBeNull();
    expect(write).not.toHaveBeenCalled();
    expect(repo.seedDefaultUserFilterPreferencesForUsers(['', ' user ', 'user', 'absent'])).toBe(true);
    expect(repo.seedDefaultUserFilterPreferencesForUsers(['user'])).toBe(false);
    expect(repo.stampSeededImpressionsForUser('user')).toBe(true);
    expect(repo.stampSeededImpressionsForUser('user')).toBe(false);
  });

  it('seeds experiences once and respects deliberately empty saved entries', () => {
    const experiences = TestBed.inject(SeedProfileExperiencesRepository);
    const key = PROFILE_EXPERIENCES_TABLE_NAME;
    experiences.seedDefaults();
    const stored = db.read()[key].byUserId['u20'];
    const defaults = SeedProfileExperienceBuilder.buildSeededExperiencesByUserId()['u20'];
    expect(stored).toEqual(defaults);
    expect(stored[0]).not.toBe(defaults[0]);
    db.write(state => ({ ...state, [key]: { userIds: ['u20'], byUserId: { u20: [] } } }));
    const write = vi.spyOn(db, 'write');
    experiences.seedDefaults();
    const next = TestBed.runInInjectionContext(() => new SeedProfileExperiencesRepository());
    next.seedDefaults();
    expect(db.read()[key].byUserId['u20']).toEqual([]);
    expect(write).not.toHaveBeenCalled();
  });
});
