import { firstValueFrom } from 'rxjs';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogStore } from '@fssrepository/myscoutee-components';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { ContactsService, WorkspaceUsersService, type ContactListItem, type StoredContact } from '../../../shared/core';
import { EventChatsService } from '../../../shared/core/base/services/chat/event-chats.service';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { ActivityInvitePopupStore } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import { ContactChatAccessStore } from '../../../shared/ui/context/stores/chat/contact-chat-access.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { ContactsPopupComponent } from './contacts-popup.component';

describe('Saved contacts and chat permissions', () => {
  function popup() {
    const component = Object.create(ContactsPopupComponent.prototype);
    Object.assign(component, {
      activeUserId: () => 'recipient', searchText: () => '', openingContactChat: () => false,
      chatAccess: { busy: () => false, change: vi.fn().mockResolvedValue(undefined) },
      dialogStore: { open: vi.fn(), openNotice: vi.fn() }, closeActionMenu: vi.fn(),
      contactsSmartList: { itemsSnapshot: () => [], replaceVisibleItems: vi.fn(), reload: vi.fn() },
      hasInitialLoadCompleted: () => true, profileStore: { closeContactsPopup: vi.fn() },
      compareContacts: (a: {id: string}, b: {id: string}) => a.id.localeCompare(b.id)
    });
    return component;
  }
  it('uses the localized picker heading and only saves the selected contacts', async () => {
    const component = popup();
    component.activityInviteStore = { openActivityInvitePopup: vi.fn() };
    component.addContacts = vi.fn();
    await component.openCreateContactPicker();
    const [picker] = component.activityInviteStore.openActivityInvitePopup.mock.calls[0];
    expect(picker.headerTitle).toBe('create.contact');
    expect(picker.title).toBeUndefined();
    const selected = [{ userId: 'peer' }];
    await picker.onApply(selected);
    expect(component.addContacts).toHaveBeenCalledExactlyOnceWith(selected);
    expect(component.chatAccess.change).not.toHaveBeenCalled();
  });
  const row = (id: string, requestedBy: string, status = 'pending', saved = false) => ({
    id, userId: id, name: id, methods: [], searchText: id, saved,
    chatAccess: { requestedBy, status, requestedAtIso: `2026-09-26T${id === 'new' ? '12' : '10'}:00:00Z`, version: 0 }
  });
  it('keeps unsaved requests out of the address book and preserves the saved contact status', () => {
    const component = popup();
    const saved = row('outgoing', 'recipient', 'pending', true);
    component.contactsRef = () => [saved];
    component.toListItem = (item: unknown) => item;
    component.chatAccess.records = () => [
      { contact: { userId: 'other' }, requestedBy: 'other', status: 'pending' },
      { contact: { userId: 'outgoing' }, requestedBy: 'recipient', status: 'approved' },
      { eventId: 'meeting', contact: { userId: 'outgoing' }, requestedBy: 'outgoing', status: 'pending' }
    ];
    component.contactListItems = () => component.buildContactListItems();
    component.sortedContacts = component.contactListItems;
    expect(component.contactListItems()[0].chatAccess.status).toBe('approved');
    expect(component.filteredContacts().map((r: {id: string}) => r.id)).toEqual(['outgoing']);
    expect(component.contactsSmartList.reload).not.toHaveBeenCalled();
  });
  it('uses confirmation without closing contacts and writes only on confirm', async () => {
    const component = popup();
    const contact = row('new', 'sender');
    component.confirmChatAccess(contact, 'approve');
    expect(component.chatAccess.change).not.toHaveBeenCalled();
    expect(component.profileStore.closeContactsPopup).not.toHaveBeenCalled();
    const dialog = component.dialogStore.open.mock.calls[0][0];
    expect(dialog.cancelLabel).toBe('cancel');
    await dialog.onConfirm();
    expect(component.chatAccess.change).toHaveBeenCalledWith(contact.chatAccess, 'new', 'approve');
  });
  it('does not resend outgoing pending requests and colours chat by state', async () => {
    const component = popup();
    await component.openContactChat(row('outgoing', 'recipient'));
    expect(component.dialogStore.openNotice).toHaveBeenCalled();
    expect(component.chatAccess.change).not.toHaveBeenCalled();
    expect(component.chatPalette(row('new', 'sender'))).toBe('purple');
    expect(component.chatPalette(row('outgoing', 'recipient'))).toBe('purple');
    expect(component.chatStatusLabel(row('new', 'sender'))).toBe('contact.chat.pending');
    expect(component.chatStatusLabel(row('outgoing', 'recipient'))).toBe('contact.chat.pending');
    expect(component.chatPalette(row('new', 'sender', 'approved'))).toBe('green');
    expect(component.chatPalette(row('new', 'sender', 'rejected'))).toBe('red');
  });
  it('keeps rejection separate from cancel and hides delete for unsaved requests', () => {
    const component = popup();
    const actions = component.contactActionMenuItems(row('new', 'sender')).map((item: {context?: {action: string}}) => item.context?.action);
    expect(actions).toContain('approve'); expect(actions).toContain('reject'); expect(actions).not.toContain('delete');
  });
});

describe('Contact list updates', () => {
  function addressBook() {
    const owner = signal('owner');
    const contacts = signal<StoredContact[] | null>(null);
    const replaceContacts = vi.fn((rows: StoredContact[]) => contacts.set(rows));
    const api = { deleteContact: vi.fn(), saveContacts: vi.fn() };
    const dialog = { open: vi.fn(), openInfo: vi.fn(), openNotice: vi.fn() };
    const profile = { contactsPopupOpen: signal(false), openProfileView: vi.fn(), closeContactsPopup: vi.fn() };
    const guide = { popupOpen: signal(false), registerContext: vi.fn(() => vi.fn()) };
    const picker = { openActivityInvitePopup: vi.fn() };
    const activities = { ensureEventChatPopupLoaded: vi.fn(), openStackedEventChat: vi.fn() };
    const chats = { ensureContactChat: vi.fn() };
    const users = { peekCachedUserById: vi.fn().mockReturnValue(null) };
    const runtime = { isDataSourceAvailable: signal(true) };
    const ensureLoaded = vi.fn();
    const change = vi.fn();
    const busy = signal(false);
    const records = signal([]);
    TestBed.configureTestingModule({ providers: [
      { provide: EventChatsService, useValue: chats },
      { provide: AppRuntimeStore, useValue: runtime },
      { provide: ActivitiesPopupStore, useValue: activities },
      { provide: ActivityInvitePopupStore, useValue: picker },
      { provide: ExplanationGuideService, useValue: guide },
      { provide: WorkspaceProfileStore, useValue: profile },
      { provide: I18nService, useValue: { translate: (key: string) => key, revision: signal(0) } },
      { provide: DialogStore, useValue: dialog },
      { provide: WorkspaceUsersService, useValue: users },
      { provide: ContactsService, useValue: api },
      { provide: ContactChatAccessStore, useValue: { accountUserId: owner, contacts, records, replaceContacts,
        busy, ensureLoaded, change, error: signal(false) } }
    ] });
    const component = TestBed.runInInjectionContext(() => new ContactsPopupComponent());
    const all = Array.from({ length: 300 }, (_, i) =>
      component['normalizeStoredContact']({ userId: String(i), name: 'Person ' + String(i).padStart(3, '0') }));
    contacts.set(all);
    TestBed.tick();
    component['hasInitialLoadCompleted'].set(true);
    let rows = component['filteredContacts']().slice(0, 10);
    let total = all.length;
    const list = {
      menuOpen: vi.fn(), visibleItemByKey: vi.fn(), closeMenu: vi.fn(), itemsSnapshot: () => rows, totalItemCount: () => total,
      replaceVisibleItems: vi.fn((items: ContactListItem[], options: { total: number }) => {
        rows = items;
        total = options.total;
      }),
      removeVisibleItemByIdentity: vi.fn((id: string) => {
        const index = rows.findIndex(row => row.id === id);
        if (index < 0) return false;
        rows = rows.slice();
        rows.splice(index, 1);
        total--;
        return true;
      })
    };
    Object.assign(component, { contactsSmartList: list });
    component['confirmDelete'](rows[9]);
    const confirm: () => Promise<void> = dialog.open.mock.calls[0][0].onConfirm;
    return { component, list, api, confirm, owner, contacts, all, replaceContacts, records,
      profile, guide, picker, activities, chats, users, runtime, ensureLoaded, change, busy, dialog };
  }

  it('restores the same loaded page and total after every failed confirmation', async () => {
    const { component, list, api, confirm, replaceContacts } = addressBook();
    const page = list.itemsSnapshot();
    api.deleteContact.mockImplementation(async () => {
      expect(list.itemsSnapshot()).toHaveLength(9);
      expect(list.totalItemCount()).toBe(299);
      throw new Error('offline');
    });
    const retry = async () => {
      await expect(confirm()).rejects.toThrow('offline');
      expect(list.itemsSnapshot()).toEqual(page);
      expect(list.totalItemCount()).toBe(300);
      expect(component['lastKnownTotal']).toBe(300);
    };
    await retry();
    await retry();
    expect(replaceContacts).not.toHaveBeenCalled();
    expect(list.removeVisibleItemByIdentity).toHaveBeenCalledTimes(2);
  });

  it('does not undo a newer filtered page when the deletion fails', async () => {
    const { component, list, api, confirm } = addressBook();
    const next = list.itemsSnapshot().slice(2, 4);
    api.deleteContact.mockImplementation(async () => {
      component['searchText'].set('person 00');
      list.replaceVisibleItems(next, { total: 2 });
      throw new Error('offline');
    });
    await expect(confirm()).rejects.toThrow('offline');
    expect(list.itemsSnapshot()).toBe(next);
    expect(list.totalItemCount()).toBe(2);
  });

  it('refills the page once after success and prepares each returned contact once', async () => {
    const { component, list, api, confirm, all } = addressBook();
    const convert = vi.spyOn(component as any, 'toListItem');
    api.deleteContact.mockResolvedValue(all.filter(row => row.id !== '9'));
    await confirm();
    TestBed.tick();
    expect(api.deleteContact).toHaveBeenCalledWith('owner', '9');
    expect(list.itemsSnapshot()).toHaveLength(10);
    expect(list.itemsSnapshot().at(-1)?.id).toBe('10');
    expect(list.totalItemCount()).toBe(299);
    expect(component['lastKnownTotal']).toBe(299);
    expect(component['summaryLabel']()).toBe('299 saved contacts');
    expect(convert).toHaveBeenCalledTimes(299);
    expect(list.replaceVisibleItems).toHaveBeenCalledTimes(1);
  });

  it('does not delete from another account after confirming a stale dialog', async () => {
    const { owner, api, confirm } = addressBook();
    owner.set('next');
    TestBed.tick();
    api.deleteContact.mockResolvedValue([]);
    await confirm();
    expect(api.deleteContact).not.toHaveBeenCalled();
  });

  it('keeps an old edit response out of a newly selected account', async () => {
    const { component, owner, api, replaceContacts, list } = addressBook();
    component['openEditForm'](list.itemsSnapshot()[0]);
    api.saveContacts.mockImplementation(async () => {
      owner.set('next');
      return [];
    });
    await component['saveForm']();
    expect(api.saveContacts).toHaveBeenCalledOnce();
    expect(replaceContacts).not.toHaveBeenCalled();
  });

  it('does not prepare an entire list of contact methods and menus to save one edit', async () => {
    const { component, api, list, all } = addressBook();
    const convert = vi.spyOn(component as any, 'toListItem');
    component['openEditForm'](list.itemsSnapshot()[0]);
    api.saveContacts.mockResolvedValue(all);
    await component['saveForm']();
    expect(api.saveContacts).toHaveBeenCalledOnce();
    expect(convert).not.toHaveBeenCalled();
  });

  it('discards the previous account response after a workspace change', async () => {
    const { owner, api, confirm, replaceContacts } = addressBook();
    api.deleteContact.mockImplementation(async () => {
      owner.set('next');
      return [];
    });
    await confirm();
    expect(replaceContacts).not.toHaveBeenCalled();
  });

  it('prepares menus only for rendered rows, resolves actions by SmartList key and reacts to busy state', async () => {
    const { component, busy, list, profile, dialog, runtime } = addressBook();
    const prepare = vi.spyOn(component as any, 'contactActionMenuItems');
    const page = await firstValueFrom(component['contactSmartListLoadPage']({ page: 1, pageSize: 10 } as any));
    expect(page.total).toBe(300);
    expect(page.items.map(row => row.id)).toEqual(list.itemsSnapshot().map(row => String(Number(row.id) + 10)));
    expect(prepare).not.toHaveBeenCalled();
    const contact = page.items[0] as any;
    const row = contact.presentation();
    expect(row.chat.disabled).toBe(false);
    expect(row.menuId).toBe('contact-action-10');
    busy.set(true);
    expect(contact.presentation().chat.disabled).toBe(true);
    expect(prepare).toHaveBeenCalledTimes(2);
    component['onContactsMenuSelect']({} as any);
    const select = (action: string) => component['onContactsMenuSelect'](row.items.find((item: any) => item.context.action === action));
    select('edit');
    expect(component['editingContact']()).toBeNull();
    list.visibleItemByKey.mockReturnValue(contact);
    select('edit');
    expect(list.visibleItemByKey).toHaveBeenCalledWith('10');
    expect(component['editingContact']()?.id).toBe('10');
    select('delete');
    expect(dialog.open).toHaveBeenCalledTimes(2);
    component['viewContactProfile'](contact, new Event('click'));
    expect(profile.openProfileView).toHaveBeenCalledWith({ userId: '10', label: contact.name });
    component['viewContactProfile']({ ...contact, userId: null });
    expect(profile.openProfileView).toHaveBeenCalledOnce();
    const config: any = component['contactSmartListConfig']();
    expect(config.headerProgress.state()).toBe('active');
    runtime.isDataSourceAvailable.set(false);
    expect(config.headerProgress.state()).toBe('inactive');
    expect(config.trackBy(0, contact)).toBe('10');
    expect(config.groupBy(contact)).toBe('P');
    config.onDelete({ ...contact, saved: false });
    config.onDelete(contact, new Event('swipe'));
    expect(dialog.open).toHaveBeenCalledTimes(3);
  });

  it('loads one missing snapshot and never publishes an aborted page or another account', async () => {
    const { component, contacts, ensureLoaded, owner, all } = addressBook();
    const load = (abort?: AbortSignal) => component['loadContactPage']({ page: 0, pageSize: 0 } as any, abort);
    contacts.set(null);
    ensureLoaded.mockImplementationOnce(async () => contacts.set(all));
    expect((await load()).items).toHaveLength(24);
    const cancelled = new AbortController();
    cancelled.abort();
    await expect(load(cancelled.signal)).rejects.toMatchObject({ name: 'AbortError' });
    contacts.set(null);
    ensureLoaded.mockImplementationOnce(async () => owner.set('next'));
    expect((await load()).total).toBe(0);
    owner.set('');
    expect((await load()).items).toEqual([]);
    expect(ensureLoaded).toHaveBeenCalledTimes(2);
  });

  it('searches method labels, displays four chips and dispatches a selected link once', async () => {
    const { component, contacts, list } = addressBook();
    const links = [
      ['phone', '+36 12', 'tel:+3612'], ['sms', '12 34', 'sms:1234'], ['whatsapp', '+1 (22)', 'https://wa.me/122'],
      ['email', 'mailto:me@example.com', 'mailto:me@example.com'], ['facebook', '@test', 'https://facebook.com/test'],
      ['instagram', 'www.instagram.com/test', 'https://instagram.com/test'], ['telegram', '@user', 'https://t.me/user'],
      ['linkedin', 'name', 'https://linkedin.com/in/name'], ['website', 'example.com', 'https://example.com']
    ];
    const stored = component['normalizeStoredContact']({ name: '123', methods: links.map(([type, value]) => ({ type, value } as any)) });
    contacts.set([stored]);
    component['searchText'].set('EXAMPLE');
    const query = component['contactSmartListQuery']();
    const page = await component['loadContactPage']({ ...query, page: 0, pageSize: 5 } as any);
    expect(page.total).toBe(1);
    expect(component['summaryLabel']()).toBe('1 saved contact');
    const item = page.items[0] as any;
    expect(item.groupLabel).toBe('#');
    expect(item.methods.map((m: any) => m.href)).toEqual(links.map(entry => entry[2]));
    const row = item.presentation();
    expect(row.chat).toBeNull();
    expect(row.methods).toHaveLength(4);
    expect(row.hidden).toBe(5);
    expect(row.methods[3].trigger.label).toBe('me@example.com');
    list.visibleItemByKey.mockReturnValue(item);
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    component['onContactsMenuSelect'](row.items[8]);
    component['onContactsMenuSelect']({ context: { ...row.items[8].context, methodId: 'missing' } } as any);
    expect(open).toHaveBeenCalledExactlyOnceWith('https://example.com', '_blank', 'noopener,noreferrer');
    open.mockRestore();
    component['clearSearch'](new Event('click'));
    expect(component['searchText']()).toBe('');
    expect(component['createFormValue'](item).methods[0]).toEqual(stored.methods[0]);
  });

  it('drops empty and malformed routes and retains already complete URLs', () => {
    const { component } = addressBook();
    for (const [type, value] of [['phone', 'abc'], ['sms', '-'], ['whatsapp', '--'], ['email', 'mailto:'],
      ['facebook', '@'], ['website', '']]) {
      expect(component['toMethodItem']({ id: 'm', type, value } as any).href).toBe('');
    }
    for (const type of ['website', 'whatsapp', 'telegram'] as const) {
      expect(component['toMethodItem']({ id: 'm', type, value: 'http://example.test' }).href).toBe('http://example.test');
    }
    const empty = component['toMethodItem']({ type: 'phone', value: '', id: 'blank' });
    expect(component['contactMethodTrigger'](empty).label).toBe(empty.label);
    component['runMethod'](empty, new Event('click'));
    const location = { href: '' };
    vi.stubGlobal('window', { location });
    try {
      component['runMethod']({ ...empty, href: 'tel:+36123' });
      expect(location.href).toBe('tel:+36123');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('handles the guide, escape stack, toolbar and editor actions', async () => {
    const { component, list, guide, profile, picker, api, all } = addressBook();
    const event = new KeyboardEvent('keydown', { cancelable: true });
    component['onEscape'](event);
    expect(event.defaultPrevented).toBe(false);
    profile.contactsPopupOpen.set(true);
    TestBed.tick();
    const model: any = component['contactsPopupModel']();
    model.onAction({ action: { id: 'unknown' } });
    model.onAction({ action: { id: 'create-contact' }, sourceEvent: event });
    expect(picker.openActivityInvitePopup).toHaveBeenCalledOnce();
    expect(guide.registerContext).toHaveBeenCalledWith('contacts');
    list.menuOpen.mockReturnValueOnce(true);
    component['onEscape'](event);
    expect(event.defaultPrevented).toBe(true);
    component['onEscape'](event);
    expect(profile.closeContactsPopup).not.toHaveBeenCalled();
    expect(component['contactFormPopupModel']()).toBeNull();
    expect(component['methodRows']()).toEqual([]);
    component['addMethodRow']();
    component['removeMethodRow']('absent');
    component['updateMethodType']('absent', 'phone');
    await component['saveForm']();
    const contact = { ...list.itemsSnapshot()[0], city: 'Oslo' };
    component['openEditForm'](contact, event);
    component['addMethodRow'](event);
    component['addMethodRow']();
    const [first, second]: any = component['methodRows']();
    expect(first.trigger.disabled()).toBe(false);
    expect(first.items).toHaveLength(9);
    component['onContactsMenuSelect'](first.items[1]);
    expect(component['editingContact']()?.methods[0].type).toBe('sms');
    component['removeMethodRow'](second.method.id, event);
    const form: any = component['contactFormPopupModel']();
    expect(form.subtitle).toContain('Oslo');
    api.saveContacts.mockResolvedValue(all);
    const save = vi.spyOn(component as any, 'saveForm');
    form.onAction({ action: { id: 'save-contact' }, sourceEvent: event });
    expect(first.trigger.disabled()).toBe(true);
    model.onClose(event);
    form.onClose(event);
    await component['saveForm']();
    expect(api.saveContacts).toHaveBeenCalledOnce();
    await save.mock.results[0].value;
    expect(component['editingContact']()).toBeNull();
    component['openEditForm'](list.itemsSnapshot()[0]);
    expect(component['contactFormPopupModel']()?.subtitle).toBe('Person 000');
    component['onEscape'](new Event('escape'));
    expect(component['editingContact']()).toBeNull();
    component['onEscape'](new Event('escape'));
    expect(profile.closeContactsPopup).toHaveBeenCalledOnce();
    profile.contactsPopupOpen.set(false);
    TestBed.tick();
    expect(guide.registerContext.mock.results[0].value).toHaveBeenCalledOnce();
    component.ngOnDestroy();
  });

  it('handles incoming chat requests, guards confirmations and opens only the active approved chat', async () => {
    const { component, dialog, list, owner, profile, change, chats, activities, busy } = addressBook();
    const contact = list.itemsSnapshot()[1];
    list.visibleItemByKey.mockReturnValue(contact);
    const select = (action: string) => component['onContactsMenuSelect']({ context: { menu: 'contact-action', action, contactId: '1' } } as any);
    const confirm = () => dialog.open.mock.calls.at(-1)![0].onConfirm();
    select('chat');
    await confirm();
    expect(change).toHaveBeenCalledWith(undefined, '1', 'request');
    const pending = { ...contact, chatAccess: { status: 'pending', requestedBy: '1' } } as any;
    list.visibleItemByKey.mockReturnValue(pending);
    await component['openContactChat'](pending);
    await confirm();
    expect(change).toHaveBeenLastCalledWith(pending.chatAccess, '1', 'approve');
    select('reject');
    await confirm();
    expect(change).toHaveBeenLastCalledWith(pending.chatAccess, '1', 'reject');
    select('approve');
    owner.set('other');
    await confirm();
    expect(change).toHaveBeenCalledTimes(3);
    owner.set('owner');
    profile.contactsPopupOpen.set(true);
    const approved = { ...pending, chatAccess: { status: 'approved' } };
    const open = () => component['openContactChat'](approved);
    busy.set(true);
    await open();
    busy.set(false);
    await component['openContactChat']({ ...approved, userId: '' });
    expect(chats.ensureContactChat).not.toHaveBeenCalled();
    chats.ensureContactChat.mockResolvedValue({ id: 'chat', title: 'Private' });
    await Promise.all([open(), open()]);
    expect(chats.ensureContactChat).toHaveBeenCalledExactlyOnceWith('1');
    expect(activities.openStackedEventChat).toHaveBeenCalledWith(
      expect.objectContaining({ chatId: 'chat', parentZIndex: 12340 }), expect.objectContaining({ title: 'Private' }));
    profile.contactsPopupOpen.set(false);
    await open();
    profile.contactsPopupOpen.set(true);
    chats.ensureContactChat.mockImplementationOnce(async () => owner.set('next'));
    await open();
    expect(activities.openStackedEventChat).toHaveBeenCalledOnce();
    chats.ensureContactChat.mockRejectedValueOnce(new Error('offline'));
    await open();
    expect(dialog.openInfo).toHaveBeenCalledWith('chat.contacts.error');
    chats.ensureContactChat.mockImplementationOnce(async () => { owner.set('another'); throw new Error('offline'); });
    await open();
    expect(dialog.openInfo).toHaveBeenCalledOnce();
    expect(component['openingContactChat']()).toBe(false);
  });

  it('keeps existing methods and timestamps when the picker adds cached and uncached contacts', async () => {
    const { component, picker, api, users, contacts, ensureLoaded, owner, all } = addressBook();
    const previous = { ...all[0], headline: 'Original', methods: [{ id: 'm', value: '123', type: 'phone' as const }] };
    contacts.set(null);
    ensureLoaded.mockImplementation(async () => contacts.set([previous]));
    users.peekCachedUserById.mockImplementation(id => id === '1' ? {
      name: 'Bea', gender: 'woman', initials: 'B', city: 'Oslo', images: ['image.jpg'], statusText: 'Online'
    } : null);
    api.saveContacts.mockImplementation(async (_owner, rows) => rows);
    await component['openCreateContactPicker']();
    const apply = picker.openActivityInvitePopup.mock.calls[0][0].onApply;
    await apply([]);
    expect(api.saveContacts).not.toHaveBeenCalled();
    await apply([{ userId: ' 0 ', name: 'Zoe' }, { userId: ' ' }, { userId: '1' }, { userId: '2', name: 'Alex' }]);
    expect(ensureLoaded).toHaveBeenCalledOnce();
    expect(api.saveContacts).toHaveBeenCalledExactlyOnceWith('owner', [
      expect.objectContaining({ name: 'Alex', userId: '2' }),
      expect.objectContaining({ name: 'Bea', headline: 'Online', city: 'Oslo', gender: 'woman' }),
      expect.objectContaining({ name: 'Zoe', headline: 'Original', createdAtIso: previous.createdAtIso, methods: previous.methods })
    ]);
    await apply([{ userId: '0', name: 'Z' }]);
    expect(ensureLoaded).toHaveBeenCalledOnce();
    contacts.set(null);
    ensureLoaded.mockImplementationOnce(async () => owner.set('next'));
    await apply([{ userId: '3' }]);
    await apply([{ userId: '4' }]);
    expect(api.saveContacts).toHaveBeenCalledTimes(2);
    owner.set('');
    await component['openCreateContactPicker']();
    expect(picker.openActivityInvitePopup).toHaveBeenCalledOnce();
  });

  it('retains the editor on a failed save without transferring its error to the next account', async () => {
    const { component, list, api, owner, users } = addressBook();
    component['openEditForm'](list.itemsSnapshot()[1]);
    users.peekCachedUserById.mockReturnValue({ name: 'New', initials: 'N', gender: 'woman', city: 'NYC', headline: 'Profile' });
    api.saveContacts.mockRejectedValueOnce(new Error('  offline ')).mockRejectedValueOnce('unknown');
    await component['saveForm']();
    expect(component['formErrorMessage']()).toBe('offline');
    expect(component['editingContact']()).not.toBeNull();
    expect(api.saveContacts.mock.calls[0][1][0].name).toBe('New');
    await component['saveForm']();
    expect(component['formErrorMessage']()).toBe('Unable to save this contact right now.');
    api.saveContacts.mockImplementation(async () => {
      owner.set('other');
      TestBed.tick();
      throw new Error('former owner');
    });
    await component['saveForm']();
    expect(component['formErrorMessage']()).toBe('');
    expect(component['editingContact']()).toBeNull();
    expect(component['isFormSavePending']()).toBe(false);
  });

  it('orders equal names by city and newest update and displays legacy contacts without profile fields', () => {
    const { component, contacts, all, users } = addressBook();
    contacts.set(['2024', '2026', '2023'].map((updatedAtIso, i) => ({
      ...all[i], name: 'Sam', city: i === 2 ? 'Athens' : 'London', updatedAtIso
    })));
    expect(component['filteredContacts']().map(item => item.id)).toEqual(['2', '1', '0']);
    users.peekCachedUserById.mockReturnValue({ name: ' ', initials: '', statusText: 'Present' });
    const row = component['toListItem']({ ...all[0], headline: 'Present', methods: [{ type: 'phone', id: 'm', value: '+12' }] });
    expect(row).toMatchObject({ name: 'Contact', headline: 'Present', methodCountLabel: '1 route' });
    expect(component['lookupMethodOption']('legacy' as any).value).toBe('phone');
  });

  it('ignores anonymous and blank deletions and handles an item outside the visible page', async () => {
    const { component, api, owner, all, list } = addressBook();
    await component['deleteContact'](' ');
    api.deleteContact.mockResolvedValue(all.slice(0, -1));
    await component['deleteContact']('299');
    expect(list.replaceVisibleItems).not.toHaveBeenCalled();
    owner.set('');
    await component['deleteContact']('1');
    expect(api.deleteContact).toHaveBeenCalledExactlyOnceWith('owner', '299');
  });

  it('renders actual SmartList rows and allows access to their profile from the card', async () => {
    const { profile, contacts, all } = addressBook();
    contacts.set(all.slice(0, 3));
    profile.contactsPopupOpen.set(true);
    const fixture = TestBed.createComponent(ContactsPopupComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.componentInstance['contactsSmartList']?.visibleItemByKey('0')?.name).toBe('Person 000');
      expect(fixture.nativeElement.querySelector('.contact-card')?.textContent).toContain('Person 000');
    });
    const card = fixture.nativeElement.querySelector('.contact-card');
    card.querySelector('.contact-profile-trigger').click();
    expect(profile.openProfileView).toHaveBeenCalledWith({ userId: '0', label: 'Person 000' });
    expect(profile.closeContactsPopup).not.toHaveBeenCalled();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(profile.closeContactsPopup).toHaveBeenCalledOnce();
    fixture.destroy();
  });

  it('starts without an active account and shows the shared read error without a stale row', () => {
    const { owner, contacts, component } = addressBook();
    owner.set('');
    contacts.set(null);
    const empty = TestBed.runInInjectionContext(() => new ContactsPopupComponent());
    TestBed.tick();
    TestBed.inject(ContactChatAccessStore).error.set(true);
    expect(empty['contactsPopupModel']().errorMessage).toBe('contact.chat.error');
    expect(component['filteredContacts']()).toEqual([]);
    expect(empty['activeMenuId']()).toBeUndefined();
  });
});
