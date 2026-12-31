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
import { ContactsMapper } from '../../../shared/core/base/mappers/accounts/contacts.mapper';

import {
  ActivityUtils
} from '../../../shared/core/base/activity-utils';

import {
  WorkspaceProfileStore
} from '../../../shared/ui/context/stores/profile/workspace-profile.store';

import { ContactsService as ContactsDataService, WorkspaceUsersService, type ActivityMemberDTO, type ContactFormValue, type ContactListFilters, type ContactListItem, type ContactMethodDraft, type ContactMethodItem, type ContactMethodOption, type ContactMethodType, type StoredContact, type UserDto } from '../../../shared/core';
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
      refreshToken: this.manualRefreshRevision()
    }
  }));

  private readonly manualRefreshRevision = signal(0);
  private readonly contactsRef = computed(() =>
    this.chatAccess.contacts()?.map(contact => this.normalizeStoredContact(contact)) ?? []
  );
  private readonly contactCountRef = computed(() => this.contactsRef().length);
  private readonly contactListItems = computed(() => this.buildContactListItems());
  private readonly sortedContacts = computed(() =>
    this.contactListItems().filter(contact => contact.saved !== false).sort((a, b) => this.compareContacts(a, b))
  );
  private readonly nameOrder = new Intl.Collator(undefined, { sensitivity: 'base' });
  private pendingPageSize = 0;
  private lastKnownTotal = 0;
  private readonly hasInitialLoadCompleted = signal(false);
  private contactsExplanationContextKey: string | null = null;
  private unregisterContactsExplanationContext: (() => void) | null = null;
  private loadedUserId = '';

  constructor() {
    effect(() => {
      const activeUserId = this.activeUserId();
      if (activeUserId === this.loadedUserId) {
        return;
      }
      this.loadedUserId = activeUserId;
      this.isFormSavePending.set(false);
      this.editingContact.set(null);
      this.formErrorMessage.set('');
      this.hasInitialLoadCompleted.set(false);
      this.pendingPageSize = 0;
      this.lastKnownTotal = 0;
      this.manualRefreshRevision.update(value => value + 1);
    });

    effect(() => {
      this.chatAccess.records();
      const total = this.contactCountRef();
      untracked(() => {
        this.reconcileContactRows(Math.max(0, total - this.lastKnownTotal));
        this.pendingPageSize = 0;
        this.lastKnownTotal = total;
      });
    });

    effect(() => {
      this.setContactsExplanationContext(this.profileStore.contactsPopupOpen() ? 'contacts' : null);
    });
  }

  ngOnDestroy(): void {
    this.clearContactsExplanationContext();
  }

  @ViewChild('contactsSmartList')
  private contactsSmartList?: SmartListComponent<ContactListItem, ContactListFilters>;

  protected readonly contactSmartListLoadPage: SmartListLoadPage<ContactListItem, ContactListFilters> = (query, context) =>
    from(this.loadContactPage(query, context?.signal));

  protected readonly contactSmartListConfig = computed<SmartListConfig<ContactListItem, ContactListFilters>>(() => ({
    pageSize: 10,
    defaultView: 'list',
    emptyLabel: 'contacts.empty.title',
    emptyDescription: 'contacts.empty.description',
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
    groupBy: contact => contact.groupLabel,
    onDelete: (contact: ContactListItem, event?: Event) => { if (contact.saved !== false) this.confirmDelete(contact, event); }
  }));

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
  private visibleRow(contact: ContactListItem) {
    const methods = contact.methods.slice(0, 4).map(method => ({
      method, trigger: this.contactMethodTrigger(method)
    }));
    const presentation = computed(() => {
      this.i18n.revision();
      return {
        menuId: `contact-action-${contact.id}`, items: this.contactActionMenuItems(contact),
        chat: contact.userId ? this.contactChatTrigger(contact) : null,
        methods, hidden: contact.methods.length - methods.length
      };
    });
    return { ...contact, presentation };
  }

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
    const owner = this.activeUserId();
    this.dialogStore.open({ title: `contact.chat.${action}.question`, message: `contact.chat.${action}.message`,
      confirmLabel: `contact.chat.${action}`, cancelLabel: 'cancel',
      confirmPalette: action === 'approve' ? 'green' : 'red',
      failureMessage: 'contact.chat.error',
      onConfirm: async () => {
        if (owner === this.activeUserId()) await this.chatAccess.change(contact.chatAccess, contact.userId, action);
      } });
  }

  private reconcileContactRows(additions = 0): void {
    if (!this.contactsSmartList || !this.hasInitialLoadCompleted()) return;
    const rows = this.filteredContacts();
    const loaded = Math.max(10, this.pendingPageSize, this.contactsSmartList.itemsSnapshot().length) + additions;
    this.contactsSmartList.replaceVisibleItems(rows.slice(0, loaded).map(contact => this.visibleRow(contact)), { total: rows.length });
  }

  private filteredContacts(searchValue = this.searchText()): ContactListItem[] {
    const search = ActivityUtils.normalizeText(searchValue);
    const contacts = this.sortedContacts();
    return search ? contacts.filter(contact => contact.searchText.includes(search)) : contacts;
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
    const owner = this.activeUserId();
    if (!owner || !contact || this.isFormSavePending()) return;
    this.isFormSavePending.set(true);
    this.formErrorMessage.set('');
    try {
      await this.saveContact(contact, owner);
      if (owner !== this.activeUserId()) return;
      this.isFormSavePending.set(false);
      this.editingContact.set(null);
    } catch (error) {
      if (owner !== this.activeUserId()) return;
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
    const owner = this.activeUserId();
    this.dialogStore.open({
      title: this.i18n.translate('confirmation.delete.contact').replace('{name}', contact.name),
      message: 'contacts.delete.confirmation.description',
      confirmLabel: 'delete',
      busyConfirmLabel: 'payment.cards.delete.busy',
      confirmTone: 'danger',
      failureMessage: 'contacts.delete.error',
      onConfirm: async () => {
        if (owner === this.activeUserId()) await this.deleteContact(contact.id);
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
    const contact = this.contactsSmartList?.visibleItemByKey(context.contactId);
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
      headerTitle: 'create.contact',
      onApply: async selectedCandidates => {
        if (activeUserId === this.activeUserId()) await this.addContacts(selectedCandidates);
      }
    });
  }

  private async loadContactPage(
    query: ListQuery<ContactListFilters>, abort?: AbortSignal
  ): Promise<PageResult<ContactListItem>> {
    const owner = this.activeUserId();
    if (owner && !this.chatAccess.contacts()) await this.chatAccess.ensureLoaded();
    abort?.throwIfAborted();
    if (!owner || owner !== this.activeUserId()) return { items: [], total: 0 };
    this.hasInitialLoadCompleted.set(true);
    const contacts = this.filteredContacts(query.filters?.search ?? '');
    const pageSize = Math.max(1, Number(query.pageSize) || 24);
    const startIndex = Math.max(0, Number(query.page) || 0) * pageSize;
    return {
      items: contacts.slice(startIndex, startIndex + pageSize).map(contact => this.visibleRow(contact)),
      total: contacts.length
    };
  }

  private buildContactListItems(): ContactListItem[] {
    const byUser = new Map(this.contactsRef().map(contact => [contact.userId || contact.id, this.toListItem(contact)]));
    for (const access of this.chatAccess.records()) {
      if (access.groupChatId || access.eventId) continue;
      const item = byUser.get(access.contact.userId);
      if (item) byUser.set(access.contact.userId, { ...item, chatAccess: access });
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

  private async saveContact(form: ContactFormValue, activeUserId: string): Promise<void> {
    const user = this.usersService.peekCachedUserById(form.userId);
    const nowIso = new Date().toISOString();
    const nextContact = this.normalizeStoredContact({
      id: form.id,
      userId: form.userId.trim(),
      name: user?.name ?? form.name,
      initials: user?.initials ?? form.initials,
      gender: user?.gender ?? form.gender,
      city: user?.city ?? form.city,
      avatarUrl: this.resolveUserAvatarUrl(user) || form.avatarUrl,
      headline: user?.headline ?? form.headline,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
      methods: form.methods
    });
    const nextContacts = this.contactsRef().filter(contact => {
      if (contact.id !== nextContact.id) return true;
      nextContact.createdAtIso = contact.createdAtIso;
      return false;
    });
    nextContacts.push(nextContact);
    await this.persistContacts(activeUserId, nextContacts);
  }

  private async deleteContact(contactId: string): Promise<void> {
    const activeUserId = this.activeUserId();
    const normalizedContactId = contactId.trim();
    if (!activeUserId || !normalizedContactId) {
      return;
    }
    const list = this.contactsSmartList;
    const previous = list?.itemsSnapshot();
    const total = list?.totalItemCount();
    const removed = list?.removeVisibleItemByIdentity(normalizedContactId);
    const optimistic = list && removed ? list.itemsSnapshot() : null;
    try {
      const savedContacts = await this.contactsDataService.deleteContact(activeUserId, normalizedContactId);
      if (activeUserId !== this.activeUserId()) return;
      if (previous && list && list === this.contactsSmartList && list.itemsSnapshot() === optimistic) {
        this.pendingPageSize = previous.length;
      }
      this.chatAccess.replaceContacts(savedContacts);
    } catch (error) {
      if (previous && list && list === this.contactsSmartList && activeUserId === this.activeUserId()
          && list.itemsSnapshot() === optimistic) {
        list.replaceVisibleItems(previous, { total });
      }
      throw error;
    }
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
    if (!this.chatAccess.contacts()) await this.chatAccess.ensureLoaded();
    if (activeUserId !== this.activeUserId()) return;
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
    await this.persistContacts(activeUserId, [...nextById.values()]);
  }

  private async persistContacts(owner: string, contacts: StoredContact[]): Promise<void> {
    const sorted = contacts.map(contact => {
      const user = this.usersService.peekCachedUserById(contact.userId);
      return { contact, ...this.contactOrder(contact, user), updatedAtIso: contact.updatedAtIso };
    }).sort((a, b) => this.compareContacts(a, b));
    const saved = await this.contactsDataService.saveContacts(owner, sorted.map(entry => entry.contact));
    if (owner === this.activeUserId()) this.chatAccess.replaceContacts(saved);
  }

  private contactOrder(contact: StoredContact, user: UserDto | null | undefined) {
    return {
      name: `${user?.name ?? contact.name}`.trim() || 'Contact',
      city: `${user?.city ?? contact.city}`.trim()
    };
  }

  private toListItem(contact: StoredContact): ContactListItem {
    const user = this.usersService.peekCachedUserById(contact.userId);
    const { name, city } = this.contactOrder(contact, user);
    const initials = `${user?.initials ?? contact.initials}`.trim() || ActivityUtils.initialsFromText(name);
    const headline = (user?.headline ?? contact.headline).trim();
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
    const id = contact.id?.trim() || contact.userId?.trim() || this.randomId('contact');
    const stored = ContactsMapper.toStoredContact({ ...contact, id })!;
    stored.initials ||= ActivityUtils.initialsFromText(stored.name);
    stored.createdAtIso ||= new Date().toISOString();
    stored.updatedAtIso ||= new Date().toISOString();
    for (const method of stored.methods) method.id ||= this.randomId('method');
    return stored;
  }

  private compareContacts(
    left: Pick<ContactListItem, 'name' | 'city' | 'updatedAtIso'>,
    right: Pick<ContactListItem, 'name' | 'city' | 'updatedAtIso'>
  ): number {
    const nameCompare = this.nameOrder.compare(left.name, right.name);
    if (nameCompare !== 0) {
      return nameCompare;
    }
    const cityCompare = this.nameOrder.compare(left.city, right.city);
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
    return `${prefix}-${secureRandomUuid()}`;
  }

  private closeActionMenu(): void {
    this.contactsSmartList?.closeMenu();
  }
}
