import { CONTACTS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/profile.entity';
import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { ContactsMapper } from '../../../../base/mappers/accounts/contacts.mapper';

import type { StoredContact } from '../../../../contracts/accounts/contact.interface';

const DEMO_CONTACT_OWNER_USER_ID = 'bf057de7c586eede7e84bdc7';
const DEMO_CONTACT_UPDATED_AT_ISO = '2026-05-04T00:00:00Z';
const DEMO_CONTACTS: Pick<StoredContact, 'userId' | 'createdAtIso' | 'methods'>[] = [
  { userId: 'b29df68956f3fe15e04558de', createdAtIso: '2026-04-22T08:15:00Z', methods: [
    { id: 'kb-phone', type: 'phone', value: '+1 312 555 0184' },
    { id: 'kb-email', type: 'email', value: 'balazs.kiss@example.com' }
  ] },
  { userId: '9f3b3f085e23af6c89dbc432', createdAtIso: '2026-04-24T10:30:00Z', methods: [
    { id: 'ne-instagram', type: 'instagram', value: 'eszter.groups' },
    { id: 'ne-telegram', type: 'telegram', value: '@eszter_groups' }
  ] },
  { userId: '1b1c70be2349b3359a8f6f94', createdAtIso: '2026-04-29T17:45:00Z', methods: [
    { id: 'ms-whatsapp', type: 'whatsapp', value: '+1 619 555 0142' },
    { id: 'ms-linkedin', type: 'linkedin', value: 'https://www.linkedin.com/in/maya-stone-demo' }
  ] },
];

@Injectable({
  providedIn: 'root'
})
export class SeedContactsRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  seedDefaultContacts(): boolean {
    const ownerUserId = DEMO_CONTACT_OWNER_USER_ID;
    const state = this.memoryDb.read();
    const table = state[CONTACTS_TABLE_NAME];
    if ((table.byOwnerUserId[ownerUserId] ?? []).length > 0) {
      return false;
    }
    const rows: Partial<StoredContact>[] = [];
    for (const seed of DEMO_CONTACTS) {
      const user = state.users.byId[seed.userId];
      if (!user || user.workspaceGroupId) continue;
      rows.push({
        ...seed, name: user.name, initials: user.initials, gender: user.gender, city: user.city,
        avatarUrl: user.images?.[0], headline: user.headline ?? user.statusText, updatedAtIso: DEMO_CONTACT_UPDATED_AT_ISO
      });
    }
    const contacts = ContactsMapper.toStoredContacts(rows);
    if (contacts.length === 0) {
      return false;
    }
    this.memoryDb.write(state => {
      const current = state[CONTACTS_TABLE_NAME];
      return {
        ...state,
        [CONTACTS_TABLE_NAME]: {
          ...current,
          byOwnerUserId: {
            ...current.byOwnerUserId,
            [ownerUserId]: contacts
          },
          ownerUserIds: [...new Set([...current.ownerUserIds, ownerUserId])]
        }
      };
    });
    return true;
  }
}
