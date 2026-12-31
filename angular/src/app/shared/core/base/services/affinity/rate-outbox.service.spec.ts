import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { WorkspaceHttpMemoryDb, WorkspaceLocalMemoryDb } from '../../../common/workspace.db';
import type { ActivityRateDTO } from '../../../contracts/common/activity.interface';
import { HttpRatesService } from '../../../http/services/affinity/rates.service';
import { LocalRatesRepository } from '../../../local/source/repositories/affinity/rates.repository';
import { RateOutboxRepository } from '../../repositories/affinity/rate-outbox.repository';
import { BaseUserRatesMapper } from '../../mappers/affinity/rate.mapper';
import { GameService } from '../accounts/game.service';
import { RateOutboxService } from './rate-outbox.service';
import { RatesService } from './rates.service';

const card = { kind: 'game-card' as const, raterUserId: 'owner', ratedUserId: 'a', rating: 7 };
const pair = { kind: 'game-card-pair' as const, raterUserId: 'owner', firstRatedUserId: 'c', secondRatedUserId: 'b', rating: 6 };
const received: ActivityRateDTO = { id: 'met', userId: 'peer', mode: 'individual', direction: 'received',
  eventName: 'Meeting', happenedAt: '2026-01-02', scoreReceived: 7, scoreGiven: 0 };

describe('Pending ratings', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  async function setup() {
    const game = { resetUserGameCardsStack: vi.fn(), kickUserRatesOutboxSync: vi.fn() };
    const local = { flushPendingUserRatesOutboxBatch: vi.fn() };
    const http = { flushPendingUserRatesOutboxBatch: vi.fn() };
    TestBed.configureTestingModule({ providers: [
      { provide: SessionService, useValue: {} },
      { provide: GameService, useValue: game },
      { provide: LocalRatesRepository, useValue: local },
      { provide: HttpRatesService, useValue: http },
      { provide: WorkspaceHttpMemoryDb, useExisting: WorkspaceLocalMemoryDb }
    ] });
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    const repository = TestBed.inject(RateOutboxRepository);
    const service = TestBed.inject(RateOutboxService);
    return { repository, service, local, http, game };
  }

  it('coalesces edits and keeps the first queue position and retry history', async () => {
    const { service, repository } = await setup();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-02T00:00:00Z'));
    service.enqueueGameCardRatingOutbox(card);
    const [original] = service.queryPendingUserRatesOutbox();
    repository.markUserRatesOutboxFailed([' ' + original.id + ' '], ' offline ');
    expect(service.queryPendingUserRatesOutbox()[0]).toMatchObject({ retryCount: 1, lastError: 'offline' });
    vi.setSystemTime(new Date('2026-01-03T00:00:00Z'));
    service.enqueueGameCardPairRatingOutbox(pair);
    service.enqueueGameCardRatingOutbox({ ...card, rating: 9 });
    const batch = service.queryPendingUserRatesOutbox(1);
    expect(batch).toMatchObject([{ id: original.id, queuedAtIso: original.queuedAtIso, retryCount: 1,
      lastTriedAtIso: original.queuedAtIso, lastError: null, payload: { scoreGiven: 9 } }]);
    batch[0].payload.scoreGiven = 1;
    expect(repository.queryPendingUserRateRecords()[0].scoreGiven).toBe(9);
    expect(service.queryPendingUserRatesOutbox(0)).toHaveLength(2);
  });

  it('keeps the newest edit when an old request succeeds or fails with the same timestamp', async () => {
    const { service, repository } = await setup();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-01T10:00:00Z'));
    service.enqueueActivityRateOutbox('owner', received, 3, 'mutual');
    const sent = service.queryPendingUserRatesOutbox();
    service.enqueueActivityRateOutbox('owner', received, 8, 'mutual');
    const [current] = service.queryPendingUserRatesOutbox();
    expect(current.updatedAtIso).toBe(sent[0].updatedAtIso);
    expect(current.editId).not.toBe(sent[0].editId);
    const ok = { syncedRateIds: [current.rateId], failedRateIds: [], error: null };
    service.applyUserRatesSyncResult(sent, ok);
    service.applyUserRatesSyncResult(sent, { syncedRateIds: [], failedRateIds: [current.rateId], error: 'offline' });
    expect(service.queryPendingUserRatesOutbox()).toMatchObject([{
      payload: { scoreGiven: 8 }, retryCount: 0, lastError: null
    }]);
    service.applyUserRatesSyncResult([current], ok);
    service.applyUserRatesSyncResult([current], ok);
    repository.markUserRatesOutboxFailed([current.id]);
    expect(service.queryPendingUserRatesOutbox()).toEqual([]);
  });

  it('keeps pending local votes separate from the HTTP queue', async () => {
    TestBed.configureTestingModule({ providers: [{ provide: SessionService, useValue: {} }] });
    const repository = TestBed.inject(RateOutboxRepository);
    await TestBed.inject(WorkspaceLocalMemoryDb).resetStorage();
    await TestBed.inject(WorkspaceHttpMemoryDb).resetStorage();
    repository['resolveRouteMode'] = () => 'local';
    const record = BaseUserRatesMapper.toRecord(card)!;
    repository.enqueueUserRateOutbox(record);
    repository['resolveRouteMode'] = () => 'http';
    expect(repository.queryPendingUserRateRecords()).toEqual([]);
    repository['resolveRouteMode'] = () => 'local';
    expect(repository.queryPendingUserRateRecords()).toMatchObject([{ id: record.id }]);
  });

  it('leaves invalid pending rows out of the visible list', async () => {
    const { service, repository } = await setup();
    service.enqueueGameCardRatingOutbox(card);
    const [row] = service.queryPendingUserRatesOutbox();
    vi.spyOn(repository, 'queryPendingUserRateRecords').mockReturnValue([{ ...row.payload, displayDirection: undefined }]);
    expect(service.mergePendingOutboxRateItems('owner', [received])).toEqual([received]);
  });

  it('removes acknowledgements and retries both rejected and unreported votes', async () => {
    const { service, repository } = await setup();
    for (const ratedUserId of ['a', 'b', 'c']) service.enqueueGameCardRatingOutbox({ ...card, ratedUserId });
    const batch = service.queryPendingUserRatesOutbox();
    const [a, b, c] = batch;
    service.applyUserRatesSyncResult(batch, { syncedRateIds: [b.rateId, 'unknown'],
      failedRateIds: [c.rateId, 'missing'], error: null });
    expect(service.queryPendingUserRatesOutbox()).toMatchObject([a, c].map(({ id }) =>
      ({ id, retryCount: 1, lastError: 'Sync failed', status: 'pending' })));
    repository.requeueFailedUserRatesOutbox([a.id]);
    repository.markUserRatesOutboxSynced(['   ']);
    repository.markUserRatesOutboxFailed([]);
    expect(service.queryPendingUserRatesOutbox().map(row => row.lastError)).toEqual([null, 'Sync failed']);
    service.applyUserRatesSyncResult([a, c], { syncedRateIds: [a.rateId, c.rateId], failedRateIds: [], error: null });
    expect(service.queryPendingUserRatesOutbox()).toEqual([]);
  });

  it('excludes only the current voter’s pending cards and canonical pairs from discovery', async () => {
    const { service } = await setup();
    service.enqueueGameCardPairRatingOutbox({ ...pair, firstRatedUserId: 'owner' });
    service.enqueueGameCardRatingOutbox({ ...card, ratedUserId: 'owner' });
    service.enqueueActivityRateOutbox('', received, 5);
    expect(service.queryPendingUserRatesOutbox()).toEqual([]);
    service.enqueueGameCardRatingOutbox(card);
    service.enqueueGameCardPairRatingOutbox(pair);
    service.enqueueGameCardPairRatingOutbox({ ...pair, raterUserId: 'another', firstRatedUserId: 'd' });
    expect(service.queryPendingRatedGameCardPairKeys(' ')).toEqual([]);
    expect(service.queryPendingRatedGameCardPairKeys(' owner ')).toEqual(['b:c']);
    expect(service.queryPendingRatedGameCardUserIds('owner')).toEqual(['a']);
    expect(service.queryPendingRatedGameCardUserIds('owner', 'outside-network')).toEqual(['b', 'c']);
  });

  it('does not queue a fabricated vote or refresh the stack for invalid input', async () => {
    const { game, service } = await setup();
    expect(service.enqueueGameCardRatingOutbox({ ...card, rating: NaN })).toBe(false);
    expect(service.enqueueGameCardPairRatingOutbox({ ...pair, rating: Infinity })).toBe(false);
    TestBed.inject(RatesService).recordActivityRate('owner', received, NaN, 'mutual');
    expect(service.queryPendingUserRatesOutbox()).toEqual([]);
    expect(game.resetUserGameCardsStack).not.toHaveBeenCalled();
    expect(game.kickUserRatesOutboxSync).not.toHaveBeenCalled();
  });

  it('merges a reply over its server row, invalidates the game stack and starts delivery', async () => {
    const { game, service } = await setup();
    TestBed.inject(RatesService).recordActivityRate('owner', received, 9, 'mutual');
    expect(game.resetUserGameCardsStack).toHaveBeenCalledWith('owner');
    expect(game.kickUserRatesOutboxSync).toHaveBeenCalledOnce();
    const rows = [received, { ...received, id: ' ' }, { ...received, id: 'a' }, { ...received, id: 'old', happenedAt: '2026-01-01' }];
    expect(service.mergePendingOutboxRateItems(' ', rows)).toEqual([]);
    expect(service.mergePendingOutboxRateItems('other', [received])).toEqual([received]);
    const merged = service.mergePendingOutboxRateItems('owner', rows);
    expect(merged.map(item => item.id)).toEqual(['a', 'met', 'old']);
    expect(merged[1]).toMatchObject({ scoreGiven: 9, scoreReceived: 7, direction: 'mutual' });
    expect(received.scoreGiven).toBe(0);
  });

  it('flushes only through the selected adapter with the requested batch size', async () => {
    const { local, http, service } = await setup();
    service['isLocalRouteEnabled'] = () => true;
    await service.flushPendingUserRatesOutboxBatch();
    service['isLocalRouteEnabled'] = () => false;
    await service.flushPendingUserRatesOutboxBatch(3);
    expect(local.flushPendingUserRatesOutboxBatch).toHaveBeenCalledExactlyOnceWith(50);
    expect(http.flushPendingUserRatesOutboxBatch).toHaveBeenCalledExactlyOnceWith(3);
  });
});
