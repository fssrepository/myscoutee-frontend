import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER, type AdapterInstance } from '../../product-adapters';
import { Injectable, inject } from '@angular/core';

import type { ProfileViewData } from '../../../contracts/accounts/profile.interface';

import { ContactChatAccessTransport } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/contacts.service';
import type * as ContactContracts from '../../../contracts/accounts/contact.interface';

@Injectable({
  providedIn: 'root'
})
export class ContactsService extends ContactChatAccessTransport {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private readonly localContactsService = this.transportAdapters.reference(LOCAL_ADAPTER.CONTACTS);
  private readonly httpContactsService = this.transportAdapters.reference(HTTP_ADAPTER.CONTACTS);

  protected get contactsService(): AdapterInstance<typeof LOCAL_ADAPTER.CONTACTS> | AdapterInstance<typeof HTTP_ADAPTER.CONTACTS> {
    return this.resolveRouteService(
      '/navigator/contacts',
      this.localContactsService,
      this.httpContactsService
    );
  }

  loadContacts(userId: string): Promise<ContactContracts.StoredContact[]> {
    return this.contactsService.loadContacts(userId);
  }

  loadContactProfile(userId: string): Promise<ProfileViewData> {
    return this.contactsService.loadContactProfile(userId);
  }

  saveContacts(
    userId: string,
    contacts: readonly ContactContracts.StoredContact[]
  ): Promise<ContactContracts.StoredContact[]> {
    return this.contactsService.saveContacts(userId, contacts);
  }

  deleteContact(userId: string, contactId: string): Promise<ContactContracts.StoredContact[]> {
    return this.contactsService.deleteContact(userId, contactId);
  }
}
