import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { TestBed } from '@angular/core/testing';
import { CONTACTS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/profile.entity';
import { HELP_CENTER_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/content/content.entity';
import { NOTIFICATIONS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/notifications/notification.entity';
import { PROFILE_EXPERIENCES_TABLE_NAME } from '../local/source/entity/accounts/workspace-profile.entity';
import { USER_RATES_OUTBOX_TABLE_NAME, USER_RATES_TABLE_NAME } from '../local/source/entity/affinity/rate.entity';
import { ACTIVITY_MEMBERS_TABLE_NAME, ACTIVITY_RESOURCES_TABLE_NAME } from '../local/source/entity/common/activity.entity';
import { SHARE_TOKENS_TABLE_NAME } from '../local/source/entity/content/sharing.entity';
import { EVENTS_TABLE_NAME } from '../local/source/entity/events/event.entity';
import { ASSETS_TABLE_NAME } from '../local/source/entity/assets/asset.entity';
import { WorkspaceHttpMemoryDb, WorkspaceLocalMemoryDb, WorkspaceMemoryDb } from './workspace.db';

describe('Workspace storage upgrades', () => {
  let db: WorkspaceLocalMemoryDb;
  beforeEach(() => {
    TestBed.configureTestingModule({});
    db = TestBed.inject(WorkspaceLocalMemoryDb);
  });
  afterEach(() => { TestBed.resetTestingModule(); });

  it('keeps demo and HTTP storage separate and persists only outbox data in local storage', () => {
    const http = TestBed.inject(WorkspaceHttpMemoryDb);
    expect(db['storageScope']).toBe('demo');
    expect(http['storageScope']).toBe('http');
    const before = db['createEmptyState']();
    expect(db['hydrateState'](before)).toEqual(db['restoreStoredState'](before));
    expect(db['stateForLocalStoragePersistence'](before)).toEqual({
      [USER_RATES_OUTBOX_TABLE_NAME]: before[USER_RATES_OUTBOX_TABLE_NAME]
    });
  });

  it('omits derived event participant lists from IndexedDB without mutating live membership', () => {
    const event = { id: 'trip', title: 'Hike', acceptedMemberUserIds: ['alex'], pendingMemberUserIds: ['ben'] };
    const source = { ids: ['trip'], byId: { trip: event } };
    expect(db['indexedDbEntryForPersistence'](EVENTS_TABLE_NAME, source)).toEqual({
      ids: ['trip'], byId: { trip: { id: 'trip', title: 'Hike' } }
    });
    expect(event.acceptedMemberUserIds).toEqual(['alex']);
    expect(event.pendingMemberUserIds).toEqual(['ben']);
    expect(db['indexedDbEntryForPersistence'](USER_RATES_TABLE_NAME, { ids: ['a'] })).toEqual({ ids: ['a'] });
    expect(db['indexedDbEntryForPersistence'](EVENTS_TABLE_NAME, null)).toEqual({ ids: [], byId: {} });
  });

  it('retains independently populated storage tables including consent-only and chat-only data', () => {
    const keep = (key: string, value: unknown) => db['shouldPersistIndexedDbTable'](key, value);
    expect(keep(HELP_CENTER_TABLE_NAME, null)).toBe(false);
    expect(keep(HELP_CENTER_TABLE_NAME, {})).toBe(false);
    for (const entry of [{ activeRevisionId: 'live' }, { revisionIds: ['doc'] },
      { auditIds: ['edit'] }, { privacyConsentIds: ['accepted'] }]) {
      expect(keep(HELP_CENTER_TABLE_NAME, entry)).toBe(true);
    }
    expect(keep(CONTACTS_TABLE_NAME, {})).toBe(false);
    expect(keep(CONTACTS_TABLE_NAME, { ownerUserIds: ['alex'] })).toBe(true);
    expect(keep(CONTACTS_TABLE_NAME, { chatAccessById: { chat: {} } })).toBe(true);
    expect(keep(PROFILE_EXPERIENCES_TABLE_NAME, { userIds: ['alex'] })).toBe(true);
    expect(keep(SHARE_TOKENS_TABLE_NAME, { tokens: ['one'] })).toBe(true);
    expect(keep(EVENTS_TABLE_NAME, { ids: [] })).toBe(false);
    expect(keep(EVENTS_TABLE_NAME, { ids: ['trip'] })).toBe(true);
    expect(keep('settings', { locale: 'hu' })).toBe(true);
  });

  it('rebuilds missing group counters once without replacing saved counts or counting other owners', () => {
    const state = db['restoreStoredState']({
      communityGroups: { ids: ['legacy', 'saved', 'empty', 'stale'],
        byId: { legacy: { id: 'legacy' }, saved: { id: 'saved', pendingMembers: 4 }, empty: { id: 'empty' } } },
      [ACTIVITY_MEMBERS_TABLE_NAME]: { ids: ['a', 'b', 'c', 'd'], byId: {
        a: { ownerType: 'community', ownerId: 'legacy', status: 'pending' },
        b: { ownerType: 'event', ownerId: 'legacy', status: 'pending' },
        c: { ownerType: 'community', ownerId: 'legacy', status: 'accepted' },
        d: { ownerType: 'community', ownerId: 'saved', status: 'pending' }
      } }
    });
    expect(state.communityGroups.ids).toEqual(['legacy', 'saved', 'empty']);
    expect(state.communityGroups.byId).toMatchObject({
      legacy: { pendingMembers: 1 }, saved: { pendingMembers: 4 }, empty: { pendingMembers: 0 }
    });
    expect(db['restoreStoredState'](state).communityGroups).toEqual(state.communityGroups);
    const stale = db['restoreStoredState']({ communityGroups: { ids: ['lost'], byId: {} } });
    expect(stale.communityGroups.ids).toEqual([]);
  });

  it('normalizes stored contact methods, experience entries and notification indices', () => {
    const state = db['restoreStoredState']({
      [CONTACTS_TABLE_NAME]: { byOwnerUserId: {
        ' ': [], bad: false, empty: [null, {}], ' alice ': [
          { userId: ' ben ', methods: [null, {}, { value: ' 123 ' }] },
          { id: 'card', userId: 'friend', name: ' Guest ', gender: 'woman', city: ' York ', initials: ' G ',
            avatarUrl: ' photo ', headline: ' Tea ', createdAtIso: ' before ', updatedAtIso: ' now ',
            methods: [{ id: 'work', type: 'email', value: ' hello@example.test ' }, { type: 'other', value: '  ' }] },
          { id: 'local' }
        ]
      } },
      [PROFILE_EXPERIENCES_TABLE_NAME]: { userIds: ['alice'], byUserId: {
        ' ': [], bad: false, alice: [null, {}, { id: ' first ' }, { id: 'second', title: ' Developer ',
          type: 'Workspace', org: ' Team ', city: ' York ', dateFrom: ' 2020 ', dateTo: ' 2022 ', description: ' Apps ' }]
      } },
      [NOTIFICATIONS_TABLE_NAME]: { idsByRecipientUserId: { alice: [1], bad: false },
        mutedByUserId: { alice: true, ben: 1 }, seededUserIds: [1] }
    });
    const contacts = state[CONTACTS_TABLE_NAME];
    expect(contacts.ownerUserIds).toEqual(['alice']);
    expect(contacts.byOwnerUserId['alice']).toMatchObject([
      { id: 'ben', name: 'Contact', methods: [{ type: 'phone', value: '123' }] },
      { id: 'card', gender: 'woman', city: 'York', methods: [{ id: 'work', type: 'email', value: 'hello@example.test' }] },
      { id: 'local', methods: [] }
    ]);
    expect(state[PROFILE_EXPERIENCES_TABLE_NAME].byUserId['alice']).toMatchObject([
      { id: 'first', type: 'Workspace' }, { title: 'Developer', org: 'Team', dateTo: '2022' }
    ]);
    expect(state[NOTIFICATIONS_TABLE_NAME]).toMatchObject({
      idsByRecipientUserId: { alice: ['1'] }, mutedByUserId: { alice: true, ben: false }, seededUserIds: ['1']
    });
  });

  it('restores partial snapshots, rebuilding missing owner buckets and rejecting broken votes', () => {
    const rate = { id: 'r', ownerUserId: ' alex ', fromUserId: 'alex', toUserId: 'ben', mode: 'single',
      rate: 'invalid', displayId: ' card ', socialContext: 'separated-friends', displayDirection: 'mutual',
      bridgeUserId: ' friend ', bridgeCount: 2.8, eventName: ' Trip ', happenedAtIso: '2029-01-02T00:00:00Z',
      distanceMetersExact: -1, scoreGiven: 3, scoreReceived: 5, met: true };
    const state = db['restoreStoredState']({
      [ACTIVITY_RESOURCES_TABLE_NAME]: { byId: { r: { ownerKey: 'alex:trip' } }, ids: ['r'],
        idsByOwnerKey: { ' ': ['r'], 'alex:trip': ['stale'] } },
      [USER_RATES_TABLE_NAME]: { byId: { r: rate, missing: null }, ids: ['r', 'missing'] },
      [USER_RATES_OUTBOX_TABLE_NAME]: { byId: { broken: 'not a record', empty: {}, r: { payload: rate, status: 'pending' } },
        ids: ['r'] }
    });
    expect(state[ACTIVITY_RESOURCES_TABLE_NAME].idsByOwnerKey).toEqual({ 'alex:trip': ['r'] });
    expect(state[USER_RATES_TABLE_NAME].byId['r']).toMatchObject({ rate: 0, ownerUserId: 'alex',
      displayId: 'card', bridgeCount: 2, bridgeUserId: 'friend', eventName: 'Trip', distanceMetersExact: 0 });
    expect(Object.keys(state[USER_RATES_OUTBOX_TABLE_NAME].byId)).toEqual(['r']);
    expect(db['restoreStoredState'](null)[USER_RATES_TABLE_NAME].ids).toEqual([]);
  });

  it('restores consent indexes from older content tables and only retains queued rows with valid payloads', () => {
    const base = TestBed.inject(WorkspaceMemoryDb);
    const fallback = base['createEmptyState']();
    fallback[HELP_CENTER_TABLE_NAME] = {
      seeded: false, activeRevisionId: null, revisionsById: {}, revisionIds: [], auditById: {}, auditIds: []
    };
    fallback[USER_RATES_OUTBOX_TABLE_NAME].ids = ['lost'];
    const state = base['restoreStoredState']({}, fallback);
    expect(state[HELP_CENTER_TABLE_NAME]).toMatchObject({ seededKinds: {}, guideFieldIds: [], privacyConsentIds: [] });
    expect(state[USER_RATES_OUTBOX_TABLE_NAME].ids).toEqual([]);
    const current = base['restoreStoredState']({
      [HELP_CENTER_TABLE_NAME]: { privacyConsentIds: [1, '2'] },
      [ASSETS_TABLE_NAME]: { ids: ['lost'], idsByOwnerUserId: { ' ': ['lost'] } }
    });
    expect(current[HELP_CENTER_TABLE_NAME].privacyConsentIds).toEqual(['1', '2']);
    expect(current[ASSETS_TABLE_NAME].idsByOwnerUserId).toEqual({});
  });

  it('repairs persisted member indices and retains live buckets across a status change', () => {
    const restored = db['restoreStoredState']({
      [ACTIVITY_MEMBERS_TABLE_NAME]: {
        byId: { first: { id: 'first', ownerKey: 'event:cup', ownerId: 'cup', ownerType: 'event', userId: 'guest' } },
        ids: ['first'], idsByOwnerKey: { 'event:cup': ['stale'] }
      }
    });
    const table = restored[ACTIVITY_MEMBERS_TABLE_NAME];
    expect(table.idsByOwnerKey).toEqual({ 'event:cup': ['first'] });
    const hydrated = db['hydrateState']({
      ...restored, [ACTIVITY_MEMBERS_TABLE_NAME]: { ...table, idsByOwnerKey: {} }
    });
    expect(hydrated[ACTIVITY_MEMBERS_TABLE_NAME].idsByOwnerKey).toEqual(table.idsByOwnerKey);
    const changed = { ...table, byId: { first: { ...table.byId['first'], status: 'accepted' as const } } };
    const next = db['prepareWrite']({ ...restored, [ACTIVITY_MEMBERS_TABLE_NAME]: changed }, restored);
    expect(next[ACTIVITY_MEMBERS_TABLE_NAME].byId['first'].status).toBe('accepted');
    expect(next[ACTIVITY_MEMBERS_TABLE_NAME].idsByOwnerKey).toBe(table.idsByOwnerKey);
  });

  it('preserves the rating subject and reuses the index until its source data changes', () => {
    const record = { id: 'a', fromUserId: 'alex', toUserId: 'ben', ratingDomain: 'service',
      campaignId: ' ', updatedAtIso: '2030-01-10T10:00:00Z' };
    const state = db['restoreStoredState']({
      [USER_RATES_TABLE_NAME]: { ids: ['b', 'a', 'c'], byId: {
        a: record, b: { ...record, id: 'b', updatedAtIso: 'invalid' },
        c: { ...record, id: 'c', happenedAtIso: '2030-01-11T10:00:00Z' }
      } }
    });
    const rates = state[USER_RATES_TABLE_NAME];
    expect(rates.idsByRelevantUserId['alex']).toEqual(['c', 'a', 'b']);
    expect(rates.byId['a']).toMatchObject({ ratingDomain: 'service', campaignId: null });
    const next = db['prepareWrite']({ ...state, [EVENTS_TABLE_NAME]: { ids: [], byId: {} } }, state);
    expect(next[USER_RATES_TABLE_NAME]).toBe(rates);
    expect(next.users).toBe(state.users);
    expect(next.mingleSessions).toBe(state.mingleSessions);
    const changed = db['prepareWrite']({ ...next, users: { ...next.users }, mingleSessions: { ...next.mingleSessions } }, next);
    expect(changed.users).not.toBe(next.users);
    expect(changed.mingleSessions).not.toBe(next.mingleSessions);
    const revised = { ...rates, byId: { ...rates.byId, b: { ...rates.byId['b'], updatedAtIso: '2031-02-01' } } };
    const updated = db['prepareWrite']({ ...next, [USER_RATES_TABLE_NAME]: revised }, next);
    expect(updated[USER_RATES_TABLE_NAME].idsByRelevantUserId['ben']).toEqual(['b', 'c', 'a']);
    expect(updated[USER_RATES_TABLE_NAME].idsByRelevantUserId['alex']).toEqual(['b', 'c', 'a']);
    expect(rates.idsByRelevantUserId['alex']).toEqual(['c', 'a', 'b']);
  });
  it('restores persisted IDs as strings and discards malformed chat and asset owner keys', () => {
    const restored = db['restoreStoredState']({
      [USERS_TABLE_NAME]: { ids: [4] }, [NOTIFICATIONS_TABLE_NAME]: { ids: [5] }, [EVENTS_TABLE_NAME]: { ids: [6] },
      chatMessages: { ids: [7], idsByChatKey: { group: [7], invalid: 7 } }, chats: { ids: [8] },
      userFilterPreferences: { ids: [9] }, feedbackStates: { ids: [10] }, eventTickets: { ids: [11] },
      [HELP_CENTER_TABLE_NAME]: { activeRevisionId: 'live', revisionIds: [1], auditIds: [2], guideFieldIds: [3] },
      ideaPosts: { ids: [12] }, shareTokens: { tokens: [13] },
      assets: { idsByOwnerUserId: { ' a ': ['valid', 'gone'], ' ': ['orphan'] }, ids: ['orphan', 'valid'], byId: { orphan: {}, valid: { ownerUserId: ' a ' } } }
    });
    expect(restored[USERS_TABLE_NAME].ids).toEqual(['4']);
    expect(restored[NOTIFICATIONS_TABLE_NAME].ids).toEqual(['5']);
    expect(restored[EVENTS_TABLE_NAME].ids).toEqual(['6']);
    expect(restored.chatMessages).toMatchObject({ ids: ['7'], idsByChatKey: { group: ['7'] } });
    expect(restored.chatMessages.idsByChatKey['invalid']).toBeUndefined();
    expect(restored.chats.ids).toEqual(['8']);
    expect(restored.userFilterPreferences.ids).toEqual(['9']);
    expect(restored.feedbackStates.ids).toEqual(['10']);
    expect(restored.eventTickets.ids).toEqual(['11']);
    expect(restored[HELP_CENTER_TABLE_NAME]).toMatchObject({
      activeRevisionId: 'live', revisionIds: ['1'], auditIds: ['2'], guideFieldIds: ['3']
    });
    expect(restored.ideaPosts.ids).toEqual(['12']);
    expect(restored.shareTokens.tokens).toEqual(['13']);
    expect(restored.assets.idsByOwnerUserId).toEqual({ a: ['valid'] });
  });

  it('rebuilds a pair average from votes instead of retaining a stale summary after hydration', () => {
    const vote = { mode: 'pair', id: 'vote', fromUserId: 'a', toUserId: 'b', ownerUserId: 'voter',
      rate: 8, updatedAtIso: '2026-01-01', ratingSnapshot: { version: 1 }, ratingSnapshots: {} };
    const restored = db['restoreStoredState']({
      userRates: { ids: ['vote', 'old', 'single'], byId: {
        vote, old: { ...vote, id: 'old', aggregated: true, rate: 2, voteCount: 9, ratedUserIds: ['b'] },
        single: { ...vote, mode: 'single', id: 'single', ownerUserId: 'a', scoreGiven: 8 }
      } }
    }).userRates;
    expect(restored.byId['old']).toBeUndefined();
    expect(restored.byId['pair-average:a:b']).toMatchObject({ rate: 8, voteCount: 1, ratedUserIds: ['a'] });
    expect(restored.idsByRelevantUserId['a']).not.toContain('pair-average:a:b');
    expect(restored.idsByRelevantUserId['b']).toContain('pair-average:a:b');
    expect(restored.byId['vote'].ratingSnapshot).toEqual(vote.ratingSnapshot);
  });
});
