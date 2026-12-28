import { personalBlockBetween } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { Injectable, inject } from '@angular/core';

import type { StoredContact } from '../../../../contracts/accounts/contact.interface';
import type { ProfileViewData } from '../../../../contracts/accounts/profile.interface';
import { LocalContactsMapper, LocalProfileExperiencesMapper, WorkspaceUsersMapper } from '../../mappers';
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

  async loadContacts(userId: string): Promise<StoredContact[]> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalContactsService.CONTACTS_ROUTE),
      (async (): Promise<StoredContact[]> => {
        return LocalContactsMapper.cloneContacts(this.contactsRepository.queryContactRecordsByUser(userId));
      })()
    ]);
    return response;
  }

  async loadContactProfile(userId: string): Promise<ProfileViewData> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalContactsService.CONTACTS_ROUTE),
      (async (): Promise<ProfileViewData> => {
        const normalizedUserId = userId.trim();
        if (!normalizedUserId) {
          return this.emptyProfileViewData();
        }
        const record = this.usersRepository.queryUserById(normalizedUserId);
        const viewer = this.sessionService.activeUserId();
        const actor = viewer && this.usersRepository.queryUserById(viewer);
        if (!record || !actor || personalBlockBetween(actor, record)) {
          return this.emptyProfileViewData();
        }
        const user = WorkspaceUsersMapper.toDto(record);
        const owner = normalizedUserId === viewer;
        const friend = !!viewer && !owner && UserProfileState.isFriendOfActiveUser(normalizedUserId, viewer);
        const hidden = new Set<string>();
        if (user) {
          user.profileDetails = (user.profileDetails ?? []).map(group => ({
            ...group,
            rows: group.rows.filter(row => {
              const selectable = row.labelKey.startsWith('profile.details.')
                || ['profile.profession', 'profile.experience.workplace', 'profile.experience.school'].includes(row.labelKey);
              const visible = !selectable || owner || row.privacy === 'Public' || (friend && row.privacy === 'Friends');
              if (!visible) hidden.add(row.labelKey);
              return visible;
            })
          }));
        }
        return {
          user,
          experiences: LocalProfileExperiencesMapper.cloneEntries(
            this.profileExperiencesRepository.queryUserExperienceRecords(normalizedUserId)
          ).filter(entry => !(entry.type === 'Workspace' && hidden.has('profile.experience.workplace')))
            .filter(entry => !(entry.type === 'School' && hidden.has('profile.experience.school'))),
          hiddenFields: [...hidden]
        };
      })()
    ]);
    return response;
  }

  async saveContacts(
    userId: string,
    contacts: readonly StoredContact[]
  ): Promise<StoredContact[]> {
    const savedContacts = this.contactsRepository.replaceContactRecordsForUser(
      userId,
      LocalContactsMapper.toStoredContacts(contacts)
    );
    await this.waitForRouteDelay(LocalContactsService.CONTACTS_ROUTE);
    return LocalContactsMapper.cloneContacts(savedContacts);
  }

  async deleteContact(userId: string, contactId: string): Promise<StoredContact[]> {
    return this.withRouteDelay(LocalContactsService.CONTACTS_ROUTE, async (): Promise<StoredContact[]> => {
      const savedContacts = this.contactsRepository.deleteContactRecord(userId, contactId);
      return LocalContactsMapper.cloneContacts(savedContacts);
    });
  }

  private emptyProfileViewData(): ProfileViewData {
    return {
      user: null,
      experiences: []
    };
  }

}
