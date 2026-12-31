import { patchVisibleRowById } from '../../../shared/ui/smart-list-row';
import { RowViewPipe } from '../../../shared/ui/converters/row-view.pipe';
import { GroupWorkspaceContextService } from "../../../shared/core/base/services/groups/group-workspace-context.service";
import { ChangeDetectionStrategy, Component, DestroyRef, ViewChild, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { from } from 'rxjs';
import {
  AppMenuComponent,
  PopupComponent,
  SmartListComponent,
  SingleRowComponent,
  I18nPipe,
  type PopupModel,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuPalette,
  type SmartListConfig,
  type SmartListLoadPage,
  type SingleRowData,
  DialogStore,
  ImageGalleryStore
} from '@fssrepository/myscoutee-components';
import { ContentModerationService } from '../../../shared/core/base/services/content/content-moderation.service';
import { MODERATION_CATEGORIES, GROUP_MODERATION_CATEGORIES, MODERATION_STATUSES, moderationCount, moderationDecisionAllowed, type ContentModerationItem, type ContentModerationSettings, type ModerationCategory, type ModerationCategoryFilter, type ModerationStatus } from '../../../shared/core/contracts/content/content-moderation.interface';
import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { AdminWorkspaceStore } from '../../../shared/ui/context/stores/admin/admin-workspace.store';
import { ContentModerationStore } from '../../../shared/ui/context/stores/content/content-moderation.store';

import { EventEditorPopupStore } from '../../../shared/ui/context/stores/event/event-editor-popup.store';
import { AssetStore } from '../../../shared/ui/context/stores/asset/asset.store';
import { AssetPopupStore } from '../../../shared/ui/context/stores/asset/asset-popup.store';
import { AssetCardBuilder } from '../../../shared/core/base/builders/assets/asset-card.builder';
import type { AssetDetailDTO } from '../../../shared/core/contracts/assets/asset.interface';
import type { PhotoFeedPost } from '../../../shared/core/contracts/content/photo-feed.interface';
import type { ActivityEventDetailDTO } from '../../../shared/core/contracts/common/activity.interface';
import { MODERATION_STATUS_STYLE as STATUS_STYLE } from '../../../shared/ui/converters/content/content-moderation-presentation';
import { CommunityGroupEditorComponent } from '../../../shared/ui/components/community-groups-popup/community-group-editor.component';
import { CommunityGroupsStore } from '../../../shared/ui/context/stores/community/community-groups.store';
import type { AdminUserDto } from '../../../shared/core/contracts/administration/admin.interface';
import type { CommunityGroup } from '../../../shared/core/contracts/groups/community-group.interface';

const CATEGORY_FILTERS: readonly ModerationCategoryFilter[] = ['all', 'event', 'asset', 'feed', 'group'];
const CATEGORY_STYLE: Record<ModerationCategoryFilter, { icon: string; palette: AppMenuPalette }> = {
  all: { icon: 'apps', palette: 'slate' },
  group: { icon: 'groups', palette: 'lime' },
  asset: { icon: 'inventory_2', palette: 'green' }, event: { icon: 'event', palette: 'blue' }, feed: { icon: 'photo_library', palette: 'orange' }
};
@Component({
  selector: 'app-content-moderation-popup', standalone: true,
  imports: [
    RowViewPipe,FormsModule, PopupComponent, AppMenuComponent, SmartListComponent, SingleRowComponent, I18nPipe, CommunityGroupEditorComponent],
  templateUrl: './content-moderation-popup.component.html', styleUrl: './content-moderation-popup.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ContentModerationPopupComponent {
  private readonly baseWorkspace = inject(GroupWorkspaceContextService);
  readonly groupContext = input<{ groupId: string; name: string; actor: AdminUserDto } | null>(null);
  protected readonly snapshot = computed(() => this.state.forScope(this.groupId));
  protected readonly isOpen = computed(() => !!this.groupContext() || this.adminMenu.activePopup() === 'content-moderation');
  private get groupId() { return this.groupContext()?.groupId ?? this.baseWorkspace.active()?.groupId; }
  private get categories() { return this.groupContext() ? GROUP_MODERATION_CATEGORIES : MODERATION_CATEGORIES; }
  protected readonly adminMenu = inject(AdminMenuStore);
  protected readonly state = inject(ContentModerationStore);
  private readonly workspace = inject(AdminWorkspaceStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly service = inject(ContentModerationService);
  private readonly i18n = inject(I18nService);
  private readonly dialogs = inject(DialogStore);
  private readonly gallery = inject(ImageGalleryStore);
  private readonly eventEditor = inject(EventEditorPopupStore);
  private readonly assetEditor = inject(AssetStore);
  private readonly assetPopup = inject(AssetPopupStore);
  protected readonly groups = inject(CommunityGroupsStore);
  @ViewChild(SmartListComponent) private list?: SmartListComponent<ContentModerationItem>;
  protected readonly query = signal<{ filters: { category: ModerationCategoryFilter; status: ModerationStatus } }>({
    filters: { category: 'all', status: 'under-review' }
  });
  protected readonly settingsDraft = signal<ContentModerationSettings | null>(null);
  protected readonly saving = signal(false);
  protected readonly error = signal(false);
  protected readonly settingsError = signal(false);
  private settingsRevision = 0;
  private get admin() { return this.groupContext()?.actor ?? this.workspace.dashboard()?.activeAdmin; }
  private currentScope(groupId: string | undefined, actorId: string | undefined): boolean {
    return !this.destroyRef.destroyed && this.isOpen() && this.groupId === groupId && this.admin?.id === actorId;
  }
  protected readonly config: SmartListConfig<ContentModerationItem> = {
    pageSize: 20, initialPageSize: 20, emptyLabel: 'moderation.empty',
    pollIntervalMs: 10000,
    groupBy: item => item.submittedAtIso.slice(0, 10), showStickyHeader: true,
    showFirstGroupMarker: false, showGroupMarker: ({ groupIndex }) => groupIndex > 0,
    trackBy: (_index, item) => item.id,
    menuItems: context => context.item && this.snapshot()?.settings.enabled ? MODERATION_STATUSES.filter(status => status !== context.item!.status && moderationDecisionAllowed(context.item!, status)).map(status => ({ id: status, label: this.decisionLabel(context.item!, status),
      ...STATUS_STYLE[status], surface: 'tinted', context: context.item })) : []
  };
  protected readonly loadPage: SmartListLoadPage<ContentModerationItem> = query => from(this.load(query));
  constructor() {
    const groupId = computed(() => this.groupId);
    const actorId = computed(() => this.admin?.id);
    effect(() => {
      this.settingsDraft.set(null);
      this.saving.set(false);
      this.settingsError.set(false);
      if (this.isOpen()) {
        groupId();
        actorId();
        const group = this.groupContext();
        this.query.update(({ filters }) => ({
          filters: group && filters.category === 'group' ? { ...filters, category: 'all' } : filters
        }));
        this.error.set(false);
      }
    });
  }
  private async load(query: Parameters<SmartListLoadPage<ContentModerationItem>>[0]) {
    const groupId = this.groupId, actorId = this.admin?.id;
    const { category, status } = query.filters as { category: ModerationCategoryFilter; status: ModerationStatus };
    try {
      const result = await this.service.page(actorId ?? '', category, status, query, groupId);
      if (!this.currentScope(groupId, actorId)) return result;
      if (result.snapshot.revision < (this.state.forScope(groupId)?.revision ?? -1)) {
        throw new DOMException('Moderation changed while polling', 'AbortError');
      }
      this.error.set(false);
      this.state.apply(result.snapshot, groupId); return result;
    } catch (error) {
      if (!((error instanceof Error || error instanceof DOMException) && error.name === 'AbortError')
          && this.currentScope(groupId, actorId)) this.error.set(true);
      throw error;
    }
  }
  protected readonly popupModel = computed(() => {
    this.i18n.revision();
    return this.buildPopupModel();
  });

  private buildPopupModel(): PopupModel {
    const filters = this.query().filters;
    return { title: this.groupContext() ? `${this.i18n.translate('moderation.title')} · ${this.groupContext()!.name}` : 'moderation.title', size: 'wide', height: 'full', bodyLayout: 'fill', headerTone: 'accent',
      headerActions: [{ id: 'settings', icon: 'settings', ariaLabel: 'moderation.settings', palette: 'blue' }],
      toolbarControls: [
        { kind: 'menu', id: 'status', align: 'start', menuKind: 'select', trigger: {
            label: `moderation.status.${filters.status}`, ...STATUS_STYLE[filters.status],
            counter: { value: moderationCount(this.snapshot(), filters.category, filters.status), max: 9999 } },
          items: MODERATION_STATUSES.map(id => ({ id: `status:${id}`, label: `moderation.status.${id}`, ...STATUS_STYLE[id], surface: 'tinted', active: id === filters.status,
            counter: { value: moderationCount(this.snapshot(), filters.category, id), max: 9999 } })) },
        { kind: 'menu', id: 'category', align: 'end', menuKind: 'select', trigger: { label: `moderation.category.${filters.category}`, ...CATEGORY_STYLE[filters.category] },
          items: CATEGORY_FILTERS.filter(category => !this.groupContext() || category !== 'group').map(id => ({ id: `category:${id}`, label: `moderation.category.${id}`, ...CATEGORY_STYLE[id], surface: 'tinted', active: id === filters.category,
            counter: { value: moderationCount(this.snapshot(), id, filters.status), max: 9999 } })) }
      ], onClose: () => this.groupContext() ? this.groups.moderationContext.set(null) : this.adminMenu.closePopup(), onAction: () => this.openSettings(),
      onMenuSelect: event => {
        const id = String(event.itemSelect.id);
        const filters = this.query().filters;
        if (id.startsWith('category:')) {
          this.query.set({ filters: { ...filters, category: id.slice(9) as ModerationCategoryFilter } });
        } else if (id.startsWith('status:')) {
          this.query.set({ filters: { ...filters, status: id.slice(7) as ModerationStatus } });
        }
      }
    };
  }
  protected readonly moderationRow = this.row.bind(this);

  private row(item: ContentModerationItem): SingleRowData {
    return { id: item.id, title: item.title, subtitle: `moderation.category.${item.category}`, avatarUrl: item.imageUrl || null,
      detail: item.submittedAtIso, menuActions: this.snapshot()?.settings.enabled ? ['moderation'] : [], menuPosition: 'top-right', surfaceTone: item.category === 'feed' ? 'warning' : item.category === 'asset' ? 'success' : 'info' };
  }
  private decisionLabel(item: ContentModerationItem, status: ModerationStatus): string {
    return item.status === 'blocked' && status === 'under-review' ? 'moderation.unblock' : `moderation.status.${status}`;
  }
  protected decide(event: AppMenuItemSelectEvent): void {
    const item = event.context as ContentModerationItem;
    const status = event.id as ModerationStatus;
    if (!this.snapshot()?.settings.enabled || !item || !MODERATION_STATUSES.includes(status) || !moderationDecisionAllowed(item, status)) return;
    const commandId = crypto.randomUUID();
    const groupId = this.groupId, actor = this.admin;
    this.dialogs.open({ title: `${this.decisionLabel(item, status)}.question`, message: item.title,
      cancelLabel: 'cancel', confirmLabel: 'confirm', busyConfirmLabel: 'saving', failureMessage: 'moderation.failed',
      confirmPalette: STATUS_STYLE[status].palette,
      input: ['rejected', 'blocked'].includes(status) ? { label: this.groupContext() ? 'moderation.group.message' : 'moderation.message', maxLength: 1000 } : null,
      onConfirm: async message => {
        if (!this.currentScope(groupId, actor?.id)) throw new Error('moderation.changed');
        const result = await this.service.decide(item.id, { adminUserId: actor?.id ?? '', commandId,
          expectedVersion: item.version, status, message }, actor, groupId);
        if (!this.currentScope(groupId, actor?.id)) return;
        this.state.apply(result.snapshot, groupId);
        const saved = result.item;
        const filters = this.query().filters;
        const matches = saved.status === filters.status && (filters.category === 'all' || saved.category === filters.category);
        if (matches) patchVisibleRowById(this.list, saved.id, saved);
        else this.list?.removeVisibleItemByIdentity(saved.id);
      }
    });
  }
  protected async openItem(item: ContentModerationItem): Promise<void> {
    const groupId = this.groupId, actorId = this.admin?.id;
    this.error.set(false);
    try {
      const detail = await this.service.detail<PhotoFeedPost | CommunityGroup | ActivityEventDetailDTO | AssetDetailDTO>(actorId ?? '', item.id, groupId);
      if (!this.currentScope(groupId, actorId)) return;
      if (item.category === 'feed') {
        const post = detail as PhotoFeedPost;
        this.gallery.open({ images: post.imageUrls, imageDetails: post.imageDetails, slotCount: 5, readOnly: true, presentation: 'editor',
          detailsConfig: { eventRequired: true },
          title: item.title, uploadOwnerId: post.creatorUserId, uploadEntityId: post.id });
      } else if (item.category === 'group') this.groups.editor.set({ group: detail as CommunityGroup, readOnly: true });
      else if (item.category === 'event') this.eventEditor.openView(detail as ActivityEventDetailDTO);
      else {
        const asset = detail as AssetDetailDTO;
        this.assetEditor.openAssetEditorEdit({ cardId: asset.id, form: AssetCardBuilder.buildAssetFormFromCard(asset),
          visibility: AssetCardBuilder.visibilityFromCard(asset), readOnly: true, loading: false, parentZIndex: 2470 });
        await this.assetPopup.ensureAssetPopupLoaded();
      }
    } catch { if (this.currentScope(groupId, actorId)) this.error.set(true); }
  }
  private async openSettings() {
    const groupId = this.groupId, actorId = this.admin?.id;
    this.settingsError.set(false);
    this.error.set(false);
    try { const snapshot = await this.service.snapshot(actorId ?? '', groupId);
      if (!this.currentScope(groupId, actorId)) return;
      this.state.apply(snapshot, groupId);
      this.settingsRevision = snapshot.revision; this.settingsDraft.set({ ...snapshot.settings, enabled: snapshot.settings.enabled === true, categories: [...snapshot.settings.categories] });
    } catch { if (this.currentScope(groupId, actorId)) this.error.set(true); }
  }
  protected readonly settingsModel = computed<PopupModel>(() => {
    return { title: 'moderation.settings', size: 'small', height: 'auto', bodyLayout: 'overflow',
      headerControls: [{ kind: 'menu', id: 'save', menuKind: 'inline', items: [{ id: 'save', icon: 'check', palette: 'green',
        ariaLabel: 'save', disabled: this.saving(), progress: this.saving() ? { state: 'loading', shape: 'circle' } : null }] }],
      onClose: () => { if (!this.saving()) this.settingsDraft.set(null); }, onMenuSelect: () => this.saveSettings() };
  });
  protected readonly autoItems = computed<readonly AppMenuItem[]>(() => {
    return [{ id: 'auto', label: 'moderation.autoApprove', icon: 'verified', palette: 'green', kind: 'toggle', layout: 'pill',
      showToggleIndicator: true, closeOnSelect: false, checked: this.settingsDraft()?.autoApprove, disabled: this.saving() || !this.settingsDraft()?.enabled }];
  });
  protected readonly enabledItems = computed<readonly AppMenuItem[]>(() => {
    return [{ id: 'enabled', label: 'moderation.title', icon: 'fact_check', palette: 'orange', kind: 'toggle', layout: 'pill',
      showToggleIndicator: true, closeOnSelect: false, checked: this.settingsDraft()?.enabled === true, disabled: this.saving() }];
  });
  protected toggleEnabled() { if (!this.saving()) this.settingsDraft.update(value => value && ({ ...value, enabled: !value.enabled })); }
  protected toggleAuto() {
    if (!this.saving() && this.settingsDraft()?.enabled) this.settingsDraft.update(value => value && ({ ...value, autoApprove: !value.autoApprove }));
  }
  protected delay(value: number) {
    if (!this.saving() && this.settingsDraft()?.enabled && this.settingsDraft()?.autoApprove) {
      this.settingsDraft.update(draft => draft && ({ ...draft, delayMinutes: value }));
    }
  }
  protected readonly categoryItems = computed<readonly AppMenuItem[]>(() => {
    return this.categories.map(id => ({ id, label: `moderation.category.${id}`, ...CATEGORY_STYLE[id], surface: 'tinted', kind: 'toggle',
      closeOnSelect: false, checked: this.settingsDraft()?.categories.includes(id), disabled: this.saving() || !this.settingsDraft()?.enabled }));
  });
  protected readonly selectedCategoriesLabel = computed<string>(() => {
    this.i18n.revision();
    const categories = this.settingsDraft()?.categories ?? [];
    if (categories.length === this.categories.length) return 'moderation.category.all';
    if (!categories.length) return 'select.option';
    return categories.map(id => this.i18n.translate(`moderation.category.${id}`)).join(', ');
  });
  protected toggleCategory(event: AppMenuItemSelectEvent) {
    if (this.saving() || !this.settingsDraft()?.enabled) return;
    const id = event.id as ModerationCategory;
    this.settingsDraft.update(draft => draft && ({ ...draft, categories: draft.categories.includes(id)
      ? draft.categories.filter(value => value !== id) : [...draft.categories, id] }));
  }
  private async saveSettings() {
    const settings = this.settingsDraft(); if (!settings || this.saving()) return;
    const groupId = this.groupId, actorId = this.admin?.id;
    this.saving.set(true); this.settingsError.set(false);
    try {
      const snapshot = await this.service.settings(actorId ?? '', this.settingsRevision, settings, groupId);
      if (!this.currentScope(groupId, actorId)) return;
      this.state.apply(snapshot, groupId);
      this.settingsDraft.set(null);
    }
    catch { if (this.currentScope(groupId, actorId)) this.settingsError.set(true); }
    finally { if (this.currentScope(groupId, actorId)) this.saving.set(false); }
  }
}
