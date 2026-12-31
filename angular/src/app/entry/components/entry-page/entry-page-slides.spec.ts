import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { EntryLandingComponent } from '../entry-landing/entry-landing.component';
import { IdeaPostsService } from '../../../shared/core/base/services/content/idea-posts.service';
import { WorkspaceDeploymentConfigurationService } from '../../../shared/core/base/services/platform/workspace-deployment-configuration.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { PwaService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/pwa.service';
import { DEFAULT_DEPLOYMENT_BRANDING } from '../../../shared/core/contracts';
import { baseGroupId, type GroupType } from '../../../shared/core/contracts/groups/group-type';
import type { LandingSlideDto } from '../../../shared/core/contracts/content/publishing.interface';
import { LandingContentService } from '../../../shared/core/base/services/content/landing-content.service';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

describe('Landing slide availability', () => {
  it('shares the in-flight landing response between carousel and page consumers', async () => {
    const content = deferred<{ slides: LandingSlideDto[] }>();
    const loadContent = vi.fn(() => content.promise);
    const service = Object.assign(Object.create(LandingContentService.prototype), {
      deployment: { loading: () => false }, workspace: { resolveType: (type: GroupType) => type },
      states: new Map(), loads: new Map(), i18n: { currentLanguage: signal('en') },
      landingService: () => ({ loadContent }),
      cloneState: (state: unknown) => state
    });
    const carouselContent = service.loadOnce('base-dating');
    const pageContent = service.loadOnce('base-dating');
    expect(loadContent).toHaveBeenCalledTimes(1);
    const state = { slides: [] };
    content.resolve(state);
    expect(await carouselContent).toBe(state);
    expect(await pageContent).toBe(state);
    service.i18n.currentLanguage.set('hu');
    await service.loadOnce('base-dating');
    expect(loadContent).toHaveBeenCalledTimes(2);
  });

  function carousel(loadOnce: ReturnType<typeof vi.fn>) {
    const mode = signal<GroupType>('dating');
    TestBed.configureTestingModule({
      imports: [EntryLandingComponent],
      providers: [
        { provide: LandingContentService, useValue: { mode, loadOnce, requestGroupId: () => baseGroupId(mode()) } },
        { provide: IdeaPostsService, useValue: {} },
        { provide: WorkspaceDeploymentConfigurationService, useValue: {
          initialize: () => Promise.resolve(), loading: signal(false), branding: signal(DEFAULT_DEPLOYMENT_BRANDING), socialLinks: signal([])
        } },
        { provide: I18nService, useValue: { revision: signal(0), translate: (key: string) => key } },
        { provide: PwaService, useValue: { appVersionLabel: signal('test') } }
      ]
    }).overrideComponent(EntryLandingComponent, { set: { template: '' } });
    const fixture = TestBed.createComponent(EntryLandingComponent);
    return { fixture, component: fixture.componentInstance, mode };
  }

  afterEach(() => TestBed.resetTestingModule());

  it('keeps SmartList loading until the shared landing response arrives', async () => {
    const content = deferred<{ slides: LandingSlideDto[] }>();
    const loadOnce = vi.fn(() => content.promise);
    const { component, fixture } = carousel(loadOnce);
    component.articlesLoading = true;
    const received = vi.fn();
    component['entryHowSmartListLoadPage']({ page: 0, pageSize: 4 }).subscribe(received);
    expect(received).not.toHaveBeenCalled();
    expect(component['entryHowSmartListConfig'].headerProgress).toEqual({ enabled: true, kind: 'load-ring', tone: 'bright' });
    expect(component['entryHowSmartListConfig'].showEmptyState).toBe(false);
    expect(loadOnce).toHaveBeenCalledWith(baseGroupId('dating'));
    const metadata = [{ id: 'slide', index: '01', title: 'Title', titleKey: 'title', message: '', messageKey: '', imageUrl: '/assets/slide.png' }];
    content.resolve({ slides: metadata });
    await Promise.resolve();
    expect(received).toHaveBeenCalledExactlyOnceWith({ items: metadata, total: 1, nextCursor: null });
    expect(component.articlesLoading).toBe(true);
    fixture.destroy();
  });

  it('scopes the existing SmartList loader by landing mode', async () => {
    const loadOnce = vi.fn().mockResolvedValue({ slides: [] });
    const { component, fixture, mode } = carousel(loadOnce);
    await firstValueFrom(component['entryHowSmartListLoadPage']({ page: 0, pageSize: 4 }));
    const firstScope = component['howSmartListQuery']().filters.groupId;
    expect(loadOnce).toHaveBeenLastCalledWith(firstScope);
    mode.set('work');
    const nextScope = component['howSmartListQuery']().filters.groupId;
    expect(nextScope).not.toBe(firstScope);
    await firstValueFrom(component['entryHowSmartListLoadPage']({ page: 0, pageSize: 4 }));
    expect(loadOnce).toHaveBeenLastCalledWith(nextScope);
    fixture.destroy();
  });

  it('uses the configured page size for missing limits and exposes only the remaining slides', async () => {
    const slides = Array.from({ length: 5 }, (_, i) => ({ id: 'step-' + i }));
    const loadOnce = vi.fn().mockResolvedValueOnce({ slides }).mockResolvedValueOnce({ slides }).mockResolvedValueOnce({});
    const { component } = carousel(loadOnce);
    const config = component['entryHowSmartListConfig'];
    const load = component['entryHowSmartListLoadPage'];
    const query = { page: 0, pageSize: 0 };
    const first = await firstValueFrom(load(query));
    expect(first).toEqual({ items: slides.slice(0, 4), total: 5, nextCursor: '4' });
    expect(config.trackBy?.(0, first.items[0])).toBe('step-0');
    const marker = {
      groupIndex: 0, totalGroups: 1, scrollable: true, query,
      group: { label: 'Slides', startIndex: 0, items: [] }
    };
    expect(config.showGroupMarker?.(marker)).toBe(false);
    expect(component['featuredDetailConfig'].showGroupMarker?.(marker)).toBe(false);
    expect(await firstValueFrom(load({ page: 1, pageSize: 4 }))).toEqual({
      items: [slides[4]], total: 5, nextCursor: null
    });
    expect(await firstValueFrom(load(query))).toEqual({ items: [], total: 0, nextCursor: null });
    Reflect.deleteProperty(config, 'pageSize');
    loadOnce.mockResolvedValueOnce({ slides });
    expect(await firstValueFrom(load(query))).toEqual({ items: slides, total: 5, nextCursor: null });
  });
});
