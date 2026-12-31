import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { POPUP_ADAPTERS } from '../../popup-adapter-loaders';
import { ActivitiesPopupStore } from './activities-popup.store';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { CampaignsService } from '../../../../core/base/services/campaigns/campaigns.service';
import { EventChatsService } from '../../../../core/base/services/chat/event-chats.service';
import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { CampaignsStore } from './campaigns.store';
import { ActivityStore } from './activity.store';
import { GroupWorkspaceContextService } from '../../../../core/base/services/groups/group-workspace-context.service';
import type { Campaign, CampaignFilters } from '../../../../core/contracts/campaigns/campaign.interface';
import type { PageResult } from '@fssrepository/myscoutee-components';

function setup() {
  const activity = new ActivityStore(new GroupWorkspaceContextService());
  activity.patchUserCounterOverrides('work-profile', {
    notifications: 16, menuCounters: { campaignsPublished: 3, campaignsDrafts: 2, campaignsTrash: 4 }
  });
  let resolve!: (page: PageResult<Campaign>) => void;
  let reject!: (error: Error) => void;
  const response = new Promise<PageResult<Campaign>>((yes, no) => { resolve = yes; reject = no; });
  const host = {
    activity, session: signal<{ userId: string } | null>({ userId: 'work-profile' }),
    known: signal({}), service: { page: vi.fn(() => response) }
  };
  const page = (filters: CampaignFilters = { scope: 'own', status: 'draft' }, signal?: AbortSignal) =>
    CampaignsStore.prototype.page.call(host as unknown as CampaignsStore, { page: 0, pageSize: 10, filters }, signal);
  return { activity, host, resolve, reject, page };
}

describe('Campaign list reconciles its own status counter', () => {
  it.each([0, 1, 23])('uses absolute total %s, including empty and paginated results, preserving other counters', async total => {
    const { activity, page, resolve } = setup();
    const loading = page();
    resolve({ items: [], total, nextCursor: total > 10 ? '10' : null });
    await loading;
    expect(activity.getUserCounterOverrides('work-profile')).toMatchObject({
      notifications: 16, menuCounters: { campaignsPublished: 3, campaignsDrafts: total, campaignsTrash: 4 }
    });
  });

  it.each<CampaignFilters>([
    { scope: 'all', status: 'published' }, { scope: 'discover', status: 'published' },
    { scope: 'own', status: 'draft', category: 'technology' },
    { scope: 'own', status: 'draft', kind: 'work' },
    { scope: 'own', status: 'draft', search: 'subset' }
  ])('does not replace a whole bucket with a filtered or other-owner total: %j', async filters => {
    const { activity, page, resolve } = setup();
    const loading = page(filters); resolve({ items: [], total: 0, nextCursor: null }); await loading;
    expect(activity.getUserCounterOverrides('work-profile').menuCounters).toEqual({
      campaignsPublished: 3, campaignsDrafts: 2, campaignsTrash: 4
    });
  });

  it('does not overwrite a newer committed mutation with an older list response', async () => {
    const { activity, page, resolve } = setup();
    const loading = page();
    activity.patchUserCounterOverrides('work-profile', { menuCounters: { campaignsDrafts: 5 } });
    resolve({ items: [], total: 2, nextCursor: null }); await loading;
    expect(activity.getUserCounterOverrides('work-profile').menuCounters?.['campaignsDrafts']).toBe(5);
  });

  it('retains counters on request failure', async () => {
    const { activity, page, reject } = setup();
    const loading = page(); reject(new Error('Unavailable'));
    await expect(loading).rejects.toThrow('Unavailable');
    expect(activity.getUserCounterOverrides('work-profile').menuCounters?.['campaignsDrafts']).toBe(2);
  });

  it.each(['close', 'abort'])('ignores a response after %s', async action => {
    const { activity, host, page, resolve } = setup();
    const controller = new AbortController(); const loading = page(undefined, controller.signal);
    if (action === 'close') host.session.set(null); else controller.abort();
    resolve({ items: [], total: 0, nextCursor: null }); await expect(loading).rejects.toThrow();
    expect(activity.getUserCounterOverrides('work-profile').menuCounters?.['campaignsDrafts']).toBe(2);
  });
});

describe('Work campaign sessions', () => {
  const own: Campaign = {
    id: 'ad',
    ownerUserId: 'me',
    workspaceGroupId: 'studio',
    title: 'Designer',
    description: 'Hiring',
    kind: 'work',
    category: 'creative',
    imageUrls: [],
    attachments: [],
    ownerName: 'Anna',
    ownerAvatarUrl: null,
    ownerCity: 'Paris',
    distanceKm: null,
    status: 'published',
    version: 1,
    createdAtIso: '2026-03-01',
    updatedAtIso: '2026-03-01'
  };
  const other = { ...own, id: 'theirs', ownerUserId: 'other' };
  const draft: Campaign = {
    ...own,
    status: 'draft',
    version: 2,
    ownCounters: { published: 2, draft: 1, trash: 0 }
  };
  const query = { page: 0, pageSize: 10 };
  const form = { ...own, userId: 'ignored' };

  function work() {
    const activeUserId = signal('me');
    const activeUserProfile = signal<{ activities: { menuCounters: Record<string, number> } } | null>(
      null
    );
    const isWork = signal(true);
    const activity = new ActivityStore(new GroupWorkspaceContextService());
    const load = vi.fn().mockResolvedValue({ CampaignsPopupComponent: class {} });
    const service = {
      detail: vi.fn().mockResolvedValue(own),
      history: vi.fn(),
      page: vi.fn(),
      save: vi.fn().mockResolvedValue(draft),
      action: vi.fn().mockResolvedValue(draft)
    };
    const activities = {
      ensureActivitiesPopupLoaded: vi.fn(),
      openActivities: vi.fn(),
      openEventChat: vi.fn()
    };
    const ensureServiceChat = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: ActivityStore, useValue: activity },
        { provide: CampaignsService, useValue: service },
        { provide: ActivitiesPopupStore, useValue: activities },
        { provide: EventChatsService, useValue: { ensureServiceChat } },
        { provide: POPUP_ADAPTERS, useValue: { load } },
        { provide: WorkspaceUserProfileStore, useValue: { activeUserId, activeUserProfile } },
        { provide: GroupWorkspaceContextService, useValue: { isWork } }
      ]
    });
    const store = TestBed.inject(CampaignsStore);
    TestBed.tick();
    return {
      store,
      service,
      activeUserId,
      activeUserProfile,
      activity,
      load,
      isWork,
      activities,
      ensureServiceChat
    };
  }
  it('uses the profile until each status gets its own absolute override', async () => {
    const { store, activeUserProfile, activity, service } = work();
    expect(store.count()).toBe(0);
    activeUserProfile.set({
      activities: { menuCounters: { campaignsPublished: 1, campaignsDrafts: 3, campaignsTrash: 5 } }
    });
    expect(store.count()).toBe(9);
    activity.patchUserCounterOverrides('me', { menuCounters: { campaignsTrash: 6 } });
    await store.open();
    service.page.mockResolvedValue({ items: [own], total: 2 });
    await store.page({ ...query, filters: { scope: 'own', kind: 'both', search: '  ' } });
    expect(store.counters()).toEqual({ published: 2, draft: 3, trash: 6 });
    service.page.mockResolvedValue({ items: [] });
    await store.page({ ...query, filters: { scope: 'own' } });
    await store.page(query);
    expect(store.count()).toBe(11);
  });

  it('allows only published selections and confirms once with the resolved reference', async () => {
    const { store, service, load } = work();
    const select = vi.fn();
    store.toggleSelection(own);
    expect(store.selected()).toBeNull();
    await store.open(select, own.id, 'own');
    await store.loadReference(own.id);
    expect(service.detail).toHaveBeenCalledTimes(1);
    expect(store.selected()).toEqual(own);
    store.select(draft);
    store.toggleSelection(draft);
    expect(select).not.toHaveBeenCalled();
    store.toggleSelection(own);
    expect(store.selectedId()).toBeNull();
    store.toggleSelection(other);
    store.confirmSelection();
    expect(select).toHaveBeenCalledWith(other);
    expect(store.session()).toBeNull();
    await store.open(select);
    store.confirmSelection();
    expect(select).toHaveBeenLastCalledWith(null);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps the picker open when its initial campaign cannot be resolved', async () => {
    const { store, service } = work();
    service.detail.mockRejectedValue(new Error('removed'));
    const select = vi.fn();
    await store.open(select, 'deleted');
    store.confirmSelection();
    expect(select).not.toHaveBeenCalled();
    expect(store.session()?.select).toBe(select);
    expect(store.error()).toBe('');
  });

  it('does not request a detail when closed during lazy loading', async () => {
    const { store, service } = work();
    const opening = store.open(vi.fn(), own.id);
    store.close();
    await opening;
    expect(service.detail).not.toHaveBeenCalled();
  });

  it('keeps a newer edit over both a late reference and a late page', async () => {
    const { store, service } = work();
    await store.open();
    let finish!: (v: Campaign) => void;
    service.detail.mockReturnValue(
      new Promise<Campaign>(resolve => {
        finish = resolve;
      })
    );
    const reference = store.loadReference(own.id);
    let list!: (v: { items: Campaign[]; total: number }) => void;
    service.page.mockReturnValue(
      new Promise(resolve => {
        list = resolve;
      })
    );
    const page = store.page({ ...query, filters: { scope: 'own', status: 'published' } });
    await store.action('unpublish', own);
    expect(service.action).toHaveBeenCalledWith('me', own.id, 'unpublish', 1);
    finish(own);
    await reference;
    expect(store.known()[own.id]).toEqual(draft);
    list({ items: [own, other], total: 4 });
    expect((await page).items).toEqual([other]);
    expect(store.known()[own.id]).toEqual(draft);
    expect(store.counters()).toEqual(draft.ownCounters);
    expect(store.changed()).toEqual(draft);
    store.close();
    expect(store.changed()).toBeNull();
  });

  it('clears profile-specific filters, editor and references on a profile switch', async () => {
    const { store, activeUserId } = work();
    await store.open();
    await store.action('unpublish', own);
    store.activityCampaign.set(own);
    store.feedbackCampaign.set(other);
    const loading = store.loadReference(other.id);
    const editing = store.edit(own);
    activeUserId.set('second');
    await loading;
    await editing;
    TestBed.tick();
    expect(store.editor()).toBeNull();
    expect(store.session()).toBeNull();
    expect(store.activityCampaign()).toBeNull();
    expect(store.feedbackCampaign()).toBeNull();
    expect(store.known()).toEqual({});
    expect(store.changed()).toBeNull();
  });

  it('does not launch Work actions in another workspace', async () => {
    const { store, load, isWork, ensureServiceChat } = work();
    isWork.set(false);
    await store.open();
    await store.edit(own);
    await store.openHistory({ userId: 'other' });
    await store.ask(other);
    expect(load).not.toHaveBeenCalled();
    expect(ensureServiceChat).not.toHaveBeenCalled();
  });

  it('loads history for the selected target and rejects abandoned pages', async () => {
    const { store, service, isWork } = work();
    await expect(store.historyPage(query)).rejects.toThrow('closed');
    await store.openHistory({ userId: 'other', label: 'Eve' });
    const response = { items: [{ campaign: other, lastInteractionAtIso: '2026-03-05' }] };
    service.history.mockResolvedValue(response);
    expect(await store.historyPage(query)).toEqual(response);
    expect(service.history).toHaveBeenCalledWith('me', 'other', query, undefined);
    const controller = new AbortController();
    const aborted = store.historyPage(query, controller.signal);
    controller.abort();
    await expect(aborted).rejects.toMatchObject({ name: 'AbortError' });
    const stale = store.historyPage(query);
    store.closeHistory();
    await expect(stale).rejects.toThrow('changed');
    const opening = store.openHistory({ userId: 'third' });
    store.closeHistory();
    await opening;
    expect(store.historyTarget()).toBeNull();
    await store.openHistory({ userId: 'third' });
    isWork.set(false);
    TestBed.tick();
    expect(store.historyTarget()).toBeNull();
  });

  it('does not show a late history dialog after the active profile changes', async () => {
    const { store, activeUserId } = work();
    const opening = store.openHistory({ userId: 'third' });
    activeUserId.set('second');
    await opening;
    expect(store.historyTarget()).toBeNull();
  });

  it('opens the conversation once with the campaign owner and closes the picker', async () => {
    const { store, activities, ensureServiceChat } = work();
    await store.open();
    await store.ask(own);
    ensureServiceChat.mockResolvedValue({ id: 'chat', title: 'Designer', channelType: 'service' });
    const opening = store.action('ask', other);
    await store.ask(other);
    await opening;
    expect(ensureServiceChat).toHaveBeenCalledTimes(1);
    expect(ensureServiceChat).toHaveBeenCalledWith({
      serviceContext: 'campaign',
      campaignId: 'theirs',
      targetUserId: 'other',
      title: 'Designer',
      lastMessage: ''
    });
    expect(activities.openEventChat).toHaveBeenCalledWith(
      expect.objectContaining({ chatId: 'chat' }),
      expect.objectContaining({ title: 'Designer' })
    );
    expect(store.session()).toBeNull();
    expect(store.busy()).toBe(false);
  });

  it('reports an unavailable chat and ignores late success or failure', async () => {
    const { store, activities, ensureServiceChat, activeUserId } = work();
    await store.ask(other);
    expect(store.error()).toBe('campaign.ask.failed');
    ensureServiceChat.mockResolvedValue({ id: 'chat' });
    const closed = store.ask(other);
    store.close();
    await closed;
    const stale = store.ask(other);
    activeUserId.set('second');
    await stale;
    ensureServiceChat.mockRejectedValue(new Error('offline'));
    const failed = store.ask(other);
    store.close();
    await failed;
    expect(activities.openEventChat).not.toHaveBeenCalled();
    expect(store.error()).toBe('');
  });

  it('creates a campaign for the current profile once and retains edits after a failed save', async () => {
    const { store, service } = work();
    await store.save(form);
    await store.edit();
    expect(store.editor()).toEqual({ userId: 'me', campaign: null, readOnly: false });
    expect(service.detail).not.toHaveBeenCalled();
    service.save.mockRejectedValueOnce(new Error('offline'));
    await store.save(form);
    expect(store.error()).toBe('campaign.save.failed');
    expect(store.editor()).toBeTruthy();
    const saving = store.save(form);
    void store.save(form);
    void store.edit();
    void store.action('publish', draft);
    await saving;
    expect(service.save).toHaveBeenCalledTimes(2);
    expect(service.save).toHaveBeenCalledWith({ ...form, userId: 'me' });
    expect(service.action).not.toHaveBeenCalled();
    expect(store.editor()).toBeNull();
    expect(store.changed()).toEqual(draft);
    expect(store.error()).toBe('');
    expect(store.busy()).toBe(false);
  });

  it('loads read-only details and aborts in-flight edits without showing a stale error', async () => {
    const { store, service } = work();
    await store.action('view', own);
    expect(store.editor()).toMatchObject({ campaign: own, readOnly: true });
    await store.save(form);
    expect(service.save).not.toHaveBeenCalled();
    service.detail.mockRejectedValue(new Error('gone'));
    await store.action('edit', own);
    expect(store.error()).toBe('campaign.load.failed');
    expect(store.editor()?.loading).toBe(false);
    const pending = store.edit(own);
    const signal = service.detail.mock.lastCall![2];
    store.closeEditor();
    await pending;
    expect(signal.aborted).toBe(true);
    expect(store.error()).toBe('');
    service.detail.mockResolvedValue(own);
    const opening = store.edit(own);
    store.closeEditor();
    await opening;
    expect(store.editor()).toBeNull();
  });

  it.each(['save', 'action'])(
    'ignores late %s errors and results after closing or changing profile',
    async method => {
      const { store, service, activeUserId } = work();
      const api = method === 'save' ? service.save : service.action;
      const commit = () => (method === 'save' ? store.save(form) : store.action('unpublish', own));
      await store.edit(own);
      api.mockRejectedValueOnce(new Error('offline'));
      const failed = commit();
      store.close();
      await failed;
      expect(store.error()).toBe('');
      await store.edit(own);
      const closed = commit();
      store.close();
      await closed;
      expect(store.changed()).toBeNull();
      await store.edit(own);
      const pending = commit();
      activeUserId.set('second');
      await pending;
      expect(store.changed()).toBeNull();
    }
  );

  it('keeps the previous counters when no own totals are returned and reports action failure', async () => {
    const { store, service } = work();
    await store.action('unknown', own);
    await store.action('ratings', other);
    expect(service.action).not.toHaveBeenCalled();
    service.action
      .mockRejectedValueOnce(new Error('conflict'))
      .mockResolvedValueOnce(own)
      .mockResolvedValueOnce(other);
    await store.action('restore', draft);
    expect(store.error()).toBe('campaign.save.failed');
    await store.action('publish', draft);
    expect(store.changed()).toBe(own);
    await store.action('publish', draft);
    expect(store.changed()).toBe(other);
    expect(store.count()).toBe(0);
  });

  it('loads ratings for an owned campaign only while the request is current', async () => {
    const { store, activities, activeUserId } = work();
    await store.open();
    await store.action('ratings', own);
    expect(store.session()).toBeNull();
    expect(store.activityCampaign()).toBe(own);
    expect(activities.openActivities).toHaveBeenCalledWith('rates');
    const closed = store.action('ratings', own);
    store.close();
    await closed;
    const stale = store.action('ratings', own);
    activeUserId.set('second');
    await stale;
    expect(activities.openActivities).toHaveBeenCalledTimes(1);
  });

  it('uses the saved version of a row still in the current bucket', async () => {
    const { store, service } = work();
    await expect(store.page(query)).rejects.toThrow('closed');
    await store.open();
    const updated = { ...own, title: 'Updated', version: 2 };
    service.save.mockResolvedValue(updated);
    await store.edit(own);
    await store.save(form);
    service.page.mockResolvedValue({ items: [own] });
    expect((await store.page(query)).items).toEqual([updated]);
  });

  it('does not fetch an initial selection for a different profile', async () => {
    const { store, service, activeUserId } = work();
    const opening = store.open(vi.fn(), own.id);
    activeUserId.set('second');
    await opening;
    expect(service.detail).not.toHaveBeenCalled();
  });
});
