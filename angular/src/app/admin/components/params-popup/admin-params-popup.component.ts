import { AdminConfigurationBuilder } from '../../../shared/core/base/builders/administration/admin-configuration.builder';
import {
  CommonModule
} from '@angular/common';
import {
  Component,
  effect,
  computed,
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
  AdminParamsService,
  I18nService,
  type AdminParamFieldDto,
  type AdminParamOptionDto,
  type AdminParamsHistoryDto,
  type AdminParamsHistoryItemDto,
  type AdminParamsSectionDto,
  type AdminParamsStateDto
} from '../../../shared/core';
import {
  I18nPipe,
  AppMenuComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuTrigger,
  type AppMenuPalette,
  IndicatorComponent,
  PopupComponent,
  type PopupActionEvent,
  type PopupMenuSelectEvent,
  type PopupModel
} from '@fssrepository/myscoutee-components';

import {
  AdminMenuStore
} from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';

type AdminParamOption = Readonly<AdminParamOptionDto>;
type AdminParamSelectMenuItemId = `param-option:${string}:${string}`;

interface AdminParamSelectMenuContext {
  field: AdminParamFieldDto;
  option: AdminParamOption;
}

interface AdminParamsSaveMenuContext {
  action: 'save';
}

@Component({
  selector: 'app-admin-params-popup',
  standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule, AppMenuComponent, IndicatorComponent, I18nPipe, PopupComponent],
  templateUrl: './admin-params-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './admin-params-popup.component.scss'
})
export class AdminParamsPopupComponent {
  protected readonly admin = inject(AdminMenuStore);
  private readonly paramsService = inject(AdminParamsService);
  private readonly i18n = inject(I18nService);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly reverting = signal(false);
  protected readonly revertingVersion = signal<number | null>(null);
  protected readonly error = signal('');
  protected readonly state = signal<AdminParamsStateDto | null>(null);
  protected readonly openSectionKey = signal('');
  protected readonly editDraft = signal<{ section: AdminParamsSectionDto; fields: AdminParamFieldDto[] } | null>(null);
  protected readonly history = signal<AdminParamsHistoryDto | null>(null);
  protected readonly historyLoading = signal(false);
  protected readonly inspectedVersion = signal<AdminParamsHistoryItemDto | null>(null);
  protected readonly selectedSection = computed(() => {
    const key = this.openSectionKey();
    return this.state()?.sections.find(section => section.key === key) ?? this.state()?.sections[0] ?? null;
  });
  private historyLoadGeneration = 0;

  private readonly scope = computed(() => this.admin.activePopup() === 'params'
    ? { adminId: this.userProfileStore.activeUserId().trim() } : null);

  constructor() {
    effect(onCleanup => {
      const scope = this.scope();
      if (!scope) return;
      onCleanup(() => {
        this.historyLoadGeneration++;
        this.state.set(null);
        this.openSectionKey.set('');
        this.editDraft.set(null);
        this.history.set(null);
        this.inspectedVersion.set(null);
        this.saving.set(false);
        this.reverting.set(false);
        this.revertingVersion.set(null);
        this.historyLoading.set(false);
      });
      void this.load(scope);
    });
  }

  private async load(scope: { adminId: string }): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const state = await this.paramsService.loadParamsState(scope.adminId);
      if (scope !== this.scope()) return;
      this.state.set(state);
      this.openSectionKey.set(state.sections[0]?.key ?? '');
    } catch (error) {
      if (scope === this.scope()) this.error.set(this.messageFromError(error, 'Unable to load parameters.'));
    } finally {
      if (scope === this.scope()) this.loading.set(false);
    }
  }

  protected readonly paramsPopupModel = computed<PopupModel>(() => {
    this.i18n.revision();
    return {
      title: 'params',
      subtitle: `${this.selectedSectionLabel()} · v${this.selectedSection()?.version ?? 1}`,
      ariaLabel: 'params',
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      onClose: () => this.admin.closePopup()
    };
  });

  protected editPopupModel(
    draft: { section: AdminParamsSectionDto; fields: AdminParamFieldDto[] }
  ): PopupModel<AdminParamsSaveMenuContext> {
    return {
      title: draft.section.labelKey || draft.section.label,
      subtitle: `v${draft.section.version}`,
      ariaLabel: draft.section.labelKey || draft.section.label,
      closeAriaLabel: 'cancel',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      showClose: false,
      headerControls: [
        {
          kind: 'menu',
          id: 'save-edit',
          menuKind: 'inline',
          items: this.editSaveMenuItems(),
          closeOnSelect: false
        }
      ],
      headerActions: [
        {
          id: 'cancel-edit',
          guideFieldId: 'close',
          icon: 'close',
          ariaLabel: 'cancel',
          palette: 'default',
          disabled: this.saving(),
          compactOnMobile: true
        }
      ],
      onClose: () => this.cancelEdit(),
      onAction: event => this.onEditPopupAction(event),
      onMenuSelect: event => this.onEditPopupMenuSelect(event)
    };
  }

  protected historyPopupModel(historyState: AdminParamsHistoryDto): PopupModel {
    return {
      title: historyState.labelKey || historyState.label,
      subtitle: 'history',
      ariaLabel: historyState.labelKey || historyState.label,
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      showClose: false,
      headerActions: [
        {
          id: 'close-history',
          guideFieldId: 'close',
          icon: 'close',
          ariaLabel: 'close',
          palette: 'default',
          disabled: this.reverting(),
          compactOnMobile: true
        }
      ],
      onClose: () => this.closeHistory(),
      onAction: event => this.onHistoryPopupAction(event)
    };
  }

  private onEditPopupAction(event: PopupActionEvent): void {
    if (event.action.id === 'cancel-edit') {
      this.cancelEdit();
    }
  }

  private onEditPopupMenuSelect(event: PopupMenuSelectEvent<AdminParamsSaveMenuContext>): void {
    if (event.itemSelect.item.context?.action === 'save') {
      void this.saveEdit();
    }
  }

  private editSaveMenuItems(): readonly AppMenuItem<string, AdminParamsSaveMenuContext>[] {
    return [{
      id: 'save-edit',
      icon: 'check',
      kind: 'action',
      palette: 'success',
      disabled: this.saving(),
      ariaLabel: 'save',
      progress: this.saving()
        ? {
            state: 'loading',
            shape: 'circle'
          }
        : null,
      context: { action: 'save' }
    }];
  }

  private onHistoryPopupAction(event: PopupActionEvent): void {
    if (event.action.id === 'close-history') {
      this.closeHistory();
    }
  }

  protected toggleSection(section: AdminParamsSectionDto): void {
    this.openSectionKey.set(this.openSectionKey() === section.key ? '' : section.key);
  }

  protected openEdit(section?: AdminParamsSectionDto, event?: Event): void {
    event?.stopPropagation();
    const selected = section ?? this.selectedSection();
    if (!selected || this.loading() || this.saving()) {
      return;
    }
    this.editDraft.set({
      section: selected,
      fields: selected.fields.map(field => ({ ...field }))
    });
  }

  protected cancelEdit(): void {
    if (this.saving()) {
      return;
    }
    this.editDraft.set(null);
  }

  protected async saveEdit(): Promise<void> {
    const draft = this.editDraft();
    const scope = this.scope();
    if (!draft || !scope || this.saving()) {
      return;
    }
    this.saving.set(true);
    this.error.set('');
    try {
      const state = await this.paramsService.saveParamsSection(
        draft.section.key,
        draft.fields,
        `Updated ${draft.section.label} parameters.`,
        scope.adminId
      );
      if (scope !== this.scope()) return;
      this.state.set(state);
      this.openSectionKey.set(draft.section.key);
      this.editDraft.set(null);
    } catch (error) {
      if (scope === this.scope()) this.error.set(this.messageFromError(error, 'Unable to save parameters.'));
    } finally {
      if (scope === this.scope()) this.saving.set(false);
    }
  }

  protected async openHistory(section: AdminParamsSectionDto, event?: Event): Promise<void> {
    event?.stopPropagation();
    const scope = this.scope();
    if (!scope || this.loading() || this.saving() || this.reverting()) {
      return;
    }
    const loadGeneration = ++this.historyLoadGeneration;
    this.error.set('');
    this.inspectedVersion.set(null);
    this.history.set({
      sectionKey: section.key,
      label: section.label,
      labelKey: section.labelKey,
      versions: []
    });
    this.historyLoading.set(true);
    try {
      const history = await this.paramsService.loadParamsHistory(section.key, scope.adminId);
      if (this.historyLoadGeneration !== loadGeneration) {
        return;
      }
      this.history.set(history);
    } catch (error) {
      if (this.historyLoadGeneration === loadGeneration) {
        this.history.set(null);
        this.error.set(this.messageFromError(error, 'Unable to load parameter history.'));
      }
    } finally {
      if (this.historyLoadGeneration === loadGeneration) {
        this.historyLoading.set(false);
      }
    }
  }

  protected closeHistory(): void {
    if (this.reverting()) {
      return;
    }
    this.historyLoadGeneration += 1;
    this.history.set(null);
    this.historyLoading.set(false);
    this.inspectedVersion.set(null);
  }

  protected inspectVersion(item: AdminParamsHistoryItemDto, event?: Event): void {
    event?.stopPropagation();
    this.inspectedVersion.set(this.inspectedVersion()?.version === item.version ? null : item);
  }

  protected async revertVersion(item: AdminParamsHistoryItemDto, event?: Event): Promise<void> {
    event?.stopPropagation();
    const history = this.history();
    const scope = this.scope();
    if (!history || !scope || item.active || this.reverting()) {
      return;
    }
    this.reverting.set(true);
    this.revertingVersion.set(item.version);
    this.error.set('');
    const generation = ++this.historyLoadGeneration;
    try {
      const state = await this.paramsService.revertParamsSection(history.sectionKey, item.version, scope.adminId);
      if (generation !== this.historyLoadGeneration || scope !== this.scope()) return;
      this.state.set(state);
      this.openSectionKey.set(history.sectionKey);
      this.historyLoading.set(true);
      const refreshed = await this.paramsService.loadParamsHistory(history.sectionKey, scope.adminId);
      if (generation !== this.historyLoadGeneration) return;
      this.history.set(refreshed);
      this.inspectedVersion.set(refreshed.versions.find(version => version.active) ?? null);
    } catch (error) {
      if (generation === this.historyLoadGeneration) {
        this.error.set(this.messageFromError(error, 'Unable to revert parameters.'));
      }
    } finally {
      if (generation === this.historyLoadGeneration) {
        this.historyLoading.set(false);
        this.revertingVersion.set(null);
        this.reverting.set(false);
      }
    }
  }

  protected readonly sections = computed(() => this.state()?.sections.map(section => ({
    section, date: this.sectionDate(section.changedDate)
  })) ?? []);
  protected readonly sectionGroups = computed(() => this.readonlyGroups(this.selectedSection()?.fields ?? []));
  protected readonly versionGroups = computed(() => this.readonlyGroups(this.inspectedVersion()?.fields ?? []));
  protected readonly versions = computed(() => this.history()?.versions.map(item => ({
    item, date: this.sectionDate(item.changedDate)
  })) ?? []);
  protected readonly historyModel = computed(() => {
    const history = this.history();
    return history && this.historyPopupModel(history);
  });
  protected readonly draftModel = computed(() => {
    const draft = this.editDraft();
    return draft && this.editPopupModel(draft);
  });
  protected readonly draftGroups = computed(() =>
    AdminConfigurationBuilder.fieldsByGroup(this.editDraft()?.fields ?? []).map(group => ({
      ...group,
      fields: group.fields.map(field => ({
        field,
        menu: field.valueType === 'text' && field.options?.length ? {
          title: this.textFieldSelectTitle(field),
          trigger: this.textFieldSelectTrigger(field),
          items: this.textFieldSelectItems(field)
        } : null
      }))
    }))
  );

  private readonlyGroups(fields: readonly AdminParamFieldDto[]) {
    return AdminConfigurationBuilder.fieldsByGroup(fields).map(group => ({
      ...group, fields: group.fields.map(field => ({ ...field, valueLabel: this.fieldValueLabel(field) }))
    }));
  }

  protected sectionDate(value: string | null | undefined): string {
    const date = new Date(`${value ?? ''}`);
    if (Number.isNaN(date.getTime())) {
      return `${value ?? ''}`.trim();
    }
    return date.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  }

  private selectedSectionLabel(): string {
    const section = this.selectedSection();
    return this.i18n.translate(section?.labelKey || section?.label || 'admin.params.platform', section?.label || 'Platform');
  }

  protected fieldValueLabel(field: AdminParamFieldDto): string {
    if (field.valueType === 'text') {
      return this.textFieldOptionLabel(field);
    }
    const value = Number(field.numberValue);
    const formatted = Number.isInteger(value) ? `${value}` : Number(value.toFixed(2)).toString();
    return [formatted, `${field.unit ?? ''}`.trim()].filter(Boolean).join(' ');
  }

  protected textFieldOptions(field: AdminParamFieldDto): readonly AdminParamOption[] {
    return field.options ?? [];
  }

  protected textFieldOptionLabel(field: AdminParamFieldDto): string {
    const value = `${field.textValue ?? ''}`.trim();
    return this.textFieldOptions(field).find(option => option.value === value)?.label ?? value;
  }

  protected textFieldSelectTitle(field: AdminParamFieldDto): string {
    return field.labelKey || field.label || 'Options';
  }

  private textFieldOptionPalette(field: AdminParamFieldDto, value: string): AppMenuPalette {
    if (field.key === 'distance.strategy') {
      switch (value) {
        case 'linear': return 'blue';
        case 'exponential': return 'purple';
        case 'bucketed': return 'amber';
      }
    }
    return 'default';
  }

  protected textFieldSelectTrigger(field: AdminParamFieldDto): AppMenuTrigger {
    return {
      label: this.textFieldOptionLabel(field),
      ariaLabel: this.textFieldSelectTitle(field),
      layout: 'pill',
      palette: this.textFieldOptionPalette(field, field.textValue ?? ''),
      disabled: this.saving() || field.readOnly === true
    };
  }

  protected textFieldSelectItems(
    field: AdminParamFieldDto
  ): readonly AppMenuItem<AdminParamSelectMenuItemId, AdminParamSelectMenuContext>[] {
    return this.textFieldOptions(field).map(option => {
      const selected = this.textFieldOptionSelected(field, option);
      return {
        id: `param-option:${field.key}:${option.value}` as AdminParamSelectMenuItemId,
        kind: 'radio',
        surface: 'tinted',
        palette: this.textFieldOptionPalette(field, option.value),
        label: option.labelKey || option.label,
        active: selected,
        checked: selected,
        context: { field, option }
      };
    });
  }

  protected onTextFieldSelect(
    event: AppMenuItemSelectEvent<AdminParamSelectMenuItemId, AdminParamSelectMenuContext>
  ): void {
    if (!event.context) return;
    event.sourceEvent?.preventDefault();
    event.sourceEvent?.stopPropagation();
    const { field, option } = event.context;
    if (this.saving() || field.readOnly) return;
    this.editDraft.update(draft => draft && ({
      ...draft, fields: draft.fields.map(current =>
        current === field ? { ...current, textValue: option.value.trim() } : current)
    }));
  }

  protected textFieldOptionSelected(field: AdminParamFieldDto, option: AdminParamOption): boolean {
    return `${field.textValue ?? ''}`.trim() === option.value;
  }

  protected updateNumberField(field: AdminParamFieldDto, value: string): void {
    if (!field.readOnly && !this.saving()) field.numberValue = Number.isFinite(Number(value)) ? Number(value) : 0;
  }

  private messageFromError(error: unknown, fallback: string): string {
    return error instanceof Error && error.message ? error.message : fallback;
  }
}
