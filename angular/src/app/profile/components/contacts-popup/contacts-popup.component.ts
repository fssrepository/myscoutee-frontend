import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import contactMethodOptions from './contact-method-options.json';
import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { ContactChatAccessStore } from '../../../shared/ui/context/stores/chat/contact-chat-access.store';
import type { ContactChatAccessAction } from '../../../shared/core/contracts/accounts/contact.interface';
import { EventChatsService } from '../../../shared/core/base/services/chat/event-chats.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import {
  I18nPipe,
  AppMenuComponent,
  AppMenuDispatcher,
  AppMenuTriggerComponent,
  PopupComponent,
  SmartListComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuPalette,
  type AppMenuTrigger,
  type ListQuery,
  type PageResult,
  type PopupActionEvent,
  type PopupModel,
  type SmartListConfig,
  type SmartListLoadPage,
  DialogStore
} from '@fssrepository/myscoutee-components';
import { ActivitiesPopupStore, eventChatPopupRequestFromChat, eventChatHeaderStateFromChat } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import {
  Component,
  HostListener,
  OnDestroy,
  ViewChild,
  viewChild,
  computed,
  effect,
  inject,
  signal,
  untracked,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  CommonModule
} from '@angular/common';
import {
  FormsModule
} from '@angular/forms';
import {
  MatIconModule
} from '@angular/material/icon';
import {
  from
} from 'rxjs';
import {
  tap
} from 'rxjs/operators';

import {
  ActivityUtils
} from '../../../shared/core/base/activity-utils';

import {
  WorkspaceProfileStore
} from '../../../shared/ui/context/stores/profile/workspace-profile.store';

import { ContactsService as ContactsDataService, WorkspaceUsersService, type ActivityMemberDTO, type ContactFormValue, type ContactListFilters, type ContactListItem, type ContactMethodDraft, type ContactMethodItem, type ContactMethodOption, type ContactMethodType, type StoredContact, type UserDto } from '../../../shared/core';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { ActivityInvitePopupStore } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';

const CONTACT_METHOD_OPTIONS: readonly ContactMethodOption[] = contactMethodOptions as readonly ContactMethodOption[];

const CONTACT_METHOD_OPTION_BY_TYPE = new Map(
  CONTACT_METHOD_OPTIONS.map(option => [option.value, option])
);

type ContactsMenuContext =
  | { menu: 'contact-action'; action: 'run-method'; contactId: string; methodId: string }
  | { menu: 'contact-action'; action: 'chat' | 'approve' | 'reject' | 'edit' | 'delete'; contactId: string }
  | { menu: 'method-type'; methodId: string; type: ContactMethodType };

@Component({
  selector: 'app-contacts-popup',
  standalone: true,
  imports: [
    I18nPipe,
    CommonModule,
    FormsModule,
    MatIconModule,
    AppMenuComponent,
    AppMenuTriggerComponent,
    PopupComponent,
    SmartListComponent
  ],
  templateUrl: './contacts-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './contacts-popup.component.scss'
})
export class ContactsPopupComponent implements OnDestroy {
  protected readonly chatAccess = inject(ContactChatAccessStore);
  private readonly chatsService = inject(EventChatsService);
  private readonly activitiesStore = inject(ActivitiesPopupStore);
  private readonly i18n = inject(I18nService);
  protected readonly openingContactChat = signal(false);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly activityInviteStore = inject(ActivityInvitePopupStore);
  private readonly dialogStore = inject(DialogStore);
  private readonly profileStore = inject(WorkspaceProfileStore);
  private readonly usersService = inject(WorkspaceUsersService);
  private readonly explanationGuide = inject(ExplanationGuideService);
  private readonly contactsDataService = inject(ContactsDataService);
  protected readonly contactsPopupOpen = this.profileStore.contactsPopupOpen;
  protected readonly contactMethodOptions = CONTACT_METHOD_OPTIONS;
  protected readonly searchText = signal('');
  protected readonly editingContact = signal<ContactFormValue | null>(null);
  protected readonly isFormSavePending = signal(false);
  protected readonly formErrorMessage = signal('');
  protected readonly contactSmartListQuery = computed<Partial<ListQuery<ContactListFilters>>>(() => ({
    filters: {
      search: this.searchText(),
      requestsOnly: this.chatAccess.requestsOnly(),
      refreshToken: this.manualRefreshRevision()
    }
  }));

  private readonly manualRefreshRevision = signal(0);
  private readonly contactsRef = signal<StoredContact[]>([]);
  private readonly revisionRef = signal(0);
  private readonly lastOptimisticRevisionRef = signal(0);
  private readonly contactCountRef = signal(0);
  private lastKnownTotal = 0;
  private readonly hasInitialLoadCompleted = signal(false);
  private contactsExplanationContextKey: string | null = null;
  private unregisterContactsExplanationContext: (() => void) | null = null;
  private loadedUserId = '';
  private contactsLoadedForUserId = '';
  private contactsLoadPromise: Promise<void> | null = null;
  private contactLoadToken = 0;

  constructor() {
    effect(() => {
      const activeUserId = this.activeUserId();
      if (activeUserId === this.loadedUserId) {
        return;
      }
      this.loadedUserId = activeUserId;
      this.contactsLoadedForUserId = '';
      this.contactsLoadPromise = null;
      this.contactLoadToken += 1;
      this.applyContacts([], false);
    });

    effect(() => {
      this.chatAccess.records();
      const contacts = this.chatAccess.contacts();
      untracked(() => {
        if (contacts) this.applyContacts(contacts, true);
        this.reconcileContactRows();
      });
    });

    effect(() => {
      this.setContactsExplanationContext(this.profileStore.contactsPopupOpen() ? 'contacts' : null);
    });

    effect(() => {
      const revision = this.revisionRef();
      const lastOptimistic = this.lastOptimisticRevisionRef();
      untracked(() => {
        const currentTotal = this.contactCountRef();
        if (revision && revision === lastOptimistic) {
          if (this.contactsSmartList) {
            const additions = Math.max(0, currentTotal - this.lastKnownTotal);
            const loadedCount = this.contactsSmartList.itemsSnapshot().length;
            this.contactsSmartList.replaceVisibleItems(this.filteredContacts().slice(0, loadedCount + additions), {
              total: this.filteredContacts().length
            });
          }
          this.lastKnownTotal = currentTotal;
          return;
        }
        this.lastKnownTotal = currentTotal;
        this.manualRefreshRevision.set(revision);
      });
    });
  }

  ngOnDestroy(): void {
    this.clearContactsExplanationContext();
  }

  @ViewChild('contactsSmartList')
  private contactsSmartList?: SmartListComponent<ContactListItem, ContactListFilters>;

  protected readonly contactSmartListLoadPage: SmartListLoadPage<ContactListItem, ContactListFilters> = (query) =>
    from(this.loadContactPage(query)).pipe(
      tap(() => {
        if (!this.hasInitialLoadCompleted()) {
          this.hasInitialLoadCompleted.set(true);
        }
      })
    );

  protected readonly contactSmartListConfig = computed<SmartListConfig<ContactListItem, ContactListFilters>>(() => ({
    pageSize: 10,
    defaultView: 'list',
    emptyLabel: this.chatAccess.requestsOnly() ? 'contact.chat.requests.empty' : 'contacts.empty.title',
    emptyDescription: this.chatAccess.requestsOnly() ? '' : 'contacts.empty.description',
    emptyStickyLabel: 'contacts.empty.sticky.label',
    headerProgress: {
      enabled: true,
      state: () => this.runtimeStore.isDataSourceAvailable() ? 'active' : 'inactive'
    },
    showStickyHeader: true,
    stickyHeaderClass: 'activities-sticky-header',
    snapMode: 'mandatory',
    initialScrollAnchor: 'first-item',
    scrollPaddingTop: '2.8rem',
    containerClass: {
      'contacts-scroll-list': true
    },
    trackBy: (_index, contact) => contact.id,
    groupBy: contact => this.chatAccess.requestsOnly() ? this.i18n.translate('contact.chat.requests') : contact.groupLabel,
    onDelete: (contact: ContactListItem, event?: Event) => { if (contact.saved !== false) this.confirmDelete(contact, event); }
  }));

  protected readonly bucketMenuItems = computed<AppMenuItem[]>(() => [
    { id: 'contacts', label: 'contacts', icon: 'contacts', palette: 'sky', surface: 'tinted',
      active: !this.chatAccess.requestsOnly(), counter: this.chatAccess.contactCount() },
    { id: 'requests', label: 'contact.chat.requests', icon: 'mark_chat_unread', palette: 'orange', surface: 'tinted',
      active: this.chatAccess.requestsOnly(), counter: this.chatAccess.pendingCount(), counterTone: 'alert' }
  ]);

  protected readonly bucketMenuTrigger = computed<AppMenuTrigger>(() => ({
    label: this.chatAccess.requestsOnly() ? 'contact.chat.requests' : 'contacts',
    icon: this.chatAccess.requestsOnly() ? 'mark_chat_unread' : 'contacts',
    palette: this.chatAccess.requestsOnly() ? 'orange' : 'sky', layout: 'pill', collapsible: false,
    counter: this.chatAccess.pendingCount()
  }));

  protected selectBucket(event: AppMenuItemSelectEvent): void {
    this.chatAccess.requestsOnly.set(event.id === 'requests');
  }

  protected readonly contactsPopupModel = computed<PopupModel<ContactsMenuContext>>(() => {
    return {
      errorMessage: this.chatAccess.error() ? 'contact.chat.error' : null,
      title: 'contacts',
      subtitle: this.summaryLabel(),
      ariaLabel: 'contacts',
      closeAriaLabel: 'close.contacts',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      headerActions: [{
        id: 'create-contact',
        guideFieldId: 'contact-add',
        icon: 'person_add',
        label: 'create.contact',
        ariaLabel: 'create.contact',
        palette: 'sky',
        compactOnMobile: true
      }],
      onClose: event => this.closePopup(event),
      onAction: event => this.onContactsPopupAction(event)
    };
  });

  protected readonly contactsPopupZIndex: number = 12340;

  protected readonly contactFormPopupModel = computed<PopupModel<ContactsMenuContext> | null>(() => {
    const contact = this.editingContact();
    if (!contact) return null;
    return {
      errorMessage: this.formErrorMessage(),
      title: 'edit.contact',
      subtitle: `${contact.name}${contact.city ? ' - ' + contact.city : ''}`,
      ariaLabel: 'edit.contact',
      closeAriaLabel: 'contacts.editor.close.aria',
      headerTone: 'accent',
      bodyLayout: 'overflow',
      backdropTone: 'dim',
      headerActions: [{
        id: 'save-contact',
        icon: 'done',
        ariaLabel: 'save.contact',
        palette: 'green',
        disabled: this.isFormSavePending()
      }],
      onClose: event => this.closeFormPopup(event),
      onAction: event => this.onContactsPopupAction(event)
    };
  });

  protected readonly contactFormPopupZIndex: number = 12420;

  private onContactsPopupAction(event: PopupActionEvent): void {
    switch (event.action.id) {
      case 'create-contact':
        void this.openCreateContactPicker(event.sourceEvent);
        return;
      case 'save-contact':
        void this.saveForm(event.sourceEvent);
        return;
      default:
        return;
    }
  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onEscape(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (!this.profileStore.contactsPopupOpen() || keyboardEvent.defaultPrevented) {
      return;
    }
    keyboardEvent.preventDefault();
    keyboardEvent.stopPropagation();
    if (this.contactsSmartList?.menuOpen()) {
      this.contactsSmartList.closeMenu();
      return;
    }
    if (this.editingContact()) {
      this.closeFormPopup();
      return;
    }
    this.closePopup();
  }

  protected closePopup(event?: Event): void {
    event?.stopPropagation();
    if (this.isFormSavePending()) {
      return;
    }
    this.closeActionMenu();
    this.searchText.set('');
    this.editingContact.set(null);
    this.formErrorMessage.set('');
    this.profileStore.closeContactsPopup();
  }

  private setContactsExplanationContext(contextKey: string | null): void {
    if (this.contactsExplanationContextKey === contextKey) {
      return;
    }
    this.clearContactsExplanationContext();
    if (!contextKey) {
      return;
    }
    this.contactsExplanationContextKey = contextKey;
    this.unregisterContactsExplanationContext = this.explanationGuide.registerContext(contextKey);
  }

  private clearContactsExplanationContext(): void {
    this.unregisterContactsExplanationContext?.();
    this.unregisterContactsExplanationContext = null;
    this.contactsExplanationContextKey = null;
  }

  protected async openCreateContactPicker(event?: Event): Promise<void> {
    event?.stopPropagation();
    this.closeActionMenu();
    
    await this.openCreateContactPickerFromMembers();
  }

  private readonly contactMenus = viewChild('contactsSmartList', { read: AppMenuDispatcher });
  protected readonly activeMenuId = computed(() => this.contactMenus()?.activeMenu()?.id);
  protected readonly contactRows = computed(() => {
    this.i18n.revision();
    return new Map(this.contactListItems().map(contact => {
      const methods = contact.methods.slice(0, 4).map(method => ({
        method, trigger: this.contactMethodTrigger(method)
      }));
      return [contact.id, {
        menuId: `contact-action-${contact.id}`, items: this.contactActionMenuItems(contact),
        chat: contact.userId ? this.contactChatTrigger(contact) : null,
        methods, hidden: contact.methods.length - methods.length
      }];
    }));
  });
  protected readonly methodRows = computed(() => this.editingContact()?.methods.map(method => {
    const option = this.lookupMethodOption(method.type);
    return {
      method, option, trigger: this.methodTypeMenuTrigger(method, option),
      items: this.methodTypeMenuItems(method)
    };
  }) ?? []);

  protected clearSearch(event?: Event): void {
    event?.stopPropagation();
    this.searchText.set('');
  }

  protected openEditForm(contact: ContactListItem, event?: Event): void {
    event?.stopPropagation();
    this.closeActionMenu();
    this.formErrorMessage.set('');
    this.editingContact.set(this.createFormValue(contact));
  }

  protected async openContactChat(contact: ContactListItem, event?: Event): Promise<void> {
    event?.stopPropagation();
    if (this.openingContactChat() || this.chatAccess.busy() || !contact.userId) return;
    if (contact.chatAccess?.status !== 'approved') {
      if (contact.chatAccess?.status === 'pending') {
        if (contact.chatAccess.requestedBy !== this.activeUserId()) this.confirmChatAccess(contact, 'approve');
        else this.dialogStore.openNotice('contact.chat.pending.message', { title: 'contact.chat.pending' });
      } else this.confirmChatAccess(contact, 'request');
      return;
    }
    const actorId = this.activeUserId();
    this.openingContactChat.set(true);
    try {
      const [chat] = await Promise.all([
        this.chatsService.ensureContactChat(contact.userId), this.activitiesStore.ensureEventChatPopupLoaded()
      ]);
      if (actorId !== this.activeUserId() || !this.profileStore.contactsPopupOpen()) return;
      this.activitiesStore.openStackedEventChat(
        { ...eventChatPopupRequestFromChat(chat), parentZIndex: this.contactsPopupZIndex },
        eventChatHeaderStateFromChat(chat)
      );
    } catch {
      if (actorId === this.activeUserId()) this.dialogStore.openInfo(this.i18n.translate('chat.contacts.error'));
    } finally { this.openingContactChat.set(false); }
  }

  protected chatPalette(contact: ContactListItem): AppMenuPalette {
    return contact.chatAccess?.status === 'approved' ? 'green'
      : contact.chatAccess?.status === 'rejected' ? 'red'
      : contact.chatAccess?.status === 'pending' ? 'purple' : 'red';
  }

  protected chatStatusLabel(contact: ContactListItem): string {
    return `contact.chat.${contact.chatAccess?.status ?? 'approved'}`;
  }

  protected contactChatTrigger(contact: ContactListItem): AppMenuTrigger {
    return {
      id: 'chat', action: 'custom', layout: 'pill', palette: this.chatPalette(contact),
      imageUrl: 'assets/logo/heart.webp', imageShape: 'circle',
      label: `MyScoutee - ${this.i18n.translate(this.chatStatusLabel(contact))}`,
      disabled: this.openingContactChat() || this.chatAccess.busy()
    };
  }

  private confirmChatAccess(contact: ContactListItem, action: ContactChatAccessAction): void {
    this.closeActionMenu();
    this.dialogStore.open({ title: `contact.chat.${action}.question`, message: `contact.chat.${action}.message`,
      confirmLabel: `contact.chat.${action}`, cancelLabel: 'cancel',
      confirmPalette: action === 'approve' ? 'green' : 'red',
      failureMessage: 'contact.chat.error',
      onConfirm: () => this.chatAccess.change(contact.chatAccess, contact.userId, action) });
  }

  private reconcileContactRows(): void {
    if (!this.contactsSmartList || !this.hasInitialLoadCompleted()) return;
    const rows = this.filteredContacts();
    const loaded = Math.max(10, this.contactsSmartList.itemsSnapshot().length);
    this.contactsSmartList.replaceVisibleItems(rows.slice(0, loaded), { total: rows.length });
  }

  private filteredContacts(searchValue = this.searchText(), requestsOnly = this.chatAccess.requestsOnly()): ContactListItem[] {
    const search = ActivityUtils.normalizeText(searchValue);
    return this.contactListItems()
      .filter(contact => !search || contact.searchText.includes(search))
      .filter(contact => requestsOnly ? (contact.chatAccess?.status === 'pending' && contact.chatAccess.requestedBy !== this.activeUserId()) : contact.saved !== false)
      .sort((a, b) => requestsOnly
        ? (b.chatAccess!.requestedAtIso.localeCompare(a.chatAccess!.requestedAtIso) || a.id.localeCompare(b.id))
        : this.compareContacts(a, b));
  }

  protected viewContactProfile(contact: ContactListItem, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.closeActionMenu();
    const userId = `${contact.userId ?? ''}`.trim();
    if (!userId) {
      return;
    }
    this.profileStore.openProfileView({
      userId,
      label: contact.name
    });
  }

  protected closeFormPopup(event?: Event): void {
    event?.stopPropagation();
    if (this.isFormSavePending()) {
      return;
    }
    this.formErrorMessage.set('');
    this.editingContact.set(null);
  }

  protected addMethodRow(event?: Event): void {
    event?.stopPropagation();
    const contact = this.editingContact();
    if (!contact) {
      return;
    }
    this.editingContact.set({
      ...contact,
      methods: [...contact.methods, this.createEmptyMethodDraft()]
    });
  }

  protected removeMethodRow(methodId: string, event?: Event): void {
    event?.stopPropagation();
    const contact = this.editingContact();
    if (!contact) {
      return;
    }
    this.editingContact.set({
      ...contact,
      methods: contact.methods.filter(method => method.id !== methodId)
    });
  }

  protected updateMethodType(methodId: string, type: ContactMethodType): void {
    const contact = this.editingContact();
    if (!contact) {
      return;
    }
    this.editingContact.set({
      ...contact,
      methods: contact.methods.map(method => method.id === methodId ? { ...method, type, value: '' } : method)
    });
  }

  protected async saveForm(event?: Event): Promise<void> {
    event?.stopPropagation();
    const contact = this.editingContact();
    if (!contact || this.isFormSavePending()) {
      return;
    }
    this.isFormSavePending.set(true);
    this.formErrorMessage.set('');
    try {
      await this.saveContact(contact);
      this.isFormSavePending.set(false);
      this.editingContact.set(null);
    } catch (error) {
      this.isFormSavePending.set(false);
      this.formErrorMessage.set(
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : 'Unable to save this contact right now.'
      );
    }
  }

  protected confirmDelete(contact: ContactListItem, event?: Event): void {
    event?.stopPropagation();
    this.closeActionMenu();
    this.dialogStore.open({
      title: this.i18n.translate('confirmation.delete.contact').replace('{name}', contact.name),
      message: 'contacts.delete.confirmation.description',
      confirmLabel: 'delete',
      busyConfirmLabel: 'payment.cards.delete.busy',
      confirmTone: 'danger',
      failureMessage: 'contacts.delete.error',
      onConfirm: async () => {
        // Optimistically remove from the visible list
        if (this.contactsSmartList) {
          const current = this.contactsSmartList.itemsSnapshot();
          this.contactsSmartList.replaceVisibleItems(current.filter(i => i.id !== contact.id), {
            total: Math.max(0, (this.contactsSmartList.totalItemCount() ?? current.length) - 1)
          });
        }
        
        // Update lastKnownTotal so the effect knows we already accounted for this deletion
        this.lastKnownTotal = Math.max(0, this.lastKnownTotal - 1);

        await this.deleteContact(contact.id);
      }
    });
  }

  protected runMethod(method: ContactMethodItem, event?: Event): void {
    event?.stopPropagation();
    this.closeActionMenu();
    this.triggerMethod(method);
  }

  protected contactMethodTrigger(method: ContactMethodItem): AppMenuTrigger {
    return {
      id: method.id, action: 'custom', layout: 'pill', icon: method.icon,
      palette: this.methodMenuPalette(method.type), label: method.displayValue || method.label
    };
  }

  protected readonly openActions: AppMenuTrigger = {
    icon: 'more_vert', closeIcon: 'close', hideLabel: true, layout: 'icon', palette: 'neutral',
    ariaLabel: 'open.contact.actions'
  };
  protected readonly closeActions: AppMenuTrigger = { ...this.openActions, ariaLabel: 'close.contact.actions' };

  protected contactActionMenuItems(contact: ContactListItem): readonly AppMenuItem<string, ContactsMenuContext>[] {
    const methodItems = contact.methods.map(method => ({
      id: `contact-${contact.id}-method-${method.id}`,
      label: method.menuLabel,
      icon: method.icon,
      palette: this.methodMenuPalette(method.type),
      surface: 'tinted' as const,
      context: {
        menu: 'contact-action' as const,
        action: 'run-method' as const,
        contactId: contact.id,
        methodId: method.id
      }
    }));
    return [
      ...(contact.userId ? [{ id: `contact-${contact.id}-chat`, label: 'chat.contacts.open', icon: 'chat',
        palette: this.chatPalette(contact), disabled: this.openingContactChat() || this.chatAccess.busy(),
        context: { menu: 'contact-action' as const, action: 'chat' as const, contactId: contact.id } }] : []),
      ...(contact.chatAccess?.status === 'pending' && contact.chatAccess.requestedBy !== this.activeUserId()
        ? (['approve', 'reject'] as const).map(action => ({ id: `contact-${contact.id}-${action}`, label: `contact.chat.${action}`,
            icon: action === 'approve' ? 'check' : 'close', palette: (action === 'approve' ? 'green' : 'red') as AppMenuPalette,
            disabled: this.chatAccess.busy(), context: { menu: 'contact-action' as const, action, contactId: contact.id } })) : []),
      ...methodItems,
      ...(methodItems.length > 0 ? [{ id: `contact-${contact.id}-methods-divider`, kind: 'divider' as const }] : []),
      {
        id: `contact-${contact.id}-edit`,
        label: 'edit',
        icon: 'edit',
        context: { menu: 'contact-action', action: 'edit', contactId: contact.id }
      },
      ...(contact.saved !== false ? [{
        id: `contact-${contact.id}-delete`,
        label: 'delete',
        icon: 'delete',
        palette: 'danger' as const,
        context: { menu: 'contact-action' as const, action: 'delete' as const, contactId: contact.id }
      }] : [])
    ];
  }

  protected methodTypeMenuTrigger(method: ContactMethodDraft, option: ContactMethodOption): AppMenuTrigger {
    return {
      label: option.label,
      icon: option.icon,
      palette: this.methodMenuPalette(method.type),
      layout: 'field',
      disabled: () => this.isFormSavePending(),
      ariaLabel: 'contacts.methods.type.aria'
    };
  }

  protected methodTypeMenuItems(method: ContactMethodDraft): readonly AppMenuItem<string, ContactsMenuContext>[] {
    return this.contactMethodOptions.map(option => ({
      id: `method-${method.id}-type-${option.value}`,
      label: option.label,
      icon: option.icon,
      kind: 'radio',
      active: method.type === option.value,
      palette: this.methodMenuPalette(option.value),
      surface: 'tinted',
      context: { menu: 'method-type', methodId: method.id, type: option.value }
    }));
  }

  protected onContactsMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const context = event.context as ContactsMenuContext | undefined;
    if (!context) {
      return;
    }
    if (context.menu === 'method-type') {
      this.updateMethodType(context.methodId, context.type);
      return;
    }
    const contact = this.contactListItems().find(item => item.id === context.contactId);
    if (!contact) {
      return;
    }
    if (context.action === 'approve' || context.action === 'reject') { this.confirmChatAccess(contact, context.action); return; }
    if (context.action === 'chat') { void this.openContactChat(contact, event.sourceEvent); return; }
    if (context.action === 'run-method') {
      const method = contact.methods.find(item => item.id === context.methodId);
      if (method) {
        this.runMethod(method, event.sourceEvent);
      }
      return;
    }
    if (context.action === 'edit') {
      this.openEditForm(contact, event.sourceEvent);
      return;
    }
    this.confirmDelete(contact, event.sourceEvent);
  }

  protected summaryLabel(): string {
    const count = this.contactCountRef();
    return count === 1 ? '1 saved contact' : `${count} saved contacts`;
  }

  private async openCreateContactPickerFromMembers(): Promise<void> {
    const activeUserId = this.activeUserId();
    if (!activeUserId) {
      return;
    }

    this.activityInviteStore.openActivityInvitePopup({
      ownerId: activeUserId,
      ownerType: 'asset',
      title: 'create.contact',
      onApply: async selectedCandidates => {
        await this.addContacts(selectedCandidates);
      }
    });
  }

  private async loadContactPage(
    query: ListQuery<ContactListFilters>
  ): Promise<PageResult<ContactListItem>> {
    await this.ensureContactsLoadedForActiveUser();
    const contacts = this.filteredContacts(query.filters?.search ?? '', query.filters?.requestsOnly ?? false);
    const pageSize = Math.max(1, Number(query.pageSize) || 24);
    const startIndex = Math.max(0, Number(query.page) || 0) * pageSize;
    return {
      items: contacts.slice(startIndex, startIndex + pageSize),
      total: contacts.length
    };
  }

  private contactListItems(): ContactListItem[] {
    const byUser = new Map(this.contactsRef().map(contact => [contact.userId || contact.id, this.toListItem(contact)]));
    for (const access of this.chatAccess.records()) {
      const item = byUser.get(access.contact.userId) ?? { ...this.toListItem(access.contact), saved: false };
      byUser.set(access.contact.userId, { ...item, chatAccess: access });
    }
    return [...byUser.values()];
  }

  private createFormValue(contact: ContactListItem): ContactFormValue {
    return {
      id: contact.id,
      userId: contact.userId,
      name: contact.name,
      initials: contact.initials,
      gender: contact.gender,
      city: contact.city,
      avatarUrl: contact.avatarUrl,
      headline: contact.headline,
      methods: contact.methods.map(method => ({
        id: method.id,
        type: method.type,
        value: method.value
      }))
    };
  }

  private createEmptyMethodDraft(type: ContactMethodType = 'phone'): ContactMethodDraft {
    return {
      id: this.randomId('method'),
      type,
      value: ''
    };
  }

  private async saveContact(form: ContactFormValue): Promise<void> {
    const activeUserId = this.activeUserId();
    if (!activeUserId) {
      return;
    }
    await this.ensureContactsLoadedForActiveUser();
    const normalizedContactId = form.id.trim();
    const existing = this.contactsRef().find(contact => contact.id === normalizedContactId);
    const user = this.usersService.peekCachedUserById(form.userId) ?? null;
    const nowIso = new Date().toISOString();
    const nextContact = this.normalizeStoredContact({
      id: normalizedContactId || form.userId.trim() || this.randomId('contact'),
      userId: form.userId.trim(),
      name: user?.name ?? form.name,
      initials: user?.initials ?? form.initials,
      gender: user?.gender ?? form.gender,
      city: user?.city ?? form.city,
      avatarUrl: this.resolveUserAvatarUrl(user) || form.avatarUrl,
      headline: user?.headline ?? form.headline,
      createdAtIso: existing?.createdAtIso ?? nowIso,
      updatedAtIso: nowIso,
      methods: form.methods
    });
    const nextContacts = this.contactsRef()
      .filter(contact => contact.id !== nextContact.id)
      .concat(nextContact);
    const savedContacts = await this.contactsDataService.saveContacts(activeUserId, this.normalizeContacts(nextContacts));
    this.contactsLoadedForUserId = activeUserId;
    this.chatAccess.replaceContacts(savedContacts);
  }

  private async deleteContact(contactId: string): Promise<void> {
    const activeUserId = this.activeUserId();
    const normalizedContactId = contactId.trim();
    if (!activeUserId || !normalizedContactId) {
      return;
    }
    await this.ensureContactsLoadedForActiveUser();
    const savedContacts = await this.contactsDataService.deleteContact(activeUserId, normalizedContactId);
    this.contactsLoadedForUserId = activeUserId;
    this.chatAccess.replaceContacts(savedContacts);
  }

  private triggerMethod(method: ContactMethodItem): void {
    const href = method.href.trim();
    if (!href || typeof window === 'undefined') {
      return;
    }
    if (method.openBehavior === 'new-tab') {
      window.open(href, '_blank', 'noopener,noreferrer');
      return;
    }
    window.location.href = href;
  }

  private lookupMethodOption(type: ContactMethodType): ContactMethodOption {
    return CONTACT_METHOD_OPTION_BY_TYPE.get(type) ?? CONTACT_METHOD_OPTIONS[0];
  }

  private methodMenuPalette(type: ContactMethodType): AppMenuPalette {
    switch (type) {
      case 'sms':
        return 'violet';
      case 'whatsapp':
        return 'green';
      case 'email':
        return 'orange';
      case 'facebook':
        return 'blue';
      case 'instagram':
        return 'pink';
      case 'telegram':
        return 'sky';
      case 'linkedin':
        return 'cyan';
      case 'website':
        return 'slate';
      case 'phone':
      default:
        return 'blue';
    }
  }

  private async addContacts(selectedCandidates: readonly ActivityMemberDTO[]): Promise<void> {
    const activeUserId = this.activeUserId();
    if (!activeUserId || selectedCandidates.length === 0) {
      return;
    }
    await this.ensureContactsLoadedForActiveUser();
    const nextById = new Map(this.contactsRef().map(contact => [contact.id, contact]));
    const nowIso = new Date().toISOString();
    for (const candidate of selectedCandidates) {
      const normalizedUserId = candidate.userId.trim();
      if (!normalizedUserId) {
        continue;
      }
      const existing = nextById.get(normalizedUserId);
      const user = this.usersService.peekCachedUserById(normalizedUserId);
      nextById.set(normalizedUserId, this.normalizeStoredContact({
        id: normalizedUserId,
        userId: normalizedUserId,
        name: user?.name ?? candidate.name,
        initials: user?.initials ?? candidate.initials,
        gender: user?.gender ?? candidate.gender,
        city: user?.city ?? candidate.city,
        avatarUrl: this.resolveUserAvatarUrl(user) || candidate.avatarUrl,
        headline: user?.headline ?? user?.statusText ?? existing?.headline ?? '',
        createdAtIso: existing?.createdAtIso ?? nowIso,
        updatedAtIso: nowIso,
        methods: existing?.methods ?? []
      }));
    }
    const savedContacts = await this.contactsDataService.saveContacts(activeUserId, this.normalizeContacts([...nextById.values()]));
    this.contactsLoadedForUserId = activeUserId;
    this.chatAccess.replaceContacts(savedContacts);
  }

  private toListItem(contact: StoredContact): ContactListItem {
    const user = this.usersService.peekCachedUserById(contact.userId);
    const name = `${user?.name ?? contact.name}`.trim() || 'Contact';
    const initials = `${user?.initials ?? contact.initials}`.trim() || ActivityUtils.initialsFromText(name);
    const city = `${user?.city ?? contact.city}`.trim();
    const headline = `${user?.headline ?? contact.headline ?? user?.statusText ?? ''}`.trim();
    const avatarUrl = this.resolveUserAvatarUrl(user) || contact.avatarUrl;
    const methods = contact.methods
      .map(method => this.toMethodItem(method))
      .filter((method): method is ContactMethodItem => Boolean(method.href));
    const methodCount = methods.length;
    const searchText = ActivityUtils.normalizeText([
      name,
      city,
      headline,
      ...methods.map(method => method.displayValue),
      ...methods.map(method => method.label)
    ].filter(Boolean).join(' '));
    return {
      id: contact.id,
      userId: contact.userId,
      name,
      initials,
      gender: user?.gender ?? contact.gender,
      city,
      avatarUrl,
      headline,
      saved: true,
      groupLabel: this.groupLabel(name),
      methodCount,
      methodCountLabel: methodCount === 1 ? '1 route' : `${methodCount} routes`,
      methods,
      updatedAtIso: contact.updatedAtIso,
      searchText
    };
  }

  private toMethodItem(method: ContactMethodDraft): ContactMethodItem {
    const option = this.lookupMethodOption(method.type);
    const value = method.value.trim();
    const href = this.resolveMethodHref(method.type, value);
    const displayValue = this.resolveMethodDisplayValue(method.type, value);
    return {
      ...method,
      label: option.label,
      icon: option.icon,
      displayValue,
      menuLabel: displayValue || option.label,
      href,
      openBehavior: option.openBehavior
    };
  }

  private resolveMethodHref(type: ContactMethodType, value: string): string {
    if (!value) {
      return '';
    }
    if (type === 'phone') {
      const phone = this.normalizePhoneUriValue(value);
      return phone ? `tel:${phone}` : '';
    }
    if (type === 'sms') {
      const phone = this.normalizePhoneUriValue(value);
      return phone ? `sms:${phone}` : '';
    }
    if (type === 'whatsapp') {
      if (this.isAbsoluteUrl(value)) {
        return value;
      }
      const digits = this.normalizePhoneDigits(value);
      return digits ? `https://wa.me/${digits}` : '';
    }
    if (type === 'email') {
      const email = value.replace(/^mailto:/i, '').trim();
      return email ? `mailto:${email}` : '';
    }
    if (type === 'facebook') {
      return this.socialHref(value, 'facebook.com/');
    }
    if (type === 'instagram') {
      return this.socialHref(value, 'instagram.com/');
    }
    if (type === 'telegram') {
      return this.socialHref(value, 't.me/');
    }
    if (type === 'linkedin') {
      return this.socialHref(value, 'linkedin.com/in/');
    }
    return this.websiteHref(value);
  }

  private resolveMethodDisplayValue(type: ContactMethodType, value: string): string {
    if (!value) {
      return '';
    }
    if (type === 'phone' || type === 'sms' || type === 'whatsapp') {
      return value;
    }
    if (type === 'email') {
      return value.replace(/^mailto:/i, '').trim();
    }
    if (type === 'website') {
      return value.replace(/^https?:\/\//i, '').trim();
    }
    const cleaned = value
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .replace(/^[^/]+\//, '')
      .replace(/^@/, '')
      .trim();
    return cleaned ? `@${cleaned}` : value;
  }

  private socialHref(value: string, domainPath: string): string {
    if (this.isAbsoluteUrl(value)) {
      return value;
    }
    const cleaned = value
      .replace(/^@/, '')
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .replace(/^[^/]+\//, '')
      .trim();
    return cleaned ? `https://${domainPath}${cleaned}` : '';
  }

  private websiteHref(value: string): string {
    if (!value) {
      return '';
    }
    if (this.isAbsoluteUrl(value)) {
      return value;
    }
    return `https://${value.trim()}`;
  }

  private isAbsoluteUrl(value: string): boolean {
    return /^https?:\/\//i.test(value.trim());
  }

  private normalizePhoneUriValue(value: string): string {
    const trimmed = value.trim();
    if (!trimmed) {
      return '';
    }
    const hasPlusPrefix = trimmed.startsWith('+');
    const digits = trimmed.replace(/[^\d]/g, '');
    if (!digits) {
      return '';
    }
    return `${hasPlusPrefix ? '+' : ''}${digits}`;
  }

  private normalizePhoneDigits(value: string): string {
    return value.replace(/[^\d]/g, '').trim();
  }

  private normalizeStoredContact(contact: Partial<StoredContact>): StoredContact {
    const name = `${contact.name ?? ''}`.trim() || 'Contact';
    const userId = `${contact.userId ?? ''}`.trim();
    const id = `${contact.id ?? ''}`.trim() || userId || this.randomId('contact');
    const gender = contact.gender === 'woman' ? 'woman' : 'man';
    const methods = (contact.methods ?? [])
      .map(method => this.normalizeMethodDraft(method))
      .filter((method): method is ContactMethodDraft => Boolean(method && method.value));
    return {
      id,
      userId,
      name,
      initials: `${contact.initials ?? ''}`.trim() || ActivityUtils.initialsFromText(name),
      gender,
      city: `${contact.city ?? ''}`.trim(),
      avatarUrl: `${contact.avatarUrl ?? ''}`.trim(),
      headline: `${contact.headline ?? ''}`.trim(),
      createdAtIso: `${contact.createdAtIso ?? ''}`.trim() || new Date().toISOString(),
      updatedAtIso: `${contact.updatedAtIso ?? ''}`.trim() || new Date().toISOString(),
      methods
    };
  }

  private normalizeMethodDraft(method: Partial<ContactMethodDraft> | null | undefined): ContactMethodDraft | null {
    if (!method) {
      return null;
    }
    const type = CONTACT_METHOD_OPTION_BY_TYPE.has(method.type as ContactMethodType)
      ? method.type as ContactMethodType
      : 'phone';
    const value = `${method.value ?? ''}`.trim();
    if (!value) {
      return null;
    }
    return {
      id: `${method.id ?? ''}`.trim() || this.randomId('method'),
      type,
      value
    };
  }

  private normalizeContacts(contacts: readonly Partial<StoredContact>[]): StoredContact[] {
    return contacts
      .map(contact => this.normalizeStoredContact(contact))
      .filter(contact => contact.userId || contact.id)
      .sort((left, right) => this.compareContacts(this.toListItem(left), this.toListItem(right)));
  }

  private applyContacts(contacts: readonly Partial<StoredContact>[], optimistic: boolean): void {
    const normalizedContacts = contacts
      .map(contact => this.normalizeStoredContact(contact))
      .filter(contact => contact.userId || contact.id)
      .sort((left, right) => this.compareContacts(this.toListItem(left), this.toListItem(right)));
    this.contactsRef.set(normalizedContacts);
    this.contactCountRef.set(normalizedContacts.length);
    this.bumpRevision(optimistic);
  }

  private async ensureContactsLoadedForActiveUser(): Promise<void> {
    const activeUserId = this.activeUserId();
    if (!activeUserId) {
      return;
    }
    if (this.contactsLoadedForUserId === activeUserId) {
      return;
    }
    if (this.contactsLoadPromise) {
      await this.contactsLoadPromise;
      return;
    }
    const loadPromise = this.loadContactsForActiveUser(activeUserId);
    this.contactsLoadPromise = loadPromise;
    try {
      await loadPromise;
    } finally {
      if (this.contactsLoadPromise === loadPromise) {
        this.contactsLoadPromise = null;
      }
    }
  }

  private async loadContactsForActiveUser(activeUserId: string): Promise<void> {
    const token = ++this.contactLoadToken;
    await this.chatAccess.load();
    const contacts = this.chatAccess.contacts() ?? [];
    if (token !== this.contactLoadToken || activeUserId !== this.loadedUserId) {
      return;
    }
    this.contactsLoadedForUserId = activeUserId;
    this.applyContacts(contacts, false);
  }

  private compareContacts(
    left: Pick<ContactListItem, 'name' | 'city' | 'updatedAtIso'>,
    right: Pick<ContactListItem, 'name' | 'city' | 'updatedAtIso'>
  ): number {
    const nameCompare = left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
    if (nameCompare !== 0) {
      return nameCompare;
    }
    const cityCompare = left.city.localeCompare(right.city, undefined, { sensitivity: 'base' });
    if (cityCompare !== 0) {
      return cityCompare;
    }
    return right.updatedAtIso.localeCompare(left.updatedAtIso);
  }

  private groupLabel(name: string): string {
    const firstLetter = ActivityUtils.normalizeText(name).charAt(0).toUpperCase();
    return /^[A-Z]$/.test(firstLetter) ? firstLetter : '#';
  }

  private resolveUserAvatarUrl(user: UserDto | null | undefined): string {
    return ActivityUtils.firstImageUrl(user?.images);
  }

  private activeUserId(): string {
    return this.chatAccess.accountUserId().trim();
  }

  private randomId(prefix: string): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}-${crypto.randomUUID()}`;
    }
    return `${prefix}-${secureRandomUuid()}`;
  }

  private bumpRevision(optimistic = false): void {
    this.revisionRef.update(value => value + 1);
    if (optimistic) {
      this.lastOptimisticRevisionRef.set(this.revisionRef());
    }
  }

  private closeActionMenu(): void {
    this.contactsSmartList?.closeMenu();
  }
}
