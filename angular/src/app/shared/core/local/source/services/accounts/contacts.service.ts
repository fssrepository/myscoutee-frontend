import type { ContactChatAccessAction, ContactChatAccessSnapshot } from '../../../../contracts/accounts/contact.interface';
import { Injectable, inject } from '@angular/core';

import type { StoredContact } from '../../../../contracts/accounts/contact.interface';
import type { ProfileViewData } from '../../../../contracts/accounts/profile.interface';
import { LocalContactsMapper, LocalProfileExperiencesMapper, WorkspaceUsersMapper } from '../../mappers';
import { WorkspaceContactsRepository } from '../../repositories/accounts/workspace-contacts.repository';
import { LocalProfileExperiencesRepository } from '../../repositories/accounts/profile-experiences.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { UserProfileState } from '../../../../common/user-profile-state';

@Injectable({
  providedIn: 'root'
})
export class LocalContactsService extends LocalRouteDelayService {
  private static readonly CONTACTS_ROUTE = '/navigator/contacts';
  private readonly contactsRepository = inject(WorkspaceContactsRepository);
  private readonly profileExperiencesRepository = inject(LocalProfileExperiencesRepository);
  private readonly usersRepository = inject(WorkspaceUsersRepository);
  private readonly sessionService = inject(SessionService);

  async loadChatAccess(): Promise<ContactChatAccessSnapshot> {
    const actor = this.sessionService.activeUserId();
    await this.waitForRouteDelay(LocalContactsService.CONTACTS_ROUTE);
    if (!actor || actor !== this.sessionService.activeUserId()) throw new Error('Contact session changed.');
    return this.chatAccessSnapshot(actor);
  }

  async changeChatAccess(userId: string, action: ContactChatAccessAction, version?: number): Promise<ContactChatAccessSnapshot> {
    return this.withRouteDelay(LocalContactsService.CONTACTS_ROUTE, async (): Promise<ContactChatAccessSnapshot> => {
      const actor = this.sessionService.activeUserId();
      if (!actor || actor !== this.sessionService.activeUserId()) throw new Error('Contact session changed.');
      this.contactsRepository.changeChatAccess(actor, userId, action, version);
      await this.contactsRepository.flushToIndexedDb();
      return this.chatAccessSnapshot(actor);
    });
  }

  private chatAccessSnapshot(actor: string): ContactChatAccessSnapshot {
    return { records: this.contactsRepository.queryChatAccess(actor),
      contacts: this.contactsRepository.queryContactRecordsByUser(actor),
      pendingCount: this.usersRepository.queryUserById(actor)?.activities.contactRequestsPending ?? 0 };
  }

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
        const user = record ? WorkspaceUsersMapper.toDto(record) : null;
        const viewer = this.sessionService.activeUserId();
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
