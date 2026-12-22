import './backend';
import { bootstrap } from '@fssrepository/myscoutee-base/bootstrap';

void bootstrap({
  app: () => import('@fssrepository/myscoutee-base/app/app').then(module => module.App),
  config: () => import('./app/app.config').then(module => module.loadAppConfig()),
  demo: () => import('./app/shared/core/local/seed/services/platform/demo-bootstrap.service')
    .then(module => module.SeedDemoBootstrapService)
});
