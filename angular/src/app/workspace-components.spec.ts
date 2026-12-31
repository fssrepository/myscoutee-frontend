import * as ui from './shared/ui';
import * as components from './shared/ui/components';
import * as viewer from '@fssrepository/myscoutee-base/app/shared/ui/components/document-viewer/index';
import * as base from '@fssrepository/myscoutee-base/app/shared/core/common/constants';
import * as constants from './shared/core/common/workspace-constants';
import { IntegrationSettingsPopupComponent } from '@fssrepository/myscoutee-base/app/profile/components/integration-settings-popup/integration-settings-popup.component';
import { Component, reflectComponentType, resolveForwardRef, Type, ɵReflectionCapabilities } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NG_VALUE_ACCESSOR } from '@angular/forms';
import { GUIDE_CONTEXT } from '@fssrepository/myscoutee-components';
import { LANDING_EXPLANATION_GUIDE } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/landing-explanation-guide';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { EntryPageComponent } from './entry/components/entry-page/entry-page.component';
import { HomeComponent } from './home/components/home/home.component';
import { SideMenuComponent } from './shared/ui/components/side-menu/side-menu.component';
import { ActivitiesPopupComponent } from './activity/components/activities-popup/activities-popup.component';
import { CommunityGroupsPopupComponent } from './shared/ui/components/community-groups-popup/community-groups-popup.component';
import { AdminReportsPopupComponent } from './admin/components/reports-popup/admin-reports-popup.component';
import { ContentModerationPopupComponent } from './admin/components/content-moderation-popup/content-moderation-popup.component';
import { CommunityCaseBoardComponent } from './shared/ui/components/community-cases-popup/community-case-board.component';
import { CommunityCaseQuotationsComponent } from './shared/ui/components/community-cases-popup/community-case-quotations.component';
import { PartnerIntegrationComponent } from './profile/components/integration-settings-popup/partner-integration.component';
import { AdminPaymentSimulatorPopupComponent } from './admin/components/payment-simulator-popup/admin-payment-simulator-popup.component';
import { EventSubeventDefinitionsPanelComponent } from './activity/components/event-subevent-definitions-panel/event-subevent-definitions-panel.component';
import { PoliciesInputComponent, PricingEditorInputComponent, ProfileExperienceManagerComponent } from './shared/ui';

const reflection = new ɵReflectionCapabilities();
function metadata(type: Type<unknown>): Component {
  return reflection.annotations(type).find(annotation => annotation instanceof Component)!;
}

afterEach(() => TestBed.resetTestingModule());

it('resolves the deferred screens of each workspace host', async () => {
  const editors = ['app-community-group-editor'];
  const screens: [Type<unknown>, string[]][] = [
    [HomeComponent, ['app-community-announcements', 'app-home-game-filter-popup']],
    [SideMenuComponent, ['app-profile-settings-popups', 'app-photo-feed-popup']],
    [ActivitiesPopupComponent, ['app-chat-requests-popup', 'app-blocked-contacts-popup']],
    [CommunityGroupsPopupComponent, editors],
    [AdminReportsPopupComponent, editors],
    [ContentModerationPopupComponent, editors]
  ];
  await TestBed.configureTestingModule({ imports: screens.map(([host]) => host) }).compileComponents();
  for (const [host, expected] of screens) {
    const selectors = metadata(host).imports!.flat().map(type => reflectComponentType(type)?.selector);
    expect(selectors, host.name).toEqual(expect.arrayContaining(expected));
  }
});

it('provides the landing guide for both entry-page guide tokens', () => {
  const guide = {};
  TestBed.configureTestingModule({
    providers: [{ provide: LANDING_EXPLANATION_GUIDE, useValue: guide }, ...metadata(EntryPageComponent).providers!]
  });
  expect(TestBed.inject(GUIDE_CONTEXT)).toBe(guide);
  expect(TestBed.inject(ExplanationGuideService)).toBe(guide);
});

it.each([PoliciesInputComponent, PricingEditorInputComponent, ProfileExperienceManagerComponent, EventSubeventDefinitionsPanelComponent])(
  'registers the existing $name instance as the form value accessor', type => {
    const instance = {};
    TestBed.configureTestingModule({ providers: [{ provide: type, useValue: instance }, ...metadata(type).providers!] });
    expect(TestBed.inject(NG_VALUE_ACCESSOR)).toEqual([instance]);
  }
);

it('supports standalone creation of entry, case and integration views without host constructor arguments', () => {
  for (const type of [EntryPageComponent, CommunityCaseBoardComponent, CommunityCaseQuotationsComponent,
    PartnerIntegrationComponent, AdminPaymentSimulatorPopupComponent]) {
    expect(reflectComponentType(type as Type<unknown>)?.isStandalone).toBe(true);
    expect(reflection.parameters(type)).toEqual([]);
  }
});

it('links the partner view to the same settings popup that it imports', () => {
  const [query] = reflection.propMetadata(PartnerIntegrationComponent)['popup'];
  expect(resolveForwardRef(query.selector)).toBe(IntegrationSettingsPopupComponent);
  expect(metadata(PartnerIntegrationComponent).imports).toContain(IntegrationSettingsPopupComponent);
});

it('keeps the workspace exports aligned with the shared constants and document viewer', () => {
  expect({ ...constants }).toMatchObject(base);
  expect(components).toMatchObject(viewer);
  expect({ ...ui }).toMatchObject(components);
});
