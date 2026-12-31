import { TestBed } from '@angular/core/testing';
import { OfflineCacheService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/offline-cache.service';
import { offlineCacheUserStorageKey } from '@fssrepository/myscoutee-base/app/shared/core/common/storage-scope';
import { TicketOfflineCacheService } from './ticket-offline-cache.service';

describe('the backend cache used by the shared session', () => {
  afterEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  it('clears only the signed-out user, including both ticket pages, through the shared token', async () => {
    const shared = TestBed.inject(OfflineCacheService);
    const tickets = TestBed.inject(TicketOfflineCacheService);
    expect(shared).toBe(tickets);
    for (const id of ['one', 'two']) {
      localStorage.setItem(offlineCacheUserStorageKey(id), JSON.stringify({ user: { id } }));
      for (const order of ['upcoming', 'past'] as const) {
        tickets.writeTicketPage(id, order, { items: [], total: 3 });
      }
    }
    await shared.clearUser(' one ');
    expect(shared.readUser('one')).toBeNull();
    expect(shared.readUser('two')?.user?.id).toBe('two');
    for (const order of ['upcoming', 'past'] as const) {
      expect(tickets.readTicketPage('one', order)).toBeNull();
      expect(tickets.readTicketPage('two', order)?.total).toBe(3);
    }
  });

  it('rejects late ticket writes until the shared session activates the user again', async () => {
    const shared = TestBed.inject(OfflineCacheService);
    const tickets = TestBed.inject(TicketOfflineCacheService);
    await shared.clearUser('member');
    tickets.writeTicketPage('member', 'past', { items: [], total: 2 });
    expect(tickets.readTicketPage('member', 'past')).toBeNull();
    shared.activateUser('member');
    tickets.writeTicketPage('member', 'past', { items: [], total: 1 });
    expect(tickets.readTicketPage('member', 'past')?.total).toBe(1);
  });

  it('ignores blank users and normalizes unreadable totals', () => {
    const tickets = TestBed.inject(TicketOfflineCacheService);
    tickets.writeTicketPage(' ', 'upcoming', { items: [], total: 3 });
    expect(tickets.readTicketPage(' ', 'upcoming')).toBeNull();
    tickets.writeTicketPage(' user ', 'past', { items: [], total: NaN });
    expect(tickets.readTicketPage('user', 'past')).toMatchObject({ items: [], total: 0 });
  });
});
