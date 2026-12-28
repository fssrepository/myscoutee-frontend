import { markLandingDebug } from '@fssrepository/myscoutee-base/app/shared/core/common/landing-debug';
import {
  PopupPresenceStore,
  DeploymentBrandComponent,
  InfoCardComponent,
  DetailCardComponent,
  WarpImageCardComponent,
  type InfoCardData,
  type WarpImageCardData,
  SmartListComponent,
  type ListQuery,
  type PageResult,
  type SmartListConfig,
  type SmartListItemRenderState,
  type SmartListLoadPage,
  type SmartListStateChange,
  PopupComponent,
  type PopupModel,
  AppMenuComponent,
  type AppMenuItem,
  type AppMenuModel,
  type AppMenuItemSelectEvent,
  I18nPipe
} from '@fssrepository/myscoutee-components';
import { LandingContentService } from '../../../shared/core/base/services/content/landing-content.service';
import { baseGroupId, type GroupType } from '../../../shared/core/contracts/groups/group-type';
import { groupTypeMenuItems, groupTypeTrigger } from '../../../shared/ui/converters/community/group-type-menu';
import { LandingGuideSurfaceDirective } from '@fssrepository/myscoutee-base/app/entry/components/entry-landing/landing-guide-surface.directive';
import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { Pipe, type PipeTransform, input, signal, afterNextRender, ChangeDetectorRef, Component, EventEmitter, HostListener, Input, OnChanges, OnDestroy, OnInit, Output, SimpleChanges, computed, effect, inject, ChangeDetectionStrategy } from '@angular/core';
import { MatRippleModule } from '@angular/material/core';
import { MatIconModule } from '@angular/material/icon';
import { BehaviorSubject, Observable, filter, from, map, of, take } from 'rxjs';

import type { AuthMode } from '../../../shared/core/common/workspace-constants';
import type { SupportedCountryDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import type { IdeaArticleDetailDto } from '../../../shared/core/contracts/content/publishing.interface';
import { ActivityUtils } from '../../../shared/core/base/activity-utils';
import { IdeaPostsService } from '../../../shared/core/base/services/content/idea-posts.service';
import { WorkspaceDeploymentConfigurationService } from '../../../shared/core/base/services/platform/workspace-deployment-configuration.service';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { PwaService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/pwa.service';

import { articlePath, landingLanguage } from '../../landing-route';

type IdeaInfoCard = InfoCardData<IdeaArticleDetailDto> & { href?: string };
type EntryHeroCtaId = 'explore' | 'join';

type HowStepSlide = WarpImageCardData;

type PartnerRoleTone = 'blue' | 'violet' | 'orange' | 'green' | 'pink' | 'teal';

interface PartnerRoleOverview {
  readonly id: string;
  readonly icon: string;
  readonly labelKey: string;
  readonly label?: string;
  readonly titleKey: string;
  readonly title?: string;
  readonly descriptionKey: string;
  readonly description?: string;
  readonly tone: PartnerRoleTone;
}

@Pipe({ name: 'landingArticleCard', standalone: true })
class LandingArticleCardPipe implements PipeTransform {
  transform(card: InfoCardData, groupLabel?: string | null, state?: SmartListItemRenderState | null): InfoCardData {
    return {
      ...card, groupLabel: groupLabel ?? card.groupLabel ?? null,
      state: state === 'active' || state === 'leaving' ? state : card.state ?? 'default',
      clickable: false
    };
  }
}

@Component({
  selector: 'app-entry-landing',
  standalone: true,
  imports: [
    NgTemplateOutlet,
    LandingArticleCardPipe,LandingGuideSurfaceDirective,
    DeploymentBrandComponent,
    InfoCardComponent,
    DetailCardComponent,
    WarpImageCardComponent,
    SmartListComponent,
    PopupComponent,
    CdkTrapFocus,
    AppMenuComponent,
    MatRippleModule,
    MatIconModule,
    I18nPipe
  ],
  templateUrl: './entry-landing.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './entry-landing.component.scss'
})
export class EntryLandingComponent implements OnInit, OnChanges, OnDestroy {
  private readonly documentRef = inject(DOCUMENT);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly landingContent = inject(LandingContentService);
  protected readonly landingMode = this.landingContent.mode;
  private readonly ideaPosts = inject(IdeaPostsService);
  private readonly i18n = inject(I18nService);
  private readonly deploymentConfiguration = inject(WorkspaceDeploymentConfigurationService);
  protected readonly deploymentBranding = this.deploymentConfiguration.branding;
  protected readonly deploymentSocialLinks = computed(() => this.deploymentConfiguration.socialLinks().map(link => {
    const handle = link.handle?.trim();
    return { ...link, ariaLabel: handle ? `${link.label} · ${handle}` : link.label };
  }));
  protected readonly heroGraphText = computed(() => {
    this.i18n.revision();
    const text = this.i18n.translate(this.heroKeys().graph, '6 people · 6 priority lists → 1 team');
    const splitAt = text.lastIndexOf('→') + 1;
    return { prefix: text.slice(0, splitAt), result: text.slice(splitAt).trim() };
  });

  @Input({ required: true }) authMode: AuthMode = 'selector';
  @Input() mobile = false;
  @Input() articlesLoading = false;
  @Input() articleSlug = '';
  @Input() section = '';
  @Output() readonly articleSelected = new EventEmitter<string>();
  @Output() readonly sectionSelected = new EventEmitter<string>();
  private articleRequest?: AbortController;
  @Input() contentError = '';
  readonly ideaCards = input<InfoCardData[]>([]);
  readonly ideaCount = input(0);
  readonly supportedCountries = input<readonly SupportedCountryDto[]>([]);
  readonly authUnavailable = input(false);
  @Input() authUnavailableLabel = 'entry.auth.unavailable';
  readonly networkUnavailable = input(false);
  @Input() networkUnavailableLabel = 'entry.auth.unavailable';

  @Output() readonly modeSelected = new EventEmitter<GroupType>();
  @Output() readonly demoRequested = new EventEmitter<void>();
  @Output() readonly firebaseAuthRequested = new EventEmitter<void>();
  @Output() readonly operatorRequested = new EventEmitter<void>();
  @Output() readonly consentRequested = new EventEmitter<void>();
  @Output() readonly termsRequested = new EventEmitter<void>();

  protected readonly partnerRoles: readonly PartnerRoleOverview[] = [
    {
      id: 'operator',
      icon: 'dns',
      labelKey: 'landing.partners.role.operator.label',
      label: 'Run it',
      titleKey: 'landing.partners.role.operator.title',
      title: 'Independent operator',
      descriptionKey: 'landing.partners.role.operator.description',
      description: 'In the planned model, run a branded deployment on a virtual private server (VPS). You own the community, partners and payment account; the software routes local funds directly to you.',
      tone: 'violet'
    },
    {
      id: 'commercial-partner',
      icon: 'storefront',
      labelKey: 'landing.partners.role.commercial.label',
      label: 'Supply experiences',
      titleKey: 'landing.partners.role.commercial.title',
      title: 'Venue or experience partner',
      descriptionKey: 'landing.partners.role.commercial.description',
      description: 'Offer venues, festivals, activities, travel or experiences through a local operator. Booking commission belongs to that operator—not the network owner.',
      tone: 'orange'
    },
    {
      id: 'community-partner',
      icon: 'groups',
      labelKey: 'landing.partners.role.community.label',
      label: 'Bring a community',
      titleKey: 'landing.partners.role.community.title',
      title: 'Community partner',
      descriptionKey: 'landing.partners.role.community.description',
      description: 'Bring an active local community and help turn mutual interest into group chats, events, attendance and feedback.',
      tone: 'blue'
    },
    {
      id: 'affiliate-partner',
      icon: 'group_add',
      labelKey: 'landing.partners.role.affiliate.label',
      titleKey: 'landing.partners.role.affiliate.title',
      descriptionKey: 'landing.partners.role.affiliate.description',
      tone: 'pink'
    },
    {
      id: 'strategic-collaborator',
      icon: 'handshake',
      labelKey: 'landing.partners.role.strategic.label',
      label: 'Build with us',
      titleKey: 'landing.partners.role.strategic.title',
      title: 'Strategic collaborator',
      descriptionKey: 'landing.partners.role.strategic.description',
      description: 'Contribute safety, privacy or graph expertise, product hardening, distribution or strategic funding.',
      tone: 'green'
    },
    {
      id: 'workplace-community',
      icon: 'corporate_fare',
      labelKey: 'landing.partners.role.workplace.label',
      titleKey: 'landing.partners.role.workplace.title',
      descriptionKey: 'landing.partners.role.workplace.description',
      tone: 'teal'
    }
  ];

  protected readonly entryHowSmartListConfig: SmartListConfig<HowStepSlide> = {
    showEmptyState: false,
    pageSize: 4,
    initialPageSize: 4,
    showStickyHeader: false,
    showFirstGroupMarker: false,
    showGroupMarker: () => false,
    groupBy: null,
    trackBy: (_index, slide) => slide.id,
    listLayout: 'card-grid',
    orientation: 'horizontal',
    compactHorizontal: true,
    desktopColumns: 1,
    mobileStepper: true,
    headerProgress: {
      enabled: true,
      kind: 'load-ring',
      tone: 'bright'
    },
    pagination: {
      mode: 'arrows',
      autoplayMs: () => this.popupPresence.visible() ? null : 5000
    },
    containerClass: {
      'entry-how-card-list': true
    }
  };

  protected readonly entryHowSmartListLoadPage: SmartListLoadPage<HowStepSlide> = (
    query: ListQuery
  ): Observable<PageResult<HowStepSlide>> => {
    return from(this.landingContent.loadOnce(baseGroupId(this.landingMode()))).pipe(map(state => {
      const slides = state.slides ?? [];
      const pageSize = Math.max(1, Math.trunc(Number(query.pageSize) || Number(this.entryHowSmartListConfig.pageSize) || slides.length));
      const page = Math.max(0, Math.trunc(Number(query.page) || 0));
      const start = page * pageSize;
      const items = slides.slice(start, start + pageSize);
      return {
        items,
        total: slides.length,
        nextCursor: start + items.length < slides.length ? `${start + items.length}` : null
      };
    }));
  };

  protected countriesPopupOpen = false;
  protected aboutPopupOpen = false;
  protected previewGuideOpen = false;
  protected partnersPopupOpen = false;
  protected ideasPopupOpen = false;
  protected ideaArticlePopupOpen = false;
  protected articleViewer: {
    config: SmartListConfig<IdeaInfoCard>;
    loadPage: SmartListLoadPage<IdeaInfoCard>;
  } | null = null;
  protected readonly selectedIdeaId = signal('');
  protected readonly appVersionLabel = inject(PwaService).appVersionLabel;
  protected readonly howSmartListQuery = computed(() => ({ filters: { groupId: baseGroupId(this.landingMode()) } }));
  protected featuredIdeaQuery = { filters: { signature: '' } };
  private readonly articlesReadySignal = new BehaviorSubject<number>(0);
  private readonly selectedIdeaDetailRef = signal<IdeaArticleDetailDto | null>(null);
  private readonly ideasPopupArticleCount = signal<number | null>(null);
  private ideasPopupLoadGeneration = 0;

  protected readonly desktopArticleLimit = 4;
  private readonly featuredListDefaults: SmartListConfig<IdeaInfoCard> = {
    emptyLabel: 'landing.articles.empty.title',
    emptyDescription: 'landing.articles.empty.description',
    showStickyHeader: false,
    showFirstGroupMarker: false,
    showGroupMarker: () => false,
    groupBy: null,
    trackBy: (_index, card) => card.id
  };

  protected readonly featuredDetailConfig: SmartListConfig<IdeaInfoCard> = {
    ...this.featuredListDefaults,
    pageSize: this.desktopArticleLimit,
    listLayout: 'stack',
    snapMode: 'none',
    headerProgress: { enabled: false }
  };

  private desktopArticle(card: IdeaInfoCard, index: number) {
    const post = card.eagerDetail!;
    const imageUrl = ActivityUtils.mediaImageVariantUrl(post.imageUrl, 'large');
    return {
      ...card, imagePosition: index % 2 ? 'end' : 'start',
      detail: {
        title: post.title, imageUrl,
        contentHtml: ActivityUtils.mediaImageVariantHtml(post.contentHtml, 'large', imageUrl)
      }
    };
  }

  protected readonly featuredCarouselConfig: SmartListConfig<IdeaInfoCard> = {
    ...this.featuredListDefaults,
    pageSize: 8,
    initialPageSize: 8,
    listLayout: 'card-grid',
    orientation: 'horizontal',
    desktopColumns: 4,
    mobileStepper: true,
    headerProgress: {
      enabled: true
    },
    pagination: {
      mode: 'arrows'
    }
  };

  protected readonly entryFeaturedIdeaSmartListLoadPage: SmartListLoadPage<IdeaInfoCard> = (
    query: ListQuery
  ): Observable<PageResult<IdeaInfoCard>> => {
    if (this.articlesLoading) {
      return this.articlesReadySignal.pipe(
        filter(() => !this.articlesLoading),
        take(1),
        map(() => this.featuredIdeaPageResult(query))
      );
    }
    return of(this.featuredIdeaPageResult(query));
  };

  protected readonly entryIdeaSmartListConfig: SmartListConfig<IdeaInfoCard> = {
    pageSize: 10,
    initialPageSize: 10,
    defaultView: 'day',
    defaultDirection: 'desc',
    defaultGroupBy: 'submittedDay',
    emptyLabel: 'landing.articles.empty.title',
    emptyDescription: 'landing.articles.empty.description',
    emptyStickyLabel: 'articles',
    showStickyHeader: true,
    showFirstGroupMarker: true,
    groupBy: card => this.ideaDayGroupLabel(this.ideaCardDetail(card)),
    trackBy: (_index, card) => card.id,
    listLayout: 'card-grid',
    desktopColumns: 3,
    snapMode: 'mandatory',
    scrollPaddingTop: '2.6rem',
    headerProgress: {
      enabled: true
    },
    containerClass: {
      'experience-card-list': true,
      'assets-card-list': true
    }
  };

  protected readonly entryIdeaSmartListLoadPage: SmartListLoadPage<IdeaInfoCard> = (query, context) => from(
    this.loadIdeaCardsPage(query, context?.signal)
  );

  private landingPopupScrollLocked = false;
  private previousBodyOverflow = '';
  private partnersPopupTrigger: HTMLElement | null = null;
  private readonly popupPresence = inject(PopupPresenceStore);
  private partnersPopupFocusTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly heroKeys = computed(() => {
    const mode = this.landingMode();
    const prefix = mode === 'dating' ? 'landing.hero' : `landing.${mode}.hero`;
    return {
      usageModeItems: this.buildUsageModeItems(mode),
      graph: `${prefix}.graph`, history: `${prefix}.history`,
      return: `${prefix}.return`, eventFormats: `${prefix}.event.formats`,
      joinPrompt: `${prefix}.join.prompt`
    };
  });

  protected readonly usageModeMenuModel: AppMenuModel = { density: 'compact' };

  private readonly workspace = inject(GroupWorkspaceContextService);

  private buildUsageModeItems(selected: GroupType): AppMenuItem[] | null {
    const types = this.workspace.enabledTypes();
    if (this.deploymentConfiguration.loading() || types.length < 2 || !this.workspace.interfaceModeSwitchEnabled()) return null;
    const trigger = groupTypeTrigger(selected);
    return [{ id: 'usage-mode', kind: 'select-trigger', label: trigger.label, icon: trigger.icon,
      palette: trigger.palette, layout: 'pill', surface: 'tinted',
      items: groupTypeMenuItems(selected, types) }];
  }

  protected selectUsageMode(event: AppMenuItemSelectEvent): void {
    if (event.item.id === 'dating' || event.item.id === 'work' || event.item.id === 'community') this.modeSelected.emit(event.item.id);
  }

  constructor() {
    afterNextRender(() => markLandingDebug('landing.rendered'));
    effect(onCleanup => {
      const root = this.documentRef.documentElement;
      const mode = this.landingMode();
      this.ideasPopupLoadGeneration++;
      root.dataset['landingMode'] = mode;
      onCleanup(() => { if (root.dataset['landingMode'] === mode) delete root.dataset['landingMode']; });
    });
  }

  ngOnInit(): void {
    void this.deploymentConfiguration.initialize();
    this.updateFeaturedIdeaSmartListFilters();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['networkUnavailable'] && !this.networkUnavailable()) void this.deploymentConfiguration.initialize();
    if (changes['ideaCards'] || changes['articlesLoading']) {
      this.updateFeaturedIdeaSmartListFilters();
      this.articlesReadySignal.next(Date.now());
    }
    if (changes['section']) {
      if (this.aboutPopupOpen && this.section !== 'about') this.closeAboutPopup();
      if (this.partnersPopupOpen && this.section !== 'partners') this.closePartnersPopup();
      if (this.section === 'about' && !this.aboutPopupOpen) this.openAboutPopup();
      if (this.section === 'partners' && !this.partnersPopupOpen) this.openPartnersPopup();
    }
    if (!this.articlesLoading && !this.articleSlug && landingLanguage(this.documentRef.location.pathname)) {
      const prefix = this.landingMode() === 'dating' ? 'landing' : `landing.${this.landingMode()}`;
      this.deploymentConfiguration.applyPageMetadata(
        `${this.i18n.translate(prefix + '.hero.history')} | MyScoutee`,
        this.i18n.translate(prefix + '.footer.description'), '/assets/icon/android-chrome-512x512.png', false
      );
    }
    if (changes['articleSlug'] || (this.articleSlug && (changes['ideaCards'] || changes['articlesLoading']))) {
      void this.syncArticleRoute();
    }
  }

  ngOnDestroy(): void {
    this.articleRequest?.abort();
    this.clearPartnersPopupFocusTimer();
    this.restoreLandingPopupScrollLock();
  }

  @HostListener('window:keydown', ['$event'])
  protected onWindowKeydown(event: KeyboardEvent): void {
    if (event.key === 'Tab' && this.partnersPopupOpen) {
      this.trapPartnersPopupFocus(event);
    }
  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onEscape(event: Event): void {
    if (!this.countriesPopupOpen && !this.aboutPopupOpen && !this.previewGuideOpen && !this.partnersPopupOpen && !this.ideasPopupOpen && !this.ideaArticlePopupOpen) {
      return;
    }
    event.preventDefault();
    if (this.countriesPopupOpen) {
      this.closeCountriesPopup();
      return;
    }
    if (this.aboutPopupOpen) {
      this.closeAboutPopup();
      return;
    }
    if (this.ideaArticlePopupOpen) {
      this.closeIdeaArticlePopup();
      return;
    }
    if (this.previewGuideOpen) {
      this.closePreviewGuide();
      return;
    }
    if (this.partnersPopupOpen) {
      this.closePartnersPopup();
      return;
    }
    this.closeIdeasPopup();
  }

  protected get isFirebaseAuthMode(): boolean {
    return this.authMode === 'firebase';
  }

  protected readonly entryHeroCtaModel: AppMenuModel<EntryHeroCtaId> = { actionSizing: 'content' };

  protected readonly entryHeroCtaItems = computed<readonly AppMenuItem<EntryHeroCtaId>[]>(() => {
    return [
      {
        id: 'explore',
        label: 'landing.explore.action',
        icon: 'rocket_launch',
        kind: 'action',
        layout: 'action',
        palette: 'brand',
        disabled: this.networkUnavailable()
      },
      {
        id: 'join',
        label: 'landing.hero.free.to.join',
        icon: 'login',
        kind: 'action',
        layout: 'action',
        palette: 'gold',
        disabled: this.networkUnavailable() || this.authUnavailable()
      }
    ];
  });

  protected readonly joinCtaItems = computed(() => this.entryHeroCtaItems().filter(item => item.id === 'join'));

  protected onEntryHeroCtaSelect(
    event: AppMenuItemSelectEvent<EntryHeroCtaId>
  ): void {
    if (event.id === 'explore') {
      this.requestDemo();
    } else if (event.id === 'join') {
      this.requestHeaderAuth();
    }
  }

  protected requestDemo(): void {
    if (this.networkUnavailable()) {
      return;
    }
    this.demoRequested.emit();
  }

  protected requestHeaderAuth(): void {
    markLandingDebug('login.click');
    if (this.networkUnavailable() || this.authUnavailable()) {
      return;
    }
    if (this.isFirebaseAuthMode) {
      this.firebaseAuthRequested.emit();
      return;
    }
    this.demoRequested.emit();
  }

  protected selectSection(event: MouseEvent, section: 'about' | 'partners'): void {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button > 0) return;
    if (section === 'about') this.openAboutPopup(event);
    else this.openPartnersPopup(event);
    this.sectionSelected.emit(section);
  }

  protected requestConsent(event?: Event): void {
    if (event instanceof MouseEvent && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button > 0)) return;
    event?.preventDefault();
    if (this.networkUnavailable()) {
      return;
    }
    this.consentRequested.emit();
  }

  protected requestTerms(event?: Event): void {
    if (event instanceof MouseEvent && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button > 0)) return;
    event?.preventDefault();
    if (this.networkUnavailable()) {
      return;
    }
    this.termsRequested.emit();
  }

  protected openAboutPopup(event?: Event): void {
    markLandingDebug('about.open');
    event?.preventDefault();
    event?.stopPropagation();
    this.aboutPopupOpen = true;
    this.syncLandingPopupScrollLock();
  }

  protected closeAboutPopup(): void {
    this.aboutPopupOpen = false;
    if (this.section === 'about') this.sectionSelected.emit('');
    this.syncLandingPopupScrollLock();
  }

  protected readonly aboutPopupModel: PopupModel = {
    headerBadge: 'landing.about.header.badge',
    title: 'landing.about.title',
    subtitle: 'landing.about.subtitle',
    ariaLabel: 'landing.about.aria',
    closeAriaLabel: 'landing.about.close.aria',
    size: 'default',
    height: 'auto',
    headerLayout: 'document',
    headerTone: 'accent',
    headerPalette: 'violet',
    backdropTone: 'dim',
    onClose: () => this.closeAboutPopup()
  };

  protected openCountriesPopup(): void {
    markLandingDebug('countries.open');
    this.countriesPopupOpen = true;
    this.syncLandingPopupScrollLock();
  }

  protected closeCountriesPopup(): void {
    this.countriesPopupOpen = false;
    this.syncLandingPopupScrollLock();
  }

  protected readonly countriesPopupModel = computed<PopupModel>(() => {
    this.i18n.revision();
    return {
      title: this.i18n.translate('landing.supported.countries', 'Supported countries'),
      ariaLabel: this.i18n.translate('landing.supported.countries', 'Supported countries'),
      closeAriaLabel: 'close',
      size: 'small',
      height: 'auto',
      mobilePresentation: 'compact',
      headerLayout: 'document',
      backdropTone: 'dim',
      onClose: () => this.closeCountriesPopup()
    };
  });

  protected readonly countries = computed(() => {
    this.i18n.revision();
    const names = new Intl.DisplayNames([this.i18n.currentLanguage()], { type: 'region', fallback: 'none' });
    return this.supportedCountries().map(country => {
      const code = country.countryCode?.toUpperCase();
      const valid = /^[A-Z]{2}$/.test(code);
      return {
        countryCode: country.countryCode,
        flag: valid ? String.fromCodePoint(...[...code].map(letter => 127397 + letter.charCodeAt(0))) : '',
        label: valid ? names.of(code) ?? country.countryName : country.countryName
      };
    });
  });

  protected openPreviewGuide(event?: Event): void {
    markLandingDebug('bug.open');
    event?.preventDefault();
    event?.stopPropagation();
    this.previewGuideOpen = true;
    this.syncLandingPopupScrollLock();
  }

  protected closePreviewGuide(): void {
    this.previewGuideOpen = false;
    this.syncLandingPopupScrollLock();
  }

  protected readonly previewGuidePopupModel: PopupModel = {
    title: 'bug.report',
    ariaLabel: 'bug.report',
    closeAriaLabel: 'close',
    size: 'small',
    height: 'auto',
    headerLayout: 'document',
    headerTone: 'accent',
    headerPalette: 'amber',
    backdropTone: 'dim',
    onClose: () => this.closePreviewGuide()
  };

  protected openPartnersPopup(event?: Event): void {
    markLandingDebug('partners.open');
    event?.preventDefault();
    event?.stopPropagation();
    const trigger = event?.currentTarget as HTMLElement | null | undefined;
    this.partnersPopupTrigger = typeof trigger?.focus === 'function' ? trigger : null;
    this.partnersPopupOpen = true;
    this.syncLandingPopupScrollLock();
    this.schedulePartnersPopupFocus();
  }

  protected closePartnersPopup(): void {
    const trigger = this.partnersPopupTrigger;
    this.partnersPopupTrigger = null;
    this.partnersPopupOpen = false;
    if (this.section === 'partners') this.sectionSelected.emit('');
    this.syncLandingPopupScrollLock();
    this.clearPartnersPopupFocusTimer();
    if (trigger) {
      this.partnersPopupFocusTimer = setTimeout(() => {
        this.partnersPopupFocusTimer = null;
        if (trigger.isConnected) {
          trigger.focus();
        }
      });
    }
  }

  protected requestOperatorAccess(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.closePartnersPopup();
    this.operatorRequested.emit();
  }

  protected readonly partnersPopupModel: PopupModel = {
    headerBadge: 'landing.partners.header.badge',
    title: 'landing.partners.title',
    subtitle: 'landing.partners.subtitle',
    ariaLabel: 'landing.partners.aria',
    closeAriaLabel: 'landing.partners.close.aria',
    size: 'default',
    height: 'auto',
    headerLayout: 'document',
    headerTone: 'accent',
    headerPalette: 'slate',
    backdropTone: 'dim',
    onClose: () => this.closePartnersPopup()
  };

  protected readonly featuredIdeaCards = computed<IdeaInfoCard[]>(() => {
    return this.publishedIdeaCards()
      .filter(card => this.ideaCardDetail(card)?.featured === true)
      .slice(0, 8)
      .map(card => ({ ...card, menuActions: [], menuTitle: null, clickable: false }));
  });

  private readonly carouselIdeaCards = computed<IdeaInfoCard[]>(() =>
    this.featuredIdeaCards().map(card => ({
      ...card,
      metaRows: [],
      mediaEnd: null,
      descriptionLines: 4,
      description: ActivityUtils.htmlToText(card.eagerDetail!.contentHtml) || card.description
    }))
  );

  protected readonly publishedIdeaCards = computed<IdeaInfoCard[]>(() => {
    return [...(this.ideaCards() ?? [])]
      .map(card => this.asIdeaInfoCard(card))
      .filter(card => {
        const detail = this.ideaCardDetail(card);
        return Boolean(detail);
      })
      .sort((left, right) => this.ideaSortValue(this.ideaCardDetail(right)) - this.ideaSortValue(this.ideaCardDetail(left)));
  });

  protected readonly publishedIdeaCount = computed<number>(() => {
    const explicitCount = Math.max(0, Math.trunc(Number(this.ideaCount()) || 0));
    return Math.max(explicitCount, this.publishedIdeaCards().length);
  });

  protected readonly selectedIdeaDetail = computed<IdeaArticleDetailDto | null>(() => {
    const selected = this.selectedIdeaDetailRef();
    const id = this.selectedIdeaId();
    if (selected?.id === id) {
      return selected;
    }
    const published = this.publishedIdeaCards()
      .map(card => this.ideaCardDetail(card))
      .filter((detail): detail is IdeaArticleDetailDto => Boolean(detail));
    return published.find(detail => detail.id === id)
      ?? published[0]
      ?? null;
  });

  protected readonly article = computed(() => {
    const post = this.selectedIdeaDetail();
    if (!post) return null;
    this.i18n.revision();
    return {
      post, popup: this.ideaArticlePopupModel(post),
      html: this.articleViewer ? '' : ActivityUtils.mediaImageVariantHtml(post.contentHtml ?? '', 'large')
    };
  });

  protected ideaCardDetail(card: InfoCardData | null | undefined): IdeaArticleDetailDto | null {
    const detail = card?.eagerDetail;
    return this.isIdeaArticleDetail(detail) ? detail : null;
  }

  protected openIdeasPopup(card?: InfoCardData, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    const published = this.publishedIdeaCards();
    if (this.publishedIdeaCount() === 0) {
      return;
    }
    if (card) {
      this.openIdeaArticlePopup(card);
      return;
    }
    this.selectedIdeaId.set(this.ideaCardDetail(published[0])?.id ?? '');
    this.selectedIdeaDetailRef.set(null);
    this.ideasPopupArticleCount.set(null);
    this.ideasPopupLoadGeneration += 1;
    this.ideasPopupOpen = true;
    this.syncLandingPopupScrollLock();
  }

  private async syncArticleRoute(): Promise<void> {
    this.articleRequest?.abort();
    const key = this.articleSlug;
    if (this.ideaArticlePopupOpen && (!key || this.selectedIdeaDetail()?.contentKey !== key || this.articlesLoading)) {
      this.closeIdeaArticlePopup(false);
    }
    if (!key || this.articlesLoading || this.contentError) return;
    if (this.ideaArticlePopupOpen) {
      this.applyArticleMetadata();
      return;
    }
    const lang = this.i18n.currentLanguage();
    const card = this.publishedIdeaCards().find(item => item.eagerDetail?.contentKey === key
      && (!item.eagerDetail.lang || item.eagerDetail.lang === lang));
    if (card) {
      this.openIdeaArticlePopup(card, undefined, false);
      return;
    }
    const request = this.articleRequest = new AbortController();
    try {
      const result = await this.ideaPosts.loadPublishedIdeaCardsPage({
        contentKey: key, groupId: baseGroupId(this.landingMode()), pageSize: 1
      }, { lang, signal: request.signal });
      if (!request.signal.aborted && result.items[0]?.eagerDetail?.contentKey === key) {
        this.openIdeaArticlePopup(result.items[0], undefined, false);
        this.cdr.markForCheck();
      }
    } catch (error) {
      if (!request.signal.aborted && (error as { status?: number }).status !== 404) throw error;
    }
  }

  private applyArticleMetadata(): void {
    const post = this.selectedIdeaDetail();
    if (post) this.deploymentConfiguration.applyPageMetadata(
      `${post.title} | MyScoutee`, post.excerpt, post.imageUrl || '/assets/icon/android-chrome-512x512.png', true
    );
  }

  protected openIdeaArticlePopup(card: InfoCardData, event?: MouseEvent, navigate = true): void {
    if (event && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button > 0)) return;
    const detail = this.ideaCardDetail(card);
    if (!detail || (event && detail.lang && detail.lang !== this.i18n.currentLanguage())) return;
    markLandingDebug('article.open');
    event?.preventDefault();
    event?.stopPropagation();
    const featured = this.mobile && !this.ideasPopupOpen ? this.featuredIdeaCards() : [];
    const initialIndex = featured.findIndex(item => item.eagerDetail?.id === detail.id);
    if (initialIndex >= 0 && featured.length > 1) {
      const items = featured.map(item => ({
        ...item, html: ActivityUtils.mediaImageVariantHtml(item.eagerDetail!.contentHtml ?? '', 'large')
      }));
      this.articleViewer = {
        config: {
          ...this.featuredCarouselConfig,
          snapMode: 'mandatory',
          desktopColumns: 1,
          headerProgress: { enabled: false },
          pagination: { mode: 'arrows', initialIndex }
        },
        loadPage: () => of({ items, total: items.length, nextCursor: null })
      };
    }
    this.selectedIdeaId.set(detail.id);
    this.selectedIdeaDetailRef.set(detail);
    this.ideaArticlePopupOpen = true;
    if (navigate && detail.contentKey) this.articleSelected.emit(detail.contentKey);
    if (!navigate) this.applyArticleMetadata();
    this.syncLandingPopupScrollLock();
  }

  protected closeIdeasPopup(): void {
    this.ideasPopupOpen = false;
    this.ideasPopupArticleCount.set(null);
    this.ideasPopupLoadGeneration += 1;
    if (!this.ideaArticlePopupOpen) {
      this.selectedIdeaId.set('');
      this.selectedIdeaDetailRef.set(null);
    }
    this.syncLandingPopupScrollLock();
  }

  protected onArticlePage(state: SmartListStateChange<IdeaInfoCard>): void {
    const post = state.items[state.cursorIndex]?.eagerDetail;
    if (!post || post.id === this.selectedIdeaId()) return;
    this.selectedIdeaId.set(post.id);
    this.selectedIdeaDetailRef.set(post);
    if (post.contentKey) this.articleSelected.emit(post.contentKey);
  }

  protected closeIdeaArticlePopup(navigate = true): void {
    if (navigate && this.articleSlug) this.articleSelected.emit('');
    this.ideaArticlePopupOpen = false;
    this.articleViewer = null;
    if (!this.ideasPopupOpen) {
      this.selectedIdeaId.set('');
      this.selectedIdeaDetailRef.set(null);
    }
    this.syncLandingPopupScrollLock();
  }

  protected onFeaturedIdeaCardAction(card: InfoCardData, actionId: string): void {
    if (actionId !== 'viewArticle') {
      return;
    }
    this.openIdeaArticlePopup(card);
  }

  protected ideaDateLabel(detail: IdeaArticleDetailDto | null): string {
    return detail?.dateLabel?.trim()
      || this.i18n.translate('fresh.article', 'Fresh article');
  }

  protected ideaArticlePopupModel(detail: IdeaArticleDetailDto): PopupModel {
    return {
      headerLabel: this.ideaDateLabel(detail),
      headerLabelIcon: 'calendar_today',
      title: detail.title,
      subtitle: detail.excerpt,
      ariaLabel: this.i18n.translate('article', 'Article'),
      closeAriaLabel: this.i18n.translate(
        'close.article',
        'Close article'
      ),
      translateHeaderLabel: false,
      translateTitle: false,
      translateSubtitle: false,
      size: 'wide',
      height: 'full',
      headerLayout: 'article',
      bodyLayout: 'flush',
      onClose: () => this.closeIdeaArticlePopup()
    };
  }

  protected readonly ideasPopupModel = computed<PopupModel>(() => {
    this.i18n.revision();
    const articleCount = this.ideasPopupArticleCount() ?? this.publishedIdeaCount();
    const title = this.articlesTitle();
    const countKey = articleCount === 1
      ? 'landing.articles.count.one'
      : 'landing.articles.count.many';
    return {
      title,
      subtitle: this.i18n.translateParams(
        countKey,
        { count: articleCount }
      ),
      ariaLabel: title,
      closeAriaLabel: this.i18n.translate(
        'close.articles',
        'Close articles'
      ),
      translateTitle: false,
      translateSubtitle: false,
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      onClose: () => this.closeIdeasPopup()
    };
  });

  protected readonly articlesTitle = computed<string>(() => {
    this.i18n.revision();
    return this.i18n.translateParams(
      'landing.articles.title',
      { productName: this.deploymentBranding().productName }
    );
  });

  private updateFeaturedIdeaSmartListFilters(): void {
    const signature = this.featuredIdeaCards()
      .map(card => this.ideaCardDetail(card)?.id ?? card.id ?? '')
      .join('|');
    this.featuredIdeaQuery = { filters: { signature } };
  }

  private featuredIdeaPageResult(query: ListQuery): PageResult<IdeaInfoCard> {
    const cards = this.mobile ? this.carouselIdeaCards() : this.featuredIdeaCards().slice(0, this.desktopArticleLimit);
    const pageSize = Math.max(1, Math.trunc(Number(query.pageSize) || cards.length));
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const start = page * pageSize;
    const pageCards = cards.slice(start, start + pageSize);
    const items = this.mobile ? pageCards : pageCards.map((card, index) => this.desktopArticle(card, start + index));
    return {
      items,
      total: cards.length,
      nextCursor: start + items.length < cards.length ? `${start + items.length}` : null
    };
  }

  private async loadIdeaCardsPage(
    query: ListQuery,
    signal?: AbortSignal
  ): Promise<PageResult<IdeaInfoCard>> {
    const loadGeneration = this.ideasPopupLoadGeneration;
    const pageSize = Math.max(
      1,
      Math.trunc(Number(query.pageSize) || Number(this.entryIdeaSmartListConfig.pageSize) || 10)
    );
    const result = await this.ideaPosts.loadPublishedIdeaCardsPage({
      page: Math.max(0, Math.trunc(Number(query.page) || 0)),
      pageSize,
      cursor: query.cursor ?? null,
      groupId: baseGroupId(this.landingMode())
    }, { lang: this.i18n.currentLanguage(), signal });
    if (this.ideasPopupOpen && loadGeneration === this.ideasPopupLoadGeneration) {
      this.ideasPopupArticleCount.set(result.total);
      this.cdr.markForCheck();
    }
    return { ...result, items: result.items.map(card => this.asIdeaInfoCard(card)) };
  }

  private asIdeaInfoCard(card: InfoCardData): IdeaInfoCard {
    const detail = this.ideaCardDetail(card);
    return {
      ...card as IdeaInfoCard,
      href: detail?.contentKey ? articlePath(detail.lang || this.i18n.currentLanguage(), this.landingMode(), detail.contentKey) : undefined
    };
  }

  private isIdeaArticleDetail(value: unknown): value is IdeaArticleDetailDto {
    return Boolean(value)
      && typeof value === 'object'
      && typeof (value as { id?: unknown }).id === 'string'
      && typeof (value as { title?: unknown }).title === 'string'
      && typeof (value as { contentHtml?: unknown }).contentHtml === 'string';
  }

  private ideaSortValue(detail: IdeaArticleDetailDto | null): number {
    const parsed = Date.parse(detail?.sortAtIso ?? '');
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private ideaDayGroupLabel(detail: IdeaArticleDetailDto | null): string {
    const parsed = Date.parse(detail?.sortAtIso ?? '');
    if (!Number.isFinite(parsed)) {
      return 'Fresh articles';
    }
    return new Intl.DateTimeFormat(undefined, {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    }).format(new Date(parsed));
  }

  private syncLandingPopupScrollLock(): void {
    const shouldLock = this.countriesPopupOpen
      || this.aboutPopupOpen
      || this.previewGuideOpen
      || this.partnersPopupOpen
      || this.ideasPopupOpen
      || this.ideaArticlePopupOpen;
    if (shouldLock && !this.landingPopupScrollLocked) {
      this.previousBodyOverflow = this.documentRef.body.style.overflow;
      this.documentRef.body.style.overflow = 'hidden';
      this.landingPopupScrollLocked = true;
      return;
    }
    if (!shouldLock) {
      this.restoreLandingPopupScrollLock();
    }
  }

  private restoreLandingPopupScrollLock(): void {
    if (!this.landingPopupScrollLocked) {
      return;
    }
    this.documentRef.body.style.overflow = this.previousBodyOverflow;
    this.previousBodyOverflow = '';
    this.landingPopupScrollLocked = false;
  }

  private schedulePartnersPopupFocus(): void {
    this.clearPartnersPopupFocusTimer();
    this.partnersPopupFocusTimer = setTimeout(() => {
      this.partnersPopupFocusTimer = null;
      if (!this.partnersPopupOpen) {
        return;
      }
      const focusable = this.partnersPopupFocusableElements();
      (focusable[0] ?? this.partnersPopupPanel())?.focus();
    });
  }

  private trapPartnersPopupFocus(event: KeyboardEvent): void {
    const panel = this.partnersPopupPanel();
    if (!panel) {
      return;
    }
    const focusable = this.partnersPopupFocusableElements();
    if (focusable.length === 0) {
      event.preventDefault();
      panel.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = this.documentRef.activeElement;
    if (!panel.contains(active)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
      return;
    }
    if ((event.shiftKey && active === first) || (!event.shiftKey && active === last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  }

  private partnersPopupPanel(): HTMLElement | null {
    return this.documentRef
      .querySelector<HTMLElement>('.entry-partners-popup-body')
      ?.closest<HTMLElement>('.ui-popup__panel')
      ?? null;
  }

  private partnersPopupFocusableElements(): HTMLElement[] {
    const panel = this.partnersPopupPanel();
    if (!panel) {
      return [];
    }
    return Array.from(panel.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ));
  }

  private clearPartnersPopupFocusTimer(): void {
    if (this.partnersPopupFocusTimer === null) {
      return;
    }
    clearTimeout(this.partnersPopupFocusTimer);
    this.partnersPopupFocusTimer = null;
  }
}
