import { GroupWorkspaceContextService } from '../../../../core/base/services/groups/group-workspace-context.service';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ContactChatAccessStore } from './contact-chat-access.store';
import { ContactsService } from '../../../../core/base/services/accounts/contacts.service';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { ActivityStore } from '../activity/activity.store';
import { WorkspaceProfileStore } from '../profile/workspace-profile.store';
import type { ContactChatAccessSnapshot } from '../../../../core/contracts/accounts/contact.interface';

describe('Contact chat live store', () => {
  const actor = signal('recipient');
  const open = signal(false);
  const counters = signal<Record<string, number>>({ contacts: 14, contactRequestsPending: 2 });
  const service = { loadChatAccess: vi.fn(), changeChatAccess: vi.fn() };
  let store: ContactChatAccessStore;
  beforeEach(() => {
    actor.set('recipient'); open.set(false); counters.set({ contacts: 14, contactRequestsPending: 2, blockedCount: 3 });
    service.loadChatAccess.mockReset(); service.changeChatAccess.mockReset();
    TestBed.configureTestingModule({ providers: [
      { provide: ContactsService, useValue: service },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserId: actor, activeUserProfile: () => ({ activities: {} }) } },
      { provide: WorkspaceProfileStore, useValue: { contactsPopupOpen: open } },
      { provide: ActivityStore, useValue: { getUserCounterOverrides: () => counters(),
        getUserCounterOverride: (_actor: string, key: string) => counters()[key],
        setUserCounterOverride: (_actor: string, key: string, value: number) => counters.update(c => ({ ...c, [key]: value })) } }
    ] });
    store = TestBed.inject(ContactChatAccessStore);
    TestBed.tick();
  });
  afterEach(() => TestBed.resetTestingModule());
  it('exposes an automatic read failure and retries when the popup reopens', async () => {
    service.loadChatAccess.mockRejectedValueOnce(new Error('offline'));
    open.set(true);
    TestBed.tick();
    await expect(store.ensureLoaded()).rejects.toThrow('offline');
    expect(store.error()).toBe(true);
    open.set(false);
    TestBed.tick();
    service.loadChatAccess.mockResolvedValueOnce({ records: [], pendingCount: 0, contacts: [] });
    open.set(true);
    TestBed.tick();
    await store.ensureLoaded();
    expect(store.error()).toBe(false);
    expect(service.loadChatAccess).toHaveBeenCalledTimes(2);
  });

  it('uses the profile before counters arrive and applies an explicit blocked count', async () => {
    counters.set({});
    expect([store.contactCount(), store.pendingCount(), store.blockedCount()]).toEqual([0, 0, 0]);
    service.loadChatAccess.mockResolvedValue({ records: [], pendingCount: 1, blockedCount: 5, contacts: [] });
    await store.load();
    expect(store.blockedCount()).toBe(5);
    expect(store.pendingCount()).toBe(1);
  });

  it('shows the canonical pending count, independent of saved contacts or loaded request rows', () => {
    expect(store.pendingCount()).toBe(2);
    expect(store.contactCount()).toBe(14);
    expect(store.blockedCount()).toBe(3);
    counters.update(value => ({ ...value, blockedCount: 0 }));
    expect(store.blockedCount()).toBe(0);
    expect(store.pendingCount()).toBe(2);
    expect(service.loadChatAccess).not.toHaveBeenCalled();
    expect(store.records()).toEqual([]);
  });
  it('shares an in-flight read with Contacts and respects a newer zero without a count request', async () => {
    let finish!: (value: ContactChatAccessSnapshot) => void;
    service.loadChatAccess.mockReturnValueOnce(new Promise(resolve => finish = resolve));
    const loading = store.ensureLoaded();
    open.set(true);
    TestBed.tick();
    expect(store.ensureLoaded()).toBe(loading);
    finish({ records: [], pendingCount: 2, contacts: [] });
    await loading;
    TestBed.tick();
    await store.ensureLoaded();
    expect(service.loadChatAccess).toHaveBeenCalledTimes(1);
    open.set(false);
    counters.update(value => ({ ...value, contactRequestsPending: 0 }));
    TestBed.tick();
    expect(store.pendingCount()).toBe(0);
    expect(service.loadChatAccess).toHaveBeenCalledTimes(1);
    service.loadChatAccess.mockResolvedValueOnce({ records: [], pendingCount: 0, contacts: [] });
    await store.ensureLoaded();
    expect(service.loadChatAccess).toHaveBeenCalledTimes(2);
  });
  it('applies a confirmed mutation immediately without another load', async () => {
    service.changeChatAccess.mockResolvedValue({ records: [], pendingCount: 1, contacts: [] });
    await store.change(undefined, 'peer', 'approve');
    TestBed.tick();
    expect(store.pendingCount()).toBe(1);
    expect(service.loadChatAccess).not.toHaveBeenCalled();
  });
  it('keeps a pending contact update valid when the selected group changes within the account', async () => {
    const workspace = TestBed.inject(GroupWorkspaceContextService);
    workspace.accountUserId.set('recipient');
    workspace.active.set({profileId: 'recipient-group', groupId: 'group'} as any);
    actor.set('recipient-group'); TestBed.tick();
    expect(store.accountUserId()).toBe('recipient');
    let complete!: (snapshot: ContactChatAccessSnapshot) => void;
    service.changeChatAccess.mockReturnValue(new Promise(resolve => complete = resolve));
    const change = store.change(undefined, 'peer', 'approve');
    workspace.active.set(null); actor.set('recipient'); TestBed.tick();
    complete({records: [], contacts: [], pendingCount: 0});
    await change;
    expect(store.pendingCount()).toBe(0);
    expect(store.busy()).toBe(false);
    expect(service.loadChatAccess).not.toHaveBeenCalled();
  });

  it('retains state on error and permits retry', async () => {
    service.changeChatAccess.mockRejectedValueOnce(new Error('unavailable'));
    await expect(store.change(undefined, 'peer', 'request')).rejects.toThrow('unavailable');
    expect(store.pendingCount()).toBe(2);
    expect(store.busy()).toBe(false);
    service.changeChatAccess.mockResolvedValue({ records: [], pendingCount: 2, contacts: [] });
    await store.change(undefined, 'peer', 'request');
    expect(service.changeChatAccess).toHaveBeenCalledTimes(2);
  });
  it('does not restore contacts from a read that predates a saved edit', async () => {
    let complete!: (snapshot: ContactChatAccessSnapshot) => void;
    service.loadChatAccess.mockReturnValue(new Promise(resolve => complete = resolve));
    const loading = store.load();
    store.replaceContacts([]);
    complete({ records: [], pendingCount: 99, contacts: [] });
    await loading;
    expect(store.pendingCount()).toBe(2);
    expect(store.contactCount()).toBe(0);
    expect(service.loadChatAccess).toHaveBeenCalledTimes(1);
  });
  it('ignores a response from a previous account', async () => {
    let complete!: (snapshot: ContactChatAccessSnapshot) => void;
    service.loadChatAccess.mockReturnValue(new Promise(resolve => complete = resolve));
    const loading = store.load();
    actor.set('other'); TestBed.tick();
    complete({ records: [], pendingCount: 99, contacts: [] });
    await loading;
    expect(store.pendingCount()).toBe(2);
    expect(store.contacts()).toBeNull();
  });
  it('refreshes open request rows on a counter signal, without polling by itself', async () => {
    service.loadChatAccess.mockResolvedValue({ records: [], pendingCount: 3, contacts: [] });
    open.set(true); counters.update(value => ({ ...value, contactRequestsPending: 3 }));
    TestBed.tick();
    await store.load();
    TestBed.tick();
    expect(service.loadChatAccess).toHaveBeenCalledTimes(1);
    expect(store.pendingCount()).toBe(3);
  });
});
