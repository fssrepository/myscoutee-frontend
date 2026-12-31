import * as contracts from './shared/core/contracts';
import { SHELL_EXTENSIONS } from '@fssrepository/myscoutee-base/app/app';
import { DEMO_SELECTOR } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/demo-bootstrap-selector.store';
import { MYSCOUTEE_FORM_FLOW_CONTROLS } from './shared/ui/components/core/form/flow/form-flow-controls';
import { WorkspaceUsersService } from './shared/core/base/services/accounts/workspace-users.service';
import { SeedDemoBootstrapService } from './shared/core/local/seed/services/platform/demo-bootstrap.service';
import { ASSET_TYPE_TRANSPORT, isAssetType } from './shared/core/common/workspace-constants';
import { TestBed } from '@angular/core/testing';
import { vi, it, expect, afterEach } from 'vitest';
import { bootstrap } from '@fssrepository/myscoutee-base/bootstrap';
import { application } from '@fssrepository/myscoutee-base';
import { UI_LIST_DEFAULTS } from '@fssrepository/myscoutee-components';
import { EXPLANATION_GUIDE_OPTIONS } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { HelpCenterService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/help-center.service';
import { ROUTE_CONFIG } from '@fssrepository/myscoutee-base/app/shared/core/base/config';
import { WorkspaceUserProfileStore } from './shared/ui/context/stores/profile/workspace-user-profile.store';
import { POPUP_ADAPTER_LOADERS } from './shared/ui/context/popup-adapter-loaders';
import { routes } from './app.routes';
import uiProviders from './shared/ui/context/ui.providers';

vi.mock('@fssrepository/myscoutee-base/bootstrap', () => ({ bootstrap: vi.fn() }));
afterEach(() => TestBed.resetTestingModule());

it('registers lazy bootstrap factories and the canonical demo accounts', async () => {
  await import('../main');
  expect(bootstrap).toHaveBeenCalledOnce();
  const [load] = vi.mocked(bootstrap).mock.calls[0];
  expect(await load.app()).toBe((await import('@fssrepository/myscoutee-base/app/app')).App);
  expect(await load.config()).toBe((await import('./app.config')).appConfig);
  await application.preloadDemo!();
  expect(await load.demo()).toBe(
    (await import('./shared/core/local/seed/services/platform/demo-bootstrap.service'))
      .SeedDemoBootstrapService
  );
  const ids = await application.demo!.userIds();
  expect(ids.size).toBe(50);
  expect(new Set(ids.values()).size).toBe(50);
  expect(ids.has('bf057de7c586eede7e84bdc7')).toBe(true);
});

it('resolves every workspace popup module and lazy route to actual Angular types', async () => {
  for (const [key, load] of Object.entries(POPUP_ADAPTER_LOADERS)) {
    const module = await load();
    expect(
      Object.values(module).some(value => typeof value === 'function' && 'ɵcmp' in value),
      key
    ).toBe(true);
  }
  const entries = [...routes, ...routes.flatMap(route => route.children ?? [])];
  for (const route of entries) {
    if (route.loadComponent) expect(await route.loadComponent()).toHaveProperty('ɵcmp');
    if (route.loadChildren) expect(await route.loadChildren()).toHaveProperty('ɵmod');
  }
}, 30000);

it('uses the route timeout and adapts guide fields to the active Dating mode', async () => {
  const profile = { datingModeAvailable: vi.fn(() => false), datingLite: vi.fn(() => false) };
  const loadExplanationState = vi.fn().mockResolvedValue(null);
  TestBed.configureTestingModule({
    providers: [
      ...uiProviders,
      { provide: HelpCenterService, useValue: { loadExplanationState } },
      { provide: WorkspaceUserProfileStore, useValue: profile }
    ]
  });
  expect(TestBed.inject(UI_LIST_DEFAULTS).loadingWindowMs).toBe(ROUTE_CONFIG.defaultRequestTimeoutMs);
  const options = TestBed.inject(EXPLANATION_GUIDE_OPTIONS)!;
  const fields = [
    { screenKey: 'navigation.menu', id: 'navigation-profile', order: 0 },
    { screenKey: 'navigation.menu', id: 'navigation-workspace', order: 1 }
  ] as Parameters<NonNullable<typeof options.adaptFields>>[0];
  expect(options.adaptFields!(fields)).toBe(fields);
  profile.datingLite.mockReturnValue(true);
  expect(options.adaptFields!(fields)).toEqual([fields[0]]);
  profile.datingModeAvailable.mockReturnValue(true);
  expect(options.adaptFields!(fields).map(f => f.id)).toEqual(['navigation-profile', 'interface-mode']);
  await options.loadState!('chats', 'de');
  expect(loadExplanationState).toHaveBeenCalledExactlyOnceWith('chats', 'de');
});

it('loads the side menu, demo picker and seed service through the registered providers', async () => {
  const seed = {},
    users = {};
  const { appConfig } = await import('./app.config');
  TestBed.configureTestingModule({
    providers: [
      ...uiProviders,
      { provide: SeedDemoBootstrapService, useValue: seed },
      { provide: WorkspaceUsersService, useValue: users }
    ]
  });
  const shell = appConfig.providers.find(
    p => p && typeof p === 'object' && 'provide' in p && p.provide === SHELL_EXTENSIONS
  ) as { useValue: { loadSideMenu: () => Promise<unknown> } };
  expect(await shell.useValue.loadSideMenu()).toHaveProperty('ɵcmp');
  const selector = TestBed.inject(DEMO_SELECTOR)!;
  expect(selector.users).toBe(users);
  expect(selector.isNewProfile({ name: 'Sam' } as Parameters<typeof selector.isNewProfile>[0])).toBe(false);
  expect(await selector.loadComponent()).toHaveProperty('ɵcmp');
  expect(await selector.seed()).toBe(seed);
});
it('loads FormFlow controls on demand and propagates policy changes', async () => {
  const renderers = MYSCOUTEE_FORM_FLOW_CONTROLS.renderers!;
  for (const renderer of Object.values(renderers)) expect(await renderer.load!()).toHaveProperty('ɵcmp');
  const changeEnabled = vi.fn();
  const context = {
    control: { config: { model: { currency: 'USD' } } },
    disabled: true,
    enabled: false,
    changeEnabled
  } as any;
  expect(renderers['pricing'].inputs!(context)).toEqual({
    config: { currency: 'USD' },
    readOnly: true,
    disabled: true
  });
  expect(renderers['policies'].inputs!({ ...context, control: {} })).toEqual({
    config: {},
    readOnly: true,
    disabled: true,
    enabled: false
  });
  renderers['policies'].outputs!['enabled'](context, true);
  expect(changeEnabled).toHaveBeenCalledExactlyOnceWith(true);
  expect(isAssetType(ASSET_TYPE_TRANSPORT)).toBe(true);
});

it('resolves the workspace contract exports to the original DTO constructors', async () => {
  const exports = Object.values(contracts);
  expect(exports).toContain((await import('./shared/core/contracts/assets/asset.interface')).AssetDto);
  expect(exports).toContain((await import('./shared/core/contracts/common/activity.interface')).ActivityEventDetailDTO);
});
