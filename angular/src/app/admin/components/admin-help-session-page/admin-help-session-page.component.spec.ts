import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, ROUTES } from '@angular/router';
import { AdminModule } from '../../admin.module';
import { AdminPageComponent } from '../admin-page/admin-page.component';
import { AdminHelpSessionPageComponent } from './admin-help-session-page.component';

describe('Admin support links', () => {
  function setup(token: string | null = ' support%20key ') {
    const selector = { openDemoBootstrapSelector: vi.fn(), closeDemoBootstrapSelector: vi.fn() };
    const menu = { requestActivitiesNavigation: vi.fn(), openNavigatorActivitiesRequest: vi.fn() };
    const resolve = vi.fn(), start = vi.fn(), query = vi.fn(), navigate = vi.fn(), handleError = vi.fn();
    const page = Object.assign(Object.create(AdminHelpSessionPageComponent.prototype), {
      route: { snapshot: { paramMap: { get: () => token } } },
      router: { navigateByUrl: navigate }, demoBootstrapSelectorStore: selector, memberMenuStore: menu,
      sessionService: { startTrackedDemoSession: start }, workspaceData: { resolveAdminHelpToken: resolve },
      eventsService: { queryKnownRecordById: query }, initializationErrors: { handleError }
    });
    const target = (query: string) => page.queueSharedSupportTarget('viewer', '/game?supportTarget=' + query);
    return { page, selector, menu, resolve, start, query, navigate, handleError, target };
  }

  afterEach(() => vi.unstubAllGlobals());

  it('routes help tokens to the support page and redirects the old workspace path', () => {
    TestBed.configureTestingModule({ imports: [AdminModule] });
    expect(TestBed.inject(ROUTES).flat()).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: 'help/:token', component: AdminHelpSessionPageComponent }),
      expect.objectContaining({ path: 'workspace', redirectTo: '', pathMatch: 'full' }),
      expect.objectContaining({ path: '', component: AdminPageComponent })
    ]));
  });

  it('renders an alert on the actual page when the token is missing', async () => {
    TestBed.configureTestingModule({ providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}) } } }
    ] });
    const fixture = TestBed.createComponent(AdminHelpSessionPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain('missing its token');
    expect(fixture.nativeElement.querySelectorAll('button')).toHaveLength(2);
  });

  it('shows missing, expired and invalid links without starting a session', async () => {
    const missing = setup(null);
    await missing.page.retry();
    expect(missing.page.error).toContain('missing');
    expect(missing.resolve).not.toHaveBeenCalled();
    const { page, resolve, selector, start } = setup('%bad');
    for (const result of [null, { kind: 'member' }, { kind: 'adminHelp' }, { kind: 'adminHelp', ownerUserId: ' ' }]) {
      resolve.mockResolvedValueOnce(result);
      await page.retry();
      expect(page.error).toContain('expired');
    }
    expect(resolve).toHaveBeenLastCalledWith('%bad');
    expect(selector.closeDemoBootstrapSelector).toHaveBeenCalledTimes(4);
    expect(start).not.toHaveBeenCalled();
  });

  it('retries initialization and waits for selector close before navigating to the exact message', async () => {
    const { page, resolve, handleError, start, selector, navigate } = setup();
    const error = new Error('offline');
    resolve.mockRejectedValueOnce(error);
    page.ngOnInit();
    await vi.waitFor(() => expect(handleError).toHaveBeenCalledWith(error));
    const url = '/game?supportTarget=chat-message&chatId=a%26b&messageId=123&ignore=yes';
    resolve.mockResolvedValueOnce({ kind: 'adminHelp', ownerUserId: ' a ', url });
    await page.retry();
    expect(page.error).toBe('');
    expect(resolve).toHaveBeenLastCalledWith('support key');
    const [request] = selector.openDemoBootstrapSelector.mock.calls[0];
    expect(request).toMatchObject({ autoSelectUserId: 'a', mode: 'member' });
    expect(await request.onSelect(' ')).toBe(false);
    expect(start).not.toHaveBeenCalled();
    start.mockResolvedValueOnce(null).mockResolvedValueOnce({ userId: 'a' });
    expect(await request.onSelect('a')).toBe(false);
    vi.stubGlobal('requestAnimationFrame', undefined);
    expect(await request.onSelect(' a ')).toBe(true);
    expect(start).toHaveBeenLastCalledWith('a', { supportContext: { kind: 'admin-support', targetUrl: url } });
    expect(navigate).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('/game?chatId=a%26b&messageId=123', { replaceUrl: true }));
    request.onClose();
    expect(navigate).toHaveBeenLastCalledWith('/admin', { replaceUrl: true });
  });

  it('normalizes internal destinations and falls back to the game for missing or external links', async () => {
    const { resolve, page, selector, start } = setup();
    for (const entityId of [undefined, '   ', 'http://example.org', 'https://example.org', '//example.org', 'game']) {
      resolve.mockResolvedValueOnce({ kind: 'adminHelp', ownerUserId: 'member', entityId });
      await page.retry();
      const [request] = selector.openDemoBootstrapSelector.mock.calls.at(-1)!;
      await request.onSelect('member');
      expect(start).toHaveBeenLastCalledWith('member', { supportContext: { kind: 'admin-support', targetUrl: '/game' } });
    }
  });

  it('opens the matching chat, member or list context and falls back for missing parameters', async () => {
    const { menu, target, page } = setup();
    for (const [source, list] of [
      ['chats', 'chats'], ['chat-message', 'chats'], ['chat-message&chatId=1', 'chats'], ['service-chat', 'chats'],
      ['events', 'events'], ['member', 'events'], ['rates', 'rates']
    ]) {
      expect(await target(source)).toBe('/game');
      expect(menu.openNavigatorActivitiesRequest).toHaveBeenLastCalledWith(list);
    }
    await target('member&ownerId=%20e%20');
    expect(menu.requestActivitiesNavigation).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      type: 'members', ownerId: 'e', ownerType: 'event', viewOnly: true, canManage: false
    }));
    expect(await page.queueSharedSupportTarget('a', '/profile?extra=1')).toBe('/profile');
  });

  it('looks up only the requested event and never enables editing', async () => {
    const { query, target, menu } = setup();
    await target('event');
    expect(query).not.toHaveBeenCalled();
    await target('event&eventId=unknown');
    expect(menu.openNavigatorActivitiesRequest).toHaveBeenCalledTimes(2);
    for (const [type, creatorUserId, role] of [
      ['hosting', 'other', 'hosting'], ['events', 'viewer', 'hosting'], ['events', 'other', 'events']
    ]) {
      query.mockResolvedValueOnce({ type, creatorUserId, id: 'e' });
      await target('event&eventId=%20e');
      expect(query).toHaveBeenLastCalledWith('viewer', 'e');
      expect(menu.requestActivitiesNavigation).toHaveBeenLastCalledWith({
        type: 'eventEditor', eventId: 'e', target: role, readOnly: true
      });
    }
    expect(query).toHaveBeenCalledTimes(4);
  });

  it('opens only supported asset types and uses fallback details when an id is available', async () => {
    const { target, menu } = setup();
    const last = () => menu.requestActivitiesNavigation.mock.calls.at(-1)![0];
    await target('asset');
    await target('asset&assetFilter=Ticket');
    expect(menu.requestActivitiesNavigation).not.toHaveBeenCalled();
    await target('asset&assetFilter=Supplies');
    expect(last()).toMatchObject({ type: 'assetExplore', viewOnly: false, assetId: undefined, fallbackAsset: undefined });
    for (const [type, flavor] of [['Supplies', 'gear'], ['Transport', 'transport'], ['Accommodation', 'property']]) {
      await target('asset&assetFilter=' + type + '&assetId=id');
      const count = type === 'Supplies' ? 4 : 1;
      expect(last()).toMatchObject({ assetId: 'id', viewOnly: true, fallbackAsset: {
        type, capacityTotal: count, quantity: count, city: type === 'Supplies' ? 'Austin' : '',
        title: 'Shared asset', description: 'Shared asset', imageUrl: expect.stringContaining('-' + flavor + '-id/')
      } });
    }
    const asset = 'asset&assetFilter=Transport&assetId=bus&assetTitle=Bus&assetSubtitle=Trip&assetCapacity=2.9&assetQuantity=3';
    await target(asset + '&assetPreview=unknown');
    expect(last().fallbackAsset).toMatchObject({ imageUrl: expect.stringContaining('picsum'), capacityTotal: 2, quantity: 3, description: 'Trip' });
    for (const preview of ['/bus.png', 'http://example.org/bus', 'https://example.org/bus']) {
      await target(asset + '&assetCity=Rome&assetDetails=Details&assetPreview=' + preview);
      expect(last().fallbackAsset).toMatchObject({ description: 'Details', city: 'Rome', imageUrl: preview });
    }
  });

  it('handles unavailable origins and unparseable targets without dispatching a list request', async () => {
    const { page, menu } = setup();
    vi.stubGlobal('window', undefined);
    expect(await page.queueSharedSupportTarget('a', '/game')).toBe('/game');
    vi.stubGlobal('window', { location: { origin: 'null' } });
    expect(await page.queueSharedSupportTarget('a', '/game?from=link')).toBe('/game?from=link');
    expect(menu.requestActivitiesNavigation).not.toHaveBeenCalled();
  });
});
