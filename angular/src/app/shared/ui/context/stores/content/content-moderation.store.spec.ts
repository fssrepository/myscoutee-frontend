import { TestBed } from '@angular/core/testing';
import { ContentModerationStore } from './content-moderation.store';

describe('ContentModerationStore', () => {
  const snapshot = { settings: { enabled: true, autoApprove: false, delayMinutes: 0, categories: [] },
    counts: {}, pendingCount: 7, revision: 3 };

  it('uses the newer group counter and never lets one group overwrite another', () => {
    const store = TestBed.inject(ContentModerationStore);
    expect(store.attention('a')).toEqual({ pending: 0, revision: 0 });
    store.apply(snapshot, 'a');
    store.apply(null, 'a');
    store.apply({ ...snapshot, revision: 1 }, 'a');
    store.apply({ ...snapshot, revision: 2 }, 'b');
    expect(store.forScope('a')).toBe(snapshot);
    expect(store.attention('a', 1, 3)).toEqual({ pending: 7, revision: 3 });
    expect(store.attention('a', 2, 4)).toEqual({ pending: 2, revision: 4 });
    expect(store.forScope('b')?.revision).toBe(2);
    expect(store.forScope('missing')).toBeNull();
    expect(store.forScope()).toBeNull();
  });

  it('separates global refreshes from a complete workspace reset', () => {
    const store = TestBed.inject(ContentModerationStore);
    store.apply(snapshot);
    store.apply(snapshot, 'a');
    store.apply(undefined);
    store.apply({ ...snapshot, revision: 0 });
    expect(store.forScope()).toBe(snapshot);
    store.clearGlobal();
    expect(store.snapshot()).toBeNull();
    expect(store.forScope('a')).toBe(snapshot);
    store.apply(snapshot);
    store.clear();
    expect(store.forScope('a')).toBeNull();
    expect(store.snapshot()).toBeNull();
  });
});
