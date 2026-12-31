import { ContactChatAccessRepository } from '@fssrepository/myscoutee-base/app/shared/core/local/source/repositories/accounts/contacts.repository';
import { CONTACTS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/profile.entity';
import { Injectable, inject } from '@angular/core';

import type { StoredContact } from '../../../../contracts/accounts/contact.interface';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';

import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { WorkspaceNotificationsRepository } from '../notifications/workspace-notifications.repository';
import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import { ContactsMapper } from '../../../../base/mappers/accounts/contacts.mapper';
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
    return ContactsMapper.cloneContacts(this.visibleContacts(userId, normalizedUserId));
  }

  private visibleContacts(userId: string, owner: string, rows = this.memoryDb.read()[CONTACTS_TABLE_NAME].byOwnerUserId[owner] ?? []): StoredContact[] {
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
          byId[owner] = { ...user, activities: { ...user.activities, contacts: this.visibleContacts(id, owner).length } };
        }
      }
      return { ...state, [USERS_TABLE_NAME]: { ...table, byId } };
    });
  }

  replaceContactRecordsForUser(
    userId: string,
    contacts: readonly StoredContact[]
  ): StoredContact[] {
    const normalizedUserId = this.users.accountId(userId);
    if (!normalizedUserId) {
      return [];
    }
    const hidden = (row: StoredContact) => this.users.isHiddenPeer(userId, row.userId || row.id);
    const contactRecords = ContactsMapper.cloneContacts(contacts.filter(row => !hidden(row)));
    const existing = this.memoryDb.read()[CONTACTS_TABLE_NAME].byOwnerUserId[normalizedUserId] ?? [];
    const retained = existing.filter(hidden);
    this.writeContacts(normalizedUserId, [...contactRecords, ...retained], contactRecords.length);
    return ContactsMapper.cloneContacts(contactRecords);
  }

  private writeContacts(normalizedUserId: string, rows: StoredContact[], visibleCount: number): void {
    this.memoryDb.write(state => {
      const table = state[CONTACTS_TABLE_NAME];
      const nextByOwnerUserId = { ...table.byOwnerUserId };
      const ownerUserIdSet = new Set(table.ownerUserIds);
      if (rows.length) {
        nextByOwnerUserId[normalizedUserId] = rows;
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
              ...state[USERS_TABLE_NAME].byId[normalizedUserId].activities, contacts: visibleCount
            }
          } } : {}) } },
        [CONTACTS_TABLE_NAME]: {
          ...table,
          byOwnerUserId: nextByOwnerUserId,
          ownerUserIds: [...ownerUserIdSet]
        }
      };
    });
  }

  deleteContactRecord(userId: string, contactId: string): StoredContact[] {
    const owner = this.users.accountId(userId);
    if (!owner) return [];
    const id = contactId.trim();
    const existing = this.memoryDb.read()[CONTACTS_TABLE_NAME].byOwnerUserId[owner] ?? [];
    const rows = existing.filter(row => row.id !== id);
    const visible = this.visibleContacts(userId, owner, rows);
    this.writeContacts(owner, rows, visible.length);
    return ContactsMapper.cloneContacts(visible);
  }
}
