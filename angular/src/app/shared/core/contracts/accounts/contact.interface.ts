import type * as UserContracts from './workspace-user.interface';
import type { ContactMethodType, ContactMethodDraft, ContactChatAccess } from '@fssrepository/myscoutee-base/app/shared/core/contracts/accounts/contact.interface';

export type {
  ContactMethodType, ContactMethodDraft, StoredContact, ContactChatAccessStatus,
  ContactChatAccessAction, ContactChatAccess, ContactChatAccessSnapshot
} from '@fssrepository/myscoutee-base/app/shared/core/contracts/accounts/contact.interface';

export interface ContactMethodOption {
  value: ContactMethodType;
  label: string;
  icon: string;
  placeholder: string;
  helpText: string;
  inputType: 'text' | 'tel' | 'email' | 'url';
  inputMode: 'text' | 'tel' | 'email' | 'url';
  autocomplete: string;
  actionLabel: string;
  openBehavior: 'same-tab' | 'new-tab';
}

export interface ContactMethodItem extends ContactMethodDraft {
  label: string;
  icon: string;
  displayValue: string;
  menuLabel: string;
  href: string;
  openBehavior: 'same-tab' | 'new-tab';
}

export interface ContactListItem {
  chatAccess?: ContactChatAccess;
  saved?: boolean;
  id: string;
  userId: string;
  name: string;
  initials: string;
  gender: UserContracts.UserDto['gender'];
  city: string;
  avatarUrl: string;
  headline: string;
  groupLabel: string;
  methodCount: number;
  methodCountLabel: string;
  methods: ContactMethodItem[];
  updatedAtIso: string;
  searchText: string;
}

export interface ContactFormValue {
  id: string;
  userId: string;
  name: string;
  initials: string;
  gender: UserContracts.UserDto['gender'];
  city: string;
  avatarUrl: string;
  headline: string;
  methods: ContactMethodDraft[];
}

export interface ContactListFilters {
  search?: string;
  refreshToken?: number;
}
