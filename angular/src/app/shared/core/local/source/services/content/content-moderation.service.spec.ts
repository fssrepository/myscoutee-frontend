import { TestBed } from '@angular/core/testing';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalContentModerationRepository } from '../../repositories/content/content-moderation.repository';
import { LocalAssetsService } from '../assets/assets.service';
import { LocalEventsService } from '../events/events.service';
import { LocalPhotoFeedRepository } from '../../repositories/content/photo-feed.repository';
import { LocalCommunityGroupsService } from '../groups/community-groups.service';
import { LocalCommunityGroupsRepository } from '../../repositories/groups/community-groups.repository';
import { LocalAdminModerationService } from './admin-moderation.service';
import { LocalContentModerationService } from './content-moderation.service';

describe('Local moderation aggregate request', () => {
  it('reads the complete owner detail while one outer delay is pending', async () => {
    let releaseDelay!: () => void;
    const detail = { id: 'group-a', role: 'Admin', membershipStatus: 'accepted' };
    const service = Object.assign(Object.create(LocalContentModerationService.prototype), {
      waitForRouteDelay: vi.fn(() => new Promise<void>(resolve => { releaseDelay = resolve; })),
      repository: { whenReady: vi.fn(), state: () => ({ pendingMessages: [] }) },
      users: { queryUserById: () => ({ id: 'admin' }) },
      groupRecords: { find: () => ({ id: 'group-a', ownerUserId: 'admin' }) },
      groups: { readDetail: vi.fn().mockResolvedValue(detail), detail: vi.fn() }
    });
    let published = false;
    const request = service.detail('admin', 'group:group-a').then((value: unknown) => { published = true; return value; });
    await vi.waitFor(() => expect(service.groups.readDetail).toHaveBeenCalledWith('admin', 'group-a'));
    expect(published).toBe(false);
    expect(service.waitForRouteDelay).toHaveBeenCalledExactlyOnceWith('/admin/content-moderation', undefined);
    expect(service.groups.detail).not.toHaveBeenCalled();
    releaseDelay();
    expect(await request).toEqual(detail);
  });
});

describe('LocalContentModerationService', () => {
  const request = { adminUserId: 'admin', commandId: 'cmd', expectedVersion: 1, status: 'accepted' as const, message: '' };
  const query = { page: 0, pageSize: 20 };
  const settings = { enabled: true, autoApprove: false, delayMinutes: 0, categories: [] };
  const work = 'myscoutee-work';

  function setup() {
    const profile = { id: 'moderator', name: 'Group admin', initials: 'GA' };
    const users = { queryUserById: vi.fn().mockReturnValue({ accountUserId: 'account' }) };
    const groups = { readDetail: vi.fn().mockResolvedValue({ role: 'Admin', membershipStatus: 'accepted' }),
      resolveWorkspace: vi.fn().mockResolvedValue({ profile }) };
    const repository = {
      whenReady: vi.fn(), page: vi.fn(), item: vi.fn(), decide: vi.fn(),
      snapshot: vi.fn().mockReturnValue({ revision: 1 }), saveSettings: vi.fn(),
      state: vi.fn().mockReturnValue({}), acknowledgeMessage: vi.fn()
    };
    const support = { sendSupportMessage: vi.fn() };
    const feed = { find: vi.fn() };
    const events = { readEventDetailById: vi.fn().mockResolvedValue({ id: 'event' }) };
    const assets = { readOwnedAssetDetailById: vi.fn().mockResolvedValue({ id: 'asset' }) };
    const waitForRouteDelay = vi.fn();
    TestBed.configureTestingModule({ providers: [
      { provide: LocalContentModerationRepository, useValue: repository },
      { provide: LocalAssetsService, useValue: assets },
      { provide: LocalEventsService, useValue: events },
      { provide: LocalPhotoFeedRepository, useValue: feed },
      { provide: LocalCommunityGroupsService, useValue: groups },
      { provide: LocalCommunityGroupsRepository, useValue: { find: vi.fn() } },
      { provide: WorkspaceUsersRepository, useValue: users },
      { provide: LocalAdminModerationService, useValue: support },
      { provide: RouteDelayService, useValue: { waitForRouteDelay } }
    ] });
    return { service: TestBed.inject(LocalContentModerationService), users, groups, repository, support, feed, events, assets, waitForRouteDelay };
  }

  it('resolves group moderators through their account and records the group profile', async () => {
    const { service, users, repository, groups, waitForRouteDelay } = setup();
    repository.item.mockReturnValue({ workspaceGroupId: 'g' });
    await service.decide('feed:x', request, undefined, 'g');
    expect(users.queryUserById).toHaveBeenCalledOnce();
    expect(groups.readDetail).toHaveBeenCalledWith('account', 'g');
    expect(groups.resolveWorkspace).toHaveBeenCalledWith('account', 'g');
    expect(repository.decide).toHaveBeenCalledWith('feed:x', { ...request, adminUserId: 'moderator' },
      expect.objectContaining({ id: 'moderator', images: [] }));
    expect(waitForRouteDelay).toHaveBeenCalledExactlyOnceWith('/groups', undefined, 'Request aborted.');
    users.queryUserById.mockReturnValue(undefined);
    groups.readDetail.mockResolvedValueOnce({ role: 'Member' }).mockResolvedValueOnce({ role: 'Admin', membershipStatus: 'pending' });
    await expect(service.snapshot('admin', 'g')).rejects.toThrow('groups.forbidden');
    await expect(service.snapshot('admin', 'g')).rejects.toThrow('groups.forbidden');
    expect(groups.readDetail).toHaveBeenCalledWith('admin', 'g');
  });

  it('restricts group categories and validates integer delays on the same route', async () => {
    const { service, repository } = setup();
    await expect(service.page('admin', 'group', 'under-review', query, 'g')).rejects.toThrow('moderation.changed');
    await service.page('admin', 'asset', 'accepted', query, 'g');
    await service.page('admin', 'all', 'accepted', query);
    expect(repository.page).toHaveBeenCalledTimes(2);
    await expect(service.settings('admin', 2, { ...settings, categories: ['group'] }, 'g')).rejects.toThrow('moderation.invalidSettings');
    for (const delayMinutes of [-1, 0.5, 43201]) {
      await expect(service.settings('admin', 2, { ...settings, delayMinutes })).rejects.toThrow('moderation.invalidSettings');
    }
    await service.settings('admin', 2, { ...settings, categories: ['feed'], delayMinutes: 43200 }, 'g');
    expect(repository.saveSettings).toHaveBeenCalledOnce();
  });

  it('uses the base admin directly and does not resolve a second profile', async () => {
    const { service, users, repository, groups } = setup();
    users.queryUserById.mockReturnValue({ id: 'admin', admin: true, workspaceGroupId: work });
    repository.item.mockReturnValue({ category: 'group', sourceId: 'club', ownerUserId: 'owner', workspaceGroupId: work });
    await service.page('admin', 'group', 'accepted', query, work);
    await service.settings('admin', 2, { ...settings, categories: ['group'] }, work);
    await service.detail('admin', 'group:club', work);
    expect(groups.readDetail).toHaveBeenCalledExactlyOnceWith('owner', 'club');
    await service.decide('group:club', request, undefined, work);
    expect(repository.decide).toHaveBeenCalledWith('group:club', request, expect.objectContaining({ images: [] }));
    expect(groups.resolveWorkspace).not.toHaveBeenCalled();
    users.queryUserById.mockReturnValue({ admin: true, workspaceGroupId: 'elsewhere' });
    await service.snapshot('admin', work);
    expect(groups.resolveWorkspace).toHaveBeenCalledOnce();
  });

  it('retries undelivered moderation messages and acknowledges only after delivery', async () => {
    const { service, repository, support } = setup();
    const admin = { id: 'admin', initials: 'A', name: 'Admin', email: '' };
    const pending = { commandId: '1', ownerUserId: 'owner', message: 'Hi', admin };
    repository.state.mockReturnValue({ pendingMessages: [pending] });
    support.sendSupportMessage.mockRejectedValueOnce(new Error('offline'));
    await expect(service.snapshot('admin')).rejects.toThrow('offline');
    expect(repository.acknowledgeMessage).not.toHaveBeenCalled();
    expect(await service.snapshot('admin')).toEqual({ revision: 1 });
    expect(support.sendSupportMessage).toHaveBeenCalledWith('owner', admin, 'Hi', 'warned', 'content-moderation:1');
    expect(repository.acknowledgeMessage).toHaveBeenCalledExactlyOnceWith('1');
    repository.item.mockReturnValue({ id: 'feed:f' });
    repository.state.mockReturnValue({});
    await service.decide('feed:f', request, admin);
    expect(repository.decide).toHaveBeenCalledWith('feed:f', request, admin);
  });

  it('loads the owner projection and refuses deleted, foreign or unavailable content', async () => {
    const { service, repository, events, assets, feed } = setup();
    const item = { sourceId: 'x', ownerUserId: 'owner' };
    repository.item.mockReturnValueOnce(null).mockReturnValueOnce({ deleted: true })
      .mockReturnValueOnce({ workspaceGroupId: 'foreign' }).mockReturnValueOnce({ ...item, category: 'asset' })
      .mockReturnValueOnce({ ...item, category: 'event' }).mockReturnValue({ ...item, category: 'feed' });
    await expect(service.detail('admin', 'group:missing')).rejects.toThrow('moderation.changed');
    for (const id of ['absent', 'deleted', 'foreign']) {
      await expect(service.detail('admin', id)).rejects.toThrow('moderation.changed');
    }
    expect(await service.detail('admin', 'asset:x')).toEqual({ id: 'asset' });
    expect(await service.detail('admin', 'event:x')).toEqual({ id: 'event' });
    expect(events.readEventDetailById).toHaveBeenCalledWith('owner', 'x');
    expect(assets.readOwnedAssetDetailById).toHaveBeenCalledWith('owner', 'x');
    await expect(service.detail('admin', 'feed:x')).rejects.toThrow('moderation.changed');
    feed.find.mockReturnValue({ id: 'x', imageUrls: ['photo'], locationCoordinates: { latitude: 0, longitude: 0 } });
    expect(await service.detail('admin', 'feed:x')).toMatchObject({ id: 'x', distanceKm: 0 });
  });
});
