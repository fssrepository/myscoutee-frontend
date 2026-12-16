import { COMMUNITY_GROUPS_TABLE_NAME } from '../../entity/groups/community-group.entity';
import { ACTIVITY_MEMBERS_TABLE_NAME } from '../../entity/common/activity.entity';
import { BASE_GROUP_IDS, groupType, type GroupType } from '../../../../contracts/groups/group-type';
import { USER_FILTER_PREFERENCES_TABLE_NAME, type UserFilterPreferencesRecord } from '../../entity/affinity/rate.entity';
import { USERS_TABLE_NAME, type UserRecord } from '../../entity/accounts/user.entity';
import { CHAT_MESSAGES_TABLE_NAME, CHATS_TABLE_NAME } from '../../entity/chat/chat.entity';
import type { AppMemorySchema } from '../../../common/memory.schema';
import { computed, Injectable, inject } from '@angular/core';

import type { UserSelectorRole, UserDto } from '../../../../contracts/accounts/user.interface';

import { LocalMemoryDb } from '../../../../common/app.db';
import { UserProfileState } from '../../../../common/user-profile-state';
import { hasOperatorRole } from '../../../../common/user-role';


import { LocalUsersMapper } from '../../mappers/accounts/user.mapper';
import { LocalUserFilterPreferencesMapper } from '../../mappers/affinity/rate.mapper';
import { defaultUserGameFilterPreferences } from '../../../../contracts/common/activity.interface';
import { LocalRatesRepository } from '../affinity/rates.repository';

@Injectable({
  providedIn: 'root'
})
export class LocalUsersRepository {
  private readonly memoryDb = inject(LocalMemoryDb);
  private readonly ratesRepository = inject(LocalRatesRepository);

  readonly usersTable = computed(() => this.memoryDb.read()[USERS_TABLE_NAME]);
  readonly demoUsers = computed(() => this.queryAvailableDemoUsers());

  async whenReady(): Promise<void> {
    await this.memoryDb.whenReady();
  }

  async flushToIndexedDb(): Promise<void> {
    await this.memoryDb.flushToIndexedDb();
  }

  queryAvailableDemoUsers(selectorRole: UserSelectorRole = 'member'): UserRecord[] {
    return this.queryUserRecordsFromTable(USERS_TABLE_NAME)
      .filter(user => !user.workspaceGroupId && this.matchesSelectorRole(user, selectorRole))
      .sort((left, right) => this.compareSelectableDemoUsers(left, right));
  }

  queryDemoBaseGroupTypes(accountIds: readonly string[]): Map<string, GroupType[]> {
    const state = this.memoryDb.read();
    const result = new Map<string, GroupType[]>(accountIds.map(id => [id, ['dating']]));
    const profilesByGroup = new Map<string, Set<string>>();
    for (const id of state[USERS_TABLE_NAME].ids) {
      const user = state[USERS_TABLE_NAME].byId[id];
      if (!user?.workspaceGroupId || !user.accountUserId) continue;
      const accounts = profilesByGroup.get(user.workspaceGroupId) ?? new Set<string>();
      accounts.add(user.accountUserId); profilesByGroup.set(user.workspaceGroupId, accounts);
    }
    const members = state[ACTIVITY_MEMBERS_TABLE_NAME];
    for (const baseId of BASE_GROUP_IDS) {
      const group = state[COMMUNITY_GROUPS_TABLE_NAME].byId[baseId];
      if (!group?.policy.workspace || group.lifecycleStatus === 'deleted') continue;
      for (const id of members.idsByOwnerKey[`community:${baseId}`] ?? []) {
        const member = members.byId[id];
        if (member?.status === 'accepted' && profilesByGroup.get(baseId)?.has(member.userId))
          result.get(member.userId)?.push(groupType(group.groupType));
      }
    }
    return result;
  }

  private matchesSelectorRole(user: UserRecord, selectorRole: UserSelectorRole): boolean {
    const adminUser = user.admin === true
      || `${user.id ?? ''}`.trim().startsWith('admin-demo-')
      || `${user.hostTier ?? ''}`.trim().toLowerCase() === 'admin';
    const operatorUser = hasOperatorRole(user);
    if (selectorRole === 'admin') {
      return adminUser;
    }
    if (selectorRole === 'operator') {
      return operatorUser;
    }
    return !adminUser && !operatorUser;
  }

  private compareSelectableDemoUsers(left: UserRecord, right: UserRecord): number {
    const nameDelta = this.demoSelectorSortText(left.name, left.id)
      .localeCompare(this.demoSelectorSortText(right.name, right.id), 'en', { sensitivity: 'base' });
    if (nameDelta !== 0) {
      return nameDelta;
    }
    return `${left.id ?? ''}`.trim()
      .localeCompare(`${right.id ?? ''}`.trim(), 'en', { sensitivity: 'base' });
  }

  private demoSelectorSortText(name: string | null | undefined, userId: string | null | undefined): string {
    return `${name ?? ''}`.trim() || `${userId ?? ''}`.trim();
  }

  queryPaymentMembers(workspaceGroupId:string|null|undefined,currentUserId:string):UserDto[]{
    return Object.values(this.memoryDb.read()[USERS_TABLE_NAME].byId)
      .filter(u=>u.id!==currentUserId&&(u.workspaceGroupId??null)===(workspaceGroupId??null)&&!['deleted','blocked','inactive'].includes(u.profileStatus??''))
      .sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id)).map(u=>LocalUsersMapper.toDto(u));
  }
  queryAllUsers(): UserDto[] {
    return this.queryUsersFromTable(USERS_TABLE_NAME);
  }

  queryUserById(userId: string): UserRecord | null {
    const user = this.memoryDb.read()[USERS_TABLE_NAME].byId[userId];
    if (!user) {
      return null;
    }
    return user;
  }

  accountId(userId: string): string {
    const id = userId.trim();
    return this.queryUserById(id)?.accountUserId ?? id;
  }

  async selectWorkspace(accountId: string, groupId: string | null): Promise<void> {
    const previousGroupId = this.queryUserById(accountId)?.activeWorkspaceGroupId ?? null;
    this.memoryDb.write(state => {
      const table = state[USERS_TABLE_NAME];
      const account = table.byId[accountId];
      if (!account || account.workspaceGroupId) throw new Error('Account not found');
      return { ...state, [USERS_TABLE_NAME]: { ...table, byId: { ...table.byId,
        [accountId]: { ...account, activeWorkspaceGroupId: groupId }
      } } };
    });
    try {
      await this.flushToIndexedDb();
    } catch (error) {
      this.memoryDb.write(state => {
        const table = state[USERS_TABLE_NAME];
        const account = table.byId[accountId];
        if (!account || account.activeWorkspaceGroupId !== groupId) return state;
        return { ...state, [USERS_TABLE_NAME]: { ...table, byId: { ...table.byId,
          [accountId]: { ...account, activeWorkspaceGroupId: previousGroupId }
        } } };
      });
      throw error;
    }
  }

  updateInterfaceMode(id: string, interfaceMode: NonNullable<UserRecord['interfaceMode']>): void {
    this.memoryDb.write(state => {
      const table = state[USERS_TABLE_NAME];
      const profile = table.byId[id];
      if (!profile) throw new Error('Profile not found.');
      return { ...state, [USERS_TABLE_NAME]: {
        ...table, byId: { ...table.byId, [id]: { ...profile, interfaceMode } }
      } };
    });
  }

  upsertUser(user: UserRecord): UserRecord {
    this.memoryDb.write(state => {
      const usersTable = state[USERS_TABLE_NAME];
      const exists = Object.prototype.hasOwnProperty.call(usersTable.byId, user.id);
      const previous = usersTable.byId[user.id];
      user = { ...user, interfaceMode: previous?.interfaceMode ?? 'lite' };
      const account = user.accountUserId ? usersTable.byId[user.accountUserId] : null;
      const partitionKey = previous?.partitionKey || account?.partitionKey || user.partitionKey;
      if (partitionKey) {
        user = { ...user, partitionKey,
          ...(account && !exists ? { locationCoordinates: account.locationCoordinates, city: account.city } : {}) };
      }
      const workspaceGroupId = usersTable.byId[user.id]?.workspaceGroupId ?? user.workspaceGroupId;
      const policy = workspaceGroupId ? state.communityGroups.byId[workspaceGroupId]?.policy : null;
      if (policy?.enabled && user.profileDetails) user = { ...user, profileDetails: user.profileDetails.map(section => ({
        ...section, rows: section.rows.map(row => policy.requiredFields.includes(row.labelKey) ? { ...row, privacy: 'Public' } : row)
      })) };
      return {
        ...state,
        ...(!exists && !state[USER_FILTER_PREFERENCES_TABLE_NAME].byId[user.id] ? {
          [USER_FILTER_PREFERENCES_TABLE_NAME]: {
            byId: {
              ...state[USER_FILTER_PREFERENCES_TABLE_NAME].byId,
              [user.id]: LocalUserFilterPreferencesMapper.toRecord(defaultUserGameFilterPreferences(user.gender))
            },
            ids: [...state[USER_FILTER_PREFERENCES_TABLE_NAME].ids, user.id]
          }
        } : {}),
        [USERS_TABLE_NAME]: {
          byId: {
            ...usersTable.byId,
            [user.id]: { ...user,
              integrationAccess: usersTable.byId[user.id]?.integrationAccess ?? user.integrationAccess,
              activeWorkspaceGroupId: usersTable.byId[user.id]?.activeWorkspaceGroupId,
              workspaceGroupId: usersTable.byId[user.id]?.workspaceGroupId ?? user.workspaceGroupId,
              accountUserId: usersTable.byId[user.id]?.accountUserId ?? user.accountUserId, devices: usersTable.byId[user.id]?.devices,
              affiliateCode: usersTable.byId[user.id]?.affiliateCode,
              affiliateRegistrations: usersTable.byId[user.id]?.affiliateRegistrations,
              affiliateReferrerUserId: usersTable.byId[user.id]?.affiliateReferrerUserId,
              affiliateRevenue: usersTable.byId[user.id]?.affiliateRevenue,
              affiliatePayments: usersTable.byId[user.id]?.affiliatePayments }
          },
          ids: exists ? [...usersTable.ids] : [...usersTable.ids, user.id]
        }
      };
    });
    return user;
  }

  purgeUser(userId: string): void {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return;
    }
    this.memoryDb.write(state => {
      const usersTable = state[USERS_TABLE_NAME];
      const { [normalizedUserId]: _removedUser, ...nextUsersById } = usersTable.byId;
      const chatsTable = state[CHATS_TABLE_NAME];
      const nextChatsById = Object.fromEntries(chatsTable.ids.map(id => {
        const record = chatsTable.byId[id];
        if (!record) {
          return [id, record];
        }
        return [id, {
          ...record,
          memberIds: (record.memberIds ?? []).filter(memberId => memberId !== normalizedUserId)
        }];
      })) as AppMemorySchema[typeof CHATS_TABLE_NAME]['byId'];
      const messagesTable = state[CHAT_MESSAGES_TABLE_NAME];
      const nextMessagesById = Object.fromEntries(messagesTable.ids.map(id => {
        const message = messagesTable.byId[id];
        if (!message || message.senderAvatar?.userId !== normalizedUserId) {
          return [id, message];
        }
        return [id, {
          ...message,
          senderName: 'Deleted user',
          senderAvatar: {
            ...message.senderAvatar,
            initials: this.deletedUserInitials(normalizedUserId)
          }
        }];
      })) as AppMemorySchema[typeof CHAT_MESSAGES_TABLE_NAME]['byId'];
      return {
        ...state,
        [USERS_TABLE_NAME]: {
          byId: nextUsersById,
          ids: usersTable.ids.filter(id => id !== normalizedUserId)
        },
        [CHATS_TABLE_NAME]: {
          ...chatsTable,
          byId: nextChatsById
        },
        [CHAT_MESSAGES_TABLE_NAME]: {
          ...messagesTable,
          byId: nextMessagesById
        }
      };
    });
  }

  private deletedUserInitials(userId: string): string {
    const hash = [...userId].reduce((total, char) => total + char.charCodeAt(0), 0);
    return `D${(hash % 9) + 1}`;
  }

  queryUserFilterPreferences(userId: string): UserFilterPreferencesRecord | null {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return null;
    }
    const table = this.memoryDb.read()[USER_FILTER_PREFERENCES_TABLE_NAME];
    return table.byId[normalizedUserId] ?? null;
  }

  upsertUserFilterPreferences(userId: string, preferences: UserFilterPreferencesRecord): void {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return;
    }
    this.memoryDb.write(state => {
      const table = state[USER_FILTER_PREFERENCES_TABLE_NAME];
      const exists = Object.prototype.hasOwnProperty.call(table.byId, normalizedUserId);
      return {
        ...state,
        [USER_FILTER_PREFERENCES_TABLE_NAME]: {
          byId: {
            ...table.byId,
            [normalizedUserId]: { ...table.byId[normalizedUserId], ...preferences }
          },
          ids: exists ? [...table.ids] : [...table.ids, normalizedUserId]
        }
      };
    });
  }

  queryGameStackUsers(raterUserId?: string): UserDto[] {
    const normalizedRaterId = raterUserId?.trim() ?? '';
    const rater = normalizedRaterId ? this.queryUserById(normalizedRaterId) : null;
    if (normalizedRaterId && !rater) return [];
    const users = this.queryUserRecordsFromTable(USERS_TABLE_NAME)
      .filter(user => !normalizedRaterId || (user.workspaceGroupId ?? null) === (rater?.workspaceGroupId ?? null))
      .filter(user => UserProfileState.isPublicGameProfile(user))
      .map(user => LocalUsersMapper.toDto(user));
    if (!normalizedRaterId) {
      return users;
    }
    const ratedUserIds = new Set(this.ratesRepository.queryRatedGameCardUserIds(normalizedRaterId, 'single'));
    return users
      .filter(user => user.id !== normalizedRaterId)
      .filter(user => !ratedUserIds.has(user.id));
  }

  private queryUsersFromTable(tableName: typeof USERS_TABLE_NAME): UserDto[] {
    return this.queryUserRecordsFromTable(tableName)
      .map(user => LocalUsersMapper.toDto(user));
  }

  private queryUserRecordsFromTable(tableName: typeof USERS_TABLE_NAME): UserRecord[] {
    const users = this.memoryDb.read()[tableName];
    return users.ids
      .map(id => users.byId[id])
      .filter((user): user is UserRecord => Boolean(user));
  }

}
