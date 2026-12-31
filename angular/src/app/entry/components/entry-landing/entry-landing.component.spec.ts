import { UI_BRANDING } from '@fssrepository/myscoutee-components';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { IdeaPostsService } from '../../../shared/core/base/services/content/idea-posts.service';
import { LandingContentService } from '../../../shared/core/base/services/content/landing-content.service';
import { WorkspaceDeploymentConfigurationService } from '../../../shared/core/base/services/platform/workspace-deployment-configuration.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { DEFAULT_DEPLOYMENT_BRANDING } from '../../../shared/core/contracts';
import type { IdeaArticleDetailDto } from '../../../shared/core/contracts/content/publishing.interface';
import {
  provideUiTranslations,
  type PageResult,
  type SmartListConfig,
  type SmartListLoadPage,
  type InfoCardData
} from '@fssrepository/myscoutee-components';

import { EntryLandingComponent } from './entry-landing.component';
import enBundle from '../../../../assets/i18n/en.json';
import huBundle from '../../../../assets/i18n/hu.json';

describe('EntryLandingComponent article lists', () => {
  const loadPublishedIdeaCardsPage = vi.fn();
  const branding = signal({ ...DEFAULT_DEPLOYMENT_BRANDING });
  const i18nRevision = signal(0);
  const translations: Readonly<Record<string, string>> = {
    'landing.login': enBundle.messages['landing.login'],
    'landing.articles.title': '{productName} articles',
    'landing.articles.count.one': '{count} article',
    'landing.articles.count.many': '{count} articles',
    'landing.about.title': 'About MyScoutee',
    'landing.about.open.aria': 'Open the MyScoutee overview',
    'landing.about.header.badge': 'Independent project',
    'landing.about.subtitle': 'Who built it, what it does, and why it is free to join.',
    'landing.about.aria': 'About MyScoutee',
    'landing.about.close.aria': 'Close the MyScoutee overview',
    'landing.partners.title': 'For Partners',
    'landing.partners.open.aria': 'Open partner overview',
    'landing.preview.open.guide': 'Open preview guide',
    'landing.hero.history': 'Meeting people was once social.',
    'landing.hero.return': 'We’re making it social again.',
    'landing.hero.graph': '6 people · 6 priority lists → 1 team',
    'landing.hero.free.to.join': 'Free to join',
    'landing.hero.event.formats': 'Standard · Tournament · Speed meeting',
    'bug.report': 'Bug report',
    'close.articles': 'Close articles'
  };
  const socialLinks = signal([
    {
      provider: 'community',
      label: 'Community',
      url: 'https://community.example.test/',
      icon: null,
      handle: '@community'
    }
  ]);

  beforeEach(() => {
    // jsdom does not load background images. Settle the preload before window teardown.
    vi.stubGlobal('Image', class {
      onload?: () => void;
      set src(_url: string) { queueMicrotask(() => this.onload?.()); }
    });
    loadPublishedIdeaCardsPage.mockReset();
    branding.set({ ...DEFAULT_DEPLOYMENT_BRANDING });
    i18nRevision.set(0);
    TestBed.configureTestingModule({
      imports: [EntryLandingComponent],
      providers: [
        { provide: UI_BRANDING, useValue: branding.asReadonly() },
        provideUiTranslations(I18nService),
        {
          provide: IdeaPostsService,
          useValue: { loadPublishedIdeaCardsPage }
        },
        {
          provide: WorkspaceDeploymentConfigurationService,
          useValue: {
            branding,
            socialLinks,
            loading: signal(false),
            applyPageMetadata: vi.fn(),
            initialize: vi.fn().mockResolvedValue(DEFAULT_DEPLOYMENT_BRANDING)
          }
        },
        {
          provide: I18nService,
          useValue: {
            currentLanguage: () => 'en',
            revision: i18nRevision.asReadonly(),
            translate: (key: string, fallback?: string) =>
              translations[key] ?? fallback ?? key,
            translateParams: (
              key: string,
              values: Readonly<Record<string, string | number>>,
              fallback?: string
            ) => interpolate(
              translations[key] ?? fallback ?? key,
              values
            )
          }
        }
      ]
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
  });

  it.each(['selector', 'firebase'] as const)('keeps the login and registration entry across product changes in %s mode', authMode => {
    const mode = TestBed.inject(LandingContentService).requestedMode;
    const fixture = TestBed.createComponent(EntryLandingComponent);
    fixture.componentRef.setInput('authMode', authMode);
    const auth = vi.fn();
    const demo = vi.fn();
    fixture.componentInstance.firebaseAuthRequested.subscribe(auth);
    fixture.componentInstance.demoRequested.subscribe(demo);

    for (const product of ['dating', 'work', 'community'] as const) {
      mode.set(product);
      fixture.detectChanges();
      expect(document.documentElement.dataset['landingMode']).toBe(product);
      const button = fixture.nativeElement.querySelector('[data-guide-field="login"]') as HTMLButtonElement;
      expect(button.querySelector('span')?.textContent?.trim()).toBe('Login | Sign Up');
      expect(button.getAttribute('aria-label')).toBe('Login | Sign Up');
      button.click();
    }
    expect(auth).toHaveBeenCalledTimes(authMode === 'firebase' ? 3 : 0);
    expect(demo).toHaveBeenCalledTimes(authMode === 'selector' ? 3 : 0);
  });

  it('hides the only workspace and leaves disabled types out of the landing menu', () => {
    const context = TestBed.inject(GroupWorkspaceContextService);
    const fixture = TestBed.createComponent(EntryLandingComponent);
    context.enabledTypes.set(['community']);
    fixture.detectChanges();
    expect(context.resolveType('dating')).toBe('community');
    expect(fixture.nativeElement.querySelector('.entry-usage-menu')).toBeNull();
    context.enabledTypes.set(['dating', 'community']);
    fixture.detectChanges();
    expect(fixture.componentInstance['heroKeys']().usageModeItems?.[0].items?.map(item => item.id))
      .toEqual(['dating', 'community']);
    fixture.destroy();
  });

  it('hides just the workspace selector when only Lite is offered', () => {
    const enabled = TestBed.inject(GroupWorkspaceContextService).interfaceModeSwitchEnabled;
    const fixture = TestBed.createComponent(EntryLandingComponent);
    fixture.componentRef.setInput('authMode', 'firebase');
    for (const visible of [false, true, false]) {
      enabled.set(visible);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelectorAll('.entry-usage-menu')).toHaveLength(visible ? 1 : 0);
      expect(fixture.nativeElement.querySelector('.entry-auth-btn')).not.toBeNull();
    }
    fixture.destroy();
  });

  it('keeps both content surfaces visible with their existing error state after a failed load', async () => {
    TestBed.overrideProvider(LandingContentService, { useValue: {
      mode: signal('dating'),
      requestGroupId: () => undefined,
      loadOnce: () => Promise.reject(new Error('Content preparation failed'))
    } });
    const fixture = TestBed.createComponent(EntryLandingComponent);
    fixture.componentRef.setInput('authMode', 'firebase');
    fixture.componentRef.setInput('articlesLoading', false);
    fixture.componentRef.setInput('contentError', 'Unable to load content');
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      for (const selector of ['.entry-how-smart-list', '.entry-featured-list']) {
        const surface = fixture.nativeElement.querySelector(selector);
        expect(surface).not.toBeNull();
        expect(surface.textContent).toContain('Unable to load content');
      }
    });
    fixture.destroy();
  });

  it('renders landing actions and policy links using only the Hungarian catalog', () => {
    const messages = huBundle.messages as Record<string, string>;
    const requested: string[] = [];
    TestBed.overrideProvider(I18nService, { useValue: {
      currentLanguage: () => 'hu', revision: () => 0,
      translate: (key: string, fallback?: string) => {
        requested.push(key);
        return messages[key] ?? fallback ?? key;
      },
      translateParams: (key: string, values: Readonly<Record<string, string | number>>, fallback?: string) =>
        interpolate(messages[key] ?? fallback ?? key, values)
    } });
    const fixture = TestBed.createComponent(EntryLandingComponent);
    fixture.componentInstance.authMode = 'firebase';
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent;
    expect(text).toContain(messages['landing.explore.action']);
    expect(text).toContain(messages['privacy.data']);
    expect(text).toContain(messages['terms']);
    expect(text).not.toContain('Start exploring');
    expect(text).not.toContain('Data privacy');
    fixture.componentRef.setInput('networkUnavailable', true);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(messages['landing.login']);
    expect(fixture.nativeElement.textContent).not.toContain(messages['entry.auth.unavailable']);
    const login = fixture.nativeElement.querySelector('.entry-auth-btn');
    expect(login.disabled).toBe(true);
    expect(login.textContent).toContain(messages['landing.login']);
    expect(login.querySelector('mat-icon').textContent.trim()).toBe('login');
    expect(login.classList.contains('entry-auth-btn-unavailable')).toBe(false);
    expect(login.classList.contains('entry-auth-btn-network')).toBe(false);
    const actions = view(fixture.componentInstance).entryHeroCtaItems();
    expect(actions.find(item => item.id === 'explore')).toMatchObject({ label: 'landing.explore.action', icon: 'rocket_launch', disabled: true });
    expect(actions.find(item => item.id === 'join')).toMatchObject({ label: 'landing.hero.free.to.join', icon: 'login', disabled: true });
    expect(fixture.nativeElement.textContent).not.toContain(messages['network.offline']);
    expect(requested).not.toContain('No network');
    expect(requested).not.toContain('Start exploring');
  });

  it('keeps a plain text excerpt as text when the article has no body or card description', async () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const item = card('intro', true);
    item.eagerDetail!.contentHtml = '';
    item.eagerDetail!.excerpt = 'One & two <three>';
    const empty = { id: 'empty', title: 'Empty', eagerDetail: { id: 'empty', title: 'Empty', contentHtml: '', featured: true } };
    fixture.componentRef.setInput('mobile', true);
    fixture.componentRef.setInput('ideaCards', [item, empty]);
    const root: HTMLElement = fixture.nativeElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      const bodies = root.querySelectorAll('#articles .ui-detail-card__body');
      expect(bodies).toHaveLength(2);
      expect(bodies[0].textContent).toBe('One & two <three>');
      expect(bodies[1].textContent).toBe('');
    });
    expect(root.querySelector('#articles .entry-ideas-more-btn')).toBeNull();
  });

  it('uses the configured cover of a translated article on desktop, mobile and in the popup', async () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = view(fixture.componentInstance);
    const item = card('idea-why-priority-matching-hu', true);
    item.imageUrl = managedImageUrl('large');
    item.eagerDetail = {
      ...item.eagerDetail!, contentKey: 'idea-why-priority-matching', imageUrl: item.imageUrl,
      contentHtml: `<p>Text</p><figure><img src="${managedImageUrl('medium')}"></figure>`
    };
    fixture.componentRef.setInput('ideaCards', [item]);
    const featured = await firstValueFrom(component.entryFeaturedIdeaSmartListLoadPage({ page: 0, pageSize: 4 }));
    const desktop = (featured.items[0] as { detail?: unknown }).detail;
    expect(desktop).toMatchObject({ imageUrl: item.imageUrl, contentHtml: '<p>Text</p>' });

    fixture.componentRef.setInput('mobile', true);
    const page = await firstValueFrom(component.entryFeaturedIdeaSmartListLoadPage({ page: 0, pageSize: 8 }));
    expect(page.items[0]).toMatchObject({ detail: desktop });
    component.onFeaturedIdeaCardAction(page.items[0], 'viewArticle');
    fixture.detectChanges();
    const images = fixture.nativeElement.querySelectorAll('.entry-ideas-article-html img');
    expect(images).toHaveLength(1);
    expect(images[0].getAttribute('src')).toBe(item.imageUrl);
  });

  it('keeps the same four full articles on mobile and desktop without another request', async () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const items = Array.from({ length: 5 }, (_, i) => card('item-' + i, true));
    items[0] = {
      ...items[0], titleLines: 1, textSize: 'large', description: 'Short excerpt', descriptionLines: 3,
      footerChips: [{ label: 'read.more', actionId: 'viewArticle' }],
      metaRows: ['Jul 20, 2026'],
      mediaEnd: { variant: 'badge', label: 'Featured', tone: 'selected' }
    };
    const post = items[0].eagerDetail!;
    post.imageUrl = managedImageUrl('large');
    post.contentHtml = `<p>Complete text</p><p>Second paragraph</p><figure><img src="${managedImageUrl('medium')}"></figure><img src="diagram.webp">`;
    fixture.componentRef.setInput('ideaCards', items);
    const root = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelectorAll('#articles app-detail-card')).toHaveLength(4);
    });
    const first = root.querySelector('#articles app-detail-card')!;
    expect(first.textContent).toContain('Complete text');
    expect(first.querySelectorAll('img')).toHaveLength(1);
    expect(first.querySelector('img')?.getAttribute('src')).toBe('diagram.webp');
    expect(first.querySelector('figure')).toBeNull();
    expect(root.querySelector('#articles app-info-card')).toBeNull();
    expect(root.querySelector('.entry-ideas-more-btn')).not.toBeNull();

    fixture.componentRef.setInput('mobile', true);
    fixture.detectChanges();
    expect(root.querySelector('#articles .smart-list--horizontal')).toBeNull();
    expect(root.querySelector('#articles app-info-card')).toBeNull();
    expect(root.querySelectorAll('#articles app-detail-card')).toHaveLength(4);
    expect(root.querySelector('#articles app-detail-card')).toBe(first);
    expect(first.querySelector('h2 a')?.getAttribute('href')).toBe('/en/dating/articles/' + post.contentKey);
    expect(first.querySelector('.ui-detail-card__body')?.textContent).toContain('Second paragraph');
    expect(first.textContent).not.toContain('Short excerpt');
    expect(root.querySelector('.entry-ideas-more-btn')).not.toBeNull();
    fixture.componentRef.setInput('mobile', false);
    fixture.componentRef.setInput('ideaCards', items.slice(0, 4));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelectorAll('#articles app-detail-card')).toHaveLength(4);
    });
    expect(root.querySelector('.entry-ideas-more-btn')).toBeNull();
    expect(loadPublishedIdeaCardsPage).not.toHaveBeenCalled();
  });

  it('opens a translated article by its stable key and follows history without another request', async () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const item = card('translated-id', true);
    item.eagerDetail!.contentKey = 'stable-key';
    fixture.componentRef.setInput('ideaCards', [item]);
    fixture.componentRef.setInput('articleSlug', 'stable-key');
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('h2 .entry-article-link')?.getAttribute('href')).toBe('/en/dating/articles/stable-key');
    });
    expect(fixture.nativeElement.querySelector('.entry-featured-list .ui-detail-card__copy a')?.textContent).toBe('translated-id');
    expect(fixture.nativeElement.querySelector('.entry-featured-list > a')).toBeNull();
    expect(view(fixture.componentInstance).selectedIdeaDetail()?.id).toBe('translated-id');
    expect(fixture.nativeElement.querySelector('.entry-idea-article-popup-panel')).not.toBeNull();
    fixture.componentRef.setInput('articleSlug', '');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.entry-idea-article-popup-panel')).toBeNull();
    expect(loadPublishedIdeaCardsPage).not.toHaveBeenCalled();
  });

  it('requests a non-featured link by key and discards a late response after Back', async () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    let resolve!: (value: unknown) => void;
    loadPublishedIdeaCardsPage.mockReturnValue(new Promise(done => resolve = done));
    fixture.componentRef.setInput('articleSlug', 'older');
    fixture.detectChanges();
    expect(loadPublishedIdeaCardsPage).toHaveBeenCalledWith(
      { groupId: null, contentKey: 'older', pageSize: 1 }, { lang: 'en', signal: expect.any(AbortSignal) });
    fixture.componentRef.setInput('articleSlug', '');
    fixture.detectChanges();
    resolve({ items: [card('older', false)] });
    await Promise.resolve();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.entry-idea-article-popup-panel')).toBeNull();
  });

  it('keeps non-featured articles out of the featured list', () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    fixture.componentRef.setInput('ideaCards', [
      ...Array.from({ length: 10 }, (_, index) => card(`featured-${index}`, true)),
      card('regular', false)
    ]);

    expect(view(component).featuredIdeaCards().map(item => item.eagerDetail?.id)).toEqual(
      Array.from({ length: 8 }, (_, index) => `featured-${index}`)
    );
  });

  it.each(['en', 'hu'])('requests More articles in the landing language (%s) with header progress enabled', async lang => {
    TestBed.overrideProvider(I18nService, { useValue: {
      currentLanguage: () => lang, revision: () => 0,
      translate: (key: string) => translations[key] ?? key,
      translateParams: (key: string) => translations[key] ?? key
    } });
    const lazyCard = card('lazy-page-article', false);
    loadPublishedIdeaCardsPage.mockResolvedValue({
      items: [lazyCard],
      total: 21,
      nextCursor: 'next-page'
    } satisfies PageResult<InfoCardData<IdeaArticleDetailDto>>);
    const component = TestBed.createComponent(EntryLandingComponent).componentInstance;

    const result = await firstValueFrom(view(component).entryIdeaSmartListLoadPage({
      page: 0,
      pageSize: 10,
      cursor: null
    }));

    expect(loadPublishedIdeaCardsPage).toHaveBeenCalledOnce();
    expect(loadPublishedIdeaCardsPage).toHaveBeenCalledWith({
      groupId: null,
      page: 0,
      pageSize: 10,
      cursor: null
    }, { lang, signal: undefined });
    expect(result).toMatchObject({ items: [{ ...lazyCard, href: `/${lang}/dating/articles/lazy-page-article` }], total: 21, nextCursor: 'next-page' });
    expect(view(component).entryIdeaSmartListConfig.headerProgress?.enabled).toBe(true);

    view(component).onFeaturedIdeaCardAction(lazyCard, 'viewArticle');
    expect(view(component).selectedIdeaDetail()?.id).toBe('lazy-page-article');
  });

  it('keeps the article CTA available when only regular published articles exist', () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    fixture.componentRef.setInput('ideaCards', []);
    fixture.componentRef.setInput('ideaCount', 4);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('#articles')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.entry-ideas-more-btn')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.entry-featured-list')).toBeNull();
    view(component).openIdeasPopup();
    expect(view(component).ideasPopupOpen).toBe(true);
    expect(view(component).ideasPopupModel().subtitle).toBe('4 articles');
  });

  it('places footer sections directly below the page heading', () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('h1')).toHaveLength(1);
    expect(fixture.nativeElement.querySelectorAll('footer h2')).toHaveLength(2);
    expect(fixture.nativeElement.querySelector('footer h3')).toBeNull();
  });

  it('keeps Start exploring active while only login eligibility is unavailable', () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    const demoRequested = vi.fn();
    component.demoRequested.subscribe(demoRequested);
    fixture.componentRef.setInput('networkUnavailable', false);

    fixture.componentRef.setInput('authUnavailable', true);
    view(component).requestDemo();

    fixture.componentRef.setInput('authUnavailable', false);
    view(component).requestDemo();

    expect(demoRequested).toHaveBeenCalledTimes(2);

    fixture.componentRef.setInput('networkUnavailable', true);
    view(component).requestDemo();
    expect(demoRequested).toHaveBeenCalledTimes(2);
  });

  it('opens authentication from Free to join and keeps exploring independently available', () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    component.authMode = 'firebase';
    const authRequested = vi.fn();
    const demoRequested = vi.fn();
    component.firebaseAuthRequested.subscribe(authRequested);
    component.demoRequested.subscribe(demoRequested);
    fixture.detectChanges();
    const headerLogin = fixture.nativeElement.querySelector('.entry-auth-btn') as HTMLButtonElement;
    expect(headerLogin.textContent).toContain('Login | Sign Up');
    expect(headerLogin.getAttribute('aria-label')).toBe('Login | Sign Up');
    expect(headerLogin.querySelector('mat-icon')?.textContent).toBe('login');
    expect(headerLogin.classList.contains('entry-auth-btn-avatar')).toBe(false);
    expect(headerLogin.querySelector('.entry-auth-avatar')).toBeNull();
    const buttons = fixture.nativeElement.querySelectorAll(
      '.entry-hero-cta-menu .app-menu__button-row-item'
    ) as NodeListOf<HTMLButtonElement>;
    buttons[1].click();
    expect(authRequested).toHaveBeenCalledOnce();
    const join = fixture.nativeElement.querySelector('.entry-join-menu [data-guide-item="join"]') as HTMLButtonElement;
    join.click();
    expect(authRequested).toHaveBeenCalledTimes(2);
    expect(demoRequested).not.toHaveBeenCalled();

    fixture.componentRef.setInput('authUnavailable', true);
    fixture.detectChanges();
    expect(buttons[1].disabled).toBe(true);
    expect(join.disabled).toBe(true);
    expect(buttons[0].disabled).toBe(false);
    buttons[0].click();
    expect(demoRequested).toHaveBeenCalledOnce();

    fixture.componentRef.setInput('networkUnavailable', true);
    fixture.detectChanges();
    expect(buttons[0].disabled).toBe(true);
    expect(buttons[1].disabled).toBe(true);
  });

  it('uses deployment branding and singular count in the article popup', () => {
    branding.set({
      ...DEFAULT_DEPLOYMENT_BRANDING,
      productName: 'Community Hub',
      revision: 7
    });
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    fixture.componentRef.setInput('ideaCount', 1);

    view(component).openIdeasPopup();

    expect(view(component).ideasPopupModel()).toMatchObject({
      title: 'Community Hub articles',
      subtitle: '1 article'
    });
  });

  it('keeps the hero focused and opens the about and partner overviews from the footer', () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    fixture.detectChanges();

    const ctaMenu = fixture.nativeElement.querySelector(
      'app-menu.entry-hero-cta-menu'
    ) as HTMLElement | null;
    const heroButtons = Array.from(
      ctaMenu?.querySelectorAll<HTMLButtonElement>('.app-menu__button-row-item') ?? []
    );
    const partnerButton = fixture.nativeElement.querySelector(
      '.entry-footer-partners-action'
    ) as HTMLButtonElement | null;
    const aboutButton = fixture.nativeElement.querySelector(
      '.entry-footer-about-action'
    ) as HTMLButtonElement | null;
    const bugReportButton = fixture.nativeElement.querySelector(
      '.entry-footer-bug-report-action'
    ) as HTMLButtonElement | null;
    const previewBadge = fixture.nativeElement.querySelector(
      '.entry-preview-badge'
    ) as HTMLElement | null;
    expect(ctaMenu).not.toBeNull();
    expect(heroButtons).toHaveLength(2);
    expect(heroButtons[1].textContent).toContain('Free to join');
    expect(ctaMenu?.textContent).not.toContain('For Partners');
    expect(ctaMenu?.textContent).not.toContain('Bug report');
    expect(ctaMenu?.textContent).not.toContain('see.how.it.works');
    const heroText = fixture.nativeElement.querySelector('.entry-hero-content')?.textContent ?? '';
    expect(heroText).toContain('Meeting people was once social.');
    expect(heroText).toContain('We’re making it social again.');
    expect(heroText).toContain('6 people · 6 priority lists → 1 team');
    expect(heroText.toLowerCase()).not.toContain('swip');
    expect(previewBadge).toBeNull();
    expect(aboutButton).not.toBeNull();
    expect(partnerButton).not.toBeNull();
    expect(bugReportButton).not.toBeNull();
    expect(aboutButton?.parentElement).toBe(partnerButton?.parentElement);
    expect(bugReportButton?.parentElement).toBe(partnerButton?.parentElement);

    aboutButton?.click();
    fixture.detectChanges();

    expect(view(fixture.componentInstance).aboutPopupOpen).toBe(true);
    const aboutText = fixture.nativeElement.querySelector('.entry-about-popup-body')
      ?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    expect(aboutText).toContain('MyScoutee');
    expect(aboutText).not.toContain('Peter');
    expect(aboutText).toContain('A platform behind meetings, not swipes');
    expect(aboutText).toContain('Free to join');
    expect(aboutText).toContain('event, ticket, venue, travel, and partner services');
    branding.set({ ...DEFAULT_DEPLOYMENT_BRANDING, productName: 'Operator Brand' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.entry-about-founder h3')?.textContent).toContain('Operator Brand');
    (fixture.nativeElement.querySelector('.ui-popup__close') as HTMLButtonElement | null)?.click();
    fixture.detectChanges();
    expect(view(fixture.componentInstance).aboutPopupOpen).toBe(false);

    partnerButton?.click();
    fixture.detectChanges();

    expect(view(fixture.componentInstance).partnersPopupOpen).toBe(true);
    expect(fixture.nativeElement.querySelector('.entry-shell')?.hasAttribute('inert')).toBe(true);
    const popupBody = fixture.nativeElement.querySelector('.entry-partners-popup-body') as HTMLElement | null;
    expect(popupBody).not.toBeNull();
    expect(popupBody?.querySelectorAll('.entry-partner-role')).toHaveLength(6);

    const popupText = popupBody?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    expect(popupText).toContain('virtual private server (VPS)');
    expect(popupText).toContain('Booking commission belongs to that operator');
    expect(popupText).toContain('Aggregate telemetry is sent either way');
    expect(popupText).toContain('monthly active users (MAU)');
    expect(popupText).toContain('allocation weight used only for exit math');
    expect(popupText).toContain('100,000 ÷ total verified MAU');
    expect(popupText).toContain('Founder share is capped at 10%');
    expect(popupText).toContain('never operator commissions');
    const operatorAccess = popupBody?.querySelector(
      '.entry-partner-operator-access-button'
    ) as HTMLButtonElement | null;
    const operatorRequested = vi.fn();
    fixture.componentInstance.operatorRequested.subscribe(operatorRequested);
    expect(operatorAccess).not.toBeNull();
    operatorAccess?.click();
    fixture.detectChanges();
    expect(operatorRequested).toHaveBeenCalledOnce();
    expect(view(fixture.componentInstance).partnersPopupOpen).toBe(false);

    partnerButton?.click();
    fixture.detectChanges();
    const closeButton = fixture.nativeElement.querySelector(
      '.ui-popup__close'
    ) as HTMLButtonElement | null;
    expect(closeButton).not.toBeNull();
    closeButton?.click();
    fixture.detectChanges();

    expect(view(fixture.componentInstance).partnersPopupOpen).toBe(false);
    expect(fixture.nativeElement.querySelector('.entry-shell')?.hasAttribute('inert')).toBe(false);
    expect(fixture.nativeElement.querySelector('.entry-partners-popup-body')).toBeNull();
  });

  it('opens the preview guide from the footer bug-report link', () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    fixture.detectChanges();

    const bugReportButton = fixture.nativeElement.querySelector(
      '.entry-footer-bug-report-action'
    ) as HTMLButtonElement | null;
    expect(bugReportButton).not.toBeNull();

    bugReportButton?.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.entry-preview-guide-body')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.entry-preview-guide-report-btn')?.getAttribute('href'))
      .toBe('https://github.com/fssrepository/myscoutee-frontend/issues');
  });

  it('renders deployment-controlled social links with the generic icon fallback', () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector(
      '.entry-footer-socials a'
    ) as HTMLAnchorElement | null;
    expect(link?.href).toBe('https://community.example.test/');
    expect(link?.getAttribute('aria-label')).toBe('Community · @community');
    expect(link?.querySelector('.mat-icon')?.textContent?.trim()).toBe('public');
    expect(fixture.nativeElement.textContent).not.toContain(
      'github.com/fssrepository/myscoutee-frontend/issues'
    );
  });

  it('opens the selected featured article and follows the SmartList cursor without another request', async () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = view(fixture.componentInstance);
    const items = ['first', 'middle', 'last'].map(id => card(id, true));
    items.forEach(item => { item.eagerDetail!.dateLabel = item.title + ' date'; });
    fixture.componentRef.setInput('mobile', true);
    fixture.componentRef.setInput('ideaCards', [...items, card('other', false)]);
    component.onFeaturedIdeaCardAction(items[1], 'viewArticle');
    const root: HTMLElement = fixture.nativeElement;
    fixture.detectChanges();
    const viewer = () => root.querySelector('.entry-article-viewer')!;
    // jsdom provides no native Element.scrollTo.
    const scrollTo = vi.fn();
    Object.assign(viewer().querySelector('.smart-list--horizontal')!, { scrollTo });
    const arrow = (direction: string) => viewer().querySelector<HTMLButtonElement>('[data-guide-field=pagination-' + direction + ']');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(viewer().querySelectorAll('.entry-ideas-article-html')).toHaveLength(3);
      expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'instant' }));
      expect(arrow('prev')).toBeTruthy();
      expect(arrow('next')).toBeTruthy();
    });
    const panel = viewer();
    expect(component.selectedIdeaDetail()?.id).toBe('middle');
    for (const [direction, id] of [['next', 'last'], ['prev', 'middle'], ['prev', 'first']]) {
      arrow(direction)!.click();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(component.selectedIdeaDetail()?.id).toBe(id);
        expect(panel.closest('app-popup')?.textContent).toContain(id + ' excerpt');
        expect(panel.closest('app-popup')?.textContent).toContain(id + ' date');
      });
      expect(viewer()).toBe(panel);
    }
    expect(loadPublishedIdeaCardsPage).not.toHaveBeenCalled();
  });

  it('keeps the single article body when a featured item opens inside More articles', () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = view(fixture.componentInstance);
    const items = [card('first', true), card('last', true)];
    fixture.componentRef.setInput('mobile', true);
    fixture.componentRef.setInput('ideaCards', items);
    component.openIdeasPopup();
    component.onFeaturedIdeaCardAction(items[1], 'viewArticle');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.entry-article-viewer')).toBeNull();
    expect(fixture.nativeElement.querySelector('.entry-ideas-article-html').textContent).toBe('last');
  });

  it('renders article body images without repeating the card cover', () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    const article = card('article-with-image', true);
    article.eagerDetail = {
      ...article.eagerDetail!,
      imageUrl: '/cover.webp',
      contentHtml: `<p>Article body</p><img src="${managedImageUrl('medium')}" alt="Body image">`
    };
    fixture.componentRef.setInput('ideaCards', [article]);

    view(component).onFeaturedIdeaCardAction(article, 'viewArticle');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.entry-ideas-article-image')).toBeNull();
    const bodyImages = fixture.nativeElement.querySelectorAll('.entry-ideas-article-html img');
    expect(bodyImages).toHaveLength(1);
    expect(bodyImages[0].getAttribute('src')).toBe(managedImageUrl('large'));
    expect(getComputedStyle(bodyImages[0]).marginLeft).toBe('auto');
    expect(getComputedStyle(bodyImages[0]).marginRight).toBe('auto');
  });

  it('localizes valid country codes, keeps unknown names and restores the previous overflow on Escape', () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    fixture.componentRef.setInput('supportedCountries', [
      { countryCode: 'hu', countryName: 'HU' },
      { countryCode: 'XX', countryName: 'Unknown' },
      { countryCode: '123', countryName: 'Custom' }
    ]);
    const previous = document.body.style.overflow;
    try {
      document.body.style.overflow = 'auto';
      fixture.detectChanges();
      fixture.nativeElement.querySelector('.entry-footer-countries-action').click();
      fixture.detectChanges();
      const names = fixture.nativeElement.querySelector('.entry-countries-list').textContent;
      expect(names).toContain('Hungary');
      expect(names).toContain('🇭🇺');
      expect(names).toContain('Unknown');
      expect(names).toContain('Custom');
      expect(document.body.style.overflow).toBe('hidden');
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.entry-countries-list')).toBeNull();
      expect(document.body.style.overflow).toBe('auto');
      fixture.nativeElement.querySelector('.entry-footer-countries-action').click();
      fixture.detectChanges();
      fixture.nativeElement.querySelector('.ui-popup__close').click();
      expect(document.body.style.overflow).toBe('auto');
    } finally {
      fixture.destroy();
      document.body.style.overflow = previous;
    }
  });

  it('keeps focus within Partners and returns to the connected footer trigger on dismissal', async () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    fixture.detectChanges();
    const trigger: HTMLElement = fixture.nativeElement.querySelector('.entry-footer-partners-action');
    trigger.click();
    fixture.detectChanges();
    const panel: HTMLElement = fixture.nativeElement.querySelector('.entry-partners-popup-body').closest('.ui-popup__panel');
    const actions = panel.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])');
    const first = actions[0];
    const last = actions[actions.length - 1];
    await vi.waitFor(() => expect(document.activeElement === first).toBe(true));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true }));
    expect(document.activeElement === last).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    expect(document.activeElement === first).toBe(true);
    const forward = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
    window.dispatchEvent(forward);
    expect(forward.defaultPrevented).toBe(false);
    first.blur();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    expect(document.activeElement === first).toBe(true);
    first.blur();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true }));
    expect(document.activeElement === last).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    await vi.waitFor(() => expect(document.activeElement === trigger).toBe(true));
    expect(view(fixture.componentInstance).partnersPopupOpen).toBe(false);
  });

  it('closes the routed about section and preview guide without leaving scrolling disabled', () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const section = vi.fn();
    fixture.componentInstance.sectionSelected.subscribe(section);
    const overflow = document.body.style.overflow;
    const escape = () => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      window.dispatchEvent(event);
      fixture.detectChanges();
      return event.defaultPrevented;
    };
    fixture.componentRef.setInput('section', 'about');
    fixture.detectChanges();
    expect(escape()).toBe(true);
    expect(section).toHaveBeenCalledWith('');
    fixture.nativeElement.querySelector('.entry-footer-bug-report-action').click();
    fixture.detectChanges();
    expect(escape()).toBe(true);
    expect(fixture.nativeElement.querySelector('.entry-preview-guide-body')).toBeNull();
    expect(escape()).toBe(false);
    expect(document.body.style.overflow).toBe(overflow);
  });

  it('handles normal privacy and terms clicks only when online and leaves modified clicks to the browser', () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    const consent = vi.fn();
    const terms = vi.fn();
    component.consentRequested.subscribe(consent);
    component.termsRequested.subscribe(terms);
    fixture.detectChanges();
    for (const action of ['requestConsent', 'requestTerms'] as const) {
      for (const options of [{ ctrlKey: true }, { altKey: true }, { shiftKey: true }, { metaKey: true }, { button: 1 }]) {
        const event = new MouseEvent('click', { ...options, cancelable: true });
        component[action](event);
        expect(event.defaultPrevented).toBe(false);
      }
    }
    const clickLinks = () => {
      fixture.nativeElement.querySelector('a[href="/privacy-policy"]').click();
      fixture.nativeElement.querySelector('a[href="/terms"]').click();
    };
    fixture.componentRef.setInput('networkUnavailable', true);
    fixture.detectChanges();
    clickLinks();
    expect(consent).not.toHaveBeenCalled();
    expect(terms).not.toHaveBeenCalled();
    fixture.componentRef.setInput('networkUnavailable', false);
    fixture.detectChanges();
    clickLinks();
    expect(consent).toHaveBeenCalledOnce();
    expect(terms).toHaveBeenCalledOnce();
  });

  it('opens a non-featured deep link once and returns from the article to More before releasing scroll', async () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    const selected = vi.fn();
    component.articleSelected.subscribe(selected);
    const overflow = document.body.style.overflow;
    fixture.componentRef.setInput('ideaCount', 1);
    fixture.detectChanges();
    view(component).openIdeasPopup();
    loadPublishedIdeaCardsPage.mockResolvedValue({ items: [card('outside', false)] });
    component.articleSlug = 'outside';
    await component['syncArticleRoute']();
    expect(view(component).selectedIdeaDetail()?.id).toBe('outside');
    await component['syncArticleRoute']();
    expect(loadPublishedIdeaCardsPage).toHaveBeenCalledOnce();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(selected).toHaveBeenCalledWith('');
    expect(view(component).ideasPopupOpen).toBe(true);
    expect(document.body.style.overflow).toBe('hidden');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(view(component).ideasPopupOpen).toBe(false);
    expect(document.body.style.overflow).toBe(overflow);
  });

  it('does not open a missing or mismatched article, and propagates a non-404 request failure', async () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    component.articleSlug = 'missing';
    loadPublishedIdeaCardsPage.mockRejectedValueOnce({ status: 404 })
      .mockResolvedValueOnce({ items: [card('other', false)] })
      .mockRejectedValueOnce({ status: 500 });
    await component['syncArticleRoute']();
    await component['syncArticleRoute']();
    expect(component['ideaArticlePopupOpen']).toBe(false);
    await expect(component['syncArticleRoute']()).rejects.toEqual({ status: 500 });
    expect(component['ideaArticlePopupOpen']).toBe(false);
  });

  it('resumes a pending featured page with the latest cards and exposes the remaining cursor', async () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    fixture.componentRef.setInput('articlesLoading', true);
    fixture.detectChanges();
    const ready = vi.fn();
    const pending = firstValueFrom(view(component).entryFeaturedIdeaSmartListLoadPage({
      page: 0, pageSize: 1, cursor: null
    })).then(ready);
    const older = card('older', true);
    older.eagerDetail!.sortAtIso = 'unknown';
    fixture.componentRef.setInput('ideaCards', [older, card('new', true)]);
    fixture.detectChanges();
    await Promise.resolve();
    expect(ready).not.toHaveBeenCalled();
    fixture.componentRef.setInput('articlesLoading', false);
    fixture.detectChanges();
    await pending;
    expect(ready).toHaveBeenCalledWith(expect.objectContaining({
      items: [expect.objectContaining({ id: 'entry-idea:new' })], total: 2, nextCursor: '1'
    }));
    expect(view(component).selectedIdeaDetail()?.id).toBe('new');
    component['selectedIdeaId'].set('older');
    expect(view(component).selectedIdeaDetail()?.id).toBe('older');
    expect(loadPublishedIdeaCardsPage).not.toHaveBeenCalled();
  });

  it('groups More articles by date and renders returned cards in the same list', async () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    const dated = card('dated', false);
    const undated = card('undated', false);
    undated.eagerDetail!.sortAtIso = '';
    loadPublishedIdeaCardsPage.mockResolvedValue({ items: [dated, undated], total: 2, nextCursor: null });
    fixture.componentRef.setInput('ideaCount', 2);
    fixture.detectChanges();
    view(component).openIdeasPopup();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelectorAll('.entry-idea-info-card').length).toBe(2);
    });
    expect(fixture.nativeElement.textContent).toContain('Fresh articles');
    expect(fixture.nativeElement.textContent).toContain('2026');
    component['ideasPopupModel']().onClose?.(new Event('click'));
    expect(view(component).ideasPopupOpen).toBe(false);
  });

  it('ignores malformed and other-language article clicks and supports a direct selection', () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    const selected = vi.fn();
    component.articleSelected.subscribe(selected);
    component['openIdeasPopup']();
    expect(component['article']()).toBeNull();
    expect(view(component).ideasPopupOpen).toBe(false);
    const item = card('published', true);
    item.eagerDetail!.lang = 'de';
    component['openIdeaArticlePopup'](item, new MouseEvent('click'));
    component['openIdeaArticlePopup']({ ...item, eagerDetail: {} });
    component['onFeaturedIdeaCardAction'](item, 'other');
    item.eagerDetail!.lang = 'en';
    for (const options of [{ ctrlKey: true }, { shiftKey: true }, { metaKey: true }, { altKey: true }, { button: 1 }]) {
      const event = new MouseEvent('click', { ...options, cancelable: true });
      component['openIdeaArticlePopup'](item, event);
      component['selectSection'](event, 'about');
      expect(event.defaultPrevented).toBe(false);
    }
    expect(selected).not.toHaveBeenCalled();
    expect(view(component).aboutPopupOpen).toBe(false);
    item.eagerDetail!.dateLabel = '';
    fixture.componentRef.setInput('ideaCards', [item]);
    component['openIdeasPopup'](item);
    expect(selected).toHaveBeenCalledExactlyOnceWith('published');
    expect(component['article']()?.popup.headerLabel).toBe('Fresh article');
    component['article']()?.popup.onClose?.(new Event('click'));
    expect(component['ideaArticlePopupOpen']).toBe(false);
  });

  it('updates localized metadata when moving between About and Partners', () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const metadata = TestBed.inject(WorkspaceDeploymentConfigurationService).applyPageMetadata;
    const original = location.href;
    try {
      history.replaceState(null, '', '/en/dating');
      fixture.componentRef.setInput('section', 'about');
      fixture.detectChanges();
      expect(metadata).toHaveBeenCalledWith('Meeting people was once social. | MyScoutee',
        'landing.footer.description', expect.any(String), false);
      TestBed.inject(LandingContentService).requestedMode.set('work');
      history.replaceState(null, '', '/en/work');
      fixture.componentRef.setInput('section', 'partners');
      fixture.detectChanges();
      expect(metadata).toHaveBeenLastCalledWith('landing.work.hero.history | MyScoutee',
        'landing.work.footer.description', expect.any(String), false);
      expect(view(fixture.componentInstance).aboutPopupOpen).toBe(false);
      expect(view(fixture.componentInstance).partnersPopupOpen).toBe(true);
      fixture.componentRef.setInput('section', '');
      fixture.detectChanges();
      expect(view(fixture.componentInstance).partnersPopupOpen).toBe(false);
    } finally { history.replaceState(null, '', original); }
  });

  it('prevents login when offline or ineligible and emits only recognized product selections', () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    const changed = vi.fn();
    const login = vi.fn();
    component.demoRequested.subscribe(login);
    component.modeSelected.subscribe(changed);
    for (const id of ['work', 'community', 'dating', 'other']) {
      component['selectUsageMode']({ item: { id } } as Parameters<typeof component['selectUsageMode']>[0]);
    }
    expect(changed.mock.calls).toEqual([['work'], ['community'], ['dating']]);
    fixture.componentRef.setInput('networkUnavailable', true);
    component['requestHeaderAuth']();
    fixture.componentRef.setInput('networkUnavailable', false);
    fixture.componentRef.setInput('authUnavailable', true);
    component['requestHeaderAuth']();
    expect(login).not.toHaveBeenCalled();
    component['openPreviewGuide']();
    component['previewGuidePopupModel'].onClose?.(new Event('click'));
    expect(component['previewGuideOpen']).toBe(false);
  });

  it('handles Tab before the Partners panel mounts and keeps focus on a panel without enabled actions', async () => {
    TestBed.overrideComponent(EntryLandingComponent, { set: { template: '' } });
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    component['openPartnersPopup']();
    const tab = () => {
      const key = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
      window.dispatchEvent(key);
      return key.defaultPrevented;
    };
    expect(tab()).toBe(false);
    expect(component['partnersPopupFocusableElements']()).toEqual([]);
    const panel = document.createElement('section');
    panel.className = 'ui-popup__panel';
    panel.tabIndex = -1;
    const body = document.createElement('div');
    body.className = 'entry-partners-popup-body';
    panel.append(body);
    document.body.append(panel);
    try {
      await new Promise(resolve => setTimeout(resolve));
      expect(document.activeElement === panel).toBe(true);
      panel.blur();
      expect(tab()).toBe(true);
      expect(document.activeElement === panel).toBe(true);
    } finally { panel.remove(); }
    component['closePartnersPopup']();
  });

  it('does not move focus into a panel that has already disappeared or back to a detached button', async () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    const trigger = document.createElement('button');
    const focus = vi.spyOn(trigger, 'focus');
    trigger.addEventListener('click', event => component['openPartnersPopup'](event));
    trigger.click();
    component['partnersPopupOpen'] = false;
    await new Promise(resolve => setTimeout(resolve));
    component.section = 'partners';
    const selected = vi.fn();
    component.sectionSelected.subscribe(selected);
    component['closePartnersPopup']();
    await new Promise(resolve => setTimeout(resolve));
    expect(selected).toHaveBeenCalledWith('');
    expect(focus).not.toHaveBeenCalled();
  });

  it('uses the current language when a preview has the right key but a different translation', async () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    const german = card('de', true);
    german.eagerDetail!.lang = 'de';
    german.eagerDetail!.contentKey = 'story';
    const english = card('story', true);
    english.eagerDetail!.lang = 'en';
    fixture.componentRef.setInput('ideaCards', [german]);
    fixture.componentRef.setInput('articleSlug', 'story');
    fixture.componentRef.setInput('articlesLoading', true);
    fixture.detectChanges();
    expect(loadPublishedIdeaCardsPage).not.toHaveBeenCalled();
    loadPublishedIdeaCardsPage.mockResolvedValue({ items: [english] });
    fixture.componentRef.setInput('articlesLoading', false);
    fixture.detectChanges();
    await Promise.resolve();
    expect(loadPublishedIdeaCardsPage).toHaveBeenCalledExactlyOnceWith(
      { contentKey: 'story', groupId: null, pageSize: 1 },
      { lang: 'en', signal: expect.any(AbortSignal) }
    );
    expect(view(component).selectedIdeaDetail()?.id).toBe('story');
    component['closeIdeaArticlePopup']();
  });

  it('uses the excerpt for empty mobile article text and retains the open article if More closes first', async () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    const item = card('intro', true);
    item.description = 'Excerpt';
    item.eagerDetail!.contentHtml = '';
    fixture.componentRef.setInput('ideaCards', [item]);
    fixture.componentRef.setInput('mobile', true);
    const page = await firstValueFrom(view(component).entryFeaturedIdeaSmartListLoadPage({ page: 0, pageSize: 0 }));
    expect(page.items[0]).toMatchObject({ detail: { contentHtml: 'Excerpt' } });
    component['openIdeasPopup']();
    component['openIdeaArticlePopup'](item);
    component['closeIdeasPopup']();
    expect(view(component).selectedIdeaDetail()?.id).toBe('intro');
    expect(component['ideaArticlePopupOpen']).toBe(true);
    component['closeIdeaArticlePopup']();
  });

  it('keeps the social network label when no handle is configured and preserves a newer page mode on teardown', () => {
    const original = socialLinks();
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const root = document.documentElement;
    const previous = root.dataset['landingMode'];
    try {
      socialLinks.set([{ ...original[0], handle: '' }]);
      fixture.detectChanges();
      expect(fixture.componentInstance['deploymentSocialLinks']()[0].ariaLabel).toBe(original[0].label);
      root.dataset['landingMode'] = 'community';
      fixture.destroy();
      expect(root.dataset['landingMode']).toBe('community');
    } finally {
      socialLinks.set(original);
      if (previous) root.dataset['landingMode'] = previous;
      else delete root.dataset['landingMode'];
    }
  });

  it('renders cards without a group marker and carries the SmartList transition state', () => {
    TestBed.overrideComponent(EntryLandingComponent, { set: { template: `
      @for (card of ideaCards(); track card.id) {
        <span>{{ (card | landingArticleCard).groupLabel ?? 'none' }}</span>
        <em>{{ (card | landingArticleCard:null:'leaving').state }}</em>
      }`
    } });
    const fixture = TestBed.createComponent(EntryLandingComponent);
    fixture.componentRef.setInput('ideaCards', [card('empty', false), { ...card('marked', false), groupLabel: 'Today' }]);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(Array.from(root.querySelectorAll('span'), item => item.textContent)).toEqual(['none', 'Today']);
    expect(root.querySelector('em')?.textContent).toBe('leaving');
  });

  it('ignores malformed previews and keeps undated articles without a public link out of route history', async () => {
    const fixture = TestBed.createComponent(EntryLandingComponent);
    const component = fixture.componentInstance;
    const metadata = TestBed.inject(WorkspaceDeploymentConfigurationService).applyPageMetadata;
    fixture.componentRef.setInput('ideaCards', null);
    expect(component['featuredIdeaCards']()).toEqual([]);
    component['applyArticleMetadata']();
    expect(metadata).not.toHaveBeenCalled();
    const selected = vi.fn();
    component.articleSelected.subscribe(selected);
    const unknown = card('older', true);
    Reflect.deleteProperty(unknown.eagerDetail!, 'sortAtIso');
    delete unknown.eagerDetail!.contentKey;
    const valid = card('dated', true);
    const invalid = { ...card('bad', true), eagerDetail: { title: 'Invalid' } };
    fixture.componentRef.setInput('ideaCards', [unknown, invalid, valid]);
    expect(view(component).featuredIdeaCards().map(item => item.id)).toEqual([valid.id, unknown.id]);
    expect(component['publishedIdeaCards']()[1].href).toBeUndefined();
    expect(component['entryIdeaSmartListConfig'].groupBy?.(unknown, { page: 0, pageSize: 1 })).toBe('Fresh articles');
    component['onArticlePage']({
      items: [unknown], cursorIndex: 0, groups: [], query: { page: 0, pageSize: 1 },
      total: 1, currentView: null, hasMore: false, initialLoading: false, loading: false,
      progress: 1, loadingProgress: 1, loadingOverdue: false, scrollable: false, stickyLabel: '',
      cursorTotal: 1, cursorProgress: 1, cursorCanPrev: false, cursorCanNext: false
    });
    expect(view(component).selectedIdeaDetail()?.id).toBe('older');
    expect(selected).not.toHaveBeenCalled();
    const auth = vi.fn();
    component.demoRequested.subscribe(auth);
    component['onEntryHeroCtaSelect']({ id: 'unknown' } as unknown as Parameters<typeof component['onEntryHeroCtaSelect']>[0]);
    expect(auth).not.toHaveBeenCalled();
  });

  it('defaults to ten articles when both the query and list omit the page size', async () => {
    const component = TestBed.createComponent(EntryLandingComponent).componentInstance;
    Reflect.deleteProperty(component['entryIdeaSmartListConfig'], 'pageSize');
    loadPublishedIdeaCardsPage.mockResolvedValue({ items: [], total: 0, nextCursor: null });
    await firstValueFrom(component['entryIdeaSmartListLoadPage']({ page: 0, pageSize: 0 }));
    expect(loadPublishedIdeaCardsPage).toHaveBeenCalledWith(
      expect.objectContaining({ pageSize: 10 }), expect.objectContaining({ lang: 'en' }));
  });
});

interface EntryLandingTestView {
  entryFeaturedIdeaSmartListLoadPage: SmartListLoadPage<InfoCardData<IdeaArticleDetailDto>>;
  featuredDetailConfig: SmartListConfig<InfoCardData<IdeaArticleDetailDto>>;
  entryHeroCtaItems(): Array<{ id: string; label: string; icon: string; disabled: boolean }>;
  featuredIdeaCards: () => InfoCardData<IdeaArticleDetailDto>[];
  entryIdeaSmartListLoadPage: SmartListLoadPage<InfoCardData<IdeaArticleDetailDto>>;
  entryIdeaSmartListConfig: SmartListConfig<InfoCardData<IdeaArticleDetailDto>>;
  onFeaturedIdeaCardAction: (card: InfoCardData<IdeaArticleDetailDto>, actionId: string) => void;
  selectedIdeaDetail: () => IdeaArticleDetailDto | null;
  openIdeasPopup: () => void;
  ideasPopupOpen: boolean;
  partnersPopupOpen: boolean;
  aboutPopupOpen: boolean;
  ideasPopupModel: () => { title?: string; subtitle?: string };
  requestDemo: () => void;
}

function view(component: EntryLandingComponent): EntryLandingTestView {
  return component as unknown as EntryLandingTestView;
}

function card(id: string, featured: boolean): InfoCardData<IdeaArticleDetailDto> {
  return {
    id: `entry-idea:${id}`,
    title: id,
    eagerDetail: {
      id, contentKey: id,
      title: id,
      excerpt: `${id} excerpt`,
      contentHtml: `<p>${id}</p>`,
      imageUrl: '',
      dateLabel: 'Jul 20, 2026',
      sortAtIso: '2026-07-20T10:00:00.000Z',
      featured
    }
  };
}

function managedImageUrl(variant: 'medium' | 'large'): string {
  return `/api/media/public?key=${encodeURIComponent(`images/owner/article/upload-1/${variant}.webp`)}`;
}

function interpolate(
  value: string,
  values: Readonly<Record<string, string | number>>
): string {
  return Object.entries(values).reduce(
    (result, [key, item]) => result.replaceAll(`{${key}}`, `${item}`),
    value
  );
}
