const { consolidateStartupBundles } = require('@fssrepository/myscoutee-base/startup-bundles');
const popupGroups = require('../src/app/shared/ui/context/popup-module-groups.json');

exports.consolidateStartupBundles = (outputDir, options) => consolidateStartupBundles(outputDir, {
  entryPage: 'src/app/entry/components/entry-page/entry-page.component.ts',
  homePage: 'src/app/home/components/home/home.component.ts',
  sideMenu: 'src/app/shared/ui/components/side-menu/side-menu.component.ts',
  formSources: [
    '/activity/components/event-editor-popup/event-payment-input/',
    '/activity/components/event-editor-popup/event-basket-input/',
    '/shared/ui/components/payment-refund-policy/'
  ],
  popupGroups,
  ...options
});
