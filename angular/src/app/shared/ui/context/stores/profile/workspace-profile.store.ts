import { ProfileStore, type ProfileSettingsPopup as BaseProfilePopup } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/profile/profile.store';
import { POPUP_ADAPTERS, POPUP_ADAPTER } from '../../popup-adapter-loaders';
import { Injectable, Type, computed, signal, inject } from '@angular/core';

import type { ActivityMemberOwnerType } from '../../../../core/common/workspace-constants';
import type { UserDto } from '../../../../core/contracts/accounts/workspace-user.interface';
import { scheduleAfterPaint } from '@fssrepository/myscoutee-components';

export type ProfileSettingsPopup = BaseProfilePopup | 'feedback' | 'report-user';

export interface ProfileReportUserContext {
  targetUserId: string;
  targetName: string;
  memberEntryId?: string | null;
  eventId?: string;
  eventTitle?: string | null;
  eventStartAtIso?: string | null;
  eventTimeframe?: string | null;
  ownerType?: ActivityMemberOwnerType;
  sourceType?: string | null;
  sourceId?: string | null;
  sourceText?: string | null;
  chatId?: string | null;
  messageId?: string | null;
  assetId?: string | null;
  assetType?: string | null;
}

export interface ProfileBindings {
  syncHydratedUser?(user: UserDto): void;
}

export interface ProfileViewRequest {
  userId: string;
  label?: string | null;
}

export interface ProfileViewTarget {
  userId: string;
  label: string | null;
}

export interface ProfileImpressionsPopupContext {
  contextLabel?: string | null;
  sourceLabel?: string | null;
}

@Injectable({
  providedIn: 'root'
})
export class WorkspaceProfileStore extends ProfileStore<'feedback' | 'report-user'> {
  private readonly popupAdapters = inject(POPUP_ADAPTERS);
  private readonly bindingsRef = signal<ProfileBindings | null>(null);
  private readonly reportUserContextRef = signal<ProfileReportUserContext | null>(null);
  private readonly deletedAccountReactivationPendingRef = signal(false);
  private readonly profileEditorOpenRef = signal(false);
  private readonly profileViewTargetRef = signal<ProfileViewTarget | null>(null);
  private readonly impressionsPopupOpenRef = signal(false);
  private readonly contactsPopupOpenRef = signal(false);
  private readonly impressionsPopupUserIdRef = signal('');
  private readonly impressionsPopupContextRef = signal<ProfileImpressionsPopupContext | null>(null);
  private readonly impressionsPopupComponentRef = signal<Type<unknown> | null>(null);
  private readonly profileEditorComponentRef = signal<Type<unknown> | null>(null);
  private profileEditorLoad: Promise<void> | null = null;
  readonly profileEditorLoadFailed = signal(false);
  private readonly profileViewPopupComponentRef = signal<Type<unknown> | null>(null);
  private readonly contactsPopupComponentRef = signal<Type<unknown> | null>(null);

  readonly bindings = this.bindingsRef.asReadonly();
  readonly profileEditorOpen = this.profileEditorOpenRef.asReadonly();
  readonly profileViewTarget = this.profileViewTargetRef.asReadonly();
  readonly profileViewOpen = computed(() => this.profileViewTargetRef() !== null);
  readonly reportUserContext = this.reportUserContextRef.asReadonly();
  readonly deletedAccountReactivationPending = this.deletedAccountReactivationPendingRef.asReadonly();
  readonly impressionsPopupOpen = this.impressionsPopupOpenRef.asReadonly();
  readonly contactsPopupOpen = this.contactsPopupOpenRef.asReadonly();
  readonly impressionsPopupUserId = this.impressionsPopupUserIdRef.asReadonly();
  readonly impressionsPopupContext = this.impressionsPopupContextRef.asReadonly();
  readonly impressionsPopupComponent = this.impressionsPopupComponentRef.asReadonly();
  readonly profileEditorComponent = this.profileEditorComponentRef.asReadonly();
  readonly profileViewPopupComponent = this.profileViewPopupComponentRef.asReadonly();
  readonly contactsPopupComponent = this.contactsPopupComponentRef.asReadonly();

  registerBindings(bindings: ProfileBindings): void {
    this.bindingsRef.set(bindings);
  }

  clearBindings(bindings?: ProfileBindings): void {
    if (bindings && this.bindingsRef() !== bindings) {
      return;
    }
    this.bindingsRef.set(null);
    this.closeSettingsPopup({ force: true });
    this.closeImpressionsPopup();
    this.closeContactsPopup();
    this.closeProfileEditor();
    this.closeProfileView();
  }

  openProfileEditor(): void {
    this.profileEditorOpenRef.set(true);
  }

  closeProfileEditor(): void {
    this.profileEditorOpenRef.set(false);
  }

  openProfileView(request: ProfileViewRequest): void {
    const userId = `${request?.userId ?? ''}`.trim();
    if (!userId) {
      return;
    }
    const targetLabel = `${request.label ?? ''}`.trim() || null;
    const currentTarget = this.profileViewTargetRef();
    if (currentTarget?.userId === userId && currentTarget.label === targetLabel) {
      return;
    }
    this.profileViewTargetRef.set({
      userId,
      label: targetLabel
    });
  }

  closeProfileView(): void {
    this.profileViewTargetRef.set(null);
  }

  override openSettingsPopup(popup: ProfileSettingsPopup): void {
    if (popup !== 'report-user') this.reportUserContextRef.set(null);
    super.openSettingsPopup(popup);
  }

  override closeSettingsPopup(options: { force?: boolean; keepPrivacyOpen?: boolean } = {}): void {
    if (this.settingsPopup() === 'report-user') this.reportUserContextRef.set(null);
    super.closeSettingsPopup(options);
  }

  setDeletedAccountReactivationPending(pending: boolean): void {
    this.deletedAccountReactivationPendingRef.set(pending);
  }

  openReportUserPopup(context: ProfileReportUserContext): void {
    const targetUserId = `${context.targetUserId ?? ''}`.trim();
    const eventId = `${context.eventId ?? ''}`.trim();
    const targetName = `${context.targetName ?? ''}`.trim();
    const profile = context.sourceType === 'profile';
    const message = context.sourceType === 'chat' && !!context.chatId?.trim() && !!context.messageId?.trim();
    if (!targetUserId || !targetName || (!eventId && !profile && !message)) {
      return;
    }
    this.reportUserContextRef.set({
      targetUserId,
      targetName,
      memberEntryId: `${context.memberEntryId ?? ''}`.trim() || null,
      eventId: eventId || undefined,
      eventTitle: `${context.eventTitle ?? ''}`.trim() || null,
      eventStartAtIso: `${context.eventStartAtIso ?? ''}`.trim() || null,
      eventTimeframe: `${context.eventTimeframe ?? ''}`.trim() || null,
      ownerType: context.ownerType,
      sourceType: `${context.sourceType ?? ''}`.trim() || null,
      sourceId: `${context.sourceId ?? ''}`.trim() || null,
      sourceText: `${context.sourceText ?? ''}`.trim() || null,
      chatId: `${context.chatId ?? ''}`.trim() || null,
      messageId: `${context.messageId ?? ''}`.trim() || null,
      assetId: `${context.assetId ?? ''}`.trim() || null,
      assetType: `${context.assetType ?? ''}`.trim() || null
    });
    this.openSettingsPopup('report-user');
  }

  openImpressionsPopup(userId: string, context: ProfileImpressionsPopupContext = {}): void {
    this.impressionsPopupUserIdRef.set(userId.trim());
    this.impressionsPopupContextRef.set({
      contextLabel: `${context.contextLabel ?? ''}`.trim() || null,
      sourceLabel: `${context.sourceLabel ?? ''}`.trim() || null
    });
    this.impressionsPopupOpenRef.set(true);
  }

  closeImpressionsPopup(): void {
    this.impressionsPopupOpenRef.set(false);
    this.impressionsPopupUserIdRef.set('');
    this.impressionsPopupContextRef.set(null);
  }

  openContactsPopup(): void {
    this.contactsPopupOpenRef.set(true);
  }

  closeContactsPopup(): void {
    this.contactsPopupOpenRef.set(false);
  }

  async ensureImpressionsPopupLoaded(): Promise<void> {
    if (this.impressionsPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.IMPRESSIONS_POPUP);
    this.impressionsPopupComponentRef.set(module.ProfileImpressionsPopupComponent);
  }

  async ensureProfileEditorLoaded(): Promise<void> {
    if (this.profileEditorComponentRef()) {
      return;
    }
    if (this.profileEditorLoad) return this.profileEditorLoad;
    this.profileEditorLoadFailed.set(false);
    this.profileEditorLoad = new Promise<void>(resolve => scheduleAfterPaint(resolve))
      .then(() => this.popupAdapters.load(POPUP_ADAPTER.PROFILE_EDITOR))
      .then(module => { this.profileEditorComponentRef.set(module.ProfileEditorComponent); })
      .catch(() => { this.profileEditorLoadFailed.set(true); })
      .finally(() => { this.profileEditorLoad = null; });
    return this.profileEditorLoad;
  }

  async ensureProfileViewPopupLoaded(): Promise<void> {
    if (this.profileViewPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.PROFILE_VIEW_POPUP);
    this.profileViewPopupComponentRef.set(module.ProfileViewPopupComponent);
  }

  async ensureContactsPopupLoaded(): Promise<void> {
    if (this.contactsPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.CONTACTS_POPUP);
    this.contactsPopupComponentRef.set(module.ContactsPopupComponent);
  }

}
