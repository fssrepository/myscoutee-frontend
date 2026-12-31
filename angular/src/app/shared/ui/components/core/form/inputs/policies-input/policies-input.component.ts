import { ActivityEventDetailDTO } from '../../../../../../core/contracts/common/activity.interface';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import {
  AppMenuComponent,
  I18nPipe,
  SingleRowComponent,
  AppMenuDispatcher,
  AppMenuOutletComponent,
  type AppMenuItemSelectEvent,
  PopupComponent,
  type PopupControl,
  type PopupMenuSelectEvent,
  type PopupModel
} from '@fssrepository/myscoutee-components';
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  HostListener,
  Input,
  OnDestroy,
  Type,
  computed,
  effect,
  forwardRef,
  inject,
  input,
  model,
  signal,
  untracked
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';

import type * as EventContracts from '../../../../../../core/contracts/events/event.interface';
import {
  EventPolicySingleRowConverter
} from '../../../../../converters';

import {
  FormFlowPopupStore,
  type FormFlowPolicyEditorPopupActionRequest
} from '../../flow/form-flow-popup.store';

type PolicyInputModel = EventContracts.EventPolicyDTO;
type PolicyPopupMenuContext = {
  menu: 'policy-setup';
  action: 'add';
};
export type PoliciesInputConfigValue<TValue> = TValue | (() => TValue);

export interface PoliciesInputApprovalConfig {
  enabled?: PoliciesInputConfigValue<boolean>;
  acceptedPolicyIds?: PoliciesInputConfigValue<readonly string[]>;
  disabled?: PoliciesInputConfigValue<boolean>;
  onToggle?: (policyId: string) => void;
}

export interface PoliciesInputConfig {
  title?: PoliciesInputConfigValue<string>;
  subtitle?: PoliciesInputConfigValue<string>;
  toggleable?: PoliciesInputConfigValue<boolean>;
  openLabel?: PoliciesInputConfigValue<string>;
  viewLabel?: PoliciesInputConfigValue<string>;
  showReadOnlyPopup?: boolean;
  emptyLabel?: PoliciesInputConfigValue<string>;
  readOnlyEmptyLabel?: PoliciesInputConfigValue<string>;
  popupSubtitle?: PoliciesInputConfigValue<string>;
  editorSubtitle?: PoliciesInputConfigValue<string>;
  requiredApprovalLabel?: PoliciesInputConfigValue<string>;
  optionalPolicyLabel?: PoliciesInputConfigValue<string>;
  requiredPreview?: PoliciesInputConfigValue<string>;
  optionalPreview?: PoliciesInputConfigValue<string>;
  requiredCheckboxLabel?: PoliciesInputConfigValue<string>;
  approval?: PoliciesInputApprovalConfig | null;
}

@Component({
  selector: 'app-policies-input',
  standalone: true,
  imports: [
    AppMenuOutletComponent,
    CommonModule,
    AppMenuComponent,
    MatIconModule,
    PopupComponent,
    SingleRowComponent,
    I18nPipe
  ],
  templateUrl: './policies-input.component.html',
  styleUrl: './policies-input.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    AppMenuDispatcher,
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => PoliciesInputComponent),
      multi: true
    }
  ]
})
export class PoliciesInputComponent implements ControlValueAccessor, OnDestroy {
  private static ownerSequence = 0;

  readonly readOnly = input(false);
  readonly config = input<PoliciesInputConfig>({});
  readonly enabled = model(false);
  private readonly disabledState = signal(false);
  @Input() set disabled(value: boolean) {
    this.disabledState.set(value);
  }

  private idSequence = 0;
  private readonly policies = signal<PolicyInputModel[]>([]);
  protected showPoliciesPopup = false;

  protected readonly rowMenus = inject(AppMenuDispatcher);
  private readonly i18n = inject(I18nService);
  private readonly formFlowPopupStore = inject(FormFlowPopupStore);
  private readonly ownerId = this.nextOwnerId();
  protected readonly policyEditorPopupOutletInputs = computed(() => {
    const popup = this.formFlowPopupStore.policyEditorPopupRef();
    return {
      popup: popup?.ownerId === this.ownerId ? popup : null
    };
  });

  private onModelChange: (value: PolicyInputModel[]) => void = () => {};
  private onModelTouched: () => void = () => {};
  private readonly destroyEffects: Array<{ destroy: () => void }> = [];

  constructor(private readonly cdr: ChangeDetectorRef) {
    this.destroyEffects.push(
      effect(() => {
        if (this.policyEditorIsOpen()) {
          void this.formFlowPopupStore.ensurePolicyEditorPopupLoaded();
        }
      }),
      effect(() => {
        const request = this.formFlowPopupStore.policyEditorPopupActionRequest();
        if (request) untracked(() => this.handlePolicyEditorActionRequest(request));
      })
    );
  }

  ngOnDestroy(): void {
    this.destroyEffects.forEach(item => item.destroy());
    if (this.policyEditorIsOpen()) {
      this.formFlowPopupStore.closePolicyEditorPopup(this.ownerId);
    }
  }

  writeValue(value: readonly PolicyInputModel[] | null | undefined): void {
    if (this.policyEditorIsOpen()) this.closePolicyEditor();
    this.policies.set(ActivityEventDetailDTO.normalizePolicies(value ?? []));
    this.cdr.markForCheck();
  }

  registerOnChange(fn: (value: PolicyInputModel[]) => void): void {
    this.onModelChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onModelTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabled = isDisabled;
    this.cdr.markForCheck();
  }

  @HostListener('document:keydown.escape', ['$event'])
  protected handleEscape(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (this.policyEditorIsOpen()) {
      keyboardEvent.preventDefault();
      this.closePolicyEditor();
      return;
    }
    if (this.showPoliciesPopup) {
      keyboardEvent.preventDefault();
      this.closePoliciesPopup();
    }
  }

  protected readonly locked = computed(() => this.readOnly() || this.disabledState());
  protected readonly panel = computed(() => {
    const config = this.config();
    const locked = this.locked();
    const toggleable = this.resolveConfigValue(config.toggleable, true);
    const enabled = !toggleable || (this.enabled() && (!locked || this.policies().length > 0));
    const title = this.resolveConfigValue(config.title, 'event.editor.policies.title');
    return {
      enabled, locked, title,
      visible: !locked || enabled,
      showPopup: !locked || config.showReadOnlyPopup,
      subtitle: this.resolveConfigValue(config.subtitle, enabled
        ? 'event.editor.policies.enabled.description' : 'event.editor.policies.disabled.description'),
      openLabel: this.openPoliciesLabel(),
      emptyLabel: this.emptyPoliciesLabel(),
      toggle: toggleable && !locked ? [{
        id: 'enabled', kind: 'toggle' as const, toggleStyle: 'on-off' as const, palette: 'violet' as const, checked: enabled, ariaLabel: title
      }] : null
    };
  });

  protected togglePoliciesEnabled(event?: Event): void {
    event?.preventDefault();
    if (!this.panel().toggle) {
      return;
    }
    const nextEnabled = !this.enabled();
    this.enabled.set(nextEnabled);
    this.onModelTouched();
    if (!nextEnabled) this.closePoliciesPopup();
    this.cdr.markForCheck();
  }

  protected openPoliciesPopup(event?: Event): void {
    event?.preventDefault();
    this.showPoliciesPopup = true;
    this.formFlowPopupStore.closePolicyEditorPopup(this.ownerId);
    this.onModelTouched();
    this.cdr.markForCheck();
  }

  protected closePoliciesPopup(): void {
    this.showPoliciesPopup = false;
    this.closePolicyEditor();
  }

  protected openPolicyEditor(index: number | null = null, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    if (!this.showPoliciesPopup) return;
    const existing = index === null ? null : this.policies()[index];
    if (index !== null && !existing) return;
    this.formFlowPopupStore.openPolicyEditorPopup({
      ownerId: this.ownerId,
      title: this.locked() ? 'event.editor.policy.view'
        : existing ? 'event.editor.policy.edit' : 'event.editor.policy.create',
      subtitle: this.editorSubtitle(),
      zIndex: 12700,
      index,
      value: existing ?? { id: this.createPolicyId(), title: '', description: '', required: true },
      requiredCheckboxLabel: this.requiredCheckboxLabel(),
      readOnly: this.locked()
    });
    this.cdr.markForCheck();
  }

  protected closePolicyEditor(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.formFlowPopupStore.closePolicyEditorPopup(this.ownerId);
    this.cdr.markForCheck();
  }

  private commitPolicies(next: PolicyInputModel[]): void {
    this.closePolicyEditor();
    this.policies.set(next);
    this.onModelChange(next.map(item => ({ ...item })));
    this.onModelTouched();
  }

  protected readonly policySetupPopupModel = computed<PopupModel<PolicyPopupMenuContext>>(() => {
    return {
      title: 'event.editor.policies.setup.title',
      subtitle: this.popupSubtitle(),
      ariaLabel: 'event.editor.policies.setup.aria',
      closeAriaLabel: 'event.editor.policies.setup.close.aria',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      headerControls: this.policySetupHeaderControls(),
      onClose: () => this.closePoliciesPopup(),
      onMenuSelect: event => this.onPolicyPopupMenuSelect(event)
    };
  });

  protected readonly policySetupPopupZIndex: number = 12600;

  protected readonly policyEditorPopupComponent = computed<Type<unknown> | null>(() => {
    return this.policyEditorIsOpen()
      ? this.formFlowPopupStore.policyEditorPopupComponent()
      : null;
  });

  private policyEditorIsOpen(): boolean {
    return this.formFlowPopupStore.policyEditorPopupRef()?.ownerId === this.ownerId;
  }

  private readonly labels = computed(() => {
    this.i18n.revision();
    const config = this.config();
    return {
      requiredApprovalLabel: this.resolveConfigValue(config.requiredApprovalLabel, 'event.editor.policy.required'),
      optionalPolicyLabel: this.resolveConfigValue(config.optionalPolicyLabel, 'event.editor.policy.optional'),
      requiredPreview: this.i18n.translate(this.resolveConfigValue(config.requiredPreview, 'event.editor.policy.required.description')),
      optionalPreview: this.i18n.translate(this.resolveConfigValue(config.optionalPreview, 'event.editor.policy.optional.description'))
    };
  });

  protected readonly workingRows = computed(() =>
    EventPolicySingleRowConverter.convertList(this.policies(), { ...this.labels(), locked: this.locked() })
  );

  private policySetupHeaderControls(): readonly PopupControl<PolicyPopupMenuContext>[] {
    if (this.locked()) {
      return [];
    }
    return [{
      kind: 'menu',
      id: 'policy-setup-actions',
      menuKind: 'inline',
      items: [{
        id: 'policy-add',
        icon: 'add',
        kind: 'action',
        palette: 'blue',
        ariaLabel: 'event.editor.policy.add.aria',
        context: {
          menu: 'policy-setup',
          action: 'add'
        }
      }],
      panelAlign: 'end',
    }];
  }

  private onPolicyPopupMenuSelect(event: PopupMenuSelectEvent<PolicyPopupMenuContext>): void {
    const context = event.itemSelect.context;
    if (context?.menu === 'policy-setup' && context.action === 'add') {
      this.openPolicyEditor(null, event.itemSelect.sourceEvent);
    }
  }

  protected onPolicyRowMenuSelect(event: AppMenuItemSelectEvent): void {
    if (event.id !== 'delete' || this.locked()) return;
    const row = (event.context as { card?: { policyIndex: number } } | undefined)?.card;
    if (!row || this.workingRows()[row.policyIndex] !== row) return;
    const next = this.policies().slice();
    next.splice(row.policyIndex, 1);
    this.commitPolicies(next);
  }

  protected openPoliciesLabel(): string {
    return this.locked()
      ? this.resolveConfigValue(this.config().viewLabel, 'event.editor.policies.view')
      : this.resolveConfigValue(this.config().openLabel, 'event.editor.policies.setup.open');
  }

  protected emptyPoliciesLabel(): string {
    return this.locked()
      ? this.resolveConfigValue(this.config().readOnlyEmptyLabel, 'event.editor.policies.empty.readonly')
      : this.resolveConfigValue(
          this.config().emptyLabel,
          'event.editor.policies.empty.description'
        );
  }

  protected popupSubtitle(): string {
    return this.resolveConfigValue(
      this.config().popupSubtitle,
      'event.editor.policies.popup.subtitle'
    );
  }

  protected editorSubtitle(): string {
    return this.resolveConfigValue(
      this.config().editorSubtitle,
      'event.editor.policy.editor.subtitle'
    );
  }

  protected requiredCheckboxLabel(): string {
    return this.resolveConfigValue(this.config().requiredCheckboxLabel, 'event.editor.policy.required.checkbox');
  }

  protected readonly approval = computed(() => {
    const config = this.config().approval;
    return {
      enabled: this.resolveConfigValue(config?.enabled, false),
      disabled: this.disabledState() || this.resolveConfigValue(config?.disabled, false),
      accepted: new Set(this.resolveConfigValue(config?.acceptedPolicyIds, [] as readonly string[]))
    };
  });

  protected readonly summaries = computed(() => {
    const labels = this.labels();
    const approval = this.approval();
    return this.policies().map(policy => {
      const id = policy.id;
      const required = policy.required !== false;
      return {
        policy, required, key: id,
        label: required ? labels.requiredApprovalLabel : labels.optionalPolicyLabel,
        description: policy.description || (required ? labels.requiredPreview : labels.optionalPreview),
        accepted: approval.accepted.has(id)
      };
    });
  });

  protected togglePolicyApproval(policy: PolicyInputModel, event: Event): void {
    event.stopPropagation();
    if (this.approval().disabled || policy.required !== false) {
      return;
    }
    const policyId = policy.id.trim();
    if (!policyId) {
      return;
    }
    this.config().approval?.onToggle?.(policyId);
    this.cdr.markForCheck();
  }

  private createPolicyId(): string {
    this.idSequence += 1;
    return `policy-${Date.now()}-${this.idSequence}`;
  }

  private handlePolicyEditorActionRequest(request: FormFlowPolicyEditorPopupActionRequest): void {
    const popup = this.policyEditorPopupOutletInputs().popup;
    if (!popup || request.ownerId !== this.ownerId) return;
    if (request.kind === 'close') {
      this.closePolicyEditor(request.event);
      return;
    }
    request.event?.preventDefault();
    request.event?.stopPropagation();
    const { id, required } = request.value;
    const title = request.value.title.trim();
    const description = request.value.description.trim();
    if (this.locked() || popup.readOnly || id !== popup.value.id || !title || !description) return;
    const next = this.policies().slice();
    next[popup.index ?? next.length] = { id, title, description, required };
    this.commitPolicies(next);
  }

  private nextOwnerId(): string {
    PoliciesInputComponent.ownerSequence += 1;
    return `policies-input-${Date.now()}-${PoliciesInputComponent.ownerSequence}`;
  }

  private resolveConfigValue<TValue>(
    value: PoliciesInputConfigValue<TValue> | null | undefined,
    fallback: TValue
  ): TValue {
    if (typeof value === 'function') {
      return (value as () => TValue)() ?? fallback;
    }
    return value ?? fallback;
  }
}
