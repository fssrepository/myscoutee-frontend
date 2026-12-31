import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_STORAGE_KEYS } from '../../../../core/common/product-storage';
import { EventCheckoutDraftStore, type EventCheckoutDraft } from './event-checkout-draft.store';

describe('Checkout drafts', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.removeItem(APP_STORAGE_KEYS.eventCheckoutDrafts);
  });

  it('clears a server-deleted basket even when the cached local deadline is later', () => {
    const store = TestBed.inject(EventCheckoutDraftStore);
    const userId = 'qa-expiry-regression';
    store.save({ userId, sourceId: 'expired', checkoutState: 'approval-pending',
      expiresAtIso: '2099-01-01T00:00:00Z', pendingReason: 'approval',
      totalAmount: 10, currency: 'EUR' } as EventCheckoutDraft);
    store.save({ userId, sourceId: 'active', checkoutState: 'approved',
      expiresAtIso: '2099-01-01T00:00:00Z', pendingReason: null,
      totalAmount: 10, currency: 'EUR' } as EventCheckoutDraft);
    try {
      store.reconcileExpiredEventDrafts(userId, [
        { id: 'expired', checkoutResultState: 'deleted' },
        { id: 'active', checkoutResultState: 'pending' }
      ]);
      expect(store.read(userId, 'expired')).toBeNull();
      expect(store.read(userId, 'active')?.checkoutState).toBe('approved');
    } finally {
      store.clear(userId, 'expired');
      store.clear(userId, 'active');
    }
  });

  function draft(sourceId: string, extra: Partial<EventCheckoutDraft> = {}) {
    return { userId: 'owner', sourceId, checkoutState: 'confirmed', currency: 'EUR', ...extra } as EventCheckoutDraft;
  }

  it('updates just the current page and persists all expired bookings in one write', () => {
    const store = new EventCheckoutDraftStore();
    ['a', 'b', 'c', 'd', 'e'].forEach((id, i) => store.save(draft(id, { updatedAtMs: i + 1 })));
    store.save(draft('a', { userId: 'someone' }));
    expect(store.listByUser(' owner ').map(d => d.sourceId)).toEqual(['e', 'd', 'c', 'b', 'a']);
    const save = vi.spyOn(Storage.prototype, 'setItem');
    const before = store.drafts();
    store.reconcileExpiredEventDrafts(' ', [{ id: 'a', checkoutResultState: 'deleted' }]);
    store.reconcileExpiredEventDrafts('owner', []);
    store.reconcileExpiredEventDrafts('owner', [{ id: 'missing', checkoutResultState: 'succeeded' }, { id: 'd' }]);
    expect(store.drafts()).toBe(before);
    store.reconcileExpiredEventDrafts(' owner ', [
      { id: 'a', checkoutResultState: null }, { id: 'b', checkoutResultState: 'succeeded' },
      { id: 'c', checkoutResultState: 'deleted' }, { id: 'd', checkoutResultState: 'deleted' },
      { id: 'd', checkoutResultState: 'pending' }
    ]);
    expect(save).toHaveBeenCalledOnce();
    expect(store.listByUser('owner').map(d => d.sourceId)).toEqual(['e', 'd']);
    expect(store.listByUser(' ')).toEqual([]);
    expect(store.listByUser('owner')).toBe(store.listByUser(' owner '));
    expect(store.read('someone', 'a')).toBeTruthy();
    expect(new EventCheckoutDraftStore().read('owner', 'b')).toBeNull();
    store.clear('owner', 'c');
    expect(save).toHaveBeenCalledOnce();
  });

  it('normalizes IDs before deduplication and omits rejected items from derived prices', () => {
    const store = new EventCheckoutDraftStore();
    const charge = { id: ' one ', label: ' Food ', sourceId: 'event', kind: 'sub_event',
      pricingSummaryRows: [{ key: ' food ', label: 'Meal', amount: 20 }] };
    store.save(draft(' event ', {
      optionalSubEventIds: [' food ', '', 'food'], acceptedPolicyIds: ['rule', ' rule ', '  '],
      appliedPromoCodes: [' abc ', 'ABC'], basketChanged: true, pendingReason: 'waitlist',
      lineItems: [{ id: 'food', label: 'Lunch' }] as EventCheckoutDraft['lineItems'],
      basketItems: [charge, { ...charge, id: ' ' }] as EventCheckoutDraft['basketItems']
    }));
    expect(new EventCheckoutDraftStore().read('owner', 'event')).toMatchObject({
      optionalSubEventIds: ['food'], acceptedPolicyIds: ['rule'], appliedPromoCodes: ['ABC'],
      basketChanged: true, pendingReason: 'waitlist', basketItems: [{ id: 'one', label: 'Food' }],
      pricingSummaryRows: [{ key: 'food', amount: 20, currency: 'EUR' }],
      lineItems: [{ id: 'food', currency: 'EUR' }]
    });
  });

  it('ignores a missing item and keeps the remaining bookings on reload', () => {
    const store = new EventCheckoutDraftStore();
    store.save(draft('a'));
    store.save(draft('b', { basketItems: [null!] }));
    const saved = new EventCheckoutDraftStore();
    expect(saved.read('owner', 'a')).toBeTruthy();
    expect(saved.read('owner', 'b')?.basketItems).toEqual([]);
  });

  it('rejects invalid keys and reloads a valid draft from its own user and source', () => {
    const raw = { 'wrong::source': draft(' event ', { eventTitle: ' Title ', eventTimeframe: ' Today ' }),
      missing: { userId: 'owner' }, invalid: null, broken: { userId: 'owner', sourceId: 'bad', basketItems: {} } };
    vi.spyOn(Storage.prototype, 'getItem').mockReturnValue(JSON.stringify(raw));
    const store = new EventCheckoutDraftStore();
    store.save(draft('', { userId: 'owner' }));
    store.save(draft('x', { userId: ' ' }));
    expect(store.read('owner', 'event')).toMatchObject({ eventTitle: 'Title', eventTimeframe: 'Today' });
    expect(store.read('wrong', 'source')).toBeNull();
    expect(store.listByUser('owner')).toHaveLength(1);
  });

  it('keeps in-memory edits after invalid storage and quota failures', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockReturnValue('{');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    const store = new EventCheckoutDraftStore();
    expect(store.drafts()).toEqual({});
    store.save(draft('a'));
    expect(store.read('owner', 'a')).toBeTruthy();
    store.clear('owner', 'a');
    expect(store.drafts()).toEqual({});
  });

  it.each(['absent', 'denied'])('works when browser storage is %s', reason => {
    if (reason === 'absent') vi.stubGlobal('window', undefined);
    else vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new Error('denied'); });
    const store = new EventCheckoutDraftStore();
    store.save(draft('a'));
    expect(store.read('owner', 'a')).toBeTruthy();
    store.clear('owner', 'a');
    expect(store.drafts()).toEqual({});
  });
});
