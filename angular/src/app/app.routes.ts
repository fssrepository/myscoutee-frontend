import { documentRoutes, entryRedirect } from '@fssrepository/myscoutee-base/app/public-routes';
import { Injector, inject } from '@angular/core';
import { type ActivatedRouteSnapshot, CanActivateFn, Router, Routes } from '@angular/router';

import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { localizedLanding } from './entry/landing-route';
import { ActivityUtils } from './shared/core/base/activity-utils';
import { CURRENT_PROFILE_FORM_VERSION } from './shared/core/common/workspace-constants';
import { hasOperatorRole } from '@fssrepository/myscoutee-base/app/shared/core/common/user-role';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import type { UserDto } from './shared/core/contracts/accounts/workspace-user.interface';

const loadEntryPage = () => import('./entry/components/entry-page/entry-page.component').then(m => m.EntryPageComponent);

const entryAreaGuard: CanActivateFn = async () => {
  const injector = inject(Injector);
  const sessionService = inject(SessionService);
  const router = inject(Router);
  // This public route only chooses a destination. Its protected guard verifies
  // the session and server-side role before activation; verifying here as well
  // would validate the account twice during the same startup redirect.
  const session = sessionService.currentSession();
  if (!session) {
    return true;
  }

  const { WorkspaceUsersService } = await import('./shared/core/base/services/accounts/workspace-users.service');
  const usersService = injector.get(WorkspaceUsersService);
  const user = usersService.peekCachedUserById(
    session.kind === 'demo' ? session.userId : session.profile.id
  );
  if (isAdminUser(user)) {
    return router.createUrlTree(['/admin']);
  }
  if (hasOperatorRole(user)) {
    return router.createUrlTree(['/operator']);
  }
  return router.createUrlTree(['/game']);
};

const restrictedAreaGuard: CanActivateFn = async (route, state) => {
  const injector = inject(Injector);
  const sessionService = inject(SessionService);
  const router = inject(Router);
  const session = await sessionService.ensureSession();
  const allowRoleProfiles = route.data['allowRoleProfiles'] === true;
  if (session) {
    const { WorkspaceUsersService } = await import('./shared/core/base/services/accounts/workspace-users.service');
    const usersService = injector.get(WorkspaceUsersService);
    if (usersService.localModeEnabled) {
      // A restored session can open /game without visiting the landing page in this language.
      const { WorkspaceStaticContentSeed } = await import('./shared/core/local/seed/services/platform/workspace-static-content.service');
      await injector.get(WorkspaceStaticContentSeed).ensureReady();
    } else {
      if (isBrowserOffline()) {
        const cachedUser = usersService.peekCachedUserById(
          session.kind === 'demo' ? session.userId : session.profile.id
        );
        if (isAdminUser(cachedUser)) {
          return allowRoleProfiles ? true : router.createUrlTree(['/admin']);
        }
        if (hasOperatorRole(cachedUser)) {
          return allowRoleProfiles ? true : router.createUrlTree(['/operator']);
        }
        if (requiresProfileOnboarding(cachedUser)) {
          return entryRedirect(router, state.url);
        }
        return true;
      }
      const user = await usersService
        .loadUserById(session.kind === 'demo' ? session.userId : undefined, 8000)
        .catch(() => null);
      if (!user) {
        return entryRedirect(router, state.url);
      }
      if (isAdminUser(user)) {
        return allowRoleProfiles ? true : router.createUrlTree(['/admin']);
      }
      if (hasOperatorRole(user)) {
        return allowRoleProfiles ? true : router.createUrlTree(['/operator']);
      }
      if (requiresProfileOnboarding(user)) {
        return router.createUrlTree(['/entry'], {
          queryParams: {
            redirect: state.url && state.url !== '/' ? state.url : '/game',
            onboarding: '1'
          }
        });
      }
    }
    return true;
  }
  return entryRedirect(router, state.url);
};

function roleAreaGuard(role: 'admin' | 'operator'): CanActivateFn {
  return async (_route, state) => {
    const injector = inject(Injector);
    const sessionService = inject(SessionService);
    const router = inject(Router);
    const session = await sessionService.ensureSession();
    if (!session) {
      return entryRedirect(router, state.url);
    }

    const { WorkspaceUsersService } = await import('./shared/core/base/services/accounts/workspace-users.service');
    const usersService = injector.get(WorkspaceUsersService);
    if (role === 'admin' && session.kind === 'demo' && usersService.localModeEnabled) {
      const { AdminWorkspaceStore } = await import('./shared/ui/context/stores/admin/admin-workspace.store');
      const adminWorkspace = injector.get(AdminWorkspaceStore);
      const userId = session.userId.trim();
      const storedAdminId = adminWorkspace.readStoredAdminId();
      if (userId && (userId === storedAdminId || userId.startsWith('admin-demo-'))) {
        return true;
      }
    }

    const user = await usersService
      .loadUserById(session.kind === 'demo' ? session.userId : undefined)
      .catch(() => null);
    if (!user) return entryRedirect(router, state.url);
    const admin = isAdminUser(user);
    const operator = hasOperatorRole(user);
    if (role === 'admin' ? admin : operator) return true;
    return router.createUrlTree([admin ? '/admin' : operator ? '/operator' : '/game']);
  };
}

function requiresProfileOnboarding(user: UserDto | null | undefined): boolean {
  if (
    !user
    || isAdminUser(user)
    || hasOperatorRole(user)
    || user.profileStatus === 'blocked'
    || user.profileStatus === 'deleted'
  ) {
    return false;
  }
  return user.profileStatus === 'onboarding'
    || ActivityUtils.positiveInteger(user.profileFormVersion) < CURRENT_PROFILE_FORM_VERSION;
}

function isAdminUser(user: UserDto | null | undefined): boolean {
  return user?.admin === true || `${user?.hostTier ?? ''}`.trim().toLowerCase() === 'admin';
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    canActivate: [entryAreaGuard],
    loadComponent: loadEntryPage
  },
  {
    path: 'entry',
    loadComponent: loadEntryPage
  },
  {
    matcher: localizedLanding,
    resolve: {
      language: (route: ActivatedRouteSnapshot) => inject(I18nService).useLandingLanguage(route.params['lang'])
    },
    loadComponent: loadEntryPage
  },
  ...documentRoutes(),
  {
    path: 'admin/help/:token',
    loadComponent: () => import('./admin/components/admin-help-session-page/admin-help-session-page.component').then(m => m.AdminHelpSessionPageComponent)
  },
  {
    path: 'admin',
    canActivate: [roleAreaGuard('admin')],
    loadChildren: () => import('./admin/admin.module').then(m => m.AdminModule)
  },
  {
    path: 'operator',
    canActivate: [roleAreaGuard('operator')],
    loadComponent: () => import('./operator/components/operator-page/operator-page.component')
      .then(m => m.OperatorPageComponent)
  },
  {
    path: 'mcp/authorize',
    canActivate: [restrictedAreaGuard],
    data: { allowRoleProfiles: true, homePath: '/game' },
    loadComponent: () => import('@fssrepository/myscoutee-base/app/profile/components/integration-settings-popup/mcp-authorization.component').then(m => m.McpAuthorizationComponent)
  },
  {
    path: '',
    canActivate: [restrictedAreaGuard],
    children: [
      { path: 'home', redirectTo: 'game', pathMatch: 'full' },
      {
        path: 'game',
        loadComponent: () => import('./home/components/home/home.component').then(m => m.HomeComponent),
        data: { section: 'game' }
      }
    ]
  },
  { path: '**', redirectTo: '' }
];
