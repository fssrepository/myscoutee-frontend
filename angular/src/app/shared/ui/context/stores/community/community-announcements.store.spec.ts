import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogStore } from '@fssrepository/myscoutee-components';
import { CommunityAnnouncementsStore } from './community-announcements.store';
import { ActivityStore } from '../activity/activity.store';
import { ActivitiesPopupStore } from '../activity/activities-popup.store';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { GroupWorkspaceContextService } from '../../../../core/base/services/groups/group-workspace-context.service';
import { CommunityAnnouncementsService } from '../../../../core/base/services/community/community-announcements.service';
import type { CommunityAnnouncement } from '../../../../core/contracts/community/community-announcement.interface';

describe('Community announcement entry', () => {
  const item = { id: 'announcement', communityId: 'community-test', status: 'published' } as CommunityAnnouncement;
  let store: CommunityAnnouncementsStore;
  let workspace: GroupWorkspaceContextService;
  let open: ReturnType<typeof vi.fn>;
  const detail = vi.fn();
  const api = { detail, save: vi.fn(), page: vi.fn(), action: vi.fn() };
  const dialogs = { open: vi.fn() };
  const activity = { patchUserCounterOverrides: vi.fn(), getUserCounterOverrides: vi.fn() };
  const profile = signal<any>(null);
  const draft = { ...item, userId: 'original' };
  beforeEach(() => {
    vi.clearAllMocks();
    profile.set(null);
    api.save.mockResolvedValue(item);
    api.action.mockResolvedValue(item);
    open = vi.fn();
    detail.mockReset().mockResolvedValue(item);
    TestBed.configureTestingModule({ providers: [
      { provide: ActivityStore, useValue: activity },
      { provide: ActivitiesPopupStore, useValue: { openEventChat: open } },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserId: signal('member'), activeUserProfile: profile } },
      { provide: CommunityAnnouncementsService, useValue: api },
      { provide: DialogStore, useValue: dialogs }
    ] });
    workspace = TestBed.inject(GroupWorkspaceContextService);
    workspace.active.set({ groupType: 'community', groupId: 'community-test', profileId: 'member', name: 'Group', role: 'Member', activity: 0, policy: {} } as any);
    store = TestBed.inject(CommunityAnnouncementsStore);
    TestBed.tick();
  });
  afterEach(() => TestBed.resetTestingModule());
  it('uses the base Voting home and switches to people only for opted-in subgroups', () => {
    const active = workspace.active()!;
    workspace.active.set({...active, groupId: 'myscoutee-community'});
    expect(store.groupId()).toBe('myscoutee-community');
    expect(workspace.votingHome()).toBe(true);
    workspace.active.set({...active, policy: {...active.policy, memberMatching: true}});
    expect(store.groupId()).toBe('');
    expect(workspace.votingHome()).toBe(false);
    workspace.active.set(null);
    expect(workspace.votingHome()).toBe(false);
  });
  it('opens synchronously with the load request, without injecting a transport service or awaiting local delay', () => {
    expect(store.feedback(item)).toBeUndefined();
    expect(open).toHaveBeenCalledOnce();
    expect(open.mock.calls[0][0]).toMatchObject({ chatId: 'c-moderation-group-member', serviceChat: { announcementId: 'announcement', serviceContext: 'groupSupport' } });
    expect(store.error()).toBe('');
    expect(open.mock.calls[0][0].parentZIndex).toBeNull();
  });
  it('opens the referenced announcement in the same read-only view as the Home card', async () => {
    await store.openReference(item.id);
    expect(detail).toHaveBeenCalledExactlyOnceWith('member', item.id);
    expect(store.editor()).toEqual({ value: item, readOnly: true });
    store.closeEditor();
    expect(store.editor()).toBeNull();
  });
  it('opens immediately after workspace selection and ignores the previous workspace response', async () => {
    const pending = store.openReference(item.id);
    const next = { ...item, communityId: 'other', id: 'notice' };
    workspace.active.update(value => ({ ...value!, groupId: 'other' }));
    detail.mockResolvedValueOnce(next);
    await store.openReference(next.id);
    await pending;
    TestBed.tick();
    expect(store.editor()).toEqual({ value: next, readOnly: true });
  });
  it('ignores a mismatched community and skips references outside a community', async () => {
    detail.mockResolvedValueOnce({ ...item, communityId: 'other' });
    await store.openReference(item.id);
    expect(store.editor()).toBeNull();
    workspace.active.set(null);
    await store.openReference(item.id);
    expect(detail).toHaveBeenCalledOnce();
    expect(store.editor()).toBeNull();
  });
  it('does not open for an admin, draft or another workspace', () => {
    store.feedback({ ...item, status: 'draft' });
    store.feedback({ ...item, communityId: 'another' });
    workspace.active.update(value => ({ ...value!, role: 'Admin' }));
    store.feedback(item);
    expect(open).not.toHaveBeenCalled();
  });

  it('merges card updates and respects a zero vote count after saving', async () => {
    expect(store.menuCounters()).toEqual({});
    profile.set({ activities: { menuCounters: { votes: 2, notices: 1 } } });
    activity.getUserCounterOverrides.mockReturnValueOnce({ menuCounters: { votes: 1 } });
    expect(store.menuCounters()).toEqual({ votes: 1, notices: 1 });
    api.save.mockResolvedValueOnce({ ...item, votesCount: 0, menuCounters: { notices: 2 } });
    store.edit();
    await Promise.all([store.save(draft), store.save(draft)]);
    expect(api.save).toHaveBeenCalledExactlyOnceWith({ ...draft, userId: 'member' });
    expect(activity.patchUserCounterOverrides).toHaveBeenCalledExactlyOnceWith('member', {
      menuCounters: { votes: 0, notices: 2 }
    });
    expect(store.editor()).toBeNull();
    expect(store.changed()?.id).toBe(item.id);
  });
  it('loads one scoped page and aborts when its group disappears', async () => {
    const query = {
      page: 0,
      pageSize: 5,
      filters: { communityId: 'other', status: 'published' as const }
    };
    const signal = new AbortController().signal;
    const result = { items: [item] };
    api.page.mockResolvedValue(result);
    expect(await store.page(query, signal)).toBe(result);
    expect(api.page).toHaveBeenCalledWith(
      'member',
      { ...query, filters: { ...query.filters, communityId: item.communityId } },
      signal
    );
    const late = store.page(query);
    workspace.active.set(null);
    await expect(late).rejects.toMatchObject({ name: 'AbortError' });
    await expect(store.page(query)).rejects.toMatchObject({ name: 'AbortError' });
    expect(api.page).toHaveBeenCalledTimes(2);
    store.feedback(item);
    expect(open).not.toHaveBeenCalled();
  });
  it('keeps the voting view and applies a confirmed ballot once', async () => {
    const voted = { ...item, myBallot: 'yes' };
    api.action.mockResolvedValueOnce(voted);
    store.viewVoting(item);
    await store.command(item, 'vote', 'yes', 'green');
    const config = dialogs.open.mock.calls[0][0];
    expect(config).toMatchObject({
      confirmLabel: 'announcement.choice.yes',
      confirmPalette: 'green',
      warningMessage: 'announcement.vote.final'
    });
    const committed = config.onConfirm();
    await expect(config.onConfirm()).rejects.toThrow('announcement.changed');
    await committed;
    expect(api.action).toHaveBeenCalledExactlyOnceWith(item.id, {
      userId: 'member',
      version: item.version,
      action: 'vote',
      choice: 'yes'
    });
    expect(store.editor()).toEqual({ value: voted, readOnly: true, view: 'voting' });
    expect(store.changed()).toBe(voted);
  });
  it('keeps the current document on a different row action and rejects old confirmations', async () => {
    const other = { ...item, id: 'another' };
    store.edit(other, true);
    await store.command(item, 'trash');
    const config = dialogs.open.mock.calls[0][0];
    expect(config).toMatchObject({ confirmLabel: 'announcement.action.trash', warningMessage: null });
    await config.onConfirm();
    expect(store.editor()?.value).toBe(other);
    store.closeEditor();
    await expect(config.onConfirm()).rejects.toThrow('announcement.changed');
    expect(api.action).toHaveBeenCalledOnce();
  });
  it('reports a failed confirmation and allows retry', async () => {
    api.action.mockRejectedValueOnce(new Error('announcement.changed'));
    await store.command(item, 'close');
    const confirm = dialogs.open.mock.calls[0][0].onConfirm;
    await expect(confirm()).rejects.toThrow('announcement.changed');
    expect(store.error()).toBe('announcement.changed');
    await confirm();
    expect(store.error()).toBe('');
    expect(store.changed()).toBe(item);
    api.save.mockRejectedValueOnce(null).mockRejectedValueOnce(new Error('other'));
    await store.save(draft);
    expect(store.error()).toBe('announcement.failed');
    await store.save(draft);
    expect(store.error()).toBe('announcement.failed');
  });
  it('ignores a failed reference after dismissal', async () => {
    detail.mockRejectedValueOnce(new Error());
    const pending = store.openReference(item.id);
    store.closeEditor();
    await pending;
    expect(store.error()).toBe('');
  });
  it('keeps a new draft when an earlier reference resolves', async () => {
    const pending = store.openReference(item.id);
    store.edit();
    await pending;
    expect(store.editor()).toEqual({ value: null, readOnly: false });
  });
  it('does not close a newer ballot on a late save', async () => {
    store.edit(item);
    const pending = store.save(draft);
    store.viewVoting(item);
    await pending;
    expect(store.editor()?.view).toBe('voting');
  });
  it('does not apply counters after a workspace change before the effect runs', async () => {
    const pending = store.save(draft);
    workspace.active.update(current => ({ ...current!, groupId: 'other' }));
    await pending;
    expect(activity.patchUserCounterOverrides).not.toHaveBeenCalled();
  });
});
