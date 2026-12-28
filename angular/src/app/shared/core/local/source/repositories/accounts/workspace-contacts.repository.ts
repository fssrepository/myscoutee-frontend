import { ContactChatAccessRepository } from '@fssrepository/myscoutee-base/app/shared/core/local/source/repositories/accounts/contacts.repository';
import { CONTACTS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/profile.entity';
import { Injectable, inject } from '@angular/core';

import type { StoredContact } from '../../../../contracts/accounts/contact.interface';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';

import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { WorkspaceNotificationsRepository } from '../notifications/workspace-notifications.repository';
import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import { LocalContactsMapper } from '../../mappers';
import { WorkspaceUsersRepository } from './workspace-users.repository';

@Injectable({
  providedIn: 'root'
})
export class WorkspaceContactsRepository extends ContactChatAccessRepository<WorkspaceMemorySchema> {
  protected readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  protected readonly notifications = inject(WorkspaceNotificationsRepository);
  private readonly users = inject(WorkspaceUsersRepository);

  queryContactRecordsByUser(userId: string): StoredContact[] {
    const normalizedUserId = this.users.accountId(userId);
    if (!normalizedUserId) {
      return [];
    }
    return LocalContactsMapper.cloneContacts(this.visibleContacts(userId));
  }

  private visibleContacts(userId: string): StoredContact[] {
    const rows = this.memoryDb.read()[CONTACTS_TABLE_NAME].byOwnerUserId[this.users.accountId(userId)] ?? [];
    return rows.filter(row => !this.users.isHiddenPeer(userId, row.userId || row.id));
  }

  refreshContactCounts(actor: string, peer: string): void {
    this.memoryDb.write(state => {
      const table = state[USERS_TABLE_NAME];
      const byId = { ...table.byId };
      for (const id of [actor, peer]) {
        const owner = this.users.accountId(id);
        const user = byId[owner];
        if (user) {
          byId[owner] = { ...user, activities: { ...user.activities, contacts: this.visibleContacts(id).length } };
        }
      }
      return { ...state, [USERS_TABLE_NAME]: { ...table, byId } };
    });
  }

  replaceContactRecordsForUser(
    userId: string,
    contacts: readonly StoredContact[],
    removeId?: string
  ): StoredContact[] {
    const normalizedUserId = this.users.accountId(userId);
    if (!normalizedUserId) {
      return [];
    }
    const hidden = (row: StoredContact) => this.users.isHiddenPeer(userId, row.userId || row.id);
    const contactRecords = LocalContactsMapper.cloneContacts(contacts.filter(row => !hidden(row)));
    this.memoryDb.write(state => {
      const table = state[CONTACTS_TABLE_NAME];
      const nextByOwnerUserId = { ...table.byOwnerUserId };
      const ownerUserIdSet = new Set(table.ownerUserIds);
      const retained = (table.byOwnerUserId[normalizedUserId] ?? []).filter(row => row.id !== removeId && hidden(row));
      if (contactRecords.length || retained.length) {
        nextByOwnerUserId[normalizedUserId] = [...contactRecords, ...retained];
        ownerUserIdSet.add(normalizedUserId);
      } else {
        delete nextByOwnerUserId[normalizedUserId];
        ownerUserIdSet.delete(normalizedUserId);
      }
      return {
        ...state,
        [USERS_TABLE_NAME]: { ...state[USERS_TABLE_NAME], byId: { ...state[USERS_TABLE_NAME].byId,
          ...(state[USERS_TABLE_NAME].byId[normalizedUserId] ? { [normalizedUserId]: {
            ...state[USERS_TABLE_NAME].byId[normalizedUserId], activities: {
              ...state[USERS_TABLE_NAME].byId[normalizedUserId].activities, contacts: contactRecords.length
            }
          } } : {}) } },
        [CONTACTS_TABLE_NAME]: {
          ...table,
          byOwnerUserId: nextByOwnerUserId,
          ownerUserIds: [...ownerUserIdSet]
        }
      };
    });
    return LocalContactsMapper.cloneContacts(contactRecords);
  }

  deleteContactRecord(userId: string, contactId: string): StoredContact[] {
    const normalizedContactId = contactId.trim();
    const nextContacts = this.queryContactRecordsByUser(userId)
      .filter(contact => contact.id !== normalizedContactId);
    return this.replaceContactRecordsForUser(userId, nextContacts, normalizedContactId);
  }
}
