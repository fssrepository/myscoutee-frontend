import { signal } from '@angular/core';
import { DefaultUrlSerializer, type UrlTree } from '@angular/router';
import { AdminMenuStore } from '../../context/stores/admin/admin-menu.store';
import { SideMenuComponent } from './side-menu.component';

function setup(url: string) {
  const serializer = new DefaultUrlSerializer();
  const router = {
    url,
    parseUrl: (path: string) => serializer.parse(path),
    navigateByUrl: vi.fn(async (tree: UrlTree, _options: { replaceUrl: boolean }) => {
      router.url = serializer.serialize(tree);
      return true;
    })
  };
  const profile = signal('me');
  const account = signal('account');
  const select = vi.fn(async (_id: string | null) => true);
  const stores = {
    router, groupWorkspaces: { select, context: { accountUserId: account } },
    userProfileStore: { activeUserId: profile },
    communityGroups: { openInvitation: vi.fn() },
    campaigns: { loadReference: vi.fn(), activityCampaign: signal<unknown>('old'), known: () => ({ c: { id: 'c' } }) },
    announcements: { openReference: vi.fn() }, cases: { openReference: vi.fn() },
    feedbackStore: { open: vi.fn() }, paymentMethodsPopupStore: { openHistory: vi.fn() },
    chatsService: { queryChatById: vi.fn().mockResolvedValue({ id: 'chat', title: 'team' }) },
    activitiesStore: { openActivities: vi.fn(), ensureActivitiesPopupLoaded: vi.fn(), openEventChat: vi.fn(), ensureEventChatPopupLoaded: vi.fn() },
    mingleStore: { openCurrentTable: vi.fn().mockResolvedValue(true) },
    memberMenuStore: { requestActivitiesNavigation: vi.fn() },
    adminMenuStore: new AdminMenuStore(), operatorMenuStore: { open: vi.fn() },
    sharedLinks: { resolveToken: vi.fn() }, dialogStore: { open: vi.fn() },
    isOperatorMode: () => url.startsWith('/operator'), isAdminMode: () => url.startsWith('/admin')
  };
  const menu = Object.assign(Object.create(SideMenuComponent.prototype), stores) as SideMenuComponent;
  const open = () => menu['openNotificationRoute'](url);
  const asset = () => menu['openSharedAssetTarget'](url, profile());
  return { menu, open, asset, profile, account, select, ...stores };
}

describe('Side menu notification destinations', () => {
  it.each(['feedback=true', 'payments=true', 'caseId=42', 'announcementId=note', 'ratings=true', 'ratings=true&campaignId=c'])(
    'consumes %s once, retaining unrelated parameters and fragment', async target => {
      const s = setup('/game?keep=yes&workspaceGroupId=g&' + target + '#section');
      await Promise.all([s.open(), s.open()]);
      expect(s.select).toHaveBeenCalledExactlyOnceWith('g');
      if (target.startsWith('feedback')) expect(s.feedbackStore.open).toHaveBeenCalledOnce();
      if (target.startsWith('payments')) expect(s.paymentMethodsPopupStore.openHistory).toHaveBeenCalledOnce();
      if (target.startsWith('caseId')) expect(s.cases.openReference).toHaveBeenCalledExactlyOnceWith('42');
      if (target.startsWith('announcementId')) expect(s.announcements.openReference).toHaveBeenCalledExactlyOnceWith('note');
      if (target.startsWith('ratings')) {
        expect(s.campaigns.activityCampaign()).toEqual(target.includes('campaignId') ? { id: 'c' } : null);
        expect(s.activitiesStore.openActivities).toHaveBeenCalledExactlyOnceWith('rates');
      }
      expect(s.router.url).toBe('/game?keep=yes#section');
      await s.menu['openNotificationRoute'](s.router.url);
      expect(s.select).toHaveBeenCalledOnce();
    }
  );

  it.each(['reference', 'component'])('ignores a rating notification if the profile changes during %s loading', async step => {
    const s = setup('/game?ratings=true&campaignId=c');
    const load = step === 'reference' ? s.campaigns.loadReference : s.activitiesStore.ensureActivitiesPopupLoaded;
    load.mockImplementation(() => s.profile.set('other'));
    await s.open();
    expect(s.activitiesStore.openActivities).not.toHaveBeenCalled();
    expect(s.router.navigateByUrl).not.toHaveBeenCalled();
    if (step === 'reference') expect(s.campaigns.activityCampaign()).toBe('old');
  });

  it('does not open a shared asset under a new profile after navigation', async () => {
    const s = setup('/game?sharedAsset=token');
    s.sharedLinks.resolveToken.mockResolvedValue({ kind: 'asset', assetType: 'Transport', entityId: 'item' });
    s.router.navigateByUrl.mockImplementationOnce(async () => { s.profile.set('other'); return true; });
    await s.asset();
    expect(s.memberMenuStore.requestActivitiesNavigation).not.toHaveBeenCalled();
  });
});

describe('Notification links and shared assets', () => {
  it.each(['reports', 'feedback', 'stats'])('opens %s for the admin workspace', async id => {
    const s = setup('/admin?notificationTarget=' + id);
    await s.open();
    expect(s.adminMenuStore.activePopup()).toBe(id);
    expect(s.router.url).toBe('/admin');
  });

  it('only consumes supported targets in the current workspace', async () => {
    const s = setup('/operator?notificationTarget=updates');
    await s.open();
    expect(s.operatorMenuStore.open).toHaveBeenCalledExactlyOnceWith('updates');
    expect(s.router.url).toBe('/operator');
    for (const url of ['/operator?notificationTarget=reports', '/admin?notificationTarget=reports', '/home', '/game']) {
      await s.menu['openNotificationRoute'](url);
    }
    const admin = setup('/admin?notificationTarget=unknown');
    await admin.open();
    expect(admin.adminMenuStore.activePopup()).toBeNull();
    expect(s.adminMenuStore.activePopup()).toBeNull();
    expect(s.router.navigateByUrl).toHaveBeenCalledOnce();
    expect(s.select).not.toHaveBeenCalled();
  });

  it.each([true, false])('opens an invitation without selecting its workspace, same account %s', async same => {
    const s = setup('/game?communityGroupId=park&workspaceGroupId=g');
    if (!same) s.communityGroups.openInvitation.mockImplementation(() => s.account.set('other'));
    await s.open();
    expect(s.communityGroups.openInvitation).toHaveBeenCalledExactlyOnceWith('park');
    expect(s.select).not.toHaveBeenCalled();
    expect(s.router.navigateByUrl).toHaveBeenCalledTimes(Number(same));
  });

  it.each(['declined', 'switched', 'redirected'])('ignores a %s workspace selection', async state => {
    const s = setup('/game?caseId=42');
    s.select.mockImplementationOnce(async () => {
      if (state === 'switched') s.account.set('other');
      if (state === 'redirected') s.router.url = '/home';
      return state !== 'declined';
    });
    await s.open();
    expect(s.cases.openReference).not.toHaveBeenCalled();
    expect(s.router.navigateByUrl).not.toHaveBeenCalled();
  });

  it.each(['', '&messageId=m'])('opens chat links once with their optional message %s', async suffix => {
    const s = setup('/game?chatId=chat&workspaceGroupId=g' + suffix);
    await s.open();
    expect(s.chatsService.queryChatById).toHaveBeenCalledExactlyOnceWith('chat');
    expect(s.activitiesStore.openEventChat).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ chatId: 'chat', targetMessageId: suffix ? 'm' : null }),
      expect.objectContaining({ title: 'team' })
    );
    expect(s.router.url).toBe('/game');
  });

  it.each(['missing', 'profile', 'redirect', 'component', 'navigation', 'duplicate'])('drops %s chat targets', async state => {
    const s = setup('/game?chatId=chat');
    if (state === 'missing') s.chatsService.queryChatById.mockResolvedValue(null);
    if (state === 'duplicate') s.menu['openingNotificationChat'] = 'me:chat:';
    if (state === 'profile') s.chatsService.queryChatById.mockImplementation(() => s.profile.set('new'));
    if (state === 'redirect') s.chatsService.queryChatById.mockImplementation(() => s.router.url = '/other');
    if (state === 'component') s.activitiesStore.ensureEventChatPopupLoaded.mockImplementation(() => s.profile.set('new'));
    if (state === 'navigation') s.router.navigateByUrl.mockImplementationOnce(async () => { s.profile.set('other'); return true; });
    await s.open();
    expect(s.activitiesStore.openEventChat).not.toHaveBeenCalled();
  });

  it.each(['ok', 'missing', 'changed', 'duplicate'])('handles a %s table target', async state => {
    const s = setup('/game?mingleEventId=e&workspaceGroupId=g');
    if (state === 'missing') s.mingleStore.openCurrentTable.mockResolvedValue(false);
    if (state === 'changed') s.mingleStore.openCurrentTable.mockImplementation(() => { s.profile.set('other'); return true; });
    if (state === 'duplicate') s.menu['openingNotificationMingleTable'] = 'me:e';
    await s.open();
    expect(s.mingleStore.openCurrentTable).toHaveBeenCalledTimes(Number(state !== 'duplicate'));
    expect(s.router.navigateByUrl).toHaveBeenCalledTimes(Number(state === 'ok'));
    if (state === 'ok') expect(s.router.url).toBe('/game');
  });

  it('opens only the resolved asset and removes referral parameters', async () => {
    const s = setup('/game?sharedAsset=token&affiliate=source&keep=1');
    s.sharedLinks.resolveToken.mockResolvedValue({ kind: 'asset', assetType: 'Transport', entityId: 'item' });
    await Promise.all([s.asset(), s.asset()]);
    expect(s.sharedLinks.resolveToken).toHaveBeenCalledExactlyOnceWith('token', 'me');
    expect(s.memberMenuStore.requestActivitiesNavigation).toHaveBeenCalledExactlyOnceWith({
      type: 'assetExplore', assetId: 'item', assetType: 'Transport', viewOnly: true
    });
    expect(s.router.url).toBe('/game?keep=1');
    await s.menu['openSharedAssetTarget'](s.router.url, 'me');
    await s.menu['openSharedAssetTarget']('/entry?sharedAsset=token', 'me');
    expect(s.sharedLinks.resolveToken).toHaveBeenCalledOnce();
  });

  it.each([null, { kind: 'event' }, { kind: 'asset', assetType: 'missing' }])('reports invalid assets %o', async item => {
    const s = setup('/game?sharedAsset=token');
    s.sharedLinks.resolveToken.mockResolvedValue(item);
    await s.asset();
    expect(s.dialogStore.open).toHaveBeenCalledOnce();
    expect(s.router.navigateByUrl).not.toHaveBeenCalled();
  });

  it.each([true, false])('ignores a previous profile’s asset response, failed %s', async failed => {
    const s = setup('/game?sharedAsset=token');
    s.sharedLinks.resolveToken.mockImplementation(() => {
      s.profile.set('new');
      if (failed) throw Error('unavailable');
      return null;
    });
    await s.asset();
    expect(s.dialogStore.open).not.toHaveBeenCalled();
    expect(s.router.navigateByUrl).not.toHaveBeenCalled();
  });
});

describe('Later navigation wins over an earlier notification', () => {
  it('clears a no longer available campaign on an explicit rating link', async () => {
    const s = setup('/game?ratings=true&campaignId=missing');
    await s.open();
    expect(s.campaigns.activityCampaign()).toBeNull();
    expect(s.activitiesStore.openActivities).toHaveBeenCalledWith('rates');
  });

  it.each(['chatId=c', 'mingleEventId=e', 'caseId=c', 'sharedAsset=t', 'notificationTarget=stats'])(
    'does not clear the replacement request when %s completes', async param => {
      const admin = param.startsWith('notification');
      const s = setup((admin ? '/admin?' : '/game?') + param);
      const replace = () => {
        s.router.url = '/game?target=new';
        s.menu['openingNotificationRoute'] = s.router.url;
        s.menu['openingNotificationChat'] = 'me:new:';
        s.menu['openingNotificationMingleTable'] = 'me:new';
        s.menu['openingSharedAsset'] = s.router.url;
      };
      s.chatsService.queryChatById.mockImplementation(replace);
      s.mingleStore.openCurrentTable.mockImplementation(replace);
      s.cases.openReference.mockImplementation(replace);
      s.sharedLinks.resolveToken.mockImplementation(replace);
      if (admin) s.router.navigateByUrl.mockImplementationOnce(async () => { replace(); return true; });
      if (param.startsWith('sharedAsset')) await s.asset();
      else await s.open();
      expect(s.menu['openingNotificationRoute']).toBe('/game?target=new');
      expect(s.menu['openingNotificationChat']).toBe('me:new:');
      expect(s.menu['openingNotificationMingleTable']).toBe('me:new');
      expect(s.menu['openingSharedAsset']).toBe('/game?target=new');
      expect(s.router.navigateByUrl).toHaveBeenCalledTimes(Number(admin));
    }
  );

  it('keeps the URL of a newer admin route', async () => {
    const s = setup('/admin?notificationTarget=stats');
    s.router.url = '/admin?other=true';
    await s.open();
    expect(s.router.navigateByUrl).not.toHaveBeenCalled();
  });
});
