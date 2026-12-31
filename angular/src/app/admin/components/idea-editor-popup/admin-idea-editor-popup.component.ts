import { editorFragment, clipboardImageHtml, formatHtmlFragment } from '../editor-html';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { WorkspaceHelpContent } from '../../../shared/core/base/builders/help/workspace-help-center-content.builder';
import { ImageDetailsMap, normalizeImageDetails } from '../../../shared/core/contracts/media/image-gallery.interface';
import {
  ImageGalleryStore,
  CARD_MENU_ACTIONS,
  InfoCardComponent,
  type InfoCardData,
  type CardMenuActionEvent,
  type CardMenuRequestEvent,
  type CardMenuAction,
  ImageCarouselComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuModel,
  type AppMenuPalette,
  IndicatorComponent,
  PopupComponent,
  type PopupActionEvent,
  type PopupMenuSelectEvent,
  type PopupModel,
  SmartListComponent,
  type ListQuery,
  type PageResult,
  type SmartListConfig,
  type SmartListConverter,
  type SmartListLoadPage,
  DialogStore,
  type DialogConfig,
  I18nPipe
} from '@fssrepository/myscoutee-components';
import {
  CommonModule
} from '@angular/common';
import {
  signal,
  computed,
  linkedSignal,
  DestroyRef,
  Component,
  HostListener,
  ViewChild,
  effect,
  inject,
  untracked,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  FormsModule
} from '@angular/forms';
import {
  MatIconModule
} from '@angular/material/icon';
import {
  Observable,
  from
} from 'rxjs';

import {
  APP_STATIC_DATA
} from '../../../shared/core/common/app-static-data';
import { ideaPostContentKey } from '../../../shared/core/contracts/content/publishing.interface';
import { ActivityUtils } from '../../../shared/core/base/activity-utils';
import {
  IdeaPostsService,
  type IdeaPostAdminCountsDto,
  type IdeaPostAdminFilter,
  type IdeaArticleDetailDto,
  type IdeaPostDto,
  type IdeaPostSaveRequestDto
} from '../../../shared/core';

import {
  AdminMenuStore
} from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';

type ArticleChange = 'trash' | 'restore' | 'publish' | 'feature';
type IdeaEditorMode = 'html' | 'preview';
type IdeaPostFilter = IdeaPostAdminFilter;
type IdeaInfoCard = InfoCardData<IdeaArticleDetailDto>;
type IdeaFilterMenuItemId = 'idea-filter-menu' | `idea-filter:${IdeaPostFilter}`;
type IdeaLanguageMenuScope = 'list' | 'form';
type IdeaLanguageMenuItemId = `${IdeaLanguageMenuScope}-language-menu` | `${IdeaLanguageMenuScope}-language:${string}`;
type IdeaPopupMenuContext = IdeaFilterMenuContext | IdeaLanguageMenuContext | IdeaSaveMenuContext;

interface IdeaFilterMenuContext {
  filter: IdeaPostFilter;
}

interface IdeaLanguageMenuContext {
  scope: IdeaLanguageMenuScope;
  language: string;
}

interface IdeaSaveMenuContext {
  action: 'save';
}

interface IdeaCardMenuContext {
  card: IdeaInfoCard;
  action: CardMenuAction;
}

interface IdeaPostDraft {
  id: string | null;
  contentKey: string;
  title: string;
  excerpt: string;
  contentHtml: string;
  imageUrls: string[];
  imageDetails?: ImageDetailsMap;
  removedImageUrls: string[];
  featured: boolean;
  published: boolean;
  submittedAtLocal: string;
  mode: IdeaEditorMode;
}

type OwnedIdeaPostDraft = IdeaPostDraft & { actorUserId: string };

interface IdeaSmartListFilters {
  status: IdeaPostFilter;
  revision: number;
}

interface IdeaPostLangCache {
  byId: Map<string, IdeaPostDto>;
  byContentKey: Map<string, IdeaPostDto>;
}

@Component({
  selector: 'app-admin-idea-editor-popup',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatIconModule,
    SmartListComponent,
    InfoCardComponent,
    ImageCarouselComponent,
    IndicatorComponent,
    I18nPipe,
    PopupComponent
  ],
  templateUrl: './admin-idea-editor-popup.component.html',
  styleUrl: './admin-idea-editor-popup.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager
})
export class AdminIdeaEditorPopupComponent {
  private readonly i18n = inject(I18nService);

  private static readonly IMAGE_LIMIT = 8;

  @ViewChild('ideaSmartList')
  private ideaSmartList?: SmartListComponent<IdeaInfoCard, IdeaSmartListFilters>;

  protected readonly admin = inject(AdminMenuStore);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly ideaPosts = inject(IdeaPostsService);
  private readonly dialogStore = inject(DialogStore);

  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  private readonly draftRef = signal<OwnedIdeaPostDraft | null>(null);
  protected readonly draft = computed(() => {
    const draft = this.draftRef();
    return draft?.actorUserId === this.actorUserId() ? draft : null;
  });
  private readonly imageGalleryStore = inject(ImageGalleryStore);
  private imageGalleryToken?: object;
  private readonly destroyRef = inject(DestroyRef);
  protected readonly translationRequest = signal<symbol | null>(null);
  protected readonly editorError = signal('');
  protected readonly ideaFilter = signal<IdeaPostFilter>('all');
  protected readonly selectedContentLang = signal('en');
  protected readonly draftContentLang = signal('en');
  protected readonly ideaQuery = signal<{ filters: IdeaSmartListFilters }>({ filters: { status: 'all', revision: 0 } });
  protected readonly ideaFilterCounts = signal<Partial<Record<IdeaPostFilter, number>>>({});
  private listRevision = 0;
  private readonly editorSession = computed(() => ({
    open: this.admin.activePopup() === 'idea-editor',
    actor: this.actorUserId(),
    byLang: new Map<string, IdeaPostLangCache>()
  }));
  protected readonly viewerPost = linkedSignal({
    source: this.editorSession,
    computation: (): IdeaPostDto | null => null
  });
  private pageRequest?: symbol;
  protected readonly featuredPendingId = signal<string | null>(null);

  protected readonly filterOptions: Array<{ id: IdeaPostFilter; label: string; icon: string }> = [
    { id: 'all', label: 'all', icon: 'view_day' },
    { id: 'featured', label: 'featured', icon: 'star' },
    { id: 'published', label: 'published', icon: 'visibility' },
    { id: 'drafts', label: 'drafts', icon: 'drafts' },
    { id: 'trashed', label: 'trashed', icon: 'delete_outline' }
  ];

  private readonly ideaSmartListItemConverter: SmartListConverter<
    IdeaPostDto,
    IdeaInfoCard,
    IdeaSmartListFilters
  > = {
    convert: post => this.ideaPosts.adminIdeaInfoCard(post),
    convertList: posts => this.ideaPosts.adminIdeaInfoCards(posts)
  };

  protected readonly ideaSmartListConfig: SmartListConfig<IdeaInfoCard, IdeaSmartListFilters> = {
    pageSize: 10,
    initialPageSize: 10,
    defaultView: 'day',
    defaultDirection: 'desc',
    defaultGroupBy: 'submittedDay',
    emptyLabel: query => this.ideaEmptyLabel(query.filters?.status ?? 'all'),
    emptyDescription: query => this.ideaEmptyDescription(query.filters?.status ?? 'all'),
    emptyStickyLabel: 'articles',
    showStickyHeader: true,
    showFirstGroupMarker: true,
    groupBy: card => this.ideaCardDayGroupLabel(card),
    trackBy: (_index, card) => card.id,
    listLayout: 'card-grid',
    desktopColumns: 3,
    snapMode: 'mandatory',
    scrollPaddingTop: '2.6rem',
    cacheable: true,
    sortable: true,
    converter: this.ideaSmartListItemConverter,
    headerProgress: {
      enabled: true,
      state: () => this.runtimeStore.isDataSourceAvailable() ? 'active' : 'inactive'
    },
    containerClass: {
      'experience-card-list': true,
      'assets-card-list': true
    }
  };

  protected readonly ideaSmartListLoadPage: SmartListLoadPage<IdeaInfoCard, IdeaSmartListFilters> = (
    query: ListQuery<IdeaSmartListFilters>
  ): Observable<PageResult<IdeaInfoCard>> => from(this.loadIdeaPostsPage(query));

  private async loadIdeaPostsPage(query: ListQuery<IdeaSmartListFilters>): Promise<PageResult<IdeaInfoCard>> {
    const filter = query.filters?.status ?? this.ideaFilter();
    const pageSize = Math.max(1, Math.trunc(Number(query.pageSize) || Number(this.ideaSmartListConfig.pageSize) || 24));
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const request = Symbol();
    this.pageRequest = request;
    const actor = this.actorUserId();
    const current = () => !this.destroyRef.destroyed && this.pageRequest === request
      && this.admin.activePopup() === 'idea-editor' && this.actorUserId() === actor;
    this.loading.set(true);
    this.error.set('');
    try {
      const result = await this.ideaPosts.loadAdminPostsPage(actor, this.selectedContentLang(), {
        status: filter,
        page,
        pageSize,
        cursor: query.cursor ?? null
      });
      if (!current()) return { items: [], total: 0, nextCursor: null };
      this.applyIdeaFilterCounts(result.counts);
      const items = this.ideaSmartList?.convertItems(result.records, {
        counts: result.counts
      }) ?? this.ideaPosts.adminIdeaInfoCards(result.records);
      return {
        items,
        total: result.total,
        nextCursor: result.nextCursor,
        context: { counts: result.counts }
      };
    } catch (error) {
      if (current()) this.error.set('article.load.error');
      throw error;
    } finally {
      if (this.pageRequest === request && !this.destroyRef.destroyed) {
        this.pageRequest = undefined;
        this.loading.set(false);
      }
    }
  }

  constructor() {
    effect(() => {
      if (this.admin.activePopup() !== 'idea-editor') {
        this.draftRef.set(null);
        this.viewerPost.set(null);
        this.translationRequest.set(null);
        untracked(() => this.editorSession().byLang.clear());
        this.error.set('');
        this.ideaFilterCounts.set({});
        this.clearAdminIndexes();
        return;
      }
    });
    effect(() => {
      const sync = this.ideaPosts.adminPostSync();
      if (!sync) {
        return;
      }
      if (this.admin.activePopup() === 'idea-editor' && sync.actor === this.actorUserId()) {
        untracked(() => this.applyIdeaPostSync(sync.post, sync.previous));
      }
      this.ideaPosts.clearAdminPostSync();
    });
  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onEscape(event: Event): void {
    if (this.admin.activePopup() !== 'idea-editor') {
      return;
    }
    event.preventDefault();
    if (this.hasOpenSharedMenu()) {
      return;
    }
    if (this.viewerPost()) {
      this.closeViewer();
      return;
    }
    if (this.draft()) {
      this.closeEditor();
      return;
    }
    this.close();
  }

  protected async load(): Promise<void> {
    this.refreshIdeaList();
  }

  protected readonly ideaEditorPopupModel = computed<PopupModel<IdeaPopupMenuContext>>(() => {
    this.i18n.revision();
    return {
      title: 'article.editor',
      ariaLabel: 'article.editor',
      closeAriaLabel: 'article.editor.close.aria',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      headerControls: [
        {
          kind: 'menu',
          id: 'idea-filter',
          menuKind: 'inline',
          model: this.ideaFilterMenuModel(),
          panelAlign: 'end'
        }
      ],
      headerActions: [
        {
          id: 'idea-new',
          icon: 'add',
          ariaLabel: 'new.article',
          palette: 'green',
          disabled: this.saving(),
          compactOnMobile: true
        }
      ],
      toolbarControls: [
        {
          kind: 'menu',
          id: 'idea-language',
          align: 'end',
          menuKind: 'inline',
          model: this.listLanguageMenuModel(),
          panelAlign: 'end'
        }
      ],
      onClose: () => this.close(),
      onAction: event => this.onIdeaEditorPopupAction(event),
      onMenuSelect: event => this.onIdeaEditorPopupMenuSelect(event)
    };
  });

  private onIdeaEditorPopupAction(event: PopupActionEvent): void {
    if (event.action.id === 'idea-new') {
      void this.startNew(event.sourceEvent);
    }
  }

  private onIdeaEditorPopupMenuSelect(event: PopupMenuSelectEvent<IdeaPopupMenuContext>): void {
    const context = event.itemSelect.context;
    if (!context) {
      return;
    }
    if ('filter' in context) {
      this.setIdeaFilter(context.filter, event.itemSelect.sourceEvent);
      return;
    }
    if ('action' in context) {
      void this.saveDraft(event.itemSelect.sourceEvent);
      return;
    }
    if (context.scope === 'form') {
      void this.selectDraftContentLanguage(context.language, event.itemSelect.sourceEvent);
      return;
    }
    this.selectListContentLanguage(context.language, event.itemSelect.sourceEvent);
  }

  protected articleViewerPopupModel(post: IdeaPostDto): PopupModel {
    return {
      headerLabel: this.ideaPosts.ideaDateLabel(post),
      headerLabelIcon: 'calendar_today',
      title: post.title,
      subtitle: post.excerpt,
      ariaLabel: 'article',
      closeAriaLabel: 'close.article',
      translateHeaderLabel: false,
      translateTitle: false,
      translateSubtitle: false,
      size: 'wide',
      height: 'full',
      headerLayout: 'article',
      bodyLayout: 'flush',
      headerActions: post.imageUrls.length ? [{ id: 'gallery', guideFieldId: 'image-gallery-expand', icon: '', variant: 'badge',
        label: `${post.imageUrls.length} / ${AdminIdeaEditorPopupComponent.IMAGE_LIMIT}`,
        ariaLabel: 'image.carousel.expand' }] : [],
      onAction: () => this.openArticleGallery(post),
      onClose: event => this.closeViewer(event)
    };
  }

  protected articleEditorPopupModel(draft: IdeaPostDraft): PopupModel<IdeaPopupMenuContext> {
    return {
      title: draft.id ? 'edit.article' : 'new.article',
      subtitle: draft.published ? 'published' : 'draft',
      ariaLabel: draft.id ? 'edit.article' : 'new.article',
      closeAriaLabel: 'article.editor.loading.close.aria',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      showClose: false,
      headerControls: [
        {
          kind: 'menu',
          id: 'article-save',
          menuKind: 'inline',
          items: this.articleSaveMenuItems(),
          closeOnSelect: false
        }
      ],
      headerActions: [
        {
          id: 'article-preview',
          icon: 'visibility',
          ariaLabel: 'article.preview.action',
          palette: 'amber',
          disabled: this.saving()
        },
        {
          id: 'article-close',
          guideFieldId: 'close',
          icon: 'close',
          ariaLabel: 'article.editor.loading.close.aria',
          palette: 'neutral',
          disabled: this.saving()
        }
      ],
      toolbarControls: [
        {
          kind: 'menu',
          id: 'article-language',
          align: 'end',
          menuKind: 'inline',
          model: this.formLanguageMenuModel(),
          panelAlign: 'end'
        }
      ],
      onClose: event => this.closeEditor(event),
      onAction: event => void this.onArticleEditorPopupAction(event),
      onMenuSelect: event => this.onIdeaEditorPopupMenuSelect(event)
    };
  }

  private async onArticleEditorPopupAction(event: PopupActionEvent): Promise<void> {
    switch (event.action.id) {
      case 'article-preview':
        await this.openDraftPreview(event.sourceEvent);
        return;
      case 'article-close':
        this.closeEditor(event.sourceEvent);
        return;
      default:
        return;
    }
  }

  private articleSaveMenuItems(): readonly AppMenuItem<string, IdeaPopupMenuContext>[] {
    return [{
      id: 'article-save',
      icon: 'done',
      kind: 'action',
      palette: 'success',
      disabled: this.saving() || !!this.translationRequest(),
      ariaLabel: 'save.article',
      progress: this.saving()
        ? {
            state: 'loading',
            shape: 'circle'
          }
        : null,
      context: { action: 'save' }
    }];
  }

  protected close(): void {
    this.draftRef.set(null);
    this.viewerPost.set(null);
    this.translationRequest.set(null);
    this.admin.closePopup();
  }

  protected async startNew(event?: Event): Promise<void> {
    event?.stopPropagation();
    const targetLang = this.selectedContentLang();
    this.draftContentLang.set(targetLang);
    this.draftRef.set(null);
    this.viewerPost.set(null);
    this.beginEditing({
      id: null,
      contentKey: '',
      title: '',
      excerpt: '',
      contentHtml: this.defaultDraftHtml(targetLang),
      imageUrls: [],
      imageDetails: {},
      removedImageUrls: [],
      featured: false,
      published: false,
      submittedAtLocal: this.toDateTimeLocal(new Date().toISOString()),
      mode: 'html'
    });
  }

  protected async openViewer(post: IdeaPostDto, event?: Event): Promise<void> {
    event?.stopPropagation();
    this.viewerPost.set(this.clonePost(post));
  }

  protected openArticleGallery(post: IdeaPostDto): void {
    this.imageGalleryToken = this.imageGalleryStore.open({
      images: post.imageUrls, imageDetails: post.imageDetails, slotCount: AdminIdeaEditorPopupComponent.IMAGE_LIMIT,
      readOnly: true, title: 'image.carousel.images', uploadOwnerId: '', uploadEntityId: post.id
    });
  }

  protected closeViewer(event?: Event): void {
    if (this.imageGalleryToken) this.imageGalleryStore.close(this.imageGalleryToken);
    event?.stopPropagation();
    this.viewerPost.set(null);
  }

  protected async startEditing(post: IdeaPostDto, event?: Event): Promise<void> {
    event?.stopPropagation();
    const targetPost = this.clonePost(post);
    this.viewerPost.set(null);
    this.draftRef.set(null);
    this.draftContentLang.set(WorkspaceHelpContent.normalizeLang(targetPost.lang));
    this.beginEditing(this.draftFromPost(targetPost));
  }

  protected closeEditor(event?: Event): void {
    event?.stopPropagation();
    this.translationRequest.set(null);
    this.draftRef.set(null);
  }

  protected async openDraftPreview(event?: Event): Promise<void> {
    event?.stopPropagation();
    const activeDraft = this.draft();
    if (!activeDraft) return;
    const activeDraftLang = this.draftContentLang();
    const submittedAtIso = this.fromDateTimeLocal(activeDraft.submittedAtLocal);
    const contentHtml = activeDraft.contentHtml.trim() || '<p></p>';
    const imageUrls = this.draftImageUrls(activeDraft);
    this.viewerPost.set({
      id: activeDraft.id || 'draft-preview',
      contentKey: activeDraft.contentKey || 'draft-preview',
      lang: activeDraftLang,
      languageLabel: WorkspaceHelpContent.languageLabel(activeDraftLang),
      title: activeDraft.title.trim() || 'Untitled article',
      excerpt: activeDraft.excerpt.trim() || this.excerptFromHtml(contentHtml),
      contentHtml,
      imageUrl: imageUrls[0] || '',
      imageUrls,
      imageDetails: normalizeImageDetails(activeDraft.imageDetails, imageUrls),
      featured: false,
      published: false,
      trashed: false,
      trashedAtIso: '',
      trashedByUserId: '',
      submittedAtIso,
      createdAtIso: submittedAtIso,
      createdByUserId: this.actorUserId(),
      updatedAtIso: submittedAtIso,
      updatedByUserId: this.actorUserId()
    });
  }

  protected async saveDraft(event?: Event): Promise<IdeaPostDto | null> {
    event?.preventDefault();
    event?.stopPropagation();
    const activeDraft = this.draft();
    if (!activeDraft || this.saving() || this.translationRequest()) {
      return null;
    }
    const request = this.requestFromDraft(activeDraft);
    this.saving.set(true);
    this.editorError.set('');
    try {
      const saved = await this.ideaPosts.savePost(request);
      if (this.draft() === activeDraft) this.closeEditor();
      return saved;
    } catch {
      if (this.draft() === activeDraft) this.editorError.set('article.save.error');
      return null;
    } finally {
      this.saving.set(false);
    }
  }

  protected deletePost(post: IdeaPostDto, event?: Event): void {
    event?.stopPropagation();
    this.confirmPostChange(post, 'trash', {
      title: 'confirmation.move.article.to.trash',
      confirmLabel: 'trash.move.action',
      busyConfirmLabel: 'trash.move.busy',
      confirmTone: 'danger',
      failureMessage: 'article.trash.error'
    });
  }

  protected togglePublishedFromCard(post: IdeaPostDto, event?: Event): void {
    event?.stopPropagation();
    if (post.trashed) {
      return;
    }
    const nextPublished = !post.published;
    this.confirmPostChange(post, 'publish', {
      title: nextPublished ? 'publish.article.question' : 'unpublish.article.question',
      confirmLabel: nextPublished ? 'publish' : 'unpublish',
      busyConfirmLabel: nextPublished ? 'publishing' : 'unpublishing',
      confirmTone: nextPublished ? 'accent' : 'danger',
      failureMessage: nextPublished ? 'article.publish.error' : 'article.unpublish.error'
    });
  }

  protected async restorePost(post: IdeaPostDto, event?: Event): Promise<void> {
    event?.stopPropagation();
    if (!post.trashed || this.saving()) {
      return;
    }
    this.confirmPostChange(post, 'restore', {
      title: 'restore.article.question',
      confirmLabel: 'restore',
      busyConfirmLabel: 'restoring',
      confirmTone: 'accent',
      failureMessage: 'article.restore.error'
    });
  }

  protected toggleFeaturedFromCard(post: IdeaPostDto, event?: Event): void {
    event?.stopPropagation();
    if (post.trashed || !post.published || this.featuredPendingId() === post.id) {
      return;
    }
    const nextFeatured = !post.featured;
    this.confirmPostChange(post, 'feature', {
      title: nextFeatured ? 'feature.article.question' : 'remove.featured.article.question',
      confirmLabel: nextFeatured ? 'feature' : 'unfeature',
      busyConfirmLabel: nextFeatured ? 'featuring' : 'unfeaturing',
      confirmTone: nextFeatured ? 'accent' : 'danger',
      failureMessage: nextFeatured ? 'article.feature.error' : 'article.unfeature.error'
    });
  }

  private confirmPostChange(
    post: IdeaPostDto,
    action: ArticleChange,
    options: DialogConfig & { failureMessage: string }
  ): void {
    const session = this.editorSession();
    const language = this.selectedContentLang();
    const current = () => !this.destroyRef.destroyed && session.open && session === this.editorSession()
      && language === this.selectedContentLang();
    this.dialogStore.open({
      ...options,
      message: post.title,
      cancelLabel: 'cancel',
      onConfirm: async () => {
        if (!current() || this.saving()) return;
        this.saving.set(true);
        if (action === 'feature') this.featuredPendingId.set(post.id);
        this.error.set('');
        try {
          const saved = await this.changePost(post, action, session.actor);
          if (!current()) return;
          if (this.viewerPost()?.id === post.id) {
            if (action === 'trash') this.closeViewer();
            else this.viewerPost.set(this.clonePost(saved));
          }
          const draft = this.draft();
          if (draft?.id !== post.id) return;
          if (action === 'trash') this.closeEditor();
          if (action === 'publish') this.draftRef.set({ ...draft, published: saved.published, featured: saved.featured });
          if (action === 'feature') this.draftRef.set({ ...draft, featured: saved.featured });
        } catch {
          if (!current()) return;
          this.error.set(options.failureMessage);
          if (action !== 'trash') throw new Error(options.failureMessage);
        } finally {
          if (action === 'feature') this.featuredPendingId.set(null);
          this.saving.set(false);
        }
      }
    });
  }

  private changePost(
    post: IdeaPostDto, action: ArticleChange, actorUserId: string
  ): Promise<IdeaPostDto> {
    if (action === 'trash') return this.ideaPosts.deletePost(post.id, actorUserId);
    if (action === 'restore') return this.ideaPosts.restorePost(post.id, actorUserId);
    const published = action === 'publish' ? !post.published : post.published;
    return this.ideaPosts.savePost({
      actorUserId,
      id: post.id,
      contentKey: post.contentKey,
      lang: post.lang,
      title: post.title,
      excerpt: post.excerpt,
      contentHtml: post.contentHtml,
      imageUrl: post.imageUrl,
      imageUrls: post.imageUrls,
      imageDetails: post.imageDetails,
      featured: action === 'feature' ? !post.featured : published && post.featured,
      published,
      submittedAtIso: post.submittedAtIso
    });
  }

  private clonePost(post: IdeaPostDto): IdeaPostDto {
    return { ...post, imageUrls: [...post.imageUrls] };
  }

  private applyIdeaPostSync(post: IdeaPostDto, previous: IdeaPostDto | null): void {
    this.cachePost(post);
    if (WorkspaceHelpContent.normalizeLang(post.lang) !== this.selectedContentLang()) {
      return;
    }
    this.patchIdeaFilterCounts(previous, post);
    this.syncIdeaPostInSmartList(post.id, post);
    if (this.viewerPost()?.id === post.id) {
      this.viewerPost.set(this.clonePost(post));
    }
  }

  private patchIdeaFilterCounts(previous: IdeaPostDto | null, current: IdeaPostDto): void {
    const nextCounts = { ...this.ideaFilterCounts() };
    for (const option of this.filterOptions) {
      const previousMatches = previous
        ? this.ideaPosts.adminPostMatchesFilter(previous, option.id)
        : false;
      const currentMatches = this.ideaPosts.adminPostMatchesFilter(current, option.id);
      const delta = Number(currentMatches) - Number(previousMatches);
      if (delta !== 0 && nextCounts[option.id] !== undefined) {
        nextCounts[option.id] = Math.max(0, this.countValue(nextCounts[option.id]) + delta);
      }
    }
    this.ideaFilterCounts.set(nextCounts);
  }

  private syncIdeaPostInSmartList(postId: string, post: IdeaPostDto | null): void {
    const smartList = this.ideaSmartList;
    if (!smartList) {
      return;
    }
    if (!post || !this.ideaPosts.adminPostMatchesFilter(post, this.ideaFilter())) {
      smartList.removeVisibleItemByIdentity(`idea:${postId}`);
      return;
    }
    smartList.upsertConvertedVisibleItem(post, { loadedRange: 'before-or-within' });
  }

  private clearAdminIndexes(): void {
    this.pageRequest = undefined;
    this.loading.set(false);
    this.ideaPosts.clearAdminPosts();
  }

  private cachePost(post: IdeaPostDto): void {
    const lang = WorkspaceHelpContent.normalizeLang(post.lang);
    const { byLang } = this.editorSession();
    let cache = byLang.get(lang);
    if (!cache) {
      cache = { byId: new Map(), byContentKey: new Map() };
      byLang.set(lang, cache);
    }
    this.indexTranslation(cache, this.clonePost(post));
  }

  private indexTranslation(cache: IdeaPostLangCache, post: IdeaPostDto): void {
    const previous = cache.byId.get(post.id);
    if (previous) cache.byContentKey.delete(previous.contentKey);
    const replaced = cache.byContentKey.get(post.contentKey);
    if (replaced) cache.byId.delete(replaced.id);
    cache.byId.set(post.id, post);
    cache.byContentKey.set(post.contentKey, post);
  }

  protected onIdeaCardMenuAction(card: IdeaInfoCard, event: CardMenuActionEvent<InfoCardData>): void {
    const post = this.ideaPostFromCard(card);
    if (!post) {
      return;
    }
    switch (event.actionId) {
      case 'viewArticle':
        void this.openViewer(post);
        break;
      case 'edit':
        void this.startEditing(post);
        break;
      case 'publish':
      case 'unpublish':
        this.togglePublishedFromCard(post);
        break;
      case 'feature':
      case 'unfeature':
        this.toggleFeaturedFromCard(post);
        break;
      case 'restore':
        void this.restorePost(post);
        break;
      case 'delete':
        this.deletePost(post);
        break;
    }
  }

  protected onIdeaDispatchedMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const context = event.context as IdeaCardMenuContext | undefined;
    if (!context) {
      return;
    }
    this.onIdeaCardMenuAction(context.card, {
      id: context.card.id,
      actionId: context.action.id,
      action: context.action,
      card: context.card
    });
  }

  protected infoCardMenuItems(
    card: IdeaInfoCard,
    request: CardMenuRequestEvent<InfoCardData>
  ): readonly AppMenuItem<string, IdeaCardMenuContext>[] {
    return (request.actions ?? []).flatMap(actionId => {
      const config = CARD_MENU_ACTIONS[actionId];
      if (!config) {
        return [];
      }
      const action: CardMenuAction = {
        id: actionId,
        ...config
      };
      return [{
        id: actionId,
        label: config.label,
        icon: config.icon,
        palette: this.infoCardActionPalette(action),
        surface: 'tinted',
        context: {
          card,
          action
        }
      }];
    });
  }

  private infoCardActionPalette(action: CardMenuAction): AppMenuPalette {
    if (action.id === 'viewArticle') return 'blue';
    if (action.id === 'edit') return 'violet';
    switch (action.tone) {
      case 'accent':
        return 'green';
      case 'review':
        return 'violet';
      case 'warning':
        return 'warning';
      case 'destructive':
        return 'danger';
      default:
        return 'neutral';
    }
  }

  protected contentLanguages(): Array<{ lang: string; label: string }> {
    return APP_STATIC_DATA.contentLanguages;
  }

  protected selectedContentLanguageLabel(): string {
    return WorkspaceHelpContent.languageLabel(this.selectedContentLang());
  }

  protected draftContentLanguageLabel(): string {
    return WorkspaceHelpContent.languageLabel(this.draftContentLang());
  }

  protected selectListContentLanguage(lang: string, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    const normalized = WorkspaceHelpContent.normalizeLang(lang);
    if (normalized === this.selectedContentLang() || this.loading() || this.saving()) {
      return;
    }
    this.selectedContentLang.set(normalized);
    this.draftRef.set(null);
    this.viewerPost.set(null);
    this.translationRequest.set(null);
    this.ideaFilterCounts.set({});
    this.clearAdminIndexes();
    this.refreshIdeaList();
  }

  protected async selectDraftContentLanguage(lang: string, event?: Event): Promise<void> {
    event?.preventDefault();
    event?.stopPropagation();
    const normalized = WorkspaceHelpContent.normalizeLang(lang);
    const currentDraft = this.draft();
    if (!currentDraft || normalized === this.draftContentLang() || this.saving()) return;
    const session = this.editorSession();
    const request = Symbol();
    this.translationRequest.set(request);
    this.editorError.set('');
    const current = () => !this.destroyRef.destroyed && this.translationRequest() === request
      && session.open && this.editorSession() === session && this.draft() === currentDraft;
    try {
      const key = currentDraft.contentKey.trim();
      let translation = session.byLang.get(normalized)?.byContentKey.get(key);
      if (key && !translation) {
        const posts = await this.ideaPosts.loadAdminPostsSnapshot(session.actor, normalized);
        if (!current()) return;
        // The service already returns an isolated snapshot for this language.
        const cache: IdeaPostLangCache = { byId: new Map(), byContentKey: new Map() };
        posts.forEach(post => this.indexTranslation(cache, post));
        session.byLang.set(normalized, cache);
        translation = cache.byContentKey.get(key);
      }
      this.draftContentLang.set(normalized);
      this.beginEditing(translation ? this.draftFromPost(translation) : this.emptyTranslationDraftFrom(currentDraft));
    } catch {
      if (current()) this.editorError.set('article.language.load.error');
    } finally {
      if (this.translationRequest() === request) this.translationRequest.set(null);
    }
  }

  protected setIdeaFilter(filter: IdeaPostFilter, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    if (this.ideaFilter() === filter) {
      return;
    }
    this.clearAdminIndexes();
    this.ideaFilter.set(filter);
    this.refreshIdeaList();
  }

  protected filterLabel(): string {
    return this.filterOptions.find(option => option.id === this.ideaFilter())?.label ?? this.i18n.translate('all');
  }

  protected filterIcon(): string {
    return this.filterOptions.find(option => option.id === this.ideaFilter())?.icon ?? 'view_day';
  }

  protected filterCount(filter: IdeaPostFilter = this.ideaFilter()): number {
    return this.countValue(this.ideaFilterCounts()[filter]);
  }

  protected ideaFilterMenuModel(): AppMenuModel<IdeaFilterMenuItemId, IdeaFilterMenuContext> {
    return {
      groups: [
        {
          id: 'idea-filter-root',
          items: [
            {
              id: 'idea-filter-menu',
              kind: 'select-trigger',
              label: this.filterLabel(),
              icon: this.filterIcon(),
              palette: this.filterPalette(this.ideaFilter()),
              counter: this.filterCount(),
              ariaLabel: 'filter.articles',
              items: this.filterOptions.map(option => ({
                id: `idea-filter:${option.id}`,
                kind: 'radio',
                label: option.label,
                icon: option.icon,
                palette: this.filterPalette(option.id),
                surface: 'tinted',
                checked: this.ideaFilter() === option.id,
                counter: this.filterCount(option.id),
                context: { filter: option.id }
              }))
            }
          ]
        }
      ]
    };
  }

  protected listLanguageMenuModel(): AppMenuModel<IdeaLanguageMenuItemId, IdeaLanguageMenuContext> {
    return this.contentLanguageMenuModel('list', this.selectedContentLang(), this.loading() || this.saving());
  }

  protected formLanguageMenuModel(): AppMenuModel<IdeaLanguageMenuItemId, IdeaLanguageMenuContext> {
    return this.contentLanguageMenuModel('form', this.draftContentLang(), this.saving());
  }

  protected onContentLanguageMenuSelect(event: AppMenuItemSelectEvent<IdeaLanguageMenuItemId, IdeaLanguageMenuContext>): void {
    const context = event.context;
    if (!context) {
      return;
    }
    if (context.scope === 'form') {
      void this.selectDraftContentLanguage(context.language, event.sourceEvent);
      return;
    }
    this.selectListContentLanguage(context.language, event.sourceEvent);
  }

  protected formatPastedHtml(event: ClipboardEvent): void {
    const draft = this.draft();
    if (!draft) {
      return;
    }
    const textarea = event.target instanceof HTMLTextAreaElement ? event.target : null;
    const current = draft.contentHtml ?? '';
    const start = textarea?.selectionStart ?? current.length;
    const end = textarea?.selectionEnd ?? start;
    const clipboardHtml = event.clipboardData?.getData('text/html') ?? '';
    const clipboardText = event.clipboardData?.getData('text/plain') ?? '';
    const pasted = ActivityUtils.isHtmlTagPosition(current, start)
      ? clipboardText
      : this.htmlFromClipboardPayload(clipboardHtml, clipboardText);
    if (!pasted.trim()) {
      return;
    }
    event.preventDefault();
    draft.contentHtml = formatHtmlFragment(`${current.slice(0, start)}${pasted}${current.slice(end)}`);
  }

  protected removeDraftImage(imageUrl: string): void {
    const draft = this.draft();
    if (!draft) {
      return;
    }
    draft.removedImageUrls = this.uniqueImageUrls([
      ...draft.removedImageUrls,
      imageUrl
    ]);
    draft.contentHtml = ActivityUtils.removeManagedImageReferencesHtml(
      draft.contentHtml,
      [imageUrl]
    );
  }

  protected readonly viewer = computed(() => {
    const post = this.viewerPost();
    if (!post) return null;
    this.i18n.revision();
    return {
      popup: this.articleViewerPopupModel(post),
      html: ActivityUtils.mediaImageVariantHtml(this.expandPlainImageLinksInHtml(post.contentHtml), 'large')
    };
  });

  protected readonly editorPopup = computed(() => {
    const draft = this.draft();
    return draft && this.articleEditorPopupModel(draft);
  });

  protected postStatusLabel(post: Pick<IdeaPostDto, 'published' | 'featured' | 'trashed'>): string {
    if (post.trashed) {
      return this.i18n.translate('trashed');
    }
    if (!post.published) {
      return this.i18n.translate('draft');
    }
    return this.i18n.translate('published');
  }

  protected readonly actorUserId = computed<string>(() => this.userProfileStore.activeUserId().trim());

  private contentLanguageMenuModel(
    scope: IdeaLanguageMenuScope,
    currentLanguage: string,
    disabled: boolean
  ): AppMenuModel<IdeaLanguageMenuItemId, IdeaLanguageMenuContext> {
    const normalizedCurrentLanguage = WorkspaceHelpContent.normalizeLang(currentLanguage);
    const rootId: IdeaLanguageMenuItemId = `${scope}-language-menu`;
    return {
      groups: [
        {
          id: `${scope}-language-root`,
          items: [
            {
              id: rootId,
              kind: 'select-trigger',
              label: this.contentLanguageMenuLabel(normalizedCurrentLanguage),
              palette: 'blue',
              disabled,
              ariaLabel: 'admin.help.language.title',
              items: this.contentLanguages().map(language => {
                const normalizedLanguage = WorkspaceHelpContent.normalizeLang(language.lang);
                return {
                  id: `${scope}-language:${normalizedLanguage}` as IdeaLanguageMenuItemId,
                  kind: 'radio',
                  label: this.contentLanguageMenuLabel(normalizedLanguage),
                  palette: normalizedLanguage === 'hu' ? 'green' : 'blue',
                  surface: 'tinted',
                  checked: normalizedCurrentLanguage === normalizedLanguage,
                  context: { scope, language: normalizedLanguage }
                };
              })
            }
          ]
        }
      ]
    };
  }

  private contentLanguageMenuLabel(lang: string): string {
    return `${WorkspaceHelpContent.languageFlag(WorkspaceHelpContent.normalizeLang(lang))} ${WorkspaceHelpContent.languageLabel(lang)}`;
  }

  private filterPalette(filter: IdeaPostFilter): AppMenuPalette {
    switch (filter) {
      case 'featured':
        return 'gold';
      case 'published':
        return 'blue';
      case 'drafts':
        return 'slate';
      case 'trashed':
        return 'danger';
      default:
        return 'blue';
    }
  }

  private hasOpenSharedMenu(): boolean {
    if (typeof document === 'undefined') {
      return false;
    }
    return !!document.querySelector('app-admin-idea-editor-popup .app-menu-host--open');
  }

  private beginEditing(draft: IdeaPostDraft): void {
    this.translationRequest.set(null);
    this.editorError.set('');
    this.draftRef.set({ ...draft, actorUserId: this.actorUserId() });
  }

  private draftFromPost(post: IdeaPostDto): IdeaPostDraft {
    return {
      id: post.id,
      contentKey: ideaPostContentKey(post.id, post.contentKey),
      title: post.title,
      excerpt: post.excerpt,
      contentHtml: formatHtmlFragment(post.contentHtml),
      imageUrls: WorkspaceHelpContent.normalizeImageUrls([post.imageUrl, ...post.imageUrls], AdminIdeaEditorPopupComponent.IMAGE_LIMIT),
      imageDetails: normalizeImageDetails(post.imageDetails, post.imageUrls),
      removedImageUrls: [],
      featured: false,
      published: false,
      submittedAtLocal: this.toDateTimeLocal(post.submittedAtIso || post.updatedAtIso || post.createdAtIso),
      mode: 'html'
    };
  }

  private emptyTranslationDraftFrom(source: IdeaPostDraft): IdeaPostDraft {
    return {
      id: null,
      contentKey: ideaPostContentKey(source.id, source.contentKey),
      title: '',
      excerpt: '',
      contentHtml: this.defaultDraftHtml(this.draftContentLang()),
      imageUrls: [...source.imageUrls],
      imageDetails: normalizeImageDetails(source.imageDetails, source.imageUrls),
      removedImageUrls: [],
      featured: false,
      published: false,
      submittedAtLocal: source.submittedAtLocal,
      mode: 'html'
    };
  }

  private defaultDraftHtml(lang: string): string {
    return WorkspaceHelpContent.normalizeLang(lang) === 'hu'
      ? '<p>Írd le, miért fontos ez a MyScoutee cikk.</p>'
      : '<p>Describe why this MyScoutee article matters.</p>';
  }

  private requestFromDraft(draft: OwnedIdeaPostDraft): IdeaPostSaveRequestDto {
    const imageUrls = this.draftImageUrls(draft);
    return {
      actorUserId: draft.actorUserId,
      id: draft.id,
      contentKey: draft.contentKey,
      lang: this.draftContentLang(),
      title: draft.title,
      excerpt: draft.excerpt,
      contentHtml: draft.contentHtml,
      imageUrl: imageUrls[0] ?? '',
      imageUrls,
      imageDetails: normalizeImageDetails(draft.imageDetails, imageUrls),
      removedImageUrls: [...draft.removedImageUrls],
      featured: false,
      published: false,
      submittedAtIso: this.fromDateTimeLocal(draft.submittedAtLocal)
    };
  }

  private draftImageUrls(draft: Pick<IdeaPostDraft, 'imageUrls'>): string[] {
    return WorkspaceHelpContent.normalizeImageUrls(draft.imageUrls, AdminIdeaEditorPopupComponent.IMAGE_LIMIT);
  }

  private refreshIdeaList(): void {
    this.listRevision += 1;
    this.ideaQuery.set({ filters: { status: this.ideaFilter(), revision: this.listRevision } });
    this.ideaSmartList?.reload();
  }

  private applyIdeaFilterCounts(counts: IdeaPostAdminCountsDto): void {
    this.ideaFilterCounts.set({
      all: this.countValue(counts.all),
      featured: this.countValue(counts.featured),
      published: this.countValue(counts.published),
      drafts: this.countValue(counts.drafts),
      trashed: this.countValue(counts.trashed)
    });
  }

  private countValue(value: number | null | undefined): number {
    const parsed = Math.trunc(Number(value));
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }


  private ideaPostFromCard(card: IdeaInfoCard): IdeaPostDto | null {
    const postId = this.ideaCardPostId(card);
    const source = this.ideaSmartList?.sourceItemSnapshot(card.id);
    if (source && typeof source === 'object'
      && `${(source as Partial<IdeaPostDto>).id ?? ''}`.trim() === postId) {
      return source as IdeaPostDto;
    }
    return this.adminPostById(postId);
  }

  private adminPostById(postId: string): IdeaPostDto | null {
    const normalizedPostId = `${postId ?? ''}`.trim();
    if (!normalizedPostId) {
      return null;
    }
    return this.ideaPosts.adminPostById(normalizedPostId);
  }

  protected ideaCardPostId(card: IdeaInfoCard | null | undefined): string {
    return `${card?.eagerDetail?.id ?? ''}`.trim();
  }

  private groupDateFormatter?: Intl.DateTimeFormat;

  private ideaCardDayGroupLabel(card: IdeaInfoCard): string {
    const parsed = Date.parse(card.eagerDetail?.sortAtIso ?? '');
    if (!Number.isFinite(parsed)) {
      return this.i18n.translate('no.date');
    }
    this.groupDateFormatter ??= new Intl.DateTimeFormat(undefined, {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
    return this.groupDateFormatter.format(parsed);
  }

  private ideaEmptyLabel(filter: IdeaPostFilter): string {
    if (filter === 'featured') {
      return 'No featured articles';
    }
    if (filter === 'published') {
      return 'No published articles';
    }
    if (filter === 'drafts') {
      return 'No draft articles';
    }
    if (filter === 'trashed') {
      return 'No trashed articles';
    }
    return 'No articles';
  }

  private ideaEmptyDescription(filter: IdeaPostFilter): string {
    if (filter === 'featured') {
      return 'Feature an article card with the star action.';
    }
    if (filter === 'published') {
      return 'Publish an article from the card menu.';
    }
    if (filter === 'drafts') {
      return 'Save an edited article to keep it as a draft until it is republished.';
    }
    if (filter === 'trashed') {
      return 'Deleted articles appear here until they are restored.';
    }
    return 'Create the first landing article card.';
  }

  private htmlFromClipboardPayload(html: string, text: string): string {
    const normalizedHtml = html.trim();
    const normalizedText = text.trim();
    if (ActivityUtils.looksLikeHtmlFragment(normalizedText)) {
      return normalizedText;
    }
    if (normalizedHtml) {
      return normalizedHtml;
    }
    return clipboardImageHtml(normalizedText, false) ?? text;
  }

  private expandPlainImageLinksInHtml(value: string): string {
    const html = `${value ?? ''}`.trim();
    if (!html || typeof document === 'undefined') {
      return html;
    }
    const template = document.createElement('template');
    template.content.append(editorFragment(html));
    const textNodes: Text[] = [];
    const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
    let current = walker.nextNode();
    while (current) {
      if (current instanceof Text && !this.isImageLinkExcludedTextNode(current)) {
        textNodes.push(current);
      }
      current = walker.nextNode();
    }
    textNodes.forEach(node => this.replaceImageLinksInTextNode(node));
    return template.innerHTML;
  }

  private isImageLinkExcludedTextNode(node: Text): boolean {
    return Boolean(node.parentElement?.closest('a, code, pre, script, style, textarea'));
  }

  private replaceImageLinksInTextNode(node: Text): void {
    const text = node.data;
    const imageLinkPattern = /(data:image\/[^\s<>"']+|blob:https?:\/\/[^\s<>"']+|\/media\/public\?[^\s<>"']+|https?:\/\/[^\s<>"']+\/media\/public\?[^\s<>"']+|https?:\/\/[^\s<>"']+\.(?:png|jpe?g|gif|webp|avif|svg)(?:\?[^\s<>"']*)?)/gi;
    let fragment: DocumentFragment | undefined;
    let cursor = 0;
    for (const match of text.matchAll(imageLinkPattern)) {
      fragment ??= document.createDocumentFragment();
      const matchIndex = match.index;
      const rawImageUrl = match[0];
      if (matchIndex > cursor) {
        fragment.append(document.createTextNode(text.slice(cursor, matchIndex)));
      }
      const { imageUrl, trailing } = this.stripTrailingImageUrlPunctuation(rawImageUrl);
      const img = document.createElement('img');
      img.src = imageUrl;
      img.alt = '';
      fragment.append(img);
      if (trailing) {
        fragment.append(document.createTextNode(trailing));
      }
      cursor = matchIndex + rawImageUrl.length;
    }
    if (!fragment) return;
    if (cursor < text.length) {
      fragment.append(document.createTextNode(text.slice(cursor)));
    }
    node.parentNode?.replaceChild(fragment, node);
  }

  private stripTrailingImageUrlPunctuation(value: string): { imageUrl: string; trailing: string } {
    if (/^data:image\//i.test(value)) {
      return { imageUrl: value, trailing: '' };
    }
    let imageUrl = value;
    let trailing = '';
    while (/[),.;:!?]$/.test(imageUrl)) {
      trailing = `${imageUrl.slice(-1)}${trailing}`;
      imageUrl = imageUrl.slice(0, -1);
    }
    return { imageUrl, trailing };
  }

  private htmlToText(value: string): string {
    if (typeof document === 'undefined') {
      return `${value ?? ''}`.replace(/<[^<>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    }
    return editorFragment(value).textContent.replace(/\s+/g, ' ').trim();
  }

  private excerptFromHtml(value: string): string {
    const text = this.htmlToText(value);
    return text.length <= 180 ? text : `${text.slice(0, 179).trim()}...`;
  }

  private uniqueImageUrls(urls: readonly string[]): string[] {
    return Array.from(new Set(urls.map(url => `${url ?? ''}`.trim()).filter(Boolean)));
  }

  private toDateTimeLocal(value: string): string {
    const parsed = Date.parse(value);
    const date = Number.isFinite(parsed) ? new Date(parsed) : new Date();
    const pad = (next: number) => `${next}`.padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  private fromDateTimeLocal(value: string): string {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();
  }
}
