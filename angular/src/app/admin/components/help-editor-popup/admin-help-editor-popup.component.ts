import { WorkspaceHelpCenterService } from '../../../shared/core/base/services/help/workspace-help-center.service';
import type { HelpCenterHeaderColor } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import type { HelpCenterPresentation } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import type { HelpCenterSectionPanelSpan } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import { type HelpCenterDocumentKind } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import { type HelpCenterGuideFieldDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import { type HelpCenterRevisionDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import { type HelpCenterSectionDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { I18nPipe } from '@fssrepository/myscoutee-components';
import SUPPORTED_CONTENT_LANGUAGES from '../../../shared/core/common/content-languages.json';
import {
  CommonModule
} from '@angular/common';
import {
  computed,
  Pipe,
  type PipeTransform,
  untracked,
  ChangeDetectorRef,
  Component,
  effect,
  inject,
  signal,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  FormsModule
} from '@angular/forms';
import {
  MatIconModule
} from '@angular/material/icon';

import {
  AppUtils
} from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import {
  APP_STATIC_DATA, escapeHtmlAttribute, withSeededExplanationImageHtml
} from '../../../shared/core/common/app-static-data';
import {
  I18nService
} from '../../../shared/core';
import * as AppConstants from '../../../shared/core/common/workspace-constants';
import {
  ImageCarouselComponent,
  IndicatorComponent,
  AppMenuComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuModel,
  type AppMenuPalette,
  type AppMenuTrigger,
  PopupComponent,
  type PopupActionEvent,
  type PopupMenuSelectEvent,
  type PopupModel,
  LazyBgImageDirective,
  DialogStore
} from '@fssrepository/myscoutee-components';
import type { ExplainableSurface, HelpCenterStateDto } from '../../../shared/core/contracts';

import {
  AdminMenuStore
} from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';

type EditorTab = 'html' | 'preview';

interface HelpIconOption {
  icon: string;
  label: string;
  group: 'Common' | 'Planning' | 'People' | 'Logistics' | 'Safety';
  keywords: string[];
}

interface HelpPanelSpanOption {
  value: HelpCenterSectionPanelSpan;
  icon: string;
  label: string;
  title: string;
}

interface HelpEditorSectionDraft {
  localId: string;
  id: string;
  icon: string;
  title: string;
  blurb: string;
  contentHtml: string;
  imageUrls: string[];
  panelSpan: HelpCenterSectionPanelSpan;
  optional: boolean;
  guideStepId: string | null;
  mode: EditorTab;
}

interface HelpEditorRevisionDraft {
  baseRevisionId: string | null;
  contextKey: string | null;
  title: string;
  summary: string;
  description: string;
  headerColor: HelpCenterHeaderColor;
  presentation: HelpCenterPresentation;
  sections: HelpEditorSectionDraft[];
}

type RatingGuideField = HelpCenterGuideFieldDto;

interface HelpEditorRevisionRow {
  id: string;
  kind: 'revision' | 'draft';
  revision: HelpCenterRevisionDto | null;
  subtitle?: string;
}

type HelpEditorDocumentMenuItemId =
  | 'document-menu'
  | 'help'
  | 'privacy'
  | 'terms'
  | 'explanations'
  | 'create-explanation'
  | `explanation:${string}`;

interface HelpEditorDocumentMenuContext {
  action: 'select-document' | 'select-explanation' | 'create-explanation';
  documentKind?: HelpCenterDocumentKind;
  surface?: ExplainableSurface;
}

type HelpEditorLanguageMenuItemId = 'language-menu' | `language:${string}`;

interface HelpEditorLanguageMenuContext {
  action: 'select-language';
  lang: string;
}

type HelpEditorHeaderColorMenuItemId = `header-color:${HelpCenterHeaderColor}`;

interface HelpEditorHeaderColorMenuContext {
  action: 'select-header-color';
  color: HelpCenterHeaderColor;
}

type HelpEditorSectionIconMenuItemId = `section-icon:${string}`;

interface HelpEditorSectionIconMenuContext {
  action: 'select-section-icon';
  icon: string;
}

type HelpEditorContextMenuItemId = `context:${string}`;

interface HelpEditorContextMenuContext {
  action: 'select-draft-context';
  surface: ExplainableSurface;
}

type HelpEditorPopupMenuContext = HelpEditorDocumentMenuContext | HelpEditorLanguageMenuContext;

@Pipe({ name: 'helpPreviewHtml' })
export class HelpPreviewHtmlPipe implements PipeTransform {
  transform(content: string | null | undefined, image: string | null | undefined, title: string | null | undefined): string {
    const html = content?.trim() ?? '';
    const url = image?.trim();
    return !url || /<img[\s>]/i.test(html) ? html : withSeededExplanationImageHtml(html, url, title);
  }
}

@Component({
  selector: 'app-admin-help-editor-popup',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatIconModule,
    ImageCarouselComponent,
    IndicatorComponent,
    LazyBgImageDirective,
    PopupComponent,
    AppMenuComponent, HelpPreviewHtmlPipe, I18nPipe
  ],
  templateUrl: './admin-help-editor-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './admin-help-editor-popup.component.scss'
})
export class AdminHelpEditorPopupComponent {
  private static readonly IMAGE_LIMIT = 8;
  private static readonly FALLBACK_SPAN_2_SECTION_IDS = new Set([
    'affinity-network',
    'activity-chat-message-window',
    'assets-editor',
    'assets-requests',
    'event-editor-main',
    'event-editor-subevents'
  ]);
  private static readonly VOID_HTML_TAGS = new Set([
    'area',
    'base',
    'br',
    'col',
    'embed',
    'hr',
    'img',
    'input',
    'link',
    'meta',
    'param',
    'source',
    'track',
    'wbr'
  ]);
  protected readonly admin = inject(AdminMenuStore);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly helpCenter = inject(WorkspaceHelpCenterService);
  private readonly dialogStore = inject(DialogStore);
  private readonly i18n = inject(I18nService);
  private readonly changeDetectorRef = inject(ChangeDetectorRef);

  protected readonly documentKind = signal<HelpCenterDocumentKind>('help');
  protected readonly selectedContentLang = signal('en');
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly activatingRevisionId = signal('');
  protected error = '';
  protected readonly selectedRevisionId = signal('');
  protected readonly openRevisionId = signal('');
  protected readonly openPreviewSectionId = signal('');
  protected readonly draft = signal<HelpEditorRevisionDraft | null>(null);
  protected draftAccordionOpen = true;
  protected openDraftSectionId = '';
  protected readonly selectedExplanationContextKey = signal('home.game');

  protected readonly helpEditorPopupModel = computed<PopupModel<HelpEditorPopupMenuContext>>(() => {
    this.i18n.revision();
    const title = this.editorTitle();
    return {
      title,
      subtitle: this.activeRevisionSubtitle(),
      ariaLabel: title,
      closeAriaLabel: this.uiText('Close content editor'),
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      headerControls: [
        {
          kind: 'menu',
          id: 'help-document',
          menuKind: 'inline',
          model: this.documentMenuModel(),
          panelAlign: 'end'
        }
      ],
      headerActions: [
        {
          id: 'help-new-revision',
          icon: 'add',
          ariaLabel: this.createRevisionLabel(),
          palette: 'green',
          disabled: this.loading() || this.isAnyActionPending(),
          compactOnMobile: true
        }
      ],
      toolbarControls: [
        {
          kind: 'menu',
          id: 'help-language',
          align: 'end',
          menuKind: 'inline',
          model: this.languageMenuModel(),
          panelAlign: 'end'
        }
      ],
      onClose: () => this.close(),
      onAction: event => this.onHelpEditorPopupAction(event),
      onMenuSelect: event => void this.onHelpEditorPopupMenuSelect(event)
    };
  });

  protected documentMenuModel(): AppMenuModel<HelpEditorDocumentMenuItemId, HelpEditorDocumentMenuContext> {
    const disabled = this.loading() || this.isAnyActionPending();
    return {
      groups: [
        {
          id: 'document-menu-root',
          items: [
            {
              id: 'document-menu',
              kind: 'select-trigger',
              label: this.uiDocumentLabel(),
              icon: this.documentIcon(this.documentKind()),
              palette: this.documentPalette(this.documentKind()),
              disabled,
              ariaLabel: this.uiText('Select content type'),
              items: [
                this.documentMenuKindItem('help', disabled),
                this.documentMenuKindItem('privacy', disabled),
                this.documentMenuKindItem('terms', disabled),
                {
                  id: 'explanations',
                  kind: 'branch',
                  label: this.uiText('explanations'),
                  icon: 'tips_and_updates',
                  palette: 'violet',
                  active: this.documentKind() === 'explanation',
                  disabled,
                  items: this.explainableSurfaces().map(surface => this.explanationMenuSurfaceItem(surface, disabled)),
                  headerActions: [
                    {
                      id: 'create-explanation',
                      icon: 'add',
                      palette: 'success',
                      ariaLabel: this.uiText('Create explanation popup'),
                      context: { action: 'create-explanation' }
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    };
  }
  protected languageMenuModel(): AppMenuModel<HelpEditorLanguageMenuItemId, HelpEditorLanguageMenuContext> {
    const disabled = this.loading() || this.isAnyActionPending();
    return {
      groups: [
        {
          id: 'language-menu-root',
          items: [
            {
              id: 'language-menu',
              kind: 'select-trigger',
              label: this.languageMenuItemLabel(this.selectedContentLang()),
              palette: this.languagePalette(this.selectedContentLang()),
              disabled,
              ariaLabel: 'admin.help.language.title',
              items: this.contentLanguages().map(language => ({
                id: `language:${this.normalizeContentLang(language.lang)}`,
                kind: 'radio',
                label: this.languageMenuItemLabel(language.lang),
                palette: this.languagePalette(language.lang),
                surface: 'tinted',
                checked: this.normalizeContentLang(language.lang) === this.selectedContentLang(),
                disabled,
                context: {
                  action: 'select-language',
                  lang: language.lang
                }
              }))
            }
          ]
        }
      ]
    };
  }
  private stateLoadedForPopup = false;
  protected readonly panelSpanOptions: readonly HelpPanelSpanOption[] = [
    { value: 'span-1', icon: 'looks_one', label: 'span-1', title: 'admin.help.panel.width.single' },
    { value: 'span-2', icon: 'looks_two', label: 'span-2', title: 'admin.help.panel.width.double' },
    { value: 'span-3', icon: 'view_stream', label: 'span-3', title: 'admin.help.panel.width.full' }
  ];
  protected readonly defaultHelpDescription = APP_STATIC_DATA.defaultHelpCenterDescription;
  protected readonly defaultPrivacyDescription = APP_STATIC_DATA.defaultPrivacyCenterDescription;
  protected readonly defaultTermsDescription = APP_STATIC_DATA.defaultTermsCenterDescription;
  protected readonly headerColorOptions = APP_STATIC_DATA.helpCenterHeaderColorOptions;
  protected readonly iconPickerGroups: HelpIconOption['group'][] = ['Common', 'Planning', 'People', 'Logistics', 'Safety'];
  protected readonly helpIconOptions: HelpIconOption[] = [
    { icon: 'help_outline', label: 'admin.help.icon.help_outline.label', group: 'Common', keywords: ['support', 'question', 'guide'] },
    { icon: 'info', label: 'admin.help.icon.info.label', group: 'Common', keywords: ['about', 'details', 'notice'] },
    { icon: 'tips_and_updates', label: 'admin.help.icon.tips_and_updates.label', group: 'Common', keywords: ['hint', 'idea', 'learn'] },
    { icon: 'menu_book', label: 'admin.help.icon.menu_book.label', group: 'Common', keywords: ['manual', 'docs', 'read'] },
    { icon: 'article', label: 'admin.help.icon.article.label', group: 'Common', keywords: ['page', 'content', 'document'] },
    { icon: 'edit_note', label: 'admin.help.icon.edit_note.label', group: 'Common', keywords: ['write', 'edit', 'draft'] },
    { icon: 'question_answer', label: 'admin.help.icon.question_answer.label', group: 'Common', keywords: ['faq', 'answer', 'support'] },
    { icon: 'contact_support', label: 'admin.help.icon.contact_support.label', group: 'Common', keywords: ['helpdesk', 'service', 'agent'] },
    { icon: 'lightbulb', label: 'admin.help.icon.lightbulb.label', group: 'Common', keywords: ['tip', 'hint', 'suggestion'] },
    { icon: 'school', label: 'admin.help.icon.school.label', group: 'Common', keywords: ['training', 'education', 'lesson'] },
    { icon: 'auto_stories', label: 'admin.help.icon.auto_stories.label', group: 'Common', keywords: ['book', 'guide', 'reading'] },
    { icon: 'fact_check', label: 'admin.help.icon.fact_check.label', group: 'Common', keywords: ['verify', 'check', 'review'] },
    { icon: 'event_note', label: 'admin.help.icon.event_note.label', group: 'Planning', keywords: ['calendar', 'schedule', 'sub event'] },
    { icon: 'local_activity', label: 'admin.help.icon.local_activity.label', group: 'Planning', keywords: ['ticket', 'program', 'session'] },
    { icon: 'checklist', label: 'admin.help.icon.checklist.label', group: 'Planning', keywords: ['todo', 'task', 'steps'] },
    { icon: 'task_alt', label: 'admin.help.icon.task_alt.label', group: 'Planning', keywords: ['complete', 'done', 'status'] },
    { icon: 'route', label: 'admin.help.icon.route.label', group: 'Planning', keywords: ['path', 'flow', 'journey'] },
    { icon: 'map', label: 'admin.help.icon.map.label', group: 'Planning', keywords: ['location', 'place', 'area'] },
    { icon: 'calendar_month', label: 'admin.help.icon.calendar_month.label', group: 'Planning', keywords: ['date', 'month', 'schedule'] },
    { icon: 'event_available', label: 'admin.help.icon.event_available.label', group: 'Planning', keywords: ['confirmed', 'available', 'date'] },
    { icon: 'date_range', label: 'admin.help.icon.date_range.label', group: 'Planning', keywords: ['start', 'end', 'period'] },
    { icon: 'timeline', label: 'admin.help.icon.timeline.label', group: 'Planning', keywords: ['sequence', 'flow', 'history'] },
    { icon: 'account_tree', label: 'admin.help.icon.account_tree.label', group: 'Planning', keywords: ['hierarchy', 'tree', 'sub event'] },
    { icon: 'flag', label: 'admin.help.icon.flag.label', group: 'Planning', keywords: ['goal', 'marker', 'stage'] },
    { icon: 'category', label: 'admin.help.icon.category.label', group: 'Planning', keywords: ['type', 'group', 'segment'] },
    { icon: 'playlist_add_check', label: 'admin.help.icon.playlist_add_check.label', group: 'Planning', keywords: ['list', 'ready', 'steps'] },
    { icon: 'groups', label: 'admin.help.icon.groups.label', group: 'People', keywords: ['team', 'members', 'participants'] },
    { icon: 'person', label: 'admin.help.icon.person.label', group: 'People', keywords: ['user', 'identity', 'account'] },
    { icon: 'admin_panel_settings', label: 'admin.help.icon.admin_panel_settings.label', group: 'People', keywords: ['manager', 'owner', 'permission'] },
    { icon: 'diversity_3', label: 'admin.help.icon.diversity_3.label', group: 'People', keywords: ['social', 'friends', 'network'] },
    { icon: 'forum', label: 'admin.help.icon.forum.label', group: 'People', keywords: ['conversation', 'message', 'talk'] },
    { icon: 'support_agent', label: 'admin.help.icon.support_agent.label', group: 'People', keywords: ['helpdesk', 'contact', 'service'] },
    { icon: 'person_add', label: 'admin.help.icon.person_add.label', group: 'People', keywords: ['add', 'member', 'guest'] },
    { icon: 'manage_accounts', label: 'admin.help.icon.manage_accounts.label', group: 'People', keywords: ['profile', 'settings', 'users'] },
    { icon: 'badge', label: 'admin.help.icon.badge.label', group: 'People', keywords: ['identity', 'credential', 'role'] },
    { icon: 'how_to_reg', label: 'admin.help.icon.how_to_reg.label', group: 'People', keywords: ['signup', 'join', 'approved'] },
    { icon: 'supervisor_account', label: 'admin.help.icon.supervisor_account.label', group: 'People', keywords: ['admin', 'leaders', 'owners'] },
    { icon: 'group_add', label: 'admin.help.icon.group_add.label', group: 'People', keywords: ['invite', 'team', 'members'] },
    { icon: 'record_voice_over', label: 'admin.help.icon.record_voice_over.label', group: 'People', keywords: ['speak', 'message', 'broadcast'] },
    { icon: 'volunteer_activism', label: 'admin.help.icon.volunteer_activism.label', group: 'People', keywords: ['support', 'community', 'help'] },
    { icon: 'inventory_2', label: 'admin.help.icon.inventory_2.label', group: 'Logistics', keywords: ['asset', 'capacity', 'supplies'] },
    { icon: 'directions_car', label: AppConstants.ASSET_TYPE_TRANSPORT, group: 'Logistics', keywords: ['transport', 'travel', 'vehicle'] },
    { icon: 'apartment', label: AppConstants.ASSET_TYPE_ACCOMMODATION, group: 'Logistics', keywords: ['accommodation', 'room', 'hotel'] },
    { icon: 'restaurant', label: 'admin.help.icon.restaurant.label', group: 'Logistics', keywords: ['meal', 'catering', 'dining'] },
    { icon: 'payments', label: 'admin.help.icon.payments.label', group: 'Logistics', keywords: ['price', 'money', 'cost'] },
    { icon: 'qr_code_2', label: 'admin.help.icon.qr_code_2.label', group: 'Logistics', keywords: ['qr', 'pass', 'entry'] },
    { icon: 'warehouse', label: 'admin.help.icon.warehouse.label', group: 'Logistics', keywords: ['storage', 'stock', 'inventory'] },
    { icon: 'luggage', label: 'admin.help.icon.luggage.label', group: 'Logistics', keywords: ['bag', 'travel', 'equipment'] },
    { icon: 'hotel', label: 'admin.help.icon.hotel.label', group: 'Logistics', keywords: ['room', 'bed', 'sleep'] },
    { icon: 'flight', label: 'admin.help.icon.flight.label', group: 'Logistics', keywords: ['air', 'travel', 'transport'] },
    { icon: 'train', label: 'admin.help.icon.train.label', group: 'Logistics', keywords: ['rail', 'travel', 'transport'] },
    { icon: 'local_shipping', label: 'admin.help.icon.local_shipping.label', group: 'Logistics', keywords: ['delivery', 'truck', 'move'] },
    { icon: 'build', label: 'admin.help.icon.build.label', group: 'Logistics', keywords: ['fix', 'setup', 'equipment'] },
    { icon: 'construction', label: 'admin.help.icon.construction.label', group: 'Logistics', keywords: ['work', 'setup', 'build'] },
    { icon: 'room_service', label: 'admin.help.icon.room_service.label', group: 'Logistics', keywords: ['hospitality', 'food', 'support'] },
    { icon: 'shopping_bag', label: AppConstants.ASSET_TYPE_SUPPLIES, group: 'Logistics', keywords: ['items', 'goods', 'purchase'] },
    { icon: 'verified_user', label: 'admin.help.icon.verified_user.label', group: 'Safety', keywords: ['trust', 'profile', 'approved'] },
    { icon: 'shield', label: 'admin.help.icon.shield.label', group: 'Safety', keywords: ['safe', 'protect', 'security'] },
    { icon: 'policy', label: 'admin.help.icon.policy.label', group: 'Safety', keywords: ['rules', 'moderation', 'terms'] },
    { icon: 'health_and_safety', label: 'admin.help.icon.health_and_safety.label', group: 'Safety', keywords: ['care', 'emergency', 'medical'] },
    { icon: 'lock', label: 'admin.help.icon.lock.label', group: 'Safety', keywords: ['private', 'secure', 'access'] },
    { icon: 'report', label: 'admin.help.icon.report.label', group: 'Safety', keywords: ['flag', 'issue', 'warning'] },
    { icon: 'security', label: 'admin.help.icon.security.label', group: 'Safety', keywords: ['protect', 'guard', 'safe'] },
    { icon: 'privacy_tip', label: 'admin.help.icon.privacy_tip.label', group: 'Safety', keywords: ['data', 'safe', 'notice'] },
    { icon: 'lock_open', label: 'admin.help.icon.lock_open.label', group: 'Safety', keywords: ['access', 'permission', 'open'] },
    { icon: 'visibility', label: 'admin.help.icon.visibility.label', group: 'Safety', keywords: ['show', 'view', 'public'] },
    { icon: 'visibility_off', label: 'admin.help.icon.visibility_off.label', group: 'Safety', keywords: ['private', 'hide', 'restricted'] },
    { icon: 'emergency', label: 'admin.help.icon.emergency.label', group: 'Safety', keywords: ['urgent', 'alert', 'medical'] },
    { icon: 'warning', label: 'admin.help.icon.warning.label', group: 'Safety', keywords: ['alert', 'risk', 'attention'] },
    { icon: 'block', label: 'admin.help.icon.block.label', group: 'Safety', keywords: ['deny', 'stop', 'ban'] },
    { icon: 'rule', label: 'admin.help.icon.rule.label', group: 'Safety', keywords: ['policy', 'terms', 'check'] },
    { icon: 'gavel', label: 'admin.help.icon.gavel.label', group: 'Safety', keywords: ['moderation', 'rules', 'legal'] }
  ];
  constructor() {
    effect(() => {
      if (this.admin.activePopup() !== 'help-editor') {
        this.stateLoadedForPopup = false;
        this.draft.set(null);
        this.loading.set(false);
        return;
      }
      if (!this.stateLoadedForPopup) {
        this.stateLoadedForPopup = true;
        untracked(() => void this.load());
      }
    });
  }

  protected async load(): Promise<void> {
    if (this.loading()) {
      return;
    }
    this.loading.set(true);
    this.error = '';
    try {
      const adminUserId = this.actorUserId();
      const stateLoads: Array<Promise<HelpCenterStateDto>> = [
        this.helpCenter.loadAdminState(
          adminUserId,
          this.documentKind(),
          this.selectedContentLang(),
          this.documentKind() === 'explanation' ? this.selectedExplanationContextKey() : null
        )
      ];
      if (this.documentKind() !== 'explanation') {
        stateLoads.push(this.helpCenter.loadAdminState(adminUserId, 'explanation', this.selectedContentLang(), null));
      }
      await Promise.all([
        ...stateLoads,
        this.i18n.ensureLanguageLoaded(this.selectedContentLang())
      ]);
      this.selectInitialRevision(this.revisions(), this.activeRevision());
    } catch {
      this.error = this.loadErrorLabel();
    } finally {
      this.loading.set(false);
    }
  }

  private onHelpEditorPopupAction(event: PopupActionEvent): void {
    if (event.action.id === 'help-new-revision') {
      this.startNewRevision(event.sourceEvent);
    }
  }

  private async onHelpEditorPopupMenuSelect(event: PopupMenuSelectEvent<HelpEditorPopupMenuContext>): Promise<void> {
    const context = event.itemSelect.context;
    if (!context) {
      return;
    }
    if (context.action === 'select-language') {
      await this.selectContentLanguage(context.lang, event.itemSelect.sourceEvent);
      return;
    }
    if (context.action === 'select-document' && context.documentKind) {
      await this.selectDocumentKind(context.documentKind, event.itemSelect.sourceEvent);
      return;
    }
    if (context.action === 'select-explanation' && context.surface) {
      await this.selectExplanationSurface(context.surface, event.itemSelect.sourceEvent);
      return;
    }
    if (context.action === 'create-explanation') {
      await this.createExplanationItem(event.itemSelect.sourceEvent);
    }
  }

  private documentMenuKindItem(
    kind: Extract<HelpCenterDocumentKind, 'help' | 'privacy' | 'terms'>,
    disabled: boolean
  ): AppMenuItem<HelpEditorDocumentMenuItemId, HelpEditorDocumentMenuContext> {
    return {
      id: kind,
      kind: 'radio',
      label: this.uiText(this.documentMenuKindLabel(kind)),
      icon: this.documentIcon(kind),
      palette: this.documentPalette(kind),
      surface: 'tinted',
      checked: this.documentKind() === kind,
      disabled,
      context: {
        action: 'select-document',
        documentKind: kind
      }
    };
  }

  private explanationMenuSurfaceItem(
    surface: ExplainableSurface,
    disabled: boolean
  ): AppMenuItem<HelpEditorDocumentMenuItemId, HelpEditorDocumentMenuContext> {
    return {
      id: `explanation:${surface.key}`,
      kind: 'radio',
      label: this.explanationMenuItemLabel(surface),
      description: `${surface.label} · ${this.explanationMenuItemMeta(surface)}`,
      icon: surface.icon,
      palette: this.explanationSurfacePalette(surface),
      surface: 'tinted',
      checked: this.documentKind() === 'explanation' && this.selectedExplanationContextKey() === surface.key,
      disabled,
      context: {
        action: 'select-explanation',
        surface
      }
    };
  }

  protected async selectDocumentKind(kind: HelpCenterDocumentKind, event?: Event): Promise<void> {
    event?.stopPropagation();
    if (this.documentKind() === kind || this.loading() || this.isAnyActionPending()) {
      return;
    }
    this.documentKind.set(kind);
    this.draft.set(null);
    this.draftAccordionOpen = true;
    this.selectedRevisionId.set('');
    this.openRevisionId.set('');
    this.openPreviewSectionId.set('');
    this.openDraftSectionId = '';
    this.error = '';
    await this.load();
  }

  protected contentLanguages(): Array<{ lang: string; label: string }> {
    return this.currentState()?.availableLanguages?.length
      ? this.currentState()!.availableLanguages
      : APP_STATIC_DATA.contentLanguages;
  }

  protected explainableSurfaces(): ExplainableSurface[] {
    return [...APP_STATIC_DATA.explainableSurfaces]
      .filter(surface => surface.enabled && !surface.isSystem)
      .sort((left, right) => left.order - right.order);
  }

  protected selectedExplanationSurface(): ExplainableSurface | null {
    return this.explainableSurfaces().find(surface => surface.key === this.selectedExplanationContextKey()) ?? null;
  }

  protected explanationSurfaceLabel(contextKey: string | null | undefined): string {
    return this.explanationSurface(contextKey)?.label ?? this.i18n.translate('ui.home.cards');
  }

  protected explanationSurface(contextKey: string | null | undefined): ExplainableSurface | null {
    const normalized = `${contextKey ?? ''}`.trim();
    if (!normalized) {
      return null;
    }
    return this.explainableSurfaces().find(surface => surface.key === normalized) ?? null;
  }

  protected explanationMenuItemLabel(surface: ExplainableSurface): string {
    const draft = this.documentKind() === 'explanation'
      && this.draft()?.contextKey === surface.key
      ? this.draft()
      : null;
    if (draft?.title?.trim()) {
      return draft.title.trim();
    }
    const revision = this.explanationRevisionForSurface(surface);
    return revision?.title?.trim() || surface.label;
  }

  protected explanationMenuItemMeta(surface: ExplainableSurface): string {
    const revision = this.explanationRevisionForSurface(surface);
    return revision ? `v${revision.version}` : 'No popup';
  }

  protected draftTitleChanged(title: string): void {
    if (this.documentKind() === 'explanation') {
      this.draft.update(draft => draft && ({ ...draft, title }));
    }
  }

  protected selectDraftContext(contextKey: string): void {
    const normalized = this.normalizeExplanationContextKey(contextKey);
    this.selectedExplanationContextKey.set(normalized);
    this.draft.update(draft => draft && ({ ...draft, contextKey: normalized }));
  }

  protected readonly draftControls = computed(() => {
    this.i18n.revision();
    const draft = this.draft();
    if (!draft) return null;
    const explanation = this.documentKind() === 'explanation';
    return {
      colorClass: this.headerColorClass(draft.headerColor),
      colorTrigger: this.headerColorMenuTrigger(draft.headerColor),
      colors: this.headerColorMenuItems(draft.headerColor),
      contextTrigger: explanation ? this.contextMenuTrigger(draft) : null,
      contexts: explanation ? this.contextMenuItems(draft) : []
    };
  });

  protected readonly draftSections = computed(() => {
    this.i18n.revision();
    const draft = this.draft();
    if (!draft) return [];
    const guide = this.documentKind() === 'explanation' && draft.presentation === 'tour' && draft.contextKey === 'activities.rates';
    const menus = new Map<string, AppMenuModel<HelpEditorSectionIconMenuItemId, HelpEditorSectionIconMenuContext>>();
    return draft.sections.map(section => {
      let icons = menus.get(section.icon);
      if (!icons) {
        icons = this.sectionIconMenuModel(section);
        menus.set(section.icon, icons);
      }
      return {
        section, icons, iconTrigger: this.sectionIconMenuTrigger(section),
        guideTrigger: guide ? this.guideFieldTrigger(section) : null,
        guideModel: guide ? this.guideFieldModel(section) : null
      };
    });
  });

  protected readonly previewSpan = computed(() => {
    const revision = this.revisions().find(item => item.id === this.openRevisionId());
    const section = revision?.sections.find(item => item.id === this.openPreviewSectionId());
    return section && this.sectionPanelSpan(section) || 'span-1';
  });

  protected contextMenuTrigger(draft: HelpEditorRevisionDraft): AppMenuTrigger {
    const surface = this.explanationSurface(draft.contextKey);
    return {
      id: 'canonical-screen-menu',
      label: surface?.label ?? this.uiText('Choose screen'),
      icon: surface?.icon ?? 'add',
      ariaLabel: this.uiText('canonical.screen'),
      layout: 'field',
      palette: surface ? this.explanationSurfacePalette(surface) : 'amber',
      disabled: this.loading() || this.saving() || this.isAnyActionPending()
    };
  }

  protected contextMenuItems(draft: HelpEditorRevisionDraft): readonly AppMenuItem<HelpEditorContextMenuItemId, HelpEditorContextMenuContext>[] {
    const disabled = this.loading() || this.saving() || this.isAnyActionPending();
    return this.explainableSurfaces().map(surface => ({
      id: `context:${surface.key}`,
      kind: 'radio',
      label: surface.label,
      description: this.explanationMenuItemMeta(surface),
      icon: surface.icon,
      palette: this.explanationSurfacePalette(surface),
      surface: 'tinted',
      checked: draft.contextKey === surface.key,
      disabled: disabled || !surface.enabled,
      closeOnSelect: true,
      context: {
        action: 'select-draft-context',
        surface
      }
    }));
  }

  protected onContextMenuSelect(event: AppMenuItemSelectEvent<HelpEditorContextMenuItemId, HelpEditorContextMenuContext>): void {
    const surface = event.context?.surface;
    if (!surface || this.saving() || !surface.enabled) {
      return;
    }
    this.selectDraftContext(surface.key);
  }

  protected selectedContentLanguageLabel(): string {
    return this.contentLanguages().find(language => language.lang === this.selectedContentLang())?.label ?? 'English';
  }

  protected contentLanguageFlag(lang: string): string {
    const flags: Record<string, string> = { en: '🇬🇧', hu: '🇭🇺', de: '🇩🇪', es: '🇪🇸' };
    return flags[this.normalizeContentLang(lang)] ?? '🌐';
  }

  protected languageMenuItemLabel(lang: string): string {
    const normalized = this.normalizeContentLang(lang);
    const label = this.contentLanguages().find(language => this.normalizeContentLang(language.lang) === normalized)?.label ?? normalized.toUpperCase();
    return `${this.contentLanguageFlag(normalized)} ${label}`;
  }

  protected async selectContentLanguage(lang: string, event?: Event): Promise<void> {
    event?.stopPropagation();
    const normalized = this.normalizeContentLang(lang);
    if (normalized === this.selectedContentLang() || this.loading() || this.isAnyActionPending()) {
      return;
    }
    const reopenEditor = !!this.draft();
    this.selectedContentLang.set(normalized);
    this.draft.set(null);
    this.draftAccordionOpen = true;
    this.selectedRevisionId.set('');
    this.openRevisionId.set('');
    this.openPreviewSectionId.set('');
    this.openDraftSectionId = '';
    this.error = '';
    await this.load();
    if (reopenEditor && !this.error) {
      const revision = this.selectedRevision();
      this.beginEditingDraft(revision ? this.draftFromRevision(revision) : this.emptyDraft());
    }
  }

  protected close(): void {
    this.draft.set(null);
    this.draftAccordionOpen = true;
    this.admin.closePopup();
  }

  protected async selectExplanationSurface(surface: ExplainableSurface, event?: Event): Promise<void> {
    event?.stopPropagation();
    if (this.loading() || this.isAnyActionPending() || !surface.enabled) {
      return;
    }
    const wasExplanation = this.documentKind() === 'explanation';
    this.selectedExplanationContextKey.set(surface.key);
    await this.selectDocumentKind('explanation', event);
    if (wasExplanation && this.documentKind() === 'explanation') {
      await this.load();
    }
  }

  protected async createExplanationItem(event?: Event): Promise<void> {
    event?.stopPropagation();
    if (this.loading() || this.isAnyActionPending()) {
      return;
    }
    this.selectedExplanationContextKey.set('');
    this.selectedRevisionId.set('');
    this.openRevisionId.set('');
    this.openPreviewSectionId.set('');
    if (this.documentKind() !== 'explanation') {
      await this.selectDocumentKind('explanation', event);
    } else {
      await this.load();
    }
    this.beginEditingDraft(this.emptyDraft(null));
  }

  protected currentState(): HelpCenterStateDto | null {
    if (this.documentKind() === 'privacy') {
      return this.helpCenter.privacyState();
    }
    if (this.documentKind() === 'terms') {
      return this.helpCenter.termsState();
    }
    if (this.documentKind() === 'explanation') {
      return this.helpCenter.explanationState();
    }
    return this.helpCenter.state();
  }

  protected readonly revisions = computed<HelpCenterRevisionDto[]>(() => {
    const revisions = this.currentState()?.revisions ?? [];
    if (this.documentKind() !== 'explanation') {
      return revisions;
    }
    return revisions.filter(revision => this.normalizeExplanationContextKey(revision.contextKey) === this.selectedExplanationContextKey());
  });

  protected readonly revisionRows = computed<HelpEditorRevisionRow[]>(() => {
    this.i18n.revision();
    const revisions = this.revisions();
    const active = this.activeRevision();
    const activeId = active?.id ?? '';
    const draft = this.draft();
    const rows: HelpEditorRevisionRow[] = [];
    const inactiveRevisions = revisions
      .filter(revision => revision.id !== activeId)
      .sort((left, right) => right.version - left.version);

    if (active) {
      rows.push(this.revisionRow(active));
    }
    if (draft) {
      rows.push(this.draftRow());
    }
    for (const revision of inactiveRevisions) {
      rows.push(this.revisionRow(revision));
    }
    return rows;
  });

  protected readonly activeRevision = computed<HelpCenterRevisionDto | null>(() => {
    const active = this.currentState()?.activeRevision ?? null;
    if (this.documentKind() !== 'explanation') {
      return active;
    }
    if (active && this.normalizeExplanationContextKey(active.contextKey) === this.selectedExplanationContextKey()) {
      return active;
    }
    return this.revisions().find(revision => revision.active) ?? null;
  });

  protected selectedRevision(): HelpCenterRevisionDto | null {
    const revisions = this.revisions();
    return revisions.find(revision => revision.id === this.selectedRevisionId())
      ?? this.activeRevision()
      ?? revisions[0]
      ?? null;
  }

  protected toggleRevision(revision: HelpCenterRevisionDto, event?: Event): void {
    event?.stopPropagation();
    this.selectedRevisionId.set(revision.id);
    this.openRevisionId.set(this.openRevisionId() === revision.id ? '' : revision.id);
    this.openPreviewSectionId.set(revision.sections[0]?.id ?? '');
  }

  protected togglePreviewSection(sectionId: string, event?: Event): void {
    event?.stopPropagation();
    this.openPreviewSectionId.set(this.openPreviewSectionId() === sectionId ? '' : sectionId);
  }

  protected startEditing(event?: Event): void {
    event?.stopPropagation();
    const revision = this.selectedRevision();
    this.beginEditingDraft(revision ? this.draftFromRevision(revision) : this.emptyDraft());
  }

  protected startEditingRevision(revision: HelpCenterRevisionDto, event?: Event): void {
    event?.stopPropagation();
    this.selectedRevisionId.set(revision.id);
    this.beginEditingDraft(this.draftFromRevision(revision));
  }

  protected startNewRevision(event?: Event): void {
    event?.stopPropagation();
    this.beginEditingDraft(this.emptyDraft());
  }

  protected cancelEditing(event?: Event): void {
    event?.stopPropagation();
    this.draft.set(null);
    this.draftAccordionOpen = true;
    this.error = '';
  }

  protected toggleDraftRevision(event?: Event): void {
    event?.stopPropagation();
    this.draftAccordionOpen = !this.draftAccordionOpen;
  }

  protected addDraftSection(event?: Event): void {
    event?.stopPropagation();
    const draft = this.draft();
    if (!draft) {
      return;
    }
    const next: HelpEditorSectionDraft = {
      localId: this.newLocalId(),
      id: '',
      icon: this.defaultSectionIcon(),
      title: this.defaultContentSectionTitle(),
      blurb: '',
      contentHtml: this.defaultContentSectionHtml(),
      imageUrls: [],
      panelSpan: 'span-1',
      optional: false,
      guideStepId: null,
      mode: 'html'
    };
    this.draft.set({ ...draft, sections: [...draft.sections, next] });
    this.openDraftSectionId = next.localId;
  }

  protected removeDraftSection(section: HelpEditorSectionDraft, event?: Event): void {
    event?.stopPropagation();
    const draft = this.draft();
    if (!draft) {
      return;
    }
    const sections = draft.sections.filter(item => item.localId !== section.localId);
    this.draft.set({ ...draft, sections });
    if (this.openDraftSectionId === section.localId) {
      this.openDraftSectionId = sections[0]?.localId ?? '';
    }
  }

  protected toggleDraftSection(section: HelpEditorSectionDraft, event?: Event): void {
    event?.stopPropagation();
    const nextOpenSectionId = this.openDraftSectionId === section.localId ? '' : section.localId;
    this.openDraftSectionId = nextOpenSectionId;
  }

  protected toggleDraftSectionMode(section: HelpEditorSectionDraft, event?: Event): void {
    event?.stopPropagation();
    if (this.openDraftSectionId !== section.localId) {
      this.openDraftSectionId = section.localId;
    }
    section.mode = section.mode === 'html' ? 'preview' : 'html';
  }

  protected setDraftSectionPanelSpan(
    section: HelpEditorSectionDraft,
    panelSpan: HelpCenterSectionPanelSpan,
    event?: Event
  ): void {
    event?.stopPropagation();
    section.panelSpan = panelSpan;
  }

  protected formatPastedSectionHtml(section: HelpEditorSectionDraft, event: ClipboardEvent): void {
    event.stopPropagation();
    const pasted = this.htmlFromClipboardPayload(
      event.clipboardData?.getData('text/html') ?? '',
      event.clipboardData?.getData('text/plain') ?? ''
    );
    if (!pasted.trim()) {
      return;
    }
    event.preventDefault();
    const textarea = event.target instanceof HTMLTextAreaElement ? event.target : null;
    const current = section.contentHtml ?? '';
    const start = textarea?.selectionStart ?? current.length;
    const end = textarea?.selectionEnd ?? start;
    const merged = `${current.slice(0, start)}${pasted}${current.slice(end)}`;
    section.contentHtml = this.formatHtmlFragment(merged);
    queueMicrotask(() => {
      if (textarea) {
        textarea.selectionStart = textarea.selectionEnd = section.contentHtml.length;
      }
    });
  }

  protected iconPickerGroupIcon(group: HelpIconOption['group']): string {
    switch (group) {
      case 'Planning':
        return 'event_note';
      case 'People':
        return 'groups';
      case 'Logistics':
        return 'inventory_2';
      case 'Safety':
        return 'verified_user';
      default:
        return 'apps';
    }
  }

  protected iconPickerGroupPalette(group: HelpIconOption['group']): AppMenuPalette {
    switch (group) {
      case 'Planning':
        return 'blue';
      case 'People':
        return 'green';
      case 'Logistics':
        return 'amber';
      case 'Safety':
        return 'slate';
      default:
        return 'violet';
    }
  }

  protected sectionIconMenuPalette(section: HelpEditorSectionDraft): AppMenuPalette {
    if (this.documentKind() === 'privacy' && !section.optional) {
      return 'amber';
    }
    return 'blue';
  }

  protected editSection(section: HelpEditorSectionDraft, patch: Partial<HelpEditorSectionDraft>): void {
    this.draft.update(draft => draft && ({
      ...draft, sections: draft.sections.map(row => row === section ? { ...row, ...patch } : row)
    }));
  }

  protected selectIcon(section: HelpEditorSectionDraft, icon: string, event?: Event): void {
    event?.stopPropagation();
    this.editSection(section, { icon });
  }

  protected sectionIconMenuTrigger(section: HelpEditorSectionDraft): AppMenuTrigger {
    return {
      id: `section-icon-menu:${section.localId}`,
      icon: section.icon || this.defaultSectionIcon(),
      closeIcon: 'close',
      ariaLabel: this.uiText('Change section icon'),
      layout: 'icon',
      hideLabel: true,
      palette: this.sectionIconMenuPalette(section)
    };
  }

  protected sectionIconMenuModel(section: HelpEditorSectionDraft): AppMenuModel<HelpEditorSectionIconMenuItemId, HelpEditorSectionIconMenuContext> {
    return {
      layout: 'tabs',
      density: 'compact',
      groups: this.iconPickerGroups.map(group => ({
        id: group,
        label: `admin.help.icon.group.${group.toLowerCase()}`,
        icon: this.iconPickerGroupIcon(group),
        palette: this.iconPickerGroupPalette(group),
        items: this.helpIconOptions
          .filter(option => option.group === group)
          .map(option => ({
            id: `section-icon:${option.icon}`,
            label: option.label,
            detail: [option.icon, ...option.keywords].join(' '),
            icon: option.icon,
            iconKind: 'material',
            layout: 'icon',
            active: section.icon === option.icon,
            checked: section.icon === option.icon,
            closeOnSelect: true,
            ariaLabel: this.i18n.translateParams('admin.help.icon.select.aria', { label: this.uiText(option.label) }),
            context: {
              action: 'select-section-icon',
              icon: option.icon
            }
          }))
      }))
    };
  }

  protected onSectionIconMenuSelect(
    section: HelpEditorSectionDraft,
    event: AppMenuItemSelectEvent<HelpEditorSectionIconMenuItemId, HelpEditorSectionIconMenuContext>
  ): void {
    const icon = `${event.context?.icon ?? ''}`.trim();
    if (!icon) {
      return;
    }
    this.selectIcon(section, icon, event.sourceEvent);
  }

  protected toggleDraftPresentation(event: Event): void {
    event.stopPropagation();
    const draft = this.draft();
    if (draft && !this.saving()) {
      this.draft.set({ ...draft, presentation: draft.presentation === 'tour' ? 'document' : 'tour' });
    }
  }

  protected guideFieldTrigger(section: HelpEditorSectionDraft): AppMenuTrigger {
    const field = this.guideFieldsForDraft().find(value => value.id === section.guideStepId);
    return {
      id: `guide-field:${section.localId}`,
      icon: 'ads_click',
      label: field ? this.guideFieldLabel(field) : this.uiText('Guide step'),
      ariaLabel: this.uiText('Guide step'),
      layout: 'pill',
      palette: 'violet'
    };
  }

  protected guideFieldModel(section: HelpEditorSectionDraft): AppMenuModel<string, { stepId: string | null }> {
    const pageFields = this.guideFieldsForDraft();
    const groups: Array<{ id: RatingGuideField['group']; label: string; icon: string }> = [
      { id: 'menus', label: this.uiText('Menus'), icon: 'menu' },
      { id: 'ratings', label: this.uiText('Ratings'), icon: 'star' },
      { id: 'order', label: this.uiText('Order'), icon: 'sort' },
      { id: 'view', label: this.uiText('View'), icon: 'view_module' },
      { id: 'card', label: this.uiText('Card'), icon: 'credit_card' },
      { id: 'popup', label: this.uiText('Popup'), icon: 'web_asset' }
    ];
    return {
      layout: 'tabs', density: 'compact', maxSelected: 1,
      groups: groups.map(group => ({
        ...group,
        items: pageFields.filter(field => field.group === group.id).map(field => ({
          id: field.id,
          kind: 'radio' as const,
          label: this.guideFieldLabel(field),
          description: this.guideFieldDescription(field),
          icon: group.icon,
          checked: section.guideStepId === field.id,
          closeOnSelect: true,
          context: { stepId: field.id }
        }))
      }))
    };
  }

  protected onGuideFieldSelect(section: HelpEditorSectionDraft, event: AppMenuItemSelectEvent<string, { stepId: string | null }>): void {
    this.editSection(section, { guideStepId: event.context?.stepId ?? null });
  }

  private guideFieldLabel(field: RatingGuideField): string {
    return this.i18n.translateForLanguage(`${field.i18nKey}.label`, this.selectedContentLang());
  }

  private guideFieldDescription(field: RatingGuideField): string {
    return this.i18n.translateForLanguage(`${field.i18nKey}.description`, this.selectedContentLang());
  }

  private readonly guideFieldsForDraft = computed<readonly RatingGuideField[]>(() => {
    const state = this.helpCenter.explanationState();
    const key = this.draft()?.contextKey ?? this.selectedExplanationContextKey();
    return (state?.guideFields ?? []).filter(field => field.screenKey === key);
  });

  protected async saveDraft(event?: Event): Promise<void> {
    event?.preventDefault();
    event?.stopPropagation();
    const draft = this.draft();
    if (!draft || this.saving()) {
      return;
    }
    if (this.documentKind() === 'explanation' && !draft.contextKey) {
      this.error = this.uiText('admin.help.select.screen.before.saving');
      return;
    }
    const request = {
      actorUserId: this.actorUserId(),
      baseRevisionId: draft.baseRevisionId,
      contextKey: this.documentKind() === 'explanation' ? draft.contextKey : null,
      lang: this.selectedContentLang(),
      title: draft.title,
      summary: draft.summary,
      description: draft.description,
      headerColor: draft.headerColor,
      presentation: this.documentKind() === 'explanation' ? draft.presentation : 'document',
      sections: this.toSections(draft.sections)
    };
    this.saving.set(true);
    this.error = '';
    try {
      await this.helpCenter.saveRevision(request, this.documentKind());
      this.draft.set(null);
      this.draftAccordionOpen = true;
      this.selectNewestRevision(this.revisions(), this.activeRevision());
    } catch {
      this.error = this.saveErrorLabel();
    } finally {
      this.saving.set(false);
      this.changeDetectorRef.detectChanges();
    }
  }

  protected async activateRevision(revision: HelpCenterRevisionDto, event?: Event): Promise<void> {
    event?.stopPropagation();
    if (revision.active || this.saving() || this.activatingRevisionId()) {
      return;
    }
    this.activatingRevisionId.set(revision.id);
    this.error = '';
    try {
      await this.helpCenter.activateRevision(revision.id, this.actorUserId(), this.documentKind());
      this.selectInitialRevision(this.revisions(), this.activeRevision());
    } catch {
      this.error = this.activateErrorLabel();
    } finally {
      this.activatingRevisionId.set('');
      this.changeDetectorRef.detectChanges();
    }
  }

  protected deleteRevision(revision: HelpCenterRevisionDto, event?: Event): void {
    event?.stopPropagation();
    if (this.saving() || this.activatingRevisionId()) {
      return;
    }
    this.dialogStore.open({
      title: this.i18n.translate('confirmation.delete.help.revision').replace('{version}', String(revision.version)),
      message: revision.title,
      confirmLabel: 'delete',
      busyConfirmLabel: 'payment.cards.delete.busy',
      confirmTone: 'danger',
      onConfirm: async () => {
        this.saving.set(true);
        this.error = '';
        try {
          await this.helpCenter.deleteRevision(revision.id, this.actorUserId(), this.documentKind());
          this.selectInitialRevision(this.revisions(), this.activeRevision());
        } catch {
          this.error = this.deleteErrorLabel();
        } finally {
          this.saving.set(false);
          this.changeDetectorRef.detectChanges();
        }
      }
    });
  }

  protected revisionSubtitle(revision: HelpCenterRevisionDto): string {
    const count = revision.sections.length;
    return `${this.uiText(`${count} section${count === 1 ? '' : 's'}`)} · ${this.fullDate(revision.updatedAtIso || revision.createdAtIso)}`;
  }

  protected revisionDescription(revision: Pick<HelpCenterRevisionDto, 'description'>): string {
    return revision.description?.trim() || this.defaultDescription();
  }

  protected readonly nextRevisionVersion = computed<number>(() => {
    return this.revisions()
      .map(revision => Math.trunc(Number(revision.version) || 0))
      .reduce((max, version) => Math.max(max, version), 0) + 1;
  });

  protected readonly draftVersionLabel = computed<string>(() => {
    const nextVersion = this.nextRevisionVersion();
    const baseRevision = this.draft()?.baseRevisionId
      ? this.revisions().find(revision => revision.id === this.draft()?.baseRevisionId)
      : null;
    return baseRevision ? `v${baseRevision.version} -> v${nextVersion}` : `v${nextVersion}`;
  });

  protected isAnyActionPending(): boolean {
    return this.saving() || Boolean(this.activatingRevisionId());
  }

  protected fullDate(value: string): string {
    const parsed = Date.parse(value);
    if (!Number.isFinite(parsed)) {
      return 'Just now';
    }
    return new Intl.DateTimeFormat(undefined, {
      weekday: 'short',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short'
    }).format(new Date(parsed));
  }

  protected readonly actorUserId = computed<string>(() => this.userProfileStore.activeUserId().trim());

  protected documentLabel(): string {
    switch (this.documentKind()) {
      case 'privacy':
        return this.i18n.translate('privacy');
      case 'terms':
        return this.i18n.translate('terms');
      case 'explanation':
        return this.i18n.translate('explanation');
      default:
        return this.i18n.translate('help');
    }
  }

  private documentMenuKindLabel(kind: Extract<HelpCenterDocumentKind, 'help' | 'privacy' | 'terms'>): string {
    switch (kind) {
      case 'privacy':
        return this.i18n.translate('privacy');
      case 'terms':
        return this.i18n.translate('terms');
      default:
        return this.i18n.translate('help');
    }
  }

  protected documentIcon(kind: HelpCenterDocumentKind): string {
    switch (kind) {
      case 'privacy':
        return 'policy';
      case 'terms':
        return 'rule';
      case 'explanation':
        return 'tips_and_updates';
      default:
        return 'help_outline';
    }
  }

  protected documentLabelLower(): string {
    return this.documentLabel().toLowerCase();
  }

  protected editorTitle(): string {
    return this.uiText('content.editor');
  }

  protected activeRevisionSubtitle(): string {
    const active = this.activeRevision();
    return active
      ? this.activeRevisionLabel(active.version)
      : this.noActiveRevisionLabel();
  }

  protected uiDocumentLabel(): string {
    return this.uiText(this.documentLabel());
  }

  protected activeRevisionLabel(version: number | null | undefined): string {
    const normalizedVersion = Math.max(0, Math.trunc(Number(version) || 0));
    return this.uiText(`Active ${this.documentLabelLower()} v${normalizedVersion}`);
  }

  protected noActiveRevisionLabel(): string {
    return this.uiText(`No active ${this.documentLabelLower()} revision`);
  }

  protected readonly editorLabels = computed(() => {
    this.i18n.revision();
    const name = this.documentLabel();
    const lower = this.documentLabelLower();
    return {
      loadingRevisionsLabel: this.uiText(`Loading ${lower} revisions`),
      revisionsAriaLabel: this.uiText(`${name} revisions`),
      popupHeaderPlaceholder: this.uiText(`${name} popup header`),
      descriptionPlaceholder: this.uiText(`${name} description`),
      addSectionLabel: this.uiText(`Add ${lower} section`),
      editableSectionsAriaLabel: this.uiText(`Editable ${lower} sections`),
      sectionTitleAriaLabel: this.uiText(`${name} section title`),
      removeSectionLabel: this.uiText(`Remove ${lower} section`),
      toggleSectionLabel: this.uiText(`Toggle ${lower} section`),
      noRevisionsLabel: this.uiText(`No ${lower} revisions`),
      createRevisionToEnablePopupLabel: this.uiText(`Create a revision to enable the ${lower} popup.`),
      defaultIcon: this.defaultSectionIcon()
    };
  });

  protected createRevisionLabel(): string {
    return this.uiText(`Create ${this.documentLabelLower()} revision`);
  }

  private loadErrorLabel(): string {
    return this.uiText(`Unable to load ${this.documentLabelLower()} revisions.`);
  }

  private saveErrorLabel(): string {
    return this.uiText(`Unable to save ${this.documentLabelLower()} revision.`);
  }

  private activateErrorLabel(): string {
    return this.uiText(`Unable to activate ${this.documentLabelLower()} revision.`);
  }

  private deleteErrorLabel(): string {
    return this.uiText(`Unable to delete ${this.documentLabelLower()} revision.`);
  }

  protected uiText(source: string): string {
    return this.i18n.translate(source);
  }

  private documentPalette(kind: HelpCenterDocumentKind): AppMenuPalette {
    switch (kind) {
      case 'privacy':
        return 'teal';
      case 'terms':
        return 'slate';
      case 'explanation':
        return 'violet';
      default:
        return 'blue';
    }
  }

  private languagePalette(lang: string): AppMenuPalette {
    return this.normalizeContentLang(lang) === 'hu' ? 'green' : 'blue';
  }

  private explanationSurfacePalette(surface: ExplainableSurface): AppMenuPalette {
    if (surface.key.startsWith('assets')) {
      return 'brown';
    }
    if (surface.key.startsWith('event')) {
      return 'orange';
    }
    if (surface.key.startsWith('activities')) {
      return 'gold';
    }
    if (surface.key.startsWith('profile')) {
      return 'violet';
    }
    switch (surface.key) {
      case 'home.game':
        return 'green';
      case 'chats':
        return 'sky';
      case 'contacts':
        return 'teal';
      default:
        return surface.owner === 'route' ? 'green' : surface.owner === 'navigator' ? 'purple' : 'blue';
    }
  }

  protected defaultDescription(): string {
    switch (this.documentKind()) {
      case 'privacy':
        return this.defaultPrivacyDescription;
      case 'terms':
        return this.defaultTermsDescription;
      case 'explanation':
        return APP_STATIC_DATA.defaultExplanationHomeRevision.description;
      default:
        return this.defaultHelpDescription;
    }
  }

  protected defaultSectionIcon(): string {
    switch (this.documentKind()) {
      case 'privacy':
        return 'policy';
      case 'terms':
        return 'rule';
      case 'explanation':
        return 'tips_and_updates';
      default:
        return 'help_outline';
    }
  }

  protected headerColorClass(color: string | null | undefined): string {
    return `help-editor-header-color-${this.normalizeHeaderColor(color)}`;
  }

  protected headerColorMenuTrigger(color: string | null | undefined): AppMenuTrigger {
    const option = this.headerColorOption(color);
    const label = this.uiText(option.label);
    return {
      id: 'header-color-menu',
      label,
      icon: 'palette',
      ariaLabel: `${this.uiText('admin.help.header.color.label')}: ${label}`,
      palette: option.id,
      layout: 'icon',
      hideLabel: true,
      disabled: this.saving()
    };
  }

  protected headerColorMenuItems(color: string | null | undefined): AppMenuItem<HelpEditorHeaderColorMenuItemId, HelpEditorHeaderColorMenuContext>[] {
    const selected = this.normalizeHeaderColor(color);
    return this.headerColorOptions.map(option => ({
      id: `header-color:${option.id}`,
      kind: 'radio',
      label: this.uiText(option.label),
      icon: 'circle',
      palette: option.id,
      surface: 'tinted',
      active: selected === option.id,
      checked: selected === option.id,
      showCheck: selected === option.id,
      ariaLabel: `${this.uiText('Use')} ${this.uiText(option.label)} ${this.uiText('header')}`,
      context: {
        action: 'select-header-color',
        color: option.id
      }
    }));
  }

  protected onHeaderColorMenuSelect(
    event: AppMenuItemSelectEvent<HelpEditorHeaderColorMenuItemId, HelpEditorHeaderColorMenuContext>
  ): void {
    event.sourceEvent.stopPropagation();
    const color = event.context?.color;
    if (!color) {
      return;
    }
    this.selectHeaderColor(color, event.sourceEvent);
  }

  protected selectHeaderColor(color: HelpCenterHeaderColor, event?: Event): void {
    event?.stopPropagation();
    this.draft.update(draft => draft && ({ ...draft, headerColor: color }));
  }

  private selectInitialRevision(revisions: HelpCenterRevisionDto[], activeRevision: HelpCenterRevisionDto | null): void {
    const selected = activeRevision ?? revisions[0] ?? null;
    this.selectedRevisionId.set(selected?.id ?? '');
    this.openRevisionId.set(selected?.id ?? '');
    this.openPreviewSectionId.set(selected?.sections[0]?.id ?? '');
  }

  private selectNewestRevision(revisions: HelpCenterRevisionDto[], activeRevision: HelpCenterRevisionDto | null): void {
    const newest = [...revisions].sort((left, right) => right.version - left.version)[0] ?? activeRevision ?? null;
    this.selectedRevisionId.set(newest?.id ?? '');
    this.openRevisionId.set(newest?.id ?? '');
    this.openPreviewSectionId.set(newest?.sections[0]?.id ?? '');
  }

  private revisionRow(revision: HelpCenterRevisionDto): HelpEditorRevisionRow {
    return {
      id: `revision-${revision.id}`,
      kind: 'revision',
      subtitle: this.revisionSubtitle(revision),
      revision
    };
  }

  private draftRow(): HelpEditorRevisionRow {
    return {
      id: 'draft',
      kind: 'draft',
      revision: null
    };
  }

  private beginEditingDraft(draft: HelpEditorRevisionDraft): void {
    this.draft.set(draft);
    this.draftAccordionOpen = true;
    this.openRevisionId.set('');
    this.openPreviewSectionId.set('');
    this.openDraftSectionId = draft.sections[0]?.localId ?? '';
  }

  private draftFromRevision(revision: HelpCenterRevisionDto): HelpEditorRevisionDraft {
    const contextKey = this.normalizeExplanationContextKey(revision.contextKey);
    if (this.documentKind() === 'explanation') {
      this.selectedExplanationContextKey.set(contextKey);
    }
    return {
      baseRevisionId: revision.id,
      contextKey: this.documentKind() === 'explanation' ? contextKey : null,
      title: revision.title,
      summary: revision.summary,
      description: revision.description?.trim() || this.defaultDescription(),
      headerColor: this.normalizeHeaderColor(revision.headerColor),
      presentation: revision.presentation === 'tour' ? 'tour' : 'document',
      sections: revision.sections.map(section => ({
        localId: this.newLocalId(),
        id: section.id?.trim() ?? '',
        icon: section.icon || this.defaultSectionIcon(),
        title: section.title?.trim() || this.defaultUntitledContentSectionTitle(),
        blurb: section.blurb,
        contentHtml: this.formatHtmlFragment(this.withoutSectionLayoutMarkers(this.sectionContentHtml(section))),
        imageUrls: this.normalizeSectionImageUrls(section.imageUrls),
        panelSpan: this.sectionPanelSpan(section) ?? 'span-1',
        optional: section.optional === true,
        guideStepId: section.guideStepId ?? null,
        mode: 'html'
      }))
    };
  }

  private emptyDraft(contextKeyOverride?: string | null): HelpEditorRevisionDraft {
    const contextKey = this.documentKind() === 'explanation'
      ? (contextKeyOverride === undefined ? this.selectedExplanationContextKey() : contextKeyOverride)
      : null;
    return {
      baseRevisionId: null,
      contextKey,
      title: this.defaultContentRevisionTitle(),
      summary: '',
      description: '',
      headerColor: this.documentKind() === 'explanation' ? 'violet' : 'amber',
      presentation: this.documentKind() === 'explanation' ? 'tour' : 'document',
      sections: [
        {
          localId: this.newLocalId(),
          id: '',
          icon: this.defaultSectionIcon(),
          title: '',
          blurb: '',
          contentHtml: '',
          imageUrls: [],
          panelSpan: 'span-1',
          optional: false,
          guideStepId: null,
          mode: 'html'
        }
      ]
    };
  }

  private toSections(drafts: HelpEditorSectionDraft[]): HelpCenterSectionDto[] {
    const seenIds = new Set<string>();
    return drafts
      .map((draft, index) => {
        const title = draft.title.trim() || this.defaultNumberedContentSectionTitle(index + 1);
        const baseId = this.slugify(draft.id) || this.slugify(title) || `section-${index + 1}`;
        let id = baseId;
        let duplicateIndex = 2;
        while (seenIds.has(id)) {
          id = `${baseId}-${duplicateIndex++}`;
        }
        seenIds.add(id);
        return {
          id,
          icon: draft.icon.trim() || this.defaultSectionIcon(),
          title,
          blurb: draft.blurb.trim(),
          contentHtml: this.withoutSectionLayoutMarkers(draft.contentHtml).trim(),
          imageUrls: this.normalizeSectionImageUrls(draft.imageUrls),
          panelSpan: this.normalizeSectionPanelSpan(draft.panelSpan) ?? 'span-1',
          optional: this.documentKind() === 'privacy' && draft.optional === true,
          guideStepId: this.documentKind() === 'explanation' ? draft.guideStepId : null
        };
      })
      .filter(section => section.contentHtml.length > 0);
  }

  private slugify(value: string): string {
    return AppUtils.trimCharacters(value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-'), "-");
  }

  private newLocalId(): string {
    return `draft-${Date.now().toString(36)}-${secureRandomUuid()}`;
  }

  private defaultContentRevisionTitle(): string {
    if (this.documentKind() === 'explanation') {
      return this.nextGeneratedExplanationTitle();
    }
    if (this.selectedContentLanguageIsHungarian()) {
      return this.documentKind() === 'privacy'
        ? 'Új adatvédelmi verzió'
        : this.documentKind() === 'terms'
          ? 'Új feltételek verzió'
          : 'Új súgóverzió';
    }
    return `New ${this.documentLabelLower()} revision`;
  }

  private defaultContentSectionTitle(): string {
    if (this.documentKind() === 'explanation') {
      return this.selectedContentLanguageIsHungarian() ? 'Új magyarázat szakasz' : 'New explanation section';
    }
    if (this.selectedContentLanguageIsHungarian()) {
      return this.documentKind() === 'privacy'
        ? 'Új adatvédelmi szakasz'
        : this.documentKind() === 'terms'
          ? 'Új feltételek szakasz'
          : 'Új súgó szakasz';
    }
    return `New ${this.documentLabelLower()} section`;
  }

  protected readonly defaultUntitledContentSectionTitle = computed<string>(() => {
    this.i18n.revision();
    if (this.documentKind() === 'explanation') {
      return this.selectedContentLanguageIsHungarian() ? 'Névtelen magyarázat szakasz' : 'Untitled explanation section';
    }
    if (this.selectedContentLanguageIsHungarian()) {
      return this.documentKind() === 'privacy'
        ? 'Névtelen adatvédelmi szakasz'
        : this.documentKind() === 'terms'
          ? 'Névtelen feltételek szakasz'
          : 'Névtelen súgó szakasz';
    }
    return `Untitled ${this.documentLabelLower()} section`;
  });

  private defaultNumberedContentSectionTitle(index: number): string {
    if (this.documentKind() === 'explanation') {
      return this.selectedContentLanguageIsHungarian() ? `Magyarázat szakasz ${index}` : `Explanation section ${index}`;
    }
    if (this.selectedContentLanguageIsHungarian()) {
      return this.documentKind() === 'privacy'
        ? `Adatvédelmi szakasz ${index}`
        : this.documentKind() === 'terms'
          ? `Feltételek szakasz ${index}`
          : `Súgó szakasz ${index}`;
    }
    return `${this.documentLabel()} section ${index}`;
  }

  private defaultContentSectionHtml(): string {
    if (this.documentKind() === 'explanation') {
      return this.selectedContentLanguageIsHungarian()
        ? '<p>Írd le, mit érdemes tudni erről a képernyőről.</p>'
        : '<p>Describe what the user should know on this screen.</p>';
    }
    if (this.selectedContentLanguageIsHungarian()) {
      return this.documentKind() === 'privacy'
        ? '<p>Írd le ezt az adatvédelmi szakaszt.</p>'
        : this.documentKind() === 'terms'
          ? '<p>Írd le ezt a feltételek szakaszt.</p>'
        : '<p>Írd le ezt a súgó szakaszt.</p>';
    }
    return `<p>Describe this ${this.documentLabelLower()} section.</p>`;
  }

  private selectedContentLanguageIsHungarian(): boolean {
    return this.normalizeContentLang(this.selectedContentLang()) === 'hu';
  }

  private nextGeneratedExplanationTitle(): string {
    const existingNumbers = this.currentState()?.revisions
      ?.map(revision => revision.title?.trim() ?? '')
      ?.map(title => /^New item (\d+)$/i.exec(title)?.[1] ?? null)
      ?.filter((value): value is string => Boolean(value))
      ?.map(value => Number(value))
      ?.filter(value => Number.isFinite(value) && value > 0) ?? [];
    const nextIndex = existingNumbers.reduce((max, value) => Math.max(max, value), 0) + 1;
    return `New item ${nextIndex}`;
  }

  private explanationRevisionForSurface(surface: ExplainableSurface): HelpCenterRevisionDto | null {
    return this.helpCenter.explanationState()?.revisions
      ?.filter(revision => this.normalizeExplanationContextKey(revision.contextKey) === surface.key)
      ?.sort((left, right) => {
        if (left.active !== right.active) {
          return left.active ? -1 : 1;
        }
        return right.version - left.version;
      })[0] ?? null;
  }

  private normalizeExplanationContextKey(contextKey: string | null | undefined): string {
    const normalized = `${contextKey ?? ''}`.trim();
    return this.explainableSurfaces().find(surface => surface.key === normalized)?.key
      ?? this.explainableSurfaces()[0]?.key
      ?? 'home.game';
  }

  private sectionPanelSpan(section: { id?: string | null; contentHtml?: string | null; panelSpan?: string | null; panelLayout?: string | null }): HelpCenterSectionPanelSpan | null {
    return this.normalizeSectionPanelSpan(section.panelSpan)
      ?? this.normalizeSectionPanelSpan(section.panelLayout)
      ?? this.sectionLayoutMarker(section.contentHtml ?? '')
      ?? (AdminHelpEditorPopupComponent.FALLBACK_SPAN_2_SECTION_IDS.has(`${section.id ?? ''}`) ? 'span-2' : null);
  }

  private sectionLayoutMarker(contentHtml: string): HelpCenterSectionPanelSpan | null {
    const marker = /<!--\s*(?:panel|layout|section|width)\s*:\s*([a-z0-9_-]+)\s*-->/i.exec(contentHtml)?.[1]
      ?? /\b(?:data-panel|data-layout|data-section|data-width|data-panel-width)\s*=\s*["']\s*([a-z0-9_-]+)\s*["']/i.exec(contentHtml)?.[1]
      ?? /\b(?:help|explanation|section|panel)-(?:panel|section|layout)--([a-z0-9_-]+)\b/i.exec(contentHtml)?.[1];
    return this.normalizeSectionPanelSpan(marker);
  }

  private normalizeSectionPanelSpan(value: string | null | undefined): HelpCenterSectionPanelSpan | null {
    const normalized = `${value ?? ''}`.trim().toLowerCase();
    if (normalized === 'span-1' || normalized === 'compact' || normalized === 'single' || normalized === 'one' || normalized === '1') {
      return 'span-1';
    }
    if (normalized === 'span-2' || normalized === 'wide' || normalized === 'double' || normalized === 'two' || normalized === '2') {
      return 'span-2';
    }
    if (normalized === 'span-3' || normalized === 'full' || normalized === 'row' || normalized === 'all' || normalized === '3') {
      return 'span-3';
    }
    return null;
  }

  private withoutSectionLayoutMarkers(contentHtml: string): string {
    return `${contentHtml ?? ''}`
      .replace(/<!--\s*(?:panel|layout|section|width)\s*:\s*[a-z0-9_-]+\s*-->\s*/gi, '')
      .trim();
  }

  private sectionContentHtml(section: HelpCenterSectionDto): string {
    const contentHtml = `${section.contentHtml ?? ''}`.trim();
    if (contentHtml) {
      return contentHtml;
    }
    const details = Array.isArray(section.details) ? section.details : [];
    const points = Array.isArray(section.points) ? section.points : [];
    return [
      section.blurb ? `<p><strong>${this.escapeHtml(section.blurb)}</strong></p>` : '',
      ...details.map(detail => `<p>${this.escapeHtml(detail)}</p>`),
      points.length ? `<ul>${points.map(point => `<li>${this.escapeHtml(point)}</li>`).join('')}</ul>` : ''
    ].join('\n');
  }

  private normalizeSectionImageUrls(imageUrls: readonly string[] | null | undefined): string[] {
    const result: string[] = [];
    const seen = new Set<string>();
    for (const imageUrl of imageUrls ?? []) {
      const normalized = `${imageUrl ?? ''}`.trim();
      if (!normalized || seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      result.push(normalized);
      if (result.length >= AdminHelpEditorPopupComponent.IMAGE_LIMIT) {
        break;
      }
    }
    return result;
  }

  private htmlFromClipboardPayload(html: string, text: string): string {
    const normalizedText = `${text ?? ''}`.trim();
    if (this.isEmbeddableImageUrl(normalizedText)) {
      return `<img src="${escapeHtmlAttribute(normalizedText)}" alt="">`;
    }
    if (normalizedText) {
      return text;
    }
    const normalizedHtml = `${html ?? ''}`.trim();
    if (normalizedHtml) {
      return normalizedHtml;
    }
    return text;
  }

  private isEmbeddableImageUrl(value: string): boolean {
    const normalized = `${value ?? ''}`.trim();
    return /^data:image\//i.test(normalized)
      || /^blob:https?:\/\//i.test(normalized)
      || /^blob:/i.test(normalized)
      || /^indexeddb:/i.test(normalized)
      || /^\/(?:api\/)?media\/public\?[^\s<>"']+$/i.test(normalized)
      || /^https?:\/\/[^\s<>"']+\/(?:api\/)?media\/public\?[^\s<>"']+$/i.test(normalized)
      || /^https?:\/\/[^\s<>"']+\.(?:png|jpe?g|gif|webp|avif|svg)(?:\?[^\s<>"']*)?$/i.test(normalized);
  }

  private normalizeHeaderColor(value: string | null | undefined): HelpCenterHeaderColor {
    return AppUtils.enumValue(value, APP_STATIC_DATA.helpCenterHeaderColors, 'amber');
  }

  private headerColorOption(value: string | null | undefined): { id: HelpCenterHeaderColor; label: string } {
    const color = this.normalizeHeaderColor(value);
    return this.headerColorOptions.find(option => option.id === color) ?? this.headerColorOptions[0]!;
  }

  private normalizeContentLang(lang: string | null | undefined): string {
    const normalized = `${lang ?? ''}`.trim().toLowerCase().split('-')[0];
    return SUPPORTED_CONTENT_LANGUAGES.some(item => item.lang === normalized) ? normalized : 'en';
  }

  private escapeHtml(value: string): string {
    return `${value ?? ''}`
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  private formatHtmlFragment(value: string): string {
    const html = `${value ?? ''}`.trim();
    if (!html || typeof document === 'undefined') {
      return html;
    }
    const template = document.createElement('template');
    template.innerHTML = html;
    return this.formatHtmlNodes(Array.from(template.content.childNodes), 0).join('\n').trim();
  }

  private formatHtmlNodes(nodes: ChildNode[], depth: number): string[] {
    return nodes.flatMap(node => this.formatHtmlNode(node, depth)).filter(line => line.trim().length > 0);
  }

  private formatHtmlNode(node: ChildNode, depth: number): string[] {
    const indent = '  '.repeat(depth);
    if (node.nodeType === 3) {
      const text = this.normalizedHtmlText(node.textContent ?? '');
      return text ? [`${indent}${this.escapeHtml(text)}`] : [];
    }
    if (node.nodeType === 8) {
      const text = `${node.textContent ?? ''}`.trim();
      return text ? [`${indent}<!-- ${text} -->`] : [];
    }
    if (!(node instanceof HTMLElement)) {
      return [];
    }

    const tagName = node.tagName.toLowerCase();
    const attributes = this.htmlAttributes(node);
    if (AdminHelpEditorPopupComponent.VOID_HTML_TAGS.has(tagName)) {
      return [`${indent}<${tagName}${attributes}>`];
    }

    const children = this.meaningfulHtmlChildren(node);
    if (children.length === 0) {
      return [`${indent}<${tagName}${attributes}></${tagName}>`];
    }

    if (children.length === 1 && children[0].nodeType === 3) {
      const text = this.normalizedHtmlText(children[0].textContent ?? '');
      return [`${indent}<${tagName}${attributes}>${this.escapeHtml(text)}</${tagName}>`];
    }

    return [
      `${indent}<${tagName}${attributes}>`,
      ...this.formatHtmlNodes(children, depth + 1),
      `${indent}</${tagName}>`
    ];
  }

  private meaningfulHtmlChildren(element: HTMLElement): ChildNode[] {
    return Array.from(element.childNodes).filter(node => node.nodeType !== 3 || `${node.textContent ?? ''}`.trim().length > 0);
  }

  private htmlAttributes(element: HTMLElement): string {
    return Array.from(element.attributes)
      .map(attribute => ` ${attribute.name}="${escapeHtmlAttribute(attribute.value)}"`)
      .join('');
  }

  private normalizedHtmlText(value: string): string {
    return `${value ?? ''}`.replace(/\s+/g, ' ').trim();
  }

}
