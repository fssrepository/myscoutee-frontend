import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { PrivacyPolicyService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/privacy-policy.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { WORK_BASE_GROUP_ID } from '../../../contracts/groups/group-type';
import { TRANSPORT_ADAPTERS } from '../../product-adapters';
import { GroupWorkspaceContextService } from '../groups/group-workspace-context.service';
import { TermsPolicyService } from '../help/terms-policy.service';
import { WorkspaceHelpCenterService } from '../help/workspace-help-center.service';
import { WorkspaceDeploymentConfigurationService } from '../platform/workspace-deployment-configuration.service';
import { IdeaPostsService } from './idea-posts.service';
import { LandingContentService } from './landing-content.service';

function policy(id: string) {
  const revision = { id, sections: [{ title: 'Section' }] };
  return {
    activeRevision: revision, revisions: [revision], auditTrail: [{ id }],
    availableLanguages: [{ lang: 'hu' }], guideFields: [{ id }]
  };
}

function content(groupId: string | null = null) {
  return {
    groupId, slides: [{ id: 'hero' }], supportedCountries: [{ code: 'HU' }],
    terms: policy('terms'), privacy: policy('privacy'),
    ideas: [{ id: 'post', imageUrls: ['photo'] }], ideasTotal: 0,
    loginAvailability: { eligible: false, partitionKey: 'eu', message: 'Closed', securityGateEnabled: true }
  };
}

function setup() {
  const currentLanguage = signal('hu');
  const loading = signal(false);
  const initialize = vi.fn(async () => loading.set(false));
  const adapter = {
    loadContent: vi.fn().mockImplementation(async groupId => content(groupId)),
    loadExplanationState: vi.fn().mockResolvedValue(policy('intro'))
  };
  const landingGroupId = signal<string | null>(null);
  const privacy = vi.fn();
  const terms = vi.fn();
  const publish = vi.fn();
  const cards = [{ id: 'one' }];
  TestBed.configureTestingModule({ providers: [
    { provide: SessionService, useValue: {} },
    { provide: TRANSPORT_ADAPTERS, useValue: { reference: () => adapter } },
    { provide: WorkspaceDeploymentConfigurationService, useValue: { loading, initialize } },
    { provide: GroupWorkspaceContextService, useValue: { resolveType: (type: string | null) => type ?? 'dating' } },
    { provide: I18nService, useValue: { currentLanguage } },
    { provide: WorkspaceHelpCenterService, useValue: { landingGroupId } },
    { provide: PrivacyPolicyService, useValue: { applyState: privacy } },
    { provide: TermsPolicyService, useValue: { applyState: terms } },
    { provide: IdeaPostsService, useValue: { applyPublishedPosts: publish, publishedIdeaInfoCards: () => cards } }
  ] });
  return { service: TestBed.inject(LandingContentService), adapter, currentLanguage, loading, initialize,
    privacy, terms, landingGroupId, publish, cards };
}

describe('LandingContentService', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('shares in-flight work, protects cached articles and policies, and scopes later reads by product and language', async () => {
    const { service, adapter, currentLanguage } = setup();
    const [first, second] = await Promise.all([service.loadOnce(), service.loadOnce()]);
    expect(adapter.loadContent).toHaveBeenCalledExactlyOnceWith(null);
    first.ideas[0].imageUrls.push('extra');
    first.privacy.activeRevision!.sections.length = 0;
    first.terms.revisions[0].sections.length = 0;
    first.slides!.length = 0;
    first.supportedCountries!.length = 0;
    expect(second.ideas[0].imageUrls).toEqual(['photo']);
    expect(second.privacy.activeRevision!.sections).toHaveLength(1);
    expect(second.terms.revisions[0].sections).toHaveLength(1);
    expect(second.slides).toHaveLength(1);
    expect(second.supportedCountries).toHaveLength(1);
    expect(await service.loadOnce()).toEqual(second);
    expect(await service.loadOnce('unknown-workspace')).toEqual(second);
    expect(adapter.loadContent).toHaveBeenCalledTimes(1);
    currentLanguage.set('de');
    await service.loadOnce();
    await service.loadOnce(WORK_BASE_GROUP_ID);
    expect(adapter.loadContent.mock.calls).toEqual([[null], [null], [WORK_BASE_GROUP_ID]]);
  });

  it('shares the server-selected landing with the carousel before configuration arrives', async () => {
    const { service, loading, adapter, initialize } = setup();
    loading.set(true);
    adapter.loadContent.mockResolvedValueOnce(content(WORK_BASE_GROUP_ID));
    await Promise.all([service.loadOnce(), service.loadDisplayState(), service.loadOnce(service.requestGroupId())]);
    expect(service.mode()).toBe('work');
    expect(initialize).not.toHaveBeenCalled();
    expect(adapter.loadContent).toHaveBeenCalledExactlyOnceWith(undefined);
    loading.set(false);
    await service.loadOnce(WORK_BASE_GROUP_ID);
    expect(adapter.loadContent).toHaveBeenCalledOnce();
  });

  it('applies the selected workspace policies, featured cards and login state independently of configuration', async () => {
    const { service, loading, initialize, adapter, landingGroupId, privacy, terms, publish, cards } = setup();
    loading.set(true);
    service.requestedMode.set('work');
    const display = await service.loadDisplayState();
    expect(initialize).not.toHaveBeenCalled();
    expect(adapter.loadContent).toHaveBeenCalledWith(WORK_BASE_GROUP_ID);
    expect(display.state.ideasTotal).toBe(1);
    expect(display.state.loginAvailability).toEqual({ ...content().loginAvailability, locationRequired: false });
    expect(service.state()).toEqual(display.state);
    expect(landingGroupId()).toBe(WORK_BASE_GROUP_ID);
    expect(privacy).toHaveBeenCalledWith(display.state.privacy);
    expect(terms).toHaveBeenCalledWith(display.state.terms);
    expect(publish).toHaveBeenCalledWith(display.state.ideas);
    expect(display.ideaCards).toEqual(cards);
    expect(service.ideaInfoCards()[0]).not.toBe(cards[0]);
    await service.loadExplanationState('start', 'de');
    expect(adapter.loadExplanationState).toHaveBeenCalledWith('start', 'de', WORK_BASE_GROUP_ID);
  });

  it('keeps an earlier workspace response from replacing the new selection', async () => {
    const { service, privacy, publish, terms } = setup();
    const pending = service.loadDisplayState();
    service.requestedMode.set('work');
    await pending;
    expect(service.state()).toBeNull();
    expect(privacy).not.toHaveBeenCalled();
    expect(terms).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it('retries rejected requests and accepts absent optional fields for Dating', async () => {
    const { service, adapter } = setup();
    const empty = { ...policy('empty'), activeRevision: null, revisions: [] };
    const response = { terms: empty, privacy: empty, ideas: [], ideasTotal: 8 };
    adapter.loadContent.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(response)
      .mockResolvedValueOnce({ ...response, groupId: WORK_BASE_GROUP_ID, loginAvailability: {} });
    await expect(service.loadOnce()).rejects.toThrow('offline');
    expect((await service.loadDisplayState()).state).toMatchObject({
      groupId: null, supportedCountries: [], slides: [], ideasTotal: 8, loginAvailability: null
    });
    expect((await service.loadOnce(WORK_BASE_GROUP_ID)).loginAvailability).toEqual({
      eligible: true, securityGateEnabled: false, partitionKey: null, message: null, locationRequired: false
    });
  });

  it('keeps the active language when a slower translation arrives for the same workspace', async () => {
    const { service, adapter, currentLanguage, privacy, terms, publish } = setup();
    let finish!: (value: ReturnType<typeof content>) => void;
    adapter.loadContent.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const first = service.loadDisplayState();
    currentLanguage.set('de');
    const current = await service.loadDisplayState();
    const previous = content();
    previous.ideas[0].id = 'hu-post';
    finish(previous);
    expect((await first).state.ideas[0].id).toBe('hu-post');
    expect(service.state()).toEqual(current.state);
    expect(privacy).toHaveBeenCalledOnce();
    expect(terms).toHaveBeenCalledOnce();
    expect(publish).toHaveBeenCalledExactlyOnceWith(current.state.ideas);
    currentLanguage.set('hu');
    expect((await service.loadOnce()).ideas[0].id).toBe('hu-post');
    expect(adapter.loadContent).toHaveBeenCalledTimes(2);
  });
});
