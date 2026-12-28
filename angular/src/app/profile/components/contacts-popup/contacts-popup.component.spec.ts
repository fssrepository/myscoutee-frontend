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
