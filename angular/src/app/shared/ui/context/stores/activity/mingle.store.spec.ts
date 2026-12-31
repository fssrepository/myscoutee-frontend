import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EventsService } from '../../../../core/base/services/events/events.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import type { MingleStateDTO } from '../../../../core/contracts/events/event.interface';
import { UiPollCoordinator } from '@fssrepository/myscoutee-components';
import { ActivityStore } from './activity.store';
import { NotificationCenterStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/notification/notification-center.store';
import { MemberMenuStore } from '../app/member-menu.store';
import { MingleStore } from './mingle.store';

const state = (waiting = false): MingleStateDTO => ({
  eventId: 'event-1', eventTitle: 'Mingle', status: 'ROUND', roundNumber: 1, plannedRounds: 3,
  phaseStartedAtIso: new Date().toISOString(), phaseEndsAtIso: new Date(Date.now() + 120_000).toISOString(),
  remainingSeconds: 120, tableNumber: waiting ? null : 1,
  tables: waiting ? [] : [{ tableNumber: 1, subEventId: 'mingle-round-1', memberOwnerId: 'table-1', participants: [] }],
  canManage: false, waitingForTable: waiting, revision: 1
});

describe('MingleStore live table flow', () => {
  let store: MingleStore;
  let action: ReturnType<typeof vi.fn>;
  let query: ReturnType<typeof vi.fn>;
  let navigate: ReturnType<typeof vi.fn>;
  let unread = signal(0);

  beforeEach(() => {
    vi.useFakeTimers();
    unread = signal(0);
    action = vi.fn();
    query = vi.fn().mockResolvedValue(null);
    navigate = vi.fn();
    TestBed.configureTestingModule({ providers: [
      MingleStore,
      { provide: EventsService, useValue: { queryMingleState: query, applyMingleAction: action } },
      { provide: I18nService, useValue: { translateParams: (key: string) => key } },
      { provide: MemberMenuStore, useValue: { requestActivitiesNavigation: navigate } },
      { provide: NotificationCenterStore, useValue: { unreadCount: unread } },
      { provide: ActivityStore, useValue: { activityEventRuntimeSync: signal(null) } },
      { provide: UiPollCoordinator, useValue: { run: (_priority: unknown, task: (context: object) => unknown) => task({}) } }
    ] });
    store = TestBed.inject(MingleStore);
    TestBed.tick();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  it('does not poll every five seconds without a live event; discovers one from the existing notification signal', async () => {
    store.activate('viewer');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(query).toHaveBeenCalledTimes(1);
    query.mockResolvedValue(state());
    unread.set(1);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.visible()).toBe(true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(query).toHaveBeenCalledTimes(3);
  });

  it('ticks the badge locally and freezes it while paused without requesting data on reads', async () => {
    query.mockResolvedValue(state());
    store.activate('viewer');
    await vi.advanceTimersByTimeAsync(0);
    await store.openCurrentTable();
    expect(store.countdown()).toBe('2:00');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(store.countdown()).toBe('1:59');
    const calls = query.mock.calls.length;
    for (let index = 0; index < 20; index++) store.countdown();
    expect(query).toHaveBeenCalledTimes(calls);
    query.mockResolvedValue({ ...state(), status: 'PAUSED', remainingSeconds: 83 });
    await vi.advanceTimersByTimeAsync(4_000);
    expect(store.countdown()).toBe('1:23');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(store.countdown()).toBe('1:23');
  });

  it('uses the existing poll for the viewed event and fetches only once when that scope changes', async () => {
    query.mockResolvedValue(state());
    store.activate('viewer');
    await vi.advanceTimersByTimeAsync(0);
    query.mockClear();
    store.observeRuntimeEvent('event-2');
    store.observeRuntimeEvent('event-2');
    await vi.advanceTimersByTimeAsync(0);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenLastCalledWith('viewer', 'event-2');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query).toHaveBeenLastCalledWith('viewer', 'event-2');
    store.observeRuntimeEvent(null);
    await vi.advanceTimersByTimeAsync(0);
    expect(query).toHaveBeenLastCalledWith('viewer', undefined);
  });

  it('opens waiting status without pretending the viewer belongs to a table', async () => {
    query.mockResolvedValue(state(true));
    store.activate('viewer');
    await vi.advanceTimersByTimeAsync(0);
    expect(store.visible()).toBe(true);
    expect(await store.openCurrentTable()).toBe(true);
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({
      mingleLive: true, ownerId: 'event-1', ownerType: 'event', canManage: false, viewOnly: true
    }));
    expect(store.attention()).toBe(false);
  });

  it('keeps the current assignment after a failed refresh and clears it immediately on account switch', async () => {
    query.mockResolvedValueOnce(state()).mockRejectedValue(new Error('offline'));
    store.activate('viewer');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(store.state()?.tableNumber).toBe(1);
    store.activate('another-user');
    expect(store.state()).toBeNull();
  });

  it('only acknowledges a notification after a valid table can open', async () => {
    expect(store.countdown()).toBe('');
    expect(store.statusLabel()).toBe('');
    expect(store.roundLabel()).toBe('');
    expect(store.attention()).toBe(false);
    expect(await store.openCurrentTable('event-1')).toBe(false);
    expect(await store.openCurrentTable()).toBe(false);
    store.activate('viewer');
    store.activate('viewer');
    await vi.advanceTimersByTimeAsync(0);
    expect(query).toHaveBeenCalledTimes(1);
    query.mockResolvedValueOnce({ ...state(), tables: [] });
    expect(await store.openCurrentTable('event-1')).toBe(false);
    expect(store.attention()).toBe(true);
    const invalid = { ...state(), eventId: 'other', tables: [{ ...state().tables[0], subEventId: '' }] };
    query.mockResolvedValueOnce(invalid);
    expect(await store.openCurrentTable('other')).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    query.mockResolvedValue({ ...state(), canManage: true, phaseEndsAtIso: null });
    expect(await store.openCurrentTable(' event-1 ')).toBe(true);
    expect(store.attention()).toBe(false);
    expect(store.countdown()).toBe('0:00');
    expect(store.statusLabel()).toBe('mingle.live.ROUND');
    expect(store.roundLabel()).toBe('mingle.live.round');
    expect(navigate).toHaveBeenCalledWith(
      expect.objectContaining({ canManage: true, viewOnly: false, ownerId: 'table-1' })
    );
    query.mockClear();
    await vi.advanceTimersByTimeAsync(5000);
    expect(query).toHaveBeenCalledExactlyOnceWith('viewer', 'event-1');
    store.closeLiveView();
    store.activate('');
    await vi.advanceTimersByTimeAsync(5000);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('keeps the active assignment on a failed link and ignores obsolete notification results', async () => {
    query.mockResolvedValue(state());
    store.activate('viewer');
    await vi.advanceTimersByTimeAsync(0);
    query.mockRejectedValueOnce(new Error('offline'));
    expect(await store.openCurrentTable('other')).toBe(false);
    expect(store.state()?.eventId).toBe('event-1');
    query.mockResolvedValueOnce({ ...state(), eventId: 'other' });
    const previous = store.openCurrentTable('other');
    query.mockResolvedValueOnce({ ...state(), eventId: 'new' });
    const latest = store.openCurrentTable('new');
    expect(await previous).toBe(false);
    expect(await latest).toBe(true);
    expect(navigate).toHaveBeenCalledTimes(1);
    const stale = store.openCurrentTable('event-1');
    store.activate('second');
    expect(await stale).toBe(false);
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('refreshes only in the foreground and discards late results after switching accounts', async () => {
    const hidden = vi.spyOn(document, 'hidden', 'get');
    try {
      query.mockResolvedValueOnce(state());
      store.activate('viewer');
      store.activate('');
      await vi.advanceTimersByTimeAsync(0);
      expect(store.state()).toBeNull();
      store.activate('other');
      await vi.advanceTimersByTimeAsync(0);
      query.mockClear().mockResolvedValue(state());
      hidden.mockReturnValue(true);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(query).not.toHaveBeenCalled();
      hidden.mockReturnValue(false);
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(0);
      expect(query).toHaveBeenCalledExactlyOnceWith('other', undefined);
      expect(store.state()?.revision).toBe(1);
    } finally {
      hidden.mockRestore();
    }
  });

  it('keeps an applied pause when a prior read finishes late and ignores writes from another account', async () => {
    let finish!: (s: MingleStateDTO) => void;
    query.mockReturnValueOnce(
      new Promise<MingleStateDTO>(resolve => {
        finish = resolve;
      })
    );
    store.activate('viewer');
    const paused = { ...state(), status: 'PAUSED', revision: 2 };
    action.mockResolvedValueOnce(paused);
    expect(await store.applyAction('event-1', ' viewer ', 'pause', 1)).toBe(paused);
    finish(state());
    await vi.advanceTimersByTimeAsync(0);
    expect(store.state()).toBe(paused);
    action.mockResolvedValueOnce(null);
    expect(await store.applyAction('event-1', 'viewer', 'stop')).toBeNull();
    action.mockResolvedValueOnce(state());
    const previous = store.applyAction('event-1', 'viewer', 'resume');
    store.activate('other');
    await previous;
    expect(store.state()).toBeNull();
  });

  it('handles a break without a document and stops polling after completion', async () => {
    vi.stubGlobal('document', undefined);
    try {
      const session = TestBed.runInInjectionContext(() => new MingleStore());
      action.mockResolvedValueOnce({ ...state(), status: 'BREAK' });
      session.activate('viewer');
      await session.applyAction('event-1', 'viewer', 'pause');
      expect(session.visible()).toBe(true);
      action.mockResolvedValueOnce({ ...state(), status: 'COMPLETED' });
      await session.applyAction('event-1', 'viewer', 'stop');
      expect(session.visible()).toBe(false);
      session.ngOnDestroy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not request state on a background poll', async () => {
    query.mockResolvedValue(state());
    store.activate('viewer');
    await vi.advanceTimersByTimeAsync(0);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    try {
      await vi.advanceTimersByTimeAsync(5_000);
      expect(query).toHaveBeenCalledTimes(1);
    } finally {
      hidden.mockRestore();
    }
  });
});
