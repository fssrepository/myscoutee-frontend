import { CONTACTS_TABLE_NAME, type ContactsRecordCollection as SharedContacts } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/profile.entity';
import type { StoredContact } from '../../../../contracts/accounts/contact.interface';
import type { ExperienceEntry } from '../../../../contracts/accounts/profile.interface';
import { APP_INDEXED_DB_KEYS } from '../../../../common/product-storage';

export const PROFILE_EXPERIENCES_TABLE_NAME = APP_INDEXED_DB_KEYS.profileExperiences;

export interface ContactsRecordCollection extends SharedContacts {
  byOwnerUserId: Record<string, StoredContact[]>;
  ownerUserIds: string[];
}

export type ContactsMemorySchema = Record<typeof CONTACTS_TABLE_NAME, ContactsRecordCollection>;

export interface ProfileExperiencesRecordCollection {
  byUserId: Record<string, ExperienceEntry[]>;
  userIds: string[];
}

export type ProfileExperiencesMemorySchema = Record<
  typeof PROFILE_EXPERIENCES_TABLE_NAME,
  ProfileExperiencesRecordCollection
>;
