import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { APP_STORAGE_KEYS } from '../../../../core/common/product-storage';
import {
  AssetBorrowDraftStore,
  assetBorrowSelectionSignature,
  type AssetBorrowDraft
} from './asset-borrow-draft.store';

describe('AssetBorrowDraftStore', () => {
  const draft = (overrides: Partial<AssetBorrowDraft> = {}): AssetBorrowDraft => ({
    userId: ' nova ',
    subEventId: ' stage-1 ',
    cardId: ' asset-1 ',
    ownerUserId: ' casey ',
    title: ' Paid Transport ',
    quantity: 1,
    startAtIso: '2026-09-08T09:00:00.000Z',
    endAtIso: '2026-09-08T11:00:00.000Z',
    acceptedPolicyIds: [' policy-1 ', 'policy-1'],
    checkoutSessionId: null,
    paymentMethod: null,
    paymentStep: true,
    confirmedSelectionSignature: null,
    expiresAtIso: '2026-09-08T11:20:00.000Z',
    updatedAtMs: 10,
    ...overrides
  });

  beforeEach(() => {
    window.localStorage.removeItem(APP_STORAGE_KEYS.assetBorrowDrafts);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.localStorage.removeItem(APP_STORAGE_KEYS.assetBorrowDrafts);
  });

  it('checks just the returned page and writes a single replacement for completed drafts', () => {
    const rows = Array.from({ length: 300 }, (_, id) => draft({ cardId: String(id) }));
    window.localStorage.setItem(APP_STORAGE_KEYS.assetBorrowDrafts, JSON.stringify(rows));
    const store = TestBed.inject(AssetBorrowDraftStore);
    const list = vi.spyOn(store, 'list');
    const write = vi.spyOn(Storage.prototype, 'setItem');
    const previous = store.drafts();
    const retained = store.read('nova', 'stage-1', '22');
    const ids = rows.slice(0, 20).map(row => row.cardId);
    store.reconcileServerCheckoutStates(' nova ', 'stage-1', [...ids, ' 0 ', 'missing'], { '1': 'succeeded', '2': 'failed' });
    expect(list).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledOnce();
    expect(Object.keys(previous)).toHaveLength(300);
    expect(Object.keys(store.drafts())).toHaveLength(281);
    expect(store.read('nova', 'stage-1', '22')).toBe(retained);
    expect(new AssetBorrowDraftStore().read('nova', 'stage-1', '2')).not.toBeNull();
    const next = store.drafts();
    store.reconcileServerCheckoutStates('nova', 'stage-1', ids, { '2': 'pending' });
    expect(store.drafts()).toBe(next);
    expect(write).toHaveBeenCalledOnce();
  });

  it('separates overlapping composite keys when reading and clearing earlier storage entries', () => {
    window.localStorage.setItem(APP_STORAGE_KEYS.assetBorrowDrafts, JSON.stringify({
      'nova::main::a::tea': draft({ subEventId: 'main::a', cardId: 'tea' })
    }));
    const store = new AssetBorrowDraftStore();
    store.save(draft({ subEventId: 'main', cardId: 'a::tea' }));
    store.reconcileServerCheckoutStates('nova', 'main', ['a::tea'], {});
    expect(store.read('nova', 'main', 'a::tea')).toBeNull();
    expect(new AssetBorrowDraftStore().read('nova', 'main::a', 'tea')).not.toBeNull();
  });

  it('normalizes duplicate policy ids before signing and ignores blank identifiers', () => {
    const original = draft({ acceptedPolicyIds: [' b ', 'a', 'b', '', null as any] });
    const store = new AssetBorrowDraftStore();
    store.save(original);
    const saved = store.read('nova', 'stage-1', 'asset-1')!;
    expect(saved.acceptedPolicyIds).toEqual(['b', 'a']);
    expect(saved.confirmedSelectionSignature).toBe(assetBorrowSelectionSignature(draft({ acceptedPolicyIds: ['a', 'b'] })));
    expect(assetBorrowSelectionSignature({} as AssetBorrowDraft)).toBe(JSON.stringify([1, '', '', []]));
  });

  it('ignores incomplete draft identities, empty pages and repeated clears', () => {
    const store = new AssetBorrowDraftStore();
    const current = store.drafts();
    store.save({} as AssetBorrowDraft);
    store.save(draft({ subEventId: ' ' }));
    store.save(draft({ cardId: '' }));
    store.save(draft({ ownerUserId: '' }));
    store.clear('nova', 'stage-1', 'none');
    store.reconcileServerCheckoutStates(' ', 'stage-1', ['van'], {});
    store.reconcileServerCheckoutStates('nova', ' ', ['van'], {});
    store.reconcileServerCheckoutStates('nova', 'stage-1', [], {});
    expect(store.list(' ', 'stage-1')).toEqual([]);
    expect(store.list('nova', ' ')).toEqual([]);
    expect(store.drafts()).toBe(current);
  });

  it('restores a sparse checkout and keeps a deleted draft without a known expiry', () => {
    const sparse = { userId: 'nova', subEventId: 'hike', cardId: 'van', ownerUserId: 'bob',
      checkoutSessionId: ' session ', paymentMethod: { id: ' method ' } };
    window.localStorage.setItem(APP_STORAGE_KEYS.assetBorrowDrafts, JSON.stringify({ bad: null, old: sparse }));
    const store = new AssetBorrowDraftStore();
    store.reconcileServerCheckoutStates('nova', 'hike', ['van'], { van: 'deleted' });
    expect(store.read('nova', 'hike', 'van')).toMatchObject({
      title: 'Borrow draft', quantity: 1, startAtIso: '', endAtIso: '', acceptedPolicyIds: [],
      checkoutSessionId: 'session', confirmedSelectionSignature: JSON.stringify([1, '', '', []]),
      paymentMethod: { id: 'method' }, expiresAtIso: null
    });
    store.save(draft({ paymentStep: false }));
    expect(store.read('nova', 'stage-1', 'asset-1')?.confirmedSelectionSignature).toBeNull();
  });

  it.each(['null', '{'])('discards unusable storage %s', raw => {
    window.localStorage.setItem(APP_STORAGE_KEYS.assetBorrowDrafts, raw);
    expect(new AssetBorrowDraftStore().drafts()).toEqual({});
  });

  it.each(['server', 'blocked'])('retains the in-memory draft when storage is unavailable (%s)', mode => {
    if (mode === 'server') vi.stubGlobal('window', undefined);
    else vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new Error('denied'); });
    const store = new AssetBorrowDraftStore();
    store.save(draft());
    expect(store.read('nova', 'stage-1', 'asset-1')?.title).toBe('Paid Transport');
  });

  it('reconstructs a normalized payment-phase draft after store recreation', () => {
    const first = new AssetBorrowDraftStore();
    first.save(draft());

    const reconstructed = new AssetBorrowDraftStore().read('nova', 'stage-1', 'asset-1');

    expect(reconstructed).toEqual(expect.objectContaining({
      userId: 'nova',
      subEventId: 'stage-1',
      cardId: 'asset-1',
      ownerUserId: 'casey',
      title: 'Paid Transport',
      quantity: 1,
      acceptedPolicyIds: ['policy-1'],
      paymentStep: true,
      confirmedSelectionSignature: assetBorrowSelectionSignature({
        quantity: 1,
        startAtIso: '2026-09-08T09:00:00.000Z',
        endAtIso: '2026-09-08T11:00:00.000Z',
        acceptedPolicyIds: ['policy-1']
      })
    }));
  });

  it('keeps the confirmed baseline stable while current draft values change', () => {
    const store = new AssetBorrowDraftStore();
    const baseline = assetBorrowSelectionSignature(draft());
    store.save(draft({ confirmedSelectionSignature: baseline }));
    store.save(draft({ quantity: 2, confirmedSelectionSignature: baseline, updatedAtMs: 20 }));

    const reconstructed = new AssetBorrowDraftStore().read('nova', 'stage-1', 'asset-1');

    expect(reconstructed?.quantity).toBe(2);
    expect(reconstructed?.confirmedSelectionSignature).toBe(baseline);
    expect(assetBorrowSelectionSignature(reconstructed!)).not.toBe(baseline);
  });

  it('keeps drafts isolated by user, sub-event and asset and persists clear', () => {
    const first = new AssetBorrowDraftStore();
    first.save(draft());
    first.save(draft({ cardId: 'asset-2', updatedAtMs: 20 }));
    first.save(draft({ userId: 'riley', updatedAtMs: 30 }));

    expect(first.list('nova', 'stage-1').map(item => item.cardId)).toEqual(['asset-2', 'asset-1']);

    first.clear('nova', 'stage-1', 'asset-1');
    const reconstructed = new AssetBorrowDraftStore();
    expect(reconstructed.read('nova', 'stage-1', 'asset-1')).toBeNull();
    expect(reconstructed.read('nova', 'stage-1', 'asset-2')).not.toBeNull();
    expect(reconstructed.read('riley', 'stage-1', 'asset-1')).not.toBeNull();
  });

  it('reconciles missing, succeeded and expired deleted server baskets', () => {
    const store = new AssetBorrowDraftStore();
    store.save(draft({ cardId: 'missing', updatedAtMs: 10 }));
    store.save(draft({ cardId: 'succeeded', updatedAtMs: 20 }));
    store.save(draft({ cardId: 'expired', expiresAtIso: '2026-09-08T10:00:00.000Z', updatedAtMs: 30 }));
    store.save(draft({ cardId: 'recoverable', updatedAtMs: 40 }));
    store.save(draft({ cardId: 'fresh-deleted', updatedAtMs: 50 }));

    store.reconcileServerCheckoutStates(
      'nova',
      'stage-1',
      ['missing', 'succeeded', 'expired', 'recoverable', 'fresh-deleted'],
      {
        succeeded: 'succeeded',
        expired: 'deleted',
        recoverable: 'failed',
        'fresh-deleted': 'deleted'
      },
      Date.parse('2026-09-08T10:01:00.000Z')
    );

    expect(store.list('nova', 'stage-1').map(item => item.cardId)).toEqual(['fresh-deleted', 'recoverable']);
  });
});
