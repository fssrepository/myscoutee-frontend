import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogStore } from '@fssrepository/myscoutee-components';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { POPUP_ADAPTERS } from '../../popup-adapter-loaders';
import { ActivityInvitePopupStore } from '../activity/activity-invite-popup.store';
import { CommunityGroupChangesStore } from './community-group-changes.store';
import { GroupWorkspaceStore } from './group-workspace.store';
import { GroupWorkspaceContextService } from '../../../../core/base/services/groups/group-workspace-context.service';
import { CommunityGroupsService } from '../../../../core/base/services/groups/community-groups.service';
import { ActivityMembersService } from '../../../../core/base/services/events/activity-members.service';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { MemberMenuStore } from '../app/member-menu.store';
import type { CommunityGroup } from '../../../../core/contracts/groups/community-group.interface';
import { describe, expect, it, vi } from 'vitest';
import { CommunityGroupsStore } from './community-groups.store';

describe('Group list and workspace counter synchronization', () => {
  function setup() {
    const refresh = vi.fn().mockResolvedValue(undefined);
    const apply = vi.fn();
    const response = { context: { workspaces: [], hosting: 2 }, upserts: [], removedIds: [], total: 2 };
    const store = Object.assign(Object.create(CommunityGroupsStore.prototype), {
      openUserId: vi.fn(() => 'account'), changes: { revision: vi.fn(() => 1) },
      service: { page: vi.fn().mockResolvedValue(response), sync: vi.fn().mockResolvedValue(response) }, workspaces: { beginRefresh: () => apply, refresh }
    });
    return { store, refresh, response, apply };
  }

  it('refreshes aggregate attention even when the visible bucket has no changed cards', async () => {
    const { store, refresh, response, apply } = setup();
    expect(await store.sync({ bucket: 'explore', knownItems: [], limit: 10, tailId: null })).toBe(response);
    expect(apply).toHaveBeenCalledExactlyOnceWith(response.context);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('applies the first page without a second request or a refresh on pagination', async () => {
    const { store, refresh, response, apply } = setup();
    await store.page({});
    await store.page({ cursor: '5' });
    expect(apply).toHaveBeenCalledExactlyOnceWith(response.context);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('does not publish a poll result superseded by an account switch or mutation', async () => {
    for (const invalidation of ['account', 'mutation']) {
      const { store, refresh, apply } = setup();
      if (invalidation === 'account') store.openUserId.mockReturnValueOnce('account').mockReturnValue('other');
      else store.changes.revision.mockReturnValueOnce(1).mockReturnValue(2);
      await expect(store.sync({ bucket: 'hosting', knownItems: [], limit: 10, tailId: null }))
        .rejects.toMatchObject({ name: 'AbortError' });
      expect(apply).not.toHaveBeenCalled();
      expect(refresh).not.toHaveBeenCalled();
    }
  });
});

describe('Community group popup', () => {
  const group: CommunityGroup = {
    id: 'group', name: 'Group', groupType: 'dating', category: 'friends',
    role: 'Member', membershipStatus: 'accepted', requestKind: null, ownerUserId: 'owner', ownerName: 'Owner',
    ownerAvatarUrl: null, description: '', imageUrl: null, visibility: 'public', hideMembers: false,
    createdAtIso: '', updatedAtIso: '', version: 1, organizerOnly: false, acceptedMembers: 2, pendingMembers: 1,
    activity: 1, distanceKm: null, policy: { workspace: true, enabled: false, requiredFields: [] }
  };
  const admin = { ...group, role: 'Admin' } as const;
  const invitation = { ...group, membershipStatus: 'pending', requestKind: 'invite' } as const;
  const publicGroup = { ...group, membershipStatus: null, role: null };
  const query = { page: 0, pageSize: 5 };
  const poll = { bucket: 'hosting' as const, knownItems: [], limit: 5, tailId: null };

  function setup() {
    const activeUserId = signal('me');
    const getUserProfile = vi.fn().mockReturnValue({ name: 'Alex', initials: 'A' });
    const service = {
      detail: vi.fn().mockResolvedValue(group), save: vi.fn().mockResolvedValue(admin),
      report: vi.fn(), join: vi.fn().mockResolvedValue(group), sync: vi.fn().mockResolvedValue({}),
      page: vi.fn().mockResolvedValue({ items: [], total: 0 })
    };
    const dialog = vi.fn();
    const refresh = vi.fn();
    const share = vi.fn();
    const navigate = vi.fn();
    const apply = vi.fn();
    const applyMemberAction = vi.fn();
    const index = new Map([[group.id, { profileId: 'profile' }]]);
    const load = vi.fn().mockResolvedValue({ ContentModerationPopupComponent: class {} });
    TestBed.configureTestingModule({ providers: [
      { provide: POPUP_ADAPTERS, useValue: { load } },
      { provide: ActivityInvitePopupStore, useValue: { openExternalInvitePopup: share } },
      { provide: DialogStore, useValue: { open: dialog } },
      { provide: I18nService, useValue: { translateParams: (key: string) => key } },
      { provide: CommunityGroupsService, useValue: service },
      { provide: ActivityMembersService, useValue: { applyMemberAction } },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserId, getActiveUserId: activeUserId, getUserProfile } },
      { provide: MemberMenuStore, useValue: { requestActivitiesNavigation: navigate } },
      { provide: GroupWorkspaceStore, useValue: { workspaceIndex: () => index, refresh, beginRefresh: () => apply } }
    ] });
    const store = TestBed.inject(CommunityGroupsStore);
    const changes = TestBed.inject(CommunityGroupChangesStore);
    const workspace = TestBed.inject(GroupWorkspaceContextService);
    const confirm = (details = '') => dialog.mock.lastCall![0].onConfirm(details);
    store.open();
    TestBed.tick();
    return { store, service, changes, workspace, activeUserId, getUserProfile, share, navigate, dialog,
      confirm, refresh, apply, applyMemberAction, index, load };
  }
  afterEach(() => TestBed.resetTestingModule());

  it('keeps the active account and product when moving between the list and Explore', () => {
    const { store, changes, activeUserId, workspace } = setup();
    store.open('explore');
    expect(store.exploreOpen()).toBe(true);
    expect(store.initialBucket()).toBe('hosting');
    store.closeExplore();
    expect(store.exploreOpen()).toBe(false);
    expect(store.changed()).toBeNull();
    changes.publish('other', group);
    expect(store.changed()).toBeNull();
    changes.publish('me', { ...group, groupType: 'work' });
    expect(store.changed()).toBeNull();
    changes.publish('me', group);
    expect(store.changed()).toBe(group);
    store.openExplore();
    workspace.accountUserId.set('me');
    activeUserId.set('other');
    TestBed.tick();
    expect(store.openUserId()).toBeNull();
    expect(store.exploreOpen()).toBe(false);
  });

  it('aborts closed lists before sending requests or applying a late page', async () => {
    const { store, service, apply, navigate } = setup();
    expect(await store.sync(poll)).toEqual({});
    expect(await store.page(query)).toEqual({ items: [], total: 0 });
    const late = store.page(query);
    store.close();
    await expect(late).rejects.toMatchObject({ name: 'AbortError' });
    await expect(store.page(query)).rejects.toMatchObject({ name: 'AbortError' });
    await expect(store.sync(poll)).rejects.toMatchObject({ name: 'AbortError' });
    expect(service.page).toHaveBeenCalledTimes(2);
    expect(service.sync).toHaveBeenCalledOnce();
    expect(apply).not.toHaveBeenCalled();
    await store.action('view', group);
    await store.save({ ...group, userId: 'me' });
    store.members(group);
    expect(navigate).not.toHaveBeenCalled();
    expect(service.detail).not.toHaveBeenCalled();
    expect(service.save).not.toHaveBeenCalled();
  });

  it.each([[admin, 'hosting'], [invitation, 'invitations'], [group, 'participation']] as const)(
    'opens a notification in the corresponding bucket for %o', async (value, bucket) => {
      const { store, service, navigate } = setup();
      service.detail.mockResolvedValue(value);
      await store.openInvitation(group.id);
      expect(store.initialBucket()).toBe(bucket);
      expect(store.changed()).toBe(value);
      expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ ownerId: group.id, canManage: value === admin }));
    });

  it('keeps hidden and takeover rosters closed and ignores late invitations', async () => {
    const { store, service, navigate } = setup();
    store.members({ ...invitation, hideMembers: true });
    service.detail.mockResolvedValueOnce({ ...group, canTakeOver: true });
    await store.openInvitation(group.id);
    const late = store.openInvitation(group.id);
    store.close();
    await late;
    expect(navigate).not.toHaveBeenCalled();
    service.detail.mockRejectedValueOnce(new Error('gone'));
    await store.openInvitation(group.id);
    expect(store.error()).toBe('gone');
  });

  it('uses the viewer from the roster summary and ignores callbacks after closing', async () => {
    const { store, service, navigate, refresh } = setup();
    store.members(admin);
    const update = navigate.mock.calls[0][0].onMembersChanged;
    update([], undefined, {}, undefined);
    expect(refresh).toHaveBeenCalledOnce();
    expect(service.detail).not.toHaveBeenCalled();
    update([], undefined, {}, 'me');
    await Promise.resolve();
    expect(service.detail).toHaveBeenCalledWith('me', group.id);
    expect(store.changed()).toBe(group);
    expect(refresh).toHaveBeenCalledTimes(2);
    service.detail.mockRejectedValueOnce('offline');
    update([], undefined, {}, 'me');
    await Promise.resolve();
    expect(store.error()).toBe('groups.error');
    update([], undefined, {}, 'me');
    store.close();
    update([], undefined, {}, 'me');
    await Promise.resolve();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(service.detail).toHaveBeenCalledTimes(3);
  });

  it('discards older editor reads, including failures, and keeps the selected mode', async () => {
    const { store, service } = setup();
    const first = store.action('view', group);
    expect(store.editor()).toMatchObject({ loading: true, readOnly: true });
    const edit = store.action('edit', group);
    expect(service.detail.mock.calls[0][2].aborted).toBe(true);
    await Promise.all([first, edit]);
    expect(store.editor()).toEqual({ readOnly: false, group });
    service.detail.mockRejectedValueOnce(new Error('stale'));
    const stale = store.action('edit', group);
    store.closeEditor();
    await stale;
    expect(store.error()).toBe('');
    service.detail.mockRejectedValueOnce(new Error('deleted'));
    await store.action('view', group);
    expect(store.editor()).toBeNull();
    expect(store.error()).toBe('deleted');
    await store.action('view', group);
    expect(store.editor()).toEqual({ readOnly: true, group });
  });

  it('saves once for the current account and ignores results after closing', async () => {
    const { store, service, refresh } = setup();
    const value = { ...group, userId: 'profile' };
    service.save.mockRejectedValueOnce(new Error('offline'));
    await store.save(value);
    expect(store.error()).toBe('offline');
    const save = store.save(value);
    await store.save(value);
    await save;
    expect(service.save).toHaveBeenCalledTimes(2);
    expect(service.save).toHaveBeenLastCalledWith({ ...value, userId: 'me' });
    expect(store.changed()).toBe(admin);
    expect(store.busy()).toBe(false);
    const late = store.save(value);
    store.close();
    await late;
    expect(refresh).toHaveBeenCalledOnce();
    service.save.mockRejectedValueOnce(new Error('stale'));
    store.open();
    const failure = store.save(value);
    store.close();
    await failure;
    expect(store.error()).toBe('');
  });

  it('shares the selected group and restricts moderation to an accepted admin with a profile', async () => {
    const { store, share, load, index, getUserProfile } = setup();
    await store.action('share', admin);
    expect(share).toHaveBeenCalledWith('community', group.id, group.name, 'me');
    await store.action('moderation', group);
    await store.action('moderation', { ...admin, membershipStatus: 'pending' });
    expect(load).not.toHaveBeenCalled();
    await store.action('moderation', { ...admin, id: 'missing' });
    expect(store.error()).toBe('groups.forbidden');
    getUserProfile.mockReturnValueOnce(null);
    await store.action('moderation', admin);
    expect(load).not.toHaveBeenCalled();
    await store.action('moderation', admin);
    expect(store.moderationContext()?.actor).toMatchObject({ id: index.get(group.id)?.profileId, images: [] });
    getUserProfile.mockReturnValue({ images: ['image'] });
    await store.action('moderation', admin);
    expect(store.moderationContext()?.actor.images).toEqual(['image']);
    const late = store.action('moderation', admin);
    store.close();
    await late;
    expect(store.moderationContext()).toBeNull();
  });

  it('never sends a confirmation from an old popup as another account', async () => {
    const { store, dialog, service, activeUserId, confirm } = setup();
    await store.action('unavailable', group);
    await store.action('join', group);
    expect(dialog).not.toHaveBeenCalled();
    await store.action('report', group);
    expect(dialog.mock.calls[0][0].input.maxLength).toBe(2000);
    await confirm('details');
    expect(service.report).toHaveBeenCalledWith('me', group.id, 'details');
    await store.action('join', publicGroup);
    activeUserId.set('other');
    TestBed.tick();
    store.open();
    await confirm();
    expect(service.join).not.toHaveBeenCalled();
  });

  it('retries a failed join once and ignores a pending result after closing', async () => {
    const { store, service, confirm } = setup();
    await store.action('join', publicGroup);
    service.join.mockRejectedValueOnce(new Error('full'));
    await expect(confirm()).rejects.toThrow('full');
    expect(store.error()).toBe('full');
    const pending = confirm();
    await confirm();
    await pending;
    expect(service.join).toHaveBeenCalledTimes(2);
    expect(store.changed()).toEqual(group);
    service.join.mockResolvedValueOnce(admin);
    const late = confirm();
    store.close();
    await late;
    store.open();
    expect(store.changed()).toEqual(group);
  });

  it.each([
    ['restore', { ...group, membershipStatus: 'blocked' }, 'restore-blocked'],
    ['restore', { ...group, membershipStatus: 'deleted', canRestoreGroup: true }, 'restore-group'],
    ['restore', { ...group, membershipStatus: 'deleted' }, 'restore'],
    ['accept', invitation, 'accept'], ['remove', group, 'remove'],
    ['take-over', { ...group, canTakeOver: true }, 'take-over']
  ] as const)('confirms %s with the right membership command for %o', async (action, value, key) => {
    const { store, applyMemberAction, dialog, refresh, confirm } = setup();
    await store.action(action, value);
    expect(dialog.mock.lastCall![0].title).toBe('groups.confirm.' + key + '.title');
    await confirm();
    expect(applyMemberAction).toHaveBeenCalledWith({ ownerType: 'community', ownerId: group.id }, 'me', action);
    expect(refresh).toHaveBeenCalledOnce();
    const late = confirm();
    store.close();
    await late;
    expect(refresh).toHaveBeenCalledOnce();
  });
});
