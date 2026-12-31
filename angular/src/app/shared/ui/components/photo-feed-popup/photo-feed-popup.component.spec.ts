import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DialogStore, InfoCardComponent, SmartListComponent } from '@fssrepository/myscoutee-components';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { PhotoFeedService } from '../../../core/base/services/content/photo-feed.service';
import type { PhotoFeedPost } from '../../../core/contracts/content/photo-feed.interface';
import { PhotoFeedStore } from '../../context/stores/content/photo-feed.store';
import { WorkspaceProfileStore } from '../../context/stores/profile/workspace-profile.store';
import { FollowingStore } from '../../context/stores/activity/following.store';
import { PhotoFeedPopupComponent } from './photo-feed-popup.component';
import { PhotoFeedEventPickerComponent } from './photo-feed-event-picker.component';

const event = { id: 'walk', title: 'Walk', organizerId: 'owner', organizerName: 'Alex', location: 'Park' };
const post: PhotoFeedPost = {
  id: 'photo',
  creatorUserId: 'alice',
  creatorName: 'Alice',
  creatorAvatarUrl: '',
  createdAtIso: '2026-07-10',
  imageUrls: ['photo.jpg'],
  imageDetails: {},
  distanceKm: 3,
  moderationStatus: 'accepted'
};
async function setup() {
  vi.stubGlobal('IntersectionObserver', class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  });
  const store = {
    userId: signal('alice'),
    created: signal<PhotoFeedPost | null>(null),
    counters: signal({ counts: { accepted: 3 } }),
    eventPicker: signal<{ initial?: typeof event } | null>(null),
    page: vi.fn().mockResolvedValue({ items: [post], total: 1 }),
    remove: vi.fn(),
    pickEvent: vi.fn(),
    view: vi.fn(),
    seen: vi.fn(),
    add: vi.fn(),
    close: vi.fn()
  };
  const events = vi.fn().mockResolvedValue({ items: [{ event, startAtIso: post.createdAtIso }], total: 1 });
  const unregister = vi.fn();
  const openProfileView = vi.fn();
  const open = vi.fn();
  const following = { followedIds: signal(new Set<string>()), confirmChange: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      { provide: PhotoFeedStore, useValue: store },
      { provide: PhotoFeedService, useValue: { events } },
      {
        provide: ExplanationGuideService,
        useValue: { registerContext: () => unregister, popupOpen: signal(false) }
      },
      { provide: WorkspaceProfileStore, useValue: { openProfileView } },
      { provide: FollowingStore, useValue: following },
      { provide: DialogStore, useValue: { open } }
    ]
  });
  const fixture = TestBed.createComponent(PhotoFeedPopupComponent);
  const popup = fixture.componentInstance as any;
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };
  await render();
  const listNode = fixture.debugElement.query(By.directive(SmartListComponent));
  const list = listNode.componentInstance;
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(list.visibleItemByKey(post.id)).toBeTruthy();
  });
  const filter = (id: string) => popup.popupModel().onMenuSelect({ itemSelect: { id } });
  return {
    fixture,
    render,
    store,
    events,
    popup,
    listNode,
    list,
    filter,
    unregister,
    openProfileView,
    open,
    following
  };
}

afterEach(() => {
  TestBed.resetTestingModule();
  vi.unstubAllGlobals();
});

describe('Photo feed popup', () => {
  it('keeps discovery stable, routes card interactions and polls only other tabs', async () => {
    const { fixture, store, popup, filter, unregister, openProfileView } = await setup();
    expect(store.page.mock.calls[0][0].filters.status).toBe('public');
    const card = fixture.debugElement.query(By.directive(InfoCardComponent));
    card.triggerEventHandler('mediaStartClick', {});
    card.triggerEventHandler('mediaEndClick', {});
    card.triggerEventHandler('viewportSeen', {});
    card.triggerEventHandler('menuRequest', {
      card: { title: 'Picture' },
      sourceEvent: new MouseEvent('click')
    });
    expect(openProfileView).toHaveBeenCalledWith({ userId: 'alice' });
    expect(store.view).toHaveBeenCalledWith(post);
    expect(store.seen).toHaveBeenCalledWith(post);
    expect(popup.config.emptyLabel()).toBeTruthy();
    expect(popup.config.groupBy({})).toBe('');
    expect(popup.config.trackBy(0, post)).toBe(post.id);
    filter('unknown');
    expect(popup.query().filters.status).toBe('public');
    filter('seen');
    expect(popup.config.pollIntervalMs).toBe(10000);
    expect(popup.popupModel().headerControls[0].trigger.icon).toBe('visibility');
    filter('blocked');
    expect(popup.popupModel().headerControls[0].trigger.counter.value).toBe(0);
    filter('accepted');
    expect(popup.popupModel().headerControls[0].trigger.counter.value).toBe(3);
    filter('public');
    expect(popup.config.pollIntervalMs).toBe(0);
    popup.popupModel().onAction();
    expect(store.add).toHaveBeenCalledOnce();
    popup.popupModel().onClose();
    expect(store.close).toHaveBeenCalledOnce();
    fixture.destroy();
    expect(unregister).toHaveBeenCalledOnce();
  });

  it('updates the organizer command from live follow state and uses the selected photo', async () => {
    const { popup, following, store } = await setup();
    const show = vi.fn();
    const request = { card: { title: 'Picture' } };
    const photo = { ...post, creatorUserId: 'bob', imageDetails: { 'photo.jpg': { event } } };
    popup.openCardMenu(photo, request, show);
    const item = show.mock.calls[0][0].items[0];
    expect(item.label()).toBe('event.following.follow');
    expect(item.icon()).toBe('rss_feed');
    following.followedIds.set(new Set(['owner']));
    expect(item.label()).toBe('event.following.unfollow');
    expect(item.icon()).toBe('remove_circle_outline');
    popup.onMenuSelect(item);
    expect(following.confirmChange).toHaveBeenCalledWith('owner', 'Alex', false);
    popup.openCardMenu(photo, { ...request, imageUrl: 'other' }, show);
    store.userId.set('owner');
    popup.openCardMenu(photo, request, show);
    expect(show).toHaveBeenCalledOnce();
    popup.onMenuSelect(item);
    popup.onMenuSelect({ id: 'follow-organizer' });
    popup.onMenuSelect({ id: 'unknown' });
    expect(following.confirmChange).toHaveBeenCalledOnce();
  });

  it('inserts a matching creation once and removes the confirmed row by identity', async () => {
    const { popup, store, list, listNode, open, render, filter } = await setup();
    const insert = vi.spyOn(list, 'reinsertVisibleItem');
    const remove = vi.spyOn(list, 'removeVisibleItemByIdentity');
    store.created.set(post);
    await render();
    expect(insert).not.toHaveBeenCalled();
    filter('accepted');
    await render();
    store.created.set({ ...post, id: 'another' });
    await render();
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ id: 'another' }), {
      totalDelta: 1,
      loadedRange: 'any'
    });
    popup.onMenuSelect({ id: 'remove-feed', context: { ...post, creatorUserId: 'other' } });
    expect(open).not.toHaveBeenCalled();
    listNode.triggerEventHandler('menuItemSelect', { id: 'remove-feed', context: post });
    await open.mock.calls[0][0].onConfirm();
    expect(store.remove).toHaveBeenCalledWith(post.id);
    expect(remove).toHaveBeenCalledWith(post.id, { totalDelta: -1 });
  });

  it('discards a delete confirmation after the feed owner changes', async () => {
    const { popup, store, open } = await setup();
    popup.onMenuSelect({ id: 'remove-feed', context: post });
    store.userId.set('bob');
    await open.mock.calls[0][0].onConfirm();
    expect(store.remove).not.toHaveBeenCalled();
  });

  it('does not remove a row from the replacement feed while a deletion is in flight', async () => {
    const { popup, store, list, open } = await setup();
    const remove = vi.spyOn(list, 'removeVisibleItemByIdentity');
    popup.onMenuSelect({ id: 'remove-feed', context: post });
    store.remove.mockImplementation(async () => store.userId.set('bob'));
    await open.mock.calls[0][0].onConfirm();
    expect(remove).not.toHaveBeenCalled();
  });

  it('selects a linked event from the nested SmartList and closes without a selection', async () => {
    const { fixture, store, events, render } = await setup();
    store.eventPicker.set({});
    await render();
    const node = fixture.debugElement.query(By.directive(PhotoFeedEventPickerComponent));
    const picker = node.componentInstance;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(node.query(By.directive(InfoCardComponent))).toBeTruthy();
    });
    expect(events).toHaveBeenCalledWith('alice', expect.anything());
    expect(picker.config.trackBy(0, { event })).toBe('walk');
    expect(picker.config.groupBy({})).toBe('Date unavailable');
    expect(picker.config.groupBy({ startAtIso: post.createdAtIso })).not.toBe('Date unavailable');
    expect(picker.config.emptyLabel()).toBeTruthy();
    expect(picker.popupModel().headerActions[0].disabled).toBe(true);
    picker.popupModel().onAction();
    expect(store.pickEvent).not.toHaveBeenCalled();
    node.query(By.directive(InfoCardComponent)).triggerEventHandler('mediaEndClick', {});
    await render();
    expect(picker.popupModel().headerActions[0].counter).toBe(1);
    picker.popupModel().onAction();
    expect(store.pickEvent).toHaveBeenCalledWith(event);
    picker.popupModel().onClose();
    expect(store.pickEvent).toHaveBeenLastCalledWith(null);
  });
});
