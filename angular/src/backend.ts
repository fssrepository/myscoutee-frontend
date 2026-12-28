import { configureApplication } from '@fssrepository/myscoutee-base';
import { ROUTE_CONFIG } from '@fssrepository/myscoutee-base/app/shared/core/base/config';
import { version as packageVersion } from '../package.json';
import { version as catalogVersion } from './assets/i18n/en.json';
import { environment } from './environments/environment';
import { landingLanguage } from './app/entry/landing-route';
import { productRoutes } from './app/shared/core/base/product-routes';

async function demoUserIds(): Promise<Map<string, string>> {
  // LAN HTTP can resume a server session without Web Crypto. Only pair
  // it with a local demo account when the canonical mapping is available.
  if (!globalThis.crypto?.subtle) return new Map();

  // Canonical Mongo seed conversion: SHA-1("users:uN").slice(0, 24).
  // This maps public demo identities; it is not authentication or a signature.
  return Promise.all(Array.from({ length: 50 }, async (_, index) => {
    const id = `u${index + 1}`;
    const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`users:${id}`)); // NOSONAR S4790: compatibility mapping of public demo IDs, never authentication or integrity.
    const httpId = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 24);
    return [httpId, id] as const;
  })).then(entries => new Map(entries));
}

ROUTE_CONFIG.entries.push(...productRoutes);
configureApplication(environment, {
  storagePrefix: 'myscoutee',
  packageVersion, catalogVersion, seedVersion: packageVersion,
  landingLanguage,
  locales: { de: 'de-DE', es: 'es-ES' },
  demo: {
    homePath: '/game',
    userIds: demoUserIds,
    useLocal: () => Object.assign(environment, {
      operatorRegistryDataSource: 'local', paymentIntegrationEnabled: false, paymentSimulatorConfigUrl: null
    })
  },
  preloadDemo: () => Promise.all([
    import('./app/shared/core/local/seed/services/platform/demo-bootstrap.service'),
    import('./app/shared/core/base/product-adapters').then(module => module.preloadAdapterMode('local'))
  ])
});
