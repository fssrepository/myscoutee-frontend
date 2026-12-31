import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { OperatorRegistryService } from '../../../../core/base/services/operator/operator-registry.service';
import {
  SessionService,
  type AppSession
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { OperatorLeaderboardStore } from './operator-leaderboard.store';

describe('OperatorLeaderboardStore deployment drilldown', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('shows read failures, clears them after recovery and ignores obsolete failures', async () => {
    const session = signal<AppSession | null>({ kind: 'demo', userId: 'operator-demo-dev' });
    const leaderboardPage = vi.fn().mockRejectedValue(new Error('operator.leaderboard.error.registration.required'));
    TestBed.configureTestingModule({ providers: [
      OperatorLeaderboardStore,
      { provide: OperatorRegistryService, useValue: { leaderboardPage } },
      { provide: SessionService, useValue: { identity: session } }
    ] });
    const store = TestBed.inject(OperatorLeaderboardStore);
    const query = { page: 0, pageSize: 8, filters: { revision: 0 } };
    await expect(store.queryPage(query)).rejects.toThrow('operator.leaderboard.error.registration.required');
    expect(store.error()).toBe('operator.leaderboard.error.registration.required');
    leaderboardPage.mockResolvedValue({ items: [], total: 0 });
    expect((await store.queryPage(query)).items).toEqual([]);
    expect(store.error()).toBeNull();

    let fail!: (reason: Error) => void;
    leaderboardPage.mockImplementation(() => new Promise((_resolve, reject) => { fail = reject; }));
    const pending = store.queryPage(query);
    const rejection = expect(pending).rejects.toThrow('Obsolete');
    store.invalidate();
    fail(new Error('Obsolete'));
    await rejection;
    expect(store.error()).toBeNull();
  });

  it('loads the selected group page without querying or invalidating the leaderboard', async () => {
    const session = signal<AppSession | null>({
      kind: 'demo',
      userId: 'operator-demo-dev'
    });
    const deploymentPage = {
      items: [{
        deploymentId: 'dep_owner',
        groupId: 'opg_test',
        claimState: 'approved' as const,
        eligibilityStatus: 'ACTIVE' as const,
        membershipState: 'owner' as const,
        verifiedWeight: 42,
        sharePercent: 4.2
      }],
      total: 1,
      nextCursor: null
    };
    const leaderboardPage = vi.fn();
    const leaderboardDeploymentPage = vi.fn()
      .mockResolvedValue(deploymentPage);
    TestBed.configureTestingModule({
      providers: [
        OperatorLeaderboardStore,
        {
          provide: OperatorRegistryService,
          useValue: {
            leaderboardPage,
            leaderboardDeploymentPage
          }
        },
        {
          provide: SessionService,
          useValue: {
            identity: session
          }
        }
      ]
    });
    const store = TestBed.inject(OperatorLeaderboardStore);
    const abortController = new AbortController();
    const query = {
      page: 1,
      pageSize: 8,
      cursor: 'registry-cursor',
      filters: { groupId: ' opg_test ' }
    };

    const result = await store.queryDeploymentPage(
      query,
      abortController.signal
    );

    expect(result).toBe(deploymentPage);
    expect(leaderboardDeploymentPage).toHaveBeenCalledWith(
      'opg_test',
      query,
      abortController.signal
    );
    expect(leaderboardPage).not.toHaveBeenCalled();
    expect(store.revision()).toBe(0);
  });

  const query = { page: 0, pageSize: 8, filters: { revision: 0 } };
  const entry = (id: string, label = id) => ({
    id,
    label,
    nodeId: null,
    group: 'CLAIMED' as const,
    verifiedWeight: 1,
    sharePercent: 1,
    claimed: true,
    eligibilityStatus: 'ACTIVE' as const
  });
  const update = {
    leaderboardEntry: null,
    leaderboardUpserts: [entry(' group ', 'New'), entry('group', 'Latest'), entry('added'), entry(' ')],
    removedLeaderboardEntryIds: ['old', ' old ', '', 'group'],
    leaderboardTotalDelta: 1.5
  };
  function setup() {
    const session = signal<AppSession | null>(null);
    const page = {
      items: [entry('old'), entry('keep'), entry('keep'), entry(''), entry('group')],
      total: 5
    };
    const service = {
      leaderboardPage: vi.fn().mockResolvedValue(page),
      leaderboardDeploymentPage: vi.fn().mockResolvedValue(page)
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: OperatorRegistryService, useValue: service },
        { provide: SessionService, useValue: { identity: session } }
      ]
    });
    const store = TestBed.inject(OperatorLeaderboardStore);
    TestBed.tick();
    return { store, service, session };
  }
  it('applies each changed ID once, preserves deletions across paging and consumes only the current sequence', async () => {
    const { store } = setup();
    expect(
      store.applyMutation({
        ...update,
        leaderboardUpserts: [],
        removedLeaderboardEntryIds: [],
        leaderboardTotalDelta: NaN
      })
    ).toBeNull();
    const mutation = store.applyMutation(update)!;
    expect(mutation.leaderboardUpserts).toEqual([entry('group', 'Latest'), entry('added')]);
    expect(mutation.leaderboardTotalDelta).toBe(1);
    store.consumeCacheMutation(mutation.sequence - 1);
    expect(store.latestCacheMutation()).toBe(mutation);
    const first = await store.queryPage(query);
    expect(first.items).toEqual([entry('keep'), entry('group', 'Latest'), entry('added')]);
    store.consumeCacheMutation(mutation.sequence);
    expect(store.latestCacheMutation()).toBeNull();
    const next = await store.queryPage({ ...query, cursor: 'page2' });
    expect(next.items).toEqual([entry('keep')]);
    store.invalidate();
    expect((await store.queryPage(query)).items).toEqual([entry('old'), entry('keep'), entry('group')]);
  });
  it('discards late list and deployment responses before the session effect runs', async () => {
    const { store, session } = setup();
    const first = store.queryPage(query);
    const second = store.queryDeploymentPage({ page: 0, pageSize: 8, filters: { groupId: 'g' } });
    session.set({ kind: 'authenticated', profile: { id: 'another' } } as AppSession);
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    expect(store.error()).toBeNull();
  });
  it('discards a cancelled or invalidated response without combining it with newer entries', async () => {
    const { store } = setup();
    const controller = new AbortController();
    const cancelled = store.queryPage(query, controller.signal);
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
    const pending = store.queryPage(query);
    store.invalidate();
    store.applyMutation(update);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('starts fresh after an operator switch and does not send an empty group ID', async () => {
    const { store, service, session } = setup();
    store.applyMutation(update);
    session.set({ kind: 'demo', userId: 'another' });
    TestBed.tick();
    expect(store.latestCacheMutation()).toBeNull();
    expect(store.revision()).toBe(1);
    const request = { page: 0, pageSize: 8 };
    await expect(store.queryDeploymentPage(request)).rejects.toThrow(
      'operator.leaderboard.deployments.error.group.invalid'
    );
    expect(service.leaderboardDeploymentPage).not.toHaveBeenCalled();
  });
  it('preserves timeout messages, masks unknown failures and ignores cancellation', async () => {
    const { store, service } = setup();
    for (const [failure, key] of [
      [new Error('operator.request.timeout'), 'operator.request.timeout'],
      ['raw', 'operator.request.failed'],
      [new DOMException('', 'AbortError'), null]
    ] as const) {
      service.leaderboardPage.mockRejectedValueOnce(failure);
      await expect(store.queryPage(query)).rejects.toBe(failure);
      expect(store.error()).toBe(key);
    }
  });
});
