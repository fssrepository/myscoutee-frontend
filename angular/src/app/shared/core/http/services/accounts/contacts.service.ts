import { ProfileExperiencesMapper } from '../../../base/mappers/accounts/profile-experiences.mapper';
import { ContactsMapper } from '../../../base/mappers/accounts/contacts.mapper';
import { Injectable } from '@angular/core';

import { HttpContactsService as SharedHttpContactsService } from '@fssrepository/myscoutee-base/app/shared/core/http/services/accounts/contacts.service';
import type { ProfileViewData } from '../../../contracts/accounts/profile.interface';
import type { UserDto } from '../../../contracts/accounts/workspace-user.interface';
import type * as ContactContracts from '../../../contracts/accounts/contact.interface';

interface ContactsSaveRequest {
  userId: string;
  contacts: ContactContracts.StoredContact[];
}

@Injectable({
  providedIn: 'root'
})
export class HttpContactsService extends SharedHttpContactsService {
  async loadContactProfile(userId: string): Promise<ProfileViewData> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return this.emptyProfileViewData();
    }
    const response = await this.http
      .get<Partial<ProfileViewData> | null>(
        `${this.apiBaseUrl}/navigator/contacts/${encodeURIComponent(normalizedUserId)}/profile`
      )
      .toPromise();
    return this.normalizeProfileView(response);
  }

  async saveContacts(
    userId: string,
    contacts: readonly ContactContracts.StoredContact[]
  ): Promise<ContactContracts.StoredContact[]> {
    const request: ContactsSaveRequest = {
      userId: userId.trim(),
      contacts: ContactsMapper.cloneContacts(contacts)
    };
    const response = await this.http
      .put<Array<Partial<ContactContracts.StoredContact>> | null>(`${this.apiBaseUrl}/navigator/contacts`, request)
      .toPromise();
    return ContactsMapper.toStoredContacts(response);
  }

  async deleteContact(userId: string, contactId: string): Promise<ContactContracts.StoredContact[]> {
    const response = await this.http
      .request<Array<Partial<ContactContracts.StoredContact>> | null>(
        'delete',
        `${this.apiBaseUrl}/navigator/contacts/${encodeURIComponent(contactId.trim())}`,
        { body: { userId: userId.trim() } }
      )
      .toPromise();
    return ContactsMapper.toStoredContacts(response);
  }

  private normalizeProfileView(value: Partial<ProfileViewData> | null | undefined): ProfileViewData {
    return {
      user: value?.user ? this.cloneUser(value.user) : null,
      experiences: ProfileExperiencesMapper.toEntries(Array.isArray(value?.experiences) ? value.experiences : []),
      hiddenFields: (value?.hiddenFields ?? []).filter(key => typeof key === 'string')
    };
  }

  private emptyProfileViewData(): ProfileViewData {
    return {
      user: null,
      experiences: []
    };
  }

  private cloneUser(user: UserDto): UserDto {
    return {
      ...user,
      languages: [...(user.languages ?? [])],
      images: [...(user.images ?? [])],
      profileDetails: (user.profileDetails ?? []).map(group => ({
        title: `${group.title ?? ''}`,
        rows: (group.rows ?? []).map(row => ({
          labelKey: `${row.labelKey ?? ''}`,
          value: `${row.value ?? ''}`,
          privacy: row.privacy,
          options: [...(row.options ?? [])]
        }))
      })),
      activities: {
        ...user.activities,
        event: user.activities?.event ? { ...user.activities.event } : undefined,
        asset: user.activities?.asset ? { ...user.activities.asset } : undefined,
        feedbackCounts: user.activities?.feedbackCounts ? { ...user.activities.feedbackCounts } : undefined
      }
    };
  }
}
