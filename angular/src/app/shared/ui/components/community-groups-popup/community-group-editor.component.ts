import { GroupWorkspaceContextService } from '../../../core/base/services/groups/group-workspace-context.service';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { groupType } from '../../../core/contracts/groups/group-type';
import { computed, input, signal, Component, Input, OnChanges, OnDestroy, OnInit, inject, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  PopupComponent,
  PopupModel,
  FormFlowComponent,
  FormFlowModel,
  FormFlowActionEvent,
  FormFlowControlModel,
  FormFlowMenuControlConfig,
  AppMenuPalette
} from '@fssrepository/myscoutee-components';

import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';

import { CommunityGroupsStore } from '../../context/stores/community/community-groups.store';
import { CommunityGroup, GroupVisibility, GROUP_CATEGORIES, SaveCommunityGroup } from '../../../core/contracts/groups/community-group.interface';
import { GROUP_CATEGORY_ICON, GROUP_CATEGORY_PALETTE, GROUP_VISIBILITY_STYLE } from '../../converters/community/community-group.converter';
import { ProfileFormFlowConverter } from '../../converters/profile/profile-form-flow.converter';
import { APP_STATIC_DATA } from '../../../core/common/app-static-data';

interface GroupForm extends SaveCommunityGroup { images: string[]; }
@Component({ selector: 'app-community-group-editor', standalone: true, imports: [FormsModule, PopupComponent, FormFlowComponent],
  host: { '[class.group-editor--readonly]': 'readOnly()' },
  styleUrl: '../grouped-media-editor.scss',
  styles: [`
    .group-editor-flow {
      --form-flow-control-columns: repeat(3, minmax(0, 1fr));
      --form-flow-menu-item-width: 100%;
      --app-menu-row-width: 100%;
    }

    :host {
      --image-single-slot-content-width: 100%;
      --image-single-slot-aspect-ratio: auto;
      --policies-open-button-mobile-width: auto;
    }
    :host(.group-editor--readonly) {
      --app-menu-disabled-opacity: 1;
      --app-menu-disabled-filter: none;
      --app-menu-on-off-disabled-opacity: 1;
      --app-menu-on-off-disabled-filter: none;
      --form-flow-disabled-background: linear-gradient(180deg, #f3f6fa 0%, #e8edf5 100%);
      --form-flow-disabled-color: rgba(58, 76, 103, 0.9);
    }
    .group-policy-fields {
      --app-menu-row-width: 100%;
      --app-menu-row-item-width: 100%;
      --app-menu-row-item-justify: space-between;
    }
  `],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-popup [model]="popupModel()" [zIndex]="zIndex">
        <app-form-flow class="group-editor-flow" [model]="flowModel()" [ngModel]="form()" (ngModelChange)="form.set($event)" [disabled]="loading() || store.busy()" [loading]="loading()"
          [saving]="store.busy()" (action)="action($event)"></app-form-flow>
    </app-popup>
    @if (policyDraft()) {
      <app-popup [model]="policyPopupModel()" [zIndex]="zIndex + 40">
        <app-form-flow class="group-policy-fields" data-guide-field="policy-fields" [model]="policyFlowModel()" [ngModel]="policyDraft()" (ngModelChange)="policyDraft.set($event)" [disabled]="readOnly()"></app-form-flow>
      </app-popup>
    }
  `
})
export class CommunityGroupEditorComponent implements OnChanges, OnInit, OnDestroy {
  readonly group = input<CommunityGroup | null>(null);
  readonly readOnly = input(false);
  readonly loading = input(false);
  @Input() zIndex = 1300;
  private readonly workspace = inject(GroupWorkspaceContextService);
  protected readonly store = inject(CommunityGroupsStore);
  private readonly explanationGuide = inject(ExplanationGuideService);
  private unregisterExplanationContext: (() => void) | null = null;
  private readonly i18n = inject(I18nService);
  protected readonly form = signal<GroupForm>(this.initialForm(null));
  protected readonly policyDraft = signal<{ fields: string[] } | null>(null);
  private readonly profileFields = ProfileFormFlowConverter.convert(null, { layout: 'grouped', imageEditor: 'external', showHeader: false, showSave: false, privacy: { values: {} } })
    .steps.flatMap(step => step.controls);
  private readonly profileControls = new Map(
    APP_STATIC_DATA.profileDetailGroupTemplates.flatMap(group => group.rows.map(({ labelKey }) => {
      const match = this.profileFields.find(control => control.label === labelKey || control.bind === labelKey
        || (JSON.stringify(control.accessory) ?? '').includes(`"${labelKey}"`));
      return [labelKey, match] as const;
    }))
  );
  private optionalPolicyField(labelKey: string): boolean {
    return this.profileControls.get(labelKey)?.required !== true;
  }
  private readonly policyPalettes: readonly AppMenuPalette[] = ['blue', 'green', 'orange', 'violet'];
  ngOnInit(): void { this.setExplanationContext('community.group.editor'); }
  ngOnDestroy(): void { this.clearExplanationContext(); }
  private setExplanationContext(context: string): void {
    this.clearExplanationContext();
    this.unregisterExplanationContext = this.explanationGuide.registerContext(context);
  }
  private clearExplanationContext(): void {
    this.unregisterExplanationContext?.();
    this.unregisterExplanationContext = null;
  }
  private policyFieldPalette(labelKey: string, groupIndex: number): AppMenuPalette {
    const trigger = (this.profileControls.get(labelKey)?.config as FormFlowMenuControlConfig)?.trigger;
    return trigger?.palette ?? this.policyPalettes[groupIndex];
  }
  ngOnChanges(): void {
    this.form.set(this.initialForm(this.group()));
  }
  private initialForm(g: CommunityGroup | null): GroupForm {
    const kind = g ? groupType(g.groupType) : this.workspace.groupType();
    const policy = structuredClone(g?.policy ?? { workspace: true, enabled: false, requiredFields: [] });
    if (kind === 'community') policy.memberMatching ??= !g;
    return { userId: this.store.openUserId() ?? '', id: g?.id, version: g?.version,
      groupType: kind, name: g?.name ?? '', description: g?.description ?? '', imageUrl: g?.imageUrl ?? null,
      images: g?.imageUrl ? [g.imageUrl] : [], category: g?.category ?? 'friends', visibility: g?.visibility ?? 'private',
      hideMembers: g?.hideMembers ?? false, policy };
  }
  private t(key: string): string { return this.i18n.translate(key); }
  private readonly validName = computed(() => {
    const name = this.form().name;
    return !!name.trim() && Array.from(name).length <= 20;
  });
  private readonly formLayout = computed(() => {
    const { userId, id, visibility, category, hideMembers, policy } = this.form();
    return {
      userId, id, visibility, category, hideMembers,
      community: this.form().groupType === 'community',
      enabled: policy.enabled,
      hasPolicies: !!policy.policiesEnabled && !!policy.policies?.length,
      required: policy.requiredFields
    };
  }, {
    equal: (a, b) => a.userId === b.userId && a.id === b.id && a.visibility === b.visibility
      && a.category === b.category && a.hideMembers === b.hideMembers && a.community === b.community && a.enabled === b.enabled
      && a.hasPolicies === b.hasPolicies && a.required.length === b.required.length
      && a.required.every((field, index) => field === b.required[index])
  });
  protected readonly popupModel = computed<PopupModel>(() => {
    return { errorMessage: this.store.error(), title: this.group() || this.loading() ? 'groups.edit' : 'groups.create', size: 'wide', height: 'full', mobilePresentation: 'fullscreen',
      onClose: () => this.store.closeEditor(),
      headerControls: this.loading() || this.readOnly() ? [] : [{ id: 'save', kind: 'menu' as const, menuKind: 'inline' as const, items: [{ id: 'save', icon: 'done',
          kind: 'action' as const, palette: this.validName() ? 'success' as const : 'danger' as const,
          disabled: this.store.busy() || !this.validName(), ariaLabel: 'save',
          progress: this.store.busy() ? { state: 'loading' as const, shape: 'circle' as const } : null }] }],
      onMenuSelect: event => {
        if (event.control.id === 'save') this.save();
      } };
  });
  protected readonly flowModel = computed<FormFlowModel>(() => {
    this.i18n.revision();
    const layout = this.formLayout();
    const required = layout.required;
    const model: FormFlowModel = { title: 'groups.title', layout: 'grouped', header: false, save: null, summary: { enabled: false }, allowMenuOverflow: true,
      steps: [{ id: 'settings', title: 'groups.settings', icon: 'tune', wrapControlsOnMobile: true, controls: [
        ...(layout.community ? [{ id: 'home-mode', bind: 'policy.memberMatching', kind: 'group-mode', disabled: !!layout.id }] : []),
        { id: 'visibility', bind: 'visibility', guideFieldId: 'visibility:trigger', kind: 'menu', label: 'visibility', layout: 'half',
          config: { kind: 'select',
            trigger: { label: `groups.visibility.${layout.visibility}`, ...GROUP_VISIBILITY_STYLE[layout.visibility], layout: 'pill' },
            items: (['public', 'private', 'invitation'] as GroupVisibility[]).map(id => ({
              id, value: id, label: `groups.visibility.${id}`, ...GROUP_VISIBILITY_STYLE[id], kind: 'radio',
              showCheck: true, active: id === layout.visibility, checked: id === layout.visibility, surface: 'tinted'
            })) } },
        { id: 'category', bind: 'category', kind: 'menu', label: 'category', layout: 'half', config: { kind: 'select',
          trigger: { label: `groups.category.${layout.category}`, icon: GROUP_CATEGORY_ICON[layout.category], palette: GROUP_CATEGORY_PALETTE[layout.category], layout: 'pill' },
          items: GROUP_CATEGORIES.map(id => ({ id, value: id, label: `groups.category.${id}`, icon: GROUP_CATEGORY_ICON[id], kind: 'radio', showCheck: true, active: layout.category === id, checked: layout.category === id, palette: GROUP_CATEGORY_PALETTE[id], surface: 'tinted' })) } },
        { id: 'members-visible', label: 'members', kind: 'menu', config: { kind: 'inline', layout: 'row', closeOnSelect: false, items: [
          { id: 'hideMembers', label: layout.hideMembers ? 'groups.hide.members' : 'groups.show.members',
            icon: layout.hideMembers ? 'visibility_off' : 'visibility', kind: 'toggle', layout: 'pill', showToggleIndicator: true,
            palette: layout.hideMembers ? 'red' : 'green', surface: 'tinted', checked: !layout.hideMembers,
            closeOnSelect: false, disabled: this.readOnly() }
        ] } }
      ] }, { id: 'basics', title: '', presentation: 'media', wrapControlsOnMobile: true, palette: 'blue', controls: [
        { id: 'image', bind: 'images', kind: 'image-carousel', config: { slotCount: 1, presentation: 'compact', slotImageVariant: 'medium', uploadOwnerId: layout.userId, uploadEntityId: layout.id ?? 'group' } },
        { id: 'name', bind: 'name', kind: 'text', label: this.t('name'), required: true, maxLength: 20 },
        { id: 'description', bind: 'description', kind: 'textarea', label: this.t('description'), rows: 3, maxLength: 4000 }
      ] }, { id: 'policy', title: this.t('groups.policy'), icon: 'badge', palette: 'violet', headerControl:
        { id: 'rules-enabled', bind: 'policy.enabled', kind: 'toggle', label: 'groups.visibility.rules', disabled: this.readOnly() }, controls: [
        { id: 'rules-open', kind: 'menu', layout: 'wide', config: { kind: 'inline', items: [
          { id: 'rules-open', label: 'groups.visibility.rules', ariaLabel: 'groups.visibility.rules', icon: 'tune',
            kind: 'action', layout: 'pill', compactOnMobile: false, palette: 'violet' }
        ] } },
        { id: 'rules-table', kind: 'table', layout: 'wide', config: { rows: APP_STATIC_DATA.profileDetailGroupTemplates.flatMap((g, index) => g.rows
          .filter(row => layout.enabled && this.optionalPolicyField(row.labelKey) && required.includes(row.labelKey))
          .map(row => ({ label: row.labelKey, value: 'groups.required',
            icon: 'check', badgeTone: 'danger', palette: this.policyFieldPalette(row.labelKey, index) }))) } }
      ] }, { id: 'policies', title: '', chrome: 'none', controls: [
        { id: 'group-policies', kind: 'policies', bind: 'policy.policies', enabledBind: 'policy.policiesEnabled', layout: 'wide',
          config: { model: {
            title: this.t('groups.policies.title'), subtitle: this.t('groups.policies.description'),
            emptyLabel: this.t('groups.policies.empty'), readOnlyEmptyLabel: this.t('groups.policies.empty'),
            openLabel: this.t('event.editor.policies.setup.open'), viewLabel: this.t('event.editor.policies.view'),
            showReadOnlyPopup: true,
            editorSubtitle: this.t('groups.policies.editor'),
            requiredApprovalLabel: this.t('groups.policies.required'), optionalPolicyLabel: this.t('groups.policies.optional'),
            requiredPreview: this.t('groups.policies.required'), optionalPreview: this.t('groups.policies.optional'),
            requiredCheckboxLabel: this.t('groups.policies.required')
          } } }
      ] }] };
    return { ...model, steps: model.steps
      .filter(step => step.id !== 'policies' || !this.readOnly()
        || layout.hasPolicies)
      .map(step => ({ ...step, controls: step.controls
      .filter(() => step.id !== 'policy' || layout.enabled)
      .filter(control => control.id !== 'rules-table' || layout.enabled && required.some(key => this.optionalPolicyField(key)))
      .map(control => ({ ...control, disabled: control.disabled || (this.readOnly() && control.id !== 'rules-open') })) })) };
  });
  protected action(event: FormFlowActionEvent): void {
    if (event.sourceEvent.id === 'rules-open') {
      this.policyDraft.set({ fields: this.form().policy.requiredFields.filter(key => this.optionalPolicyField(key)) });
      this.setExplanationContext('community.group.policy');
    }
    if (event.sourceEvent.id === 'hideMembers' && !this.readOnly()) this.form.set({ ...this.form(), hideMembers: !this.form().hideMembers });
  }
  protected readonly policyPopupModel = computed<PopupModel>(() => {
    return { title: 'groups.visibility.rules', size: 'wide', height: 'full', mobilePresentation: 'fullscreen', backdropTone: 'dim',
      onClose: () => { this.policyDraft.set(null); this.setExplanationContext('community.group.editor'); }, headerControls: [{ id: 'done', kind: 'menu', menuKind: 'inline', items: [
        { id: 'done', icon: 'done', kind: 'action', palette: 'success', disabled: this.readOnly() }
      ] }], onMenuSelect: () => {
        const draft = this.policyDraft();
        if (!this.readOnly() && draft) {
        this.form.set({ ...this.form(), policy: { ...this.form().policy, requiredFields: [...draft.fields] } }); this.policyDraft.set(null);
        this.setExplanationContext('community.group.editor');
      } } };
  });
  protected readonly policyFlowModel = computed<FormFlowModel>(() => {
    this.i18n.revision();
    return { title: 'groups.visibility.rules', layout: 'grouped', deferPreparation: false, header: false, save: null, summary: { enabled: false },
      steps: APP_STATIC_DATA.profileDetailGroupTemplates.map((group, index) => ({
        id: `policy-${index}`, title: this.t(group.titleKey), palette: this.policyPalettes[index], controls: group.rows
          .filter(row => this.optionalPolicyField(row.labelKey))
          .map(row => {
            const trigger = (this.profileControls.get(row.labelKey)?.config as FormFlowMenuControlConfig)?.trigger;
            return { id: row.labelKey, bind: 'fields', kind: 'menu', layout: 'half', config: {
              kind: 'inline', layout: 'row', closeOnSelect: false,
              items: [{ id: row.labelKey, value: row.labelKey, label: row.labelKey, icon: trigger?.icon ?? 'visibility',
                kind: 'toggle' as const, layout: 'pill' as const, palette: this.policyFieldPalette(row.labelKey, index),
                checked: this.policyDraft()?.fields.includes(row.labelKey) ?? false, disabled: this.readOnly(),
                showCheck: true, showToggleIndicator: true, closeOnSelect: false }]
            } } as FormFlowControlModel;
          })
      })) };
  });
  private save(): void {
    if (this.readOnly() || !this.validName()) return;
    void this.store.save({ ...this.form(), imageUrl: this.form().images[0] ?? null });
  }
}
