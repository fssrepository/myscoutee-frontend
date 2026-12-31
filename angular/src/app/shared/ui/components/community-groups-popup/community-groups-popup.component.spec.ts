import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstValueFrom } from 'rxjs';
import { InfoCardComponent, SmartListComponent } from '@fssrepository/myscoutee-components';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { CommunityGroupsStore } from '../../context/stores/community/community-groups.store';
import { ContentModerationStore } from '../../context/stores/content/content-moderation.store';
import { WorkspaceProfileStore } from '../../context/stores/profile/workspace-profile.store';
import { GroupWorkspaceContextService } from '../../../core/base/services/groups/group-workspace-context.service';
import type { CommunityGroupSummary } from '../../../core/contracts/groups/community-group.interface';
import { CommunityGroupEditorComponent } from './community-group-editor.component';
import { CommunityGroupsPopupComponent } from './community-groups-popup.component';
import { ActivityUtils } from '../../../core/base/activity-utils';

function model(bucket: string, category: string | null = null) {
  const component = Object.assign(Object.create(CommunityGroupsPopupComponent.prototype), {
    explore: () => bucket === 'explore',
    query: () => ({ filters: { bucket, category } }),
    i18n: { translate: (key: string) => key },
    store: { editor: () => null, error: () => null, counters: () => ({ hosting: 5, participation: 4, pending: 1, invitations: 0, trash: 2 }) }
  });
  return component.buildPopupModel();
}

describe('Group selector counters', () => {
  it('shows stored group cardinalities in every bucket including Trash', () => {
    const control = model('trash').toolbarControls[0];
    expect(control.trigger.counter).toBe(2);
    expect(control.items.map((item: {counter: number}) => item.counter)).toEqual([5, 4, 1, 0, 2]);
  });
  it('offers only Distance and Recent, with contextual defaults', () => {
    for (const bucket of ['hosting', 'participation', 'pending', 'invitations', 'explore']) {
      const sort = model(bucket).headerControls.find((control: { id: string }) => control.id === 'sort');
      expect(sort.items.map((item: { label: string }) => item.label)).toEqual(['distance', 'recent']);
      expect(sort.items.find((item: { checked: boolean }) => item.checked).id)
        .toBe(bucket === 'explore' ? 'distance' : 'updated');
    }
  });
  it('keeps category filtering only in the separate Explore popup, with no red aggregates', () => {
    const explore = model('explore');
    expect(explore.title).toBe('groups.explore');
    expect(explore.toolbarControls.map((control: { id: string }) => control.id)).toEqual(['category']);
    expect(explore.toolbarControls[0].trigger.counter).toBe(0);
    expect(explore.toolbarControls[0].items.every((item: { counter: number }) => item.counter === 0)).toBe(true);
    expect(model('hosting').toolbarControls.map((control: { id: string }) => control.id)).toEqual(['bucket', 'actions']);
  });
  it('mirrors Event palettes and moves Explore into the plus action menu', () => {
    const controls = model('hosting').toolbarControls;
    expect(controls[0].items.map((item: { id: string; palette: string }) => [item.id, item.palette]))
      .toEqual([['hosting', 'green'], ['participation', 'orange'], ['pending', 'amber'], ['invitations', 'violet'], ['trash', 'danger']]);
    expect(controls[1].trigger.icon).toBe('add');
    expect(controls[1].items.map((item: { id: string; palette: string }) => [item.id, item.palette]))
      .toEqual([['explore', 'violet'], ['create', 'green']]);
  });
  it('labels five-kilometre intervals by their inclusive lower boundary', () => {
    const labels = { dateUnavailable: '', weekPrefix: '' };
    expect(ActivityUtils.activityGroupLabel({ distanceMetersExact: 0 }, 'distance', labels)).toBe('0 km');
    expect(ActivityUtils.activityGroupLabel({ distanceMetersExact: 3200 }, 'distance', labels)).toBe('0 km');
    expect(ActivityUtils.activityGroupLabel({ distanceMetersExact: 4999 }, 'distance', labels)).toBe('0 km');
    expect(ActivityUtils.activityGroupLabel({ distanceMetersExact: 5000 }, 'distance', labels)).toBe('5 km');
    expect(ActivityUtils.activityGroupLabel({ distanceMetersExact: 5100 }, 'distance', labels)).toBe('5 km');
    expect(ActivityUtils.activityGroupLabel({ distanceMetersExact: 9999 }, 'distance', labels)).toBe('5 km');
    expect(ActivityUtils.activityGroupLabel({ distanceMetersExact: 10000 }, 'distance', labels)).toBe('10 km');
  });
});

describe('Community group SmartList', () => {
  const group: CommunityGroupSummary = {
    id: 'walks',
    ownerUserId: 'owner',
    ownerName: 'Alex Turner',
    ownerAvatarUrl: null,
    name: 'Walks',
    imageUrl: null,
    category: 'friends',
    visibility: 'public',
    hideMembers: false,
    createdAtIso: '2026-01-01',
    updatedAtIso: '2026-01-02',
    version: 1,
    role: 'Admin',
    membershipStatus: 'accepted',
    requestKind: null,
    organizerOnly: false,
    acceptedMembers: 3,
    pendingMembers: 1,
    activity: 2,
    distanceKm: 3
  };
  const discoverable = { ...group, role: null, membershipStatus: null };
  const snapshot = {
    settings: { enabled: true, autoApprove: false, delayMinutes: 0, categories: [] },
    counts: {},
    pendingCount: 7,
    revision: 3
  };
  afterEach(() => TestBed.resetTestingModule());

  async function setup(explore = false) {
    const store = {
      initialBucket: signal('hosting'),
      openUserId: signal('user'),
      editor: signal<any>(null),
      changed: signal<CommunityGroupSummary | null>(null),
      busy: signal(false),
      attentionDelta: signal<{ accountId: string; groupId: string; delta: number } | null>(null),
      error: signal(''),
      close: vi.fn(),
      openExplore: vi.fn(),
      closeExplore: vi.fn(),
      closeEditor: vi.fn(),
      members: vi.fn(),
      action: vi.fn(),
      counters: signal({ hosting: 1, participation: 4, invitations: 2, pending: 0, trash: 0 }),
      page: vi.fn().mockResolvedValue({ items: [explore ? discoverable : group], total: 1 }),
      sync: vi.fn().mockResolvedValue({ upserts: [group], removedIds: [] })
    };
    const unregister = vi.fn();
    const registerContext = vi.fn(() => unregister);
    const openProfileView = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: CommunityGroupsStore, useValue: store },
        { provide: WorkspaceProfileStore, useValue: { openProfileView } },
        { provide: ExplanationGuideService, useValue: { registerContext, popupOpen: signal(false) } },
        { provide: GroupWorkspaceContextService, useValue: { groupType: () => 'dating' } }
      ]
    });
    const moderation = TestBed.inject(ContentModerationStore);
    const fixture = TestBed.createComponent(CommunityGroupsPopupComponent);
    fixture.componentRef.setInput('explore', explore);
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
      expect(list.visibleItemByKey(group.id)).toBeTruthy();
    });
    const menu = (control: string, id: string) =>
      popup.popupModel().onMenuSelect({ control: { id: control }, itemSelect: { id } });
    return {
      fixture,
      render,
      store,
      popup,
      list,
      listNode,
      moderation,
      menu,
      registerContext,
      unregister,
      openProfileView
    };
  }

  it('renders the hosting list, sends card actions to the correct owners and opens the editor', async () => {
    const { fixture, render, store, popup, listNode, menu, registerContext, unregister, openProfileView } =
      await setup();
    expect(registerContext).toHaveBeenCalledWith('community.groups');
    expect(store.page).toHaveBeenCalledOnce();
    expect(store.page.mock.calls[0][0].filters).toEqual({ bucket: 'hosting', category: null });
    const card = fixture.debugElement.query(By.directive(InfoCardComponent));
    card.triggerEventHandler('mediaStartClick', {});
    expect(openProfileView).toHaveBeenCalledWith({ userId: 'owner' });
    card.triggerEventHandler('mediaEndClick', {});
    expect(store.members).toHaveBeenCalledWith(expect.objectContaining({ id: group.id }));
    card.triggerEventHandler('menuRequest', { sourceEvent: new MouseEvent('click') });
    listNode.triggerEventHandler('menuItemSelect', { id: 'edit', context: group });
    expect(store.action).toHaveBeenCalledWith('edit', group);
    menu('actions', 'explore');
    expect(store.openExplore).toHaveBeenCalledOnce();
    menu('sort', 'distance');
    expect(popup.query().sort).toBe('distance');
    menu('bucket', 'participation');
    expect(popup.query()).toEqual({ filters: { bucket: 'participation', category: null } });
    store.initialBucket.set('invitations');
    await render();
    expect(popup.query().filters.bucket).toBe('invitations');
    store.error.set('offline');
    expect(popup.popupModel().errorMessage).toBe('offline');
    menu('actions', 'create');
    expect(store.closeEditor).toHaveBeenCalledOnce();
    expect(store.error()).toBe('');
    expect(popup.popupModel().errorMessage).toBeNull();
    await render();
    expect(fixture.debugElement.query(By.directive(CommunityGroupEditorComponent))).toBeTruthy();
    store.editor.set(null);
    await render();
    popup.popupModel().onClose();
    expect(store.close).toHaveBeenCalledOnce();
    fixture.destroy();
    expect(unregister).toHaveBeenCalled();
  });

  it('keeps Explore filters independent and resets the category with All', async () => {
    const { store, popup, menu, registerContext, render } = await setup(true);
    expect(registerContext).toHaveBeenCalledWith('community.groups.explore');
    expect(store.page.mock.calls[0][0].filters.bucket).toBe('explore');
    menu('category', 'friends');
    store.initialBucket.set('trash');
    await render();
    expect(popup.query().filters).toEqual({ bucket: 'explore', category: 'friends' });
    expect(popup.popupModel().toolbarControls[0].trigger).toMatchObject({
      label: 'groups.category.friends',
      counter: 0
    });
    menu('actions', 'unknown');
    menu('unknown', 'all');
    expect(popup.query().filters.category).toBe('friends');
    menu('category', 'all');
    expect(popup.query().filters.category).toBeNull();
    popup.popupModel().onClose();
    expect(store.closeExplore).toHaveBeenCalledOnce();
    expect(store.close).not.toHaveBeenCalled();
  });

  it('refreshes only the group whose moderation revision changed', async () => {
    const { list, moderation, render, fixture } = await setup();
    const patch = vi.spyOn(list, 'patchVisibleItemByKey');
    moderation.apply(snapshot, 'other');
    await render();
    patch.mockClear();
    moderation.apply(snapshot, group.id);
    await render();
    expect(patch).toHaveBeenCalledExactlyOnceWith(group.id, expect.any(Function));
    expect(list.visibleItemByKey(group.id).eagerDetail).toMatchObject({
      moderationPending: 7,
      activity: 9
    });
    fixture.destroy();
    moderation.apply({ ...snapshot, revision: 5 }, group.id);
    expect(patch).toHaveBeenCalledOnce();
  });

  it('uses the same sort, revision and tail in both the list and the delta request', async () => {
    const { store, popup, moderation } = await setup();
    const { groupBy, trackBy, sortable, pollDelta, menuItems } = popup.config;
    const controller = new AbortController();
    const context = { signal: controller.signal };
    const query = { filters: { bucket: 'hosting', category: 'friends' }, pageSize: 10, sort: 'updated' };
    const page: any = await firstValueFrom(popup.loadPage(query, context));
    const card = page.items[0];
    expect(store.page).toHaveBeenLastCalledWith(query, context.signal);
    expect(trackBy(0, card)).toBe(group.id);
    expect(groupBy(card)).toBe(card.groupLabel);
    expect(groupBy({})).toBe('');
    expect(sortable.sortKey(card, 0, query)).toEqual([1, -Date.parse(group.updatedAtIso), group.id]);
    expect(sortable.sortKey({ id: 'myscoutee-work' }, 0, query)).toEqual([0, NaN, 'myscoutee-work']);
    expect(sortable.sortKey(card, 0, {})).toEqual([1, 3000, group.id]);
    expect(sortable.sortKey({ id: 'myscoutee-work' }, 0, {})).toEqual([
      0,
      Number.MAX_SAFE_INTEGER,
      'myscoutee-work'
    ]);
    expect(pollDelta.position(card)).toBe(group.id);
    expect(pollDelta.revision(card)).toBe(JSON.stringify(card.eagerDetail));
    expect(pollDelta.revision({ eagerDetail: { revision: 'v1' } })).toBe('v1');
    const knownItems = [{ id: group.id, revision: 1 }];
    const delta: any = await firstValueFrom(
      pollDelta.load(query, { knownItems, loadedTail: card }, context)
    );
    expect(store.sync).toHaveBeenCalledWith(
      {
        bucket: 'hosting',
        category: 'friends',
        sort: 'updated',
        limit: 10,
        knownItems: [{ id: group.id, revision: '1' }],
        tailId: group.id
      },
      context.signal
    );
    expect(delta.upserts[0].groupLabel).toBe(card.groupLabel);
    const base = { ...group, id: 'myscoutee-work', moderationPending: 2, moderationQueueRevision: 4 };
    store.sync.mockResolvedValueOnce({ upserts: [base] });
    const legacy: any = await firstValueFrom(pollDelta.load({ pageSize: 5 }, { knownItems: [] }));
    expect(store.sync).toHaveBeenLastCalledWith(
      expect.objectContaining({ bucket: 'hosting', tailId: null }),
      undefined
    );
    expect(legacy.upserts[0].id).toBe(base.id);
    const distance: any = await firstValueFrom(popup.loadPage({ pageSize: 10 }));
    expect(distance.items[0].groupLabel).toBe('0 km');
    expect(menuItems({})).toEqual([]);
    moderation.apply(snapshot, group.id);
    expect(menuItems({ item: card }).length).toBeGreaterThan(0);
  });

  it('keeps the active account and changes only the matching member counter', async () => {
    const { store, list, render } = await setup();
    const patch = vi.spyOn(list, 'patchVisibleItemByKey');
    const change = { accountId: 'other', groupId: group.id, delta: 3 };
    store.attentionDelta.set(change);
    await render();
    expect(patch).not.toHaveBeenCalled();
    store.attentionDelta.set({ ...change, accountId: 'user' });
    await render();
    expect(list.visibleItemByKey(group.id).eagerDetail).toMatchObject({ activity: 5, membersActivity: 3 });
    store.attentionDelta.set({ ...change, accountId: 'user', delta: -20 });
    await render();
    expect(list.visibleItemByKey(group.id).eagerDetail).toMatchObject({ activity: 0, membersActivity: 0 });
  });

  it('reconciles membership, category and publication changes in the Explore window by group ID', async () => {
    const { popup, store, list, menu, render } = await setup(true);
    menu('category', 'friends');
    await render();
    const remove = vi.spyOn(list, 'removeVisibleItemByIdentity');
    const insert = vi.spyOn(list, 'reinsertVisibleItem');
    const patch = vi.spyOn(list, 'patchVisibleItemByKey');
    for (const change of [
      { lifecycleStatus: 'deleted' },
      { category: 'work' },
      { membershipStatus: 'accepted' },
      { lifecycleStatus: 'under-review' },
      { ownerUserId: 'user' },
      { visibility: 'invitation' },
      { moderationStatus: 'rejected' }
    ] as Partial<CommunityGroupSummary>[]) {
      store.changed.set({ ...discoverable, ...change });
      await render();
      expect(remove).toHaveBeenLastCalledWith(group.id);
      remove.mockClear();
    }
    expect(insert).not.toHaveBeenCalled();
    store.changed.set({ ...discoverable, moderationStatus: 'accepted' });
    await render();
    expect(insert).toHaveBeenCalledOnce();
    store.changed.set({ ...discoverable, name: 'New walks' });
    await render();
    expect(patch).toHaveBeenLastCalledWith(group.id, expect.any(Function));
    expect(list.visibleItemByKey(group.id).title).toBe('New walks');
    expect(popup.query().filters.category).toBe('friends');
  });

  it('keeps placeholder rows intact until the group details are ready', async () => {
    const { store, list, moderation, render } = await setup();
    const card = { id: group.id };
    list.replaceVisibleItems([card], { total: 1 });
    moderation.apply(snapshot, group.id);
    store.attentionDelta.set({ accountId: 'user', groupId: group.id, delta: 2 });
    await render();
    expect(list.visibleItemByKey(group.id)).toEqual(card);
  });
});
