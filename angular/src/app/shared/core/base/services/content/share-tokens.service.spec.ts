import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { WorkspaceLocalMemoryDb } from '../../../common/workspace.db';
import { HttpShareTokensService } from '../../../http/services/content/share-tokens.service';
import { SeedShareTokensRepository } from '../../../local/seed/repositories/content/share-tokens-seed.repository';
import { SHARE_TOKENS_TABLE_NAME, type ShareTokensMemorySchema } from '../../../local/source/entity/content/sharing.entity';
import { LocalAssetsRepository } from '../../../local/source/repositories/assets/assets.repository';
import { LocalEventsRepository } from '../../../local/source/repositories/events/events.repository';
import { LocalShareTokensService } from '../../../local/source/services/content/share-tokens.service';
import { LOCAL_ADAPTER, TRANSPORT_ADAPTERS } from '../../product-adapters';
import { ShareTokensService } from './share-tokens.service';

describe('Share tokens', () => {
  const event = { kind: 'event', entityId: ' e ' } as const;
  const help = { adminId: ' agent@1 ', userId: ' u ', targetKey: 'current', targetUrl: ' /home ' };

  function setup(mode: 'local' | 'http' = 'local') {
    let state: ShareTokensMemorySchema = { [SHARE_TOKENS_TABLE_NAME]: { byToken: {}, tokens: [] } };
    const db = {
      read: () => state,
      write: (update: (value: ShareTokensMemorySchema) => ShareTokensMemorySchema) => { state = update(state); },
      flushToIndexedDb: vi.fn().mockResolvedValue(undefined)
    };
    const peekKnownItemById = vi.fn(), peekVisibleAssetById = vi.fn();
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: SessionService, useValue: {} },
      { provide: WorkspaceLocalMemoryDb, useValue: db },
      { provide: LocalEventsRepository, useValue: { peekKnownItemById } },
      { provide: LocalAssetsRepository, useValue: { peekVisibleAssetById } },
      { provide: TRANSPORT_ADAPTERS, useValue: {
        reference: (id: unknown) => id === LOCAL_ADAPTER.SHARE_TOKENS
          ? TestBed.inject(LocalShareTokensService) : TestBed.inject(HttpShareTokensService)
      } }
    ] });
    const service = TestBed.inject(ShareTokensService);
    Object.assign(service, { resolveRouteMode: () => mode });
    return { service, db, peekKnownItemById, peekVisibleAssetById, table: () => state[SHARE_TOKENS_TABLE_NAME],
      seed: TestBed.inject(SeedShareTokensRepository), http: TestBed.inject(HttpTestingController) };
  }

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('only persists valid local links and looks up the event as the reader', async () => {
    const { service, db, peekKnownItemById } = setup();
    expect(await service.createToken({ ...event, entityId: null! })).toBe('');
    expect(await service.createToken({ ...event, kind: 'unknown' as never })).toBe('');
    expect(db.flushToIndexedDb).not.toHaveBeenCalled();
    const token = await service.createToken(event);
    expect(db.flushToIndexedDb).toHaveBeenCalledOnce();
    for (const key of [null!, ' ', 'unknown', token]) {
      expect(await service.resolveToken(key, 'reader')).toBeNull();
    }
    expect(peekKnownItemById).toHaveBeenCalledExactlyOnceWith('reader', 'e');
    peekKnownItemById.mockReturnValue({ title: 'Run', timeframe: 'Today', subtitle: 'Park', sourceLink: '/run' });
    expect(await service.resolveToken(' ' + token, 'reader')).toMatchObject({
      kind: 'event', entityId: 'e', title: 'Run', subtitle: 'Today', description: 'Park', url: '/run'
    });
  });

  it('requires a visible asset and prefers the current owner and description', async () => {
    const { service, peekVisibleAssetById } = setup();
    const request = { kind: 'asset', entityId: 'a' } as const;
    expect(await service.resolveToken(await service.createToken(request), 'u')).toBeNull();
    expect(peekVisibleAssetById).not.toHaveBeenCalled();
    const asset = { ...request, assetType: 'Transport' } as const;
    const token = await service.createToken(asset);
    expect(await service.resolveToken(token, 'u')).toBeNull();
    expect(peekVisibleAssetById).toHaveBeenCalledExactlyOnceWith('u', 'Transport', 'a');
    peekVisibleAssetById.mockReturnValue({ type: 'Car', subtitle: 'Van' });
    expect(await service.resolveToken(token, 'u')).toMatchObject({ ownerUserId: null, subtitle: 'Car', description: 'Van' });
    const owned = await service.createToken({ ...asset, ownerUserId: 'old' });
    expect(await service.resolveToken(owned, 'u')).toMatchObject({ ownerUserId: 'old' });
    peekVisibleAssetById.mockReturnValue({ type: 'Car', city: 'Leeds', ownerUserId: 'new', description: 'Red' });
    expect(await service.resolveToken(owned, 'u')).toMatchObject({
      ownerUserId: 'new', description: 'Red', subtitle: 'Car - Leeds'
    });
  });

  it('keeps current and named demo help targets distinct and renews stale entries once', async () => {
    const { seed, service, table, db } = setup();
    for (const field of Object.keys(help)) {
      expect(seed.ensureAdminHelpToken({ ...help, [field]: null })).toBe('');
    }
    expect(table().tokens).toEqual([]);
    const current = seed.ensureAdminHelpToken(help);
    expect(current).toBe('myscoutee:token:admin-help-agent-1-u');
    const before = db.read();
    expect(seed.ensureAdminHelpToken(help)).toBe(current);
    expect(db.read()).toBe(before);
    const named = seed.ensureAdminHelpToken({ ...help, targetKey: 'source' });
    expect(named).toBe(current + '-source');
    seed.ensureAdminHelpToken({ ...help, targetUrl: '/next' });
    expect(await service.resolveToken(current, 'u')).toMatchObject({ url: '/next', ownerUserId: 'u' });
    table().byToken[named].expiresAtIso = new Date().toISOString();
    expect(await service.resolveToken(named, 'u')).toBeNull();
    seed.ensureAdminHelpToken({ ...help, targetKey: 'source' });
    expect(await service.resolveToken(named, 'u')).toMatchObject({ url: '/home' });
    expect(table().tokens).toEqual([current, named]);
  });

  it('prunes missing and invalid entries without mutating earlier snapshots', async () => {
    const { service, table } = setup();
    const [main, source] = await service.createAdminHelpTokens('owner', '/main', '/source');
    const previous = table();
    previous.tokens.push('orphan');
    previous.byToken[source].expiresAtIso = 'invalid';
    const extra = await service.createToken({ kind: 'adminHelp', entityId: '/extra' });
    expect(previous.tokens).toEqual([main, source, 'orphan']);
    expect(table().tokens).toEqual([main, extra]);
    expect(Object.keys(table().byToken)).toEqual([main, extra]);
    expect(await service.resolveToken(main, 'u')).toMatchObject({ kind: 'adminHelp', ownerUserId: 'owner' });
    expect(await service.resolveToken(extra, 'u')).toMatchObject({ ownerUserId: null });
  });

  it('keeps the result positions stable when local persistence fails', async () => {
    const { service, db } = setup();
    db.flushToIndexedDb.mockRejectedValue(new Error('quota'));
    expect(await service.createAdminHelpTokens('u', '/a', '/b')).toEqual(['', '']);
    expect(await service.createAdminHelpTokens('u', '/a', '')).toEqual(['', '']);
  });

  it('requests both report links in a single POST and tolerates missing tokens', async () => {
    const { service, http } = setup('http');
    const pending = service.createAdminHelpTokens('u', '/m', '/s');
    const req = http.expectOne({ method: 'POST', url: '/api/share-tokens' });
    expect(req.request.body).toEqual({ kind: 'adminHelp', ownerUserId: 'u', entityId: '/m', sourceEntityId: '/s' });
    req.flush({ token: ' m ', sourceToken: ' s ' });
    expect(await pending).toEqual(['m', 's']);
    const empty = service.createAdminHelpTokens('u', '/m', '/s');
    http.expectOne('/api/share-tokens').flush(null);
    expect(await empty).toEqual(['', '']);
    const single = service.createAdminHelpTokens('u', '/m', '');
    http.expectOne('/api/share-tokens').flush({ token: ' x ' });
    expect(await single).toEqual(['x', '']);
    const missing = service.createToken(event);
    http.expectOne('/api/share-tokens').flush(null);
    expect(await missing).toBe('');
  });

  it('skips blank remote links and resolves trimmed parameters once', async () => {
    const { service, http } = setup('http');
    expect(await service.resolveToken(null!, 'u')).toBeNull();
    const pending = service.resolveToken(' t ', ' u ');
    const result = { kind: 'event', entityId: 'e', title: 'Run' };
    http.expectOne({ method: 'GET', url: '/api/share-tokens/resolve?token=t&userId=u' }).flush(result);
    expect(await pending).toEqual(result);
    const missing = service.resolveToken('none', null!);
    http.expectOne('/api/share-tokens/resolve?token=none&userId=').flush(null);
    expect(await missing).toBeNull();
  });
});
