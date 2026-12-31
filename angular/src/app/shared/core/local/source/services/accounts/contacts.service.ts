import { personalBlockBetween } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { Injectable, inject } from '@angular/core';

import type { StoredContact } from '../../../../contracts/accounts/contact.interface';
import type { ProfileViewData } from '../../../../contracts/accounts/profile.interface';
import { ContactsMapper } from '../../../../base/mappers/accounts/contacts.mapper';
import { WorkspaceUsersMapper } from '../../mappers/accounts/workspace-user.mapper';
import { WorkspaceChatsRepository } from '../../repositories/chat/workspace-chats.repository';
import { WorkspaceContactsRepository } from '../../repositories/accounts/workspace-contacts.repository';
import { LocalProfileExperiencesRepository } from '../../repositories/accounts/profile-experiences.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalChatAccess } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/accounts/contacts.service';
import { UserProfileState } from '../../../../common/user-profile-state';

@Injectable({
  providedIn: 'root'
})
export class LocalContactsService extends LocalChatAccess {
  protected readonly chatsRepository = inject(WorkspaceChatsRepository);
  protected readonly contactsRepository = inject(WorkspaceContactsRepository);
  private readonly profileExperiencesRepository = inject(LocalProfileExperiencesRepository);
  protected readonly usersRepository = inject(WorkspaceUsersRepository);

  loadContactProfile(userId: string): Promise<ProfileViewData> {
    return this.withRouteDelay(LocalContactsService.CONTACTS_ROUTE, async () => {
      const target = userId.trim();
      if (!target) return this.emptyProfileViewData();
      const record = this.usersRepository.queryUserById(target);
      const viewer = this.sessionService.activeUserId();
      const actor = viewer && this.usersRepository.queryUserById(viewer);
      if (!record || !actor || personalBlockBetween(actor, record)) return this.emptyProfileViewData();

      const user = WorkspaceUsersMapper.toDto(record);
      const owner = target === viewer;
      const friend = !owner && UserProfileState.isFriendOfActiveUser(target, viewer);
      const hidden = new Set<string>();
      for (const group of user.profileDetails ?? []) {
        group.rows = group.rows.filter(row => {
          const selectable = row.labelKey.startsWith('profile.details.')
            || ['profile.profession', 'profile.experience.workplace', 'profile.experience.school'].includes(row.labelKey);
          if (!selectable || owner || row.privacy === 'Public' || (friend && row.privacy === 'Friends')) return true;
          hidden.add(row.labelKey);
          return false;
        });
      }
      const entries = this.profileExperiencesRepository.queryUserExperienceRecords(target);
      return {
        user,
        experiences: entries.filter(entry =>
          !(entry.type === 'Workspace' && hidden.has('profile.experience.workplace'))
          && !(entry.type === 'School' && hidden.has('profile.experience.school'))),
        hiddenFields: [...hidden]
      };
    });
  }

  saveContacts(userId: string, contacts: readonly StoredContact[]): Promise<StoredContact[]> {
    return this.withRouteDelay(LocalContactsService.CONTACTS_ROUTE, async () =>
      this.contactsRepository.replaceContactRecordsForUser(userId, ContactsMapper.toStoredContacts(contacts)));
  }

  deleteContact(userId: string, contactId: string): Promise<StoredContact[]> {
    return this.withRouteDelay(LocalContactsService.CONTACTS_ROUTE, async () =>
      this.contactsRepository.deleteContactRecord(userId, contactId));
  }

  private emptyProfileViewData(): ProfileViewData {
    return {
      user: null,
      experiences: []
    };
  }

}
