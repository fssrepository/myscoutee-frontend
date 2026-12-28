import { GroupWorkspaceContextService } from '../../../../base/services/groups/group-workspace-context.service';
import { DEFAULT_GAME_SETTINGS, type UserGameSettings } from '../../../../contracts/accounts/workspace-user.interface';
import { UsersRepository } from '@fssrepository/myscoutee-base/app/shared/core/local/source/repositories/accounts/users.repository';
import { COMMUNITY_GROUPS_TABLE_NAME } from '../../entity/groups/community-group.entity';
import { ACTIVITY_MEMBERS_TABLE_NAME } from '../../entity/common/activity.entity';
import { BASE_GROUP_IDS, groupType, type GroupType } from '../../../../contracts/groups/group-type';
import { USER_FILTER_PREFERENCES_TABLE_NAME, type UserFilterPreferencesRecord } from '../../entity/affinity/rate.entity';
import { USERS_TABLE_NAME, personalBlockBetween } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { type WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
import { CHAT_MESSAGES_TABLE_NAME, CHATS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import { Injectable, inject } from '@angular/core';

import type { UserSelectorRole, UserDto } from '../../../../contracts/accounts/workspace-user.interface';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { UserProfileState } from '../../../../common/user-profile-state';

import { WorkspaceUsersMapper } from '../../mappers/accounts/workspace-user.mapper';
import { LocalUserFilterPreferencesMapper } from '../../mappers/affinity/rate.mapper';
import { defaultUserGameFilterPreferences } from '../../../../contracts/common/activity.interface';
import { LocalRatesRepository } from '../affinity/rates.repository';

@Injectable({
  providedIn: 'root'
})
export class WorkspaceUsersRepository extends UsersRepository<WorkspaceUserRecord, UserDto, WorkspaceMemorySchema> {
  protected readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private readonly workspace = inject(GroupWorkspaceContextService);
  private readonly ratesRepository = inject(LocalRatesRepository);

  protected readonly mapper = WorkspaceUsersMapper;

  protected override matchesSelectorRole(user: WorkspaceUserRecord, role: UserSelectorRole): boolean {
    return !user.workspaceGroupId && super.matchesSelectorRole(user, role);
  }

  protected override isDemoAdmin(user: WorkspaceUserRecord): boolean {
    return user.admin === true
      || `${user.id ?? ''}`.trim().startsWith('admin-demo-')
      || `${user.hostTier ?? ''}`.trim().toLowerCase() === 'admin';
  }

  queryDemoBaseGroupTypes(accountIds: readonly string[]): Map<string, GroupType[]> {
    const state = this.memoryDb.read();
    const types = this.workspace.enabledTypes();
    const result = new Map<string, GroupType[]>(accountIds.map(id => [id, types.includes('dating') ? ['dating'] : []]));
    if (types.length === 1 && types[0] === 'dating') return result;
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
      if (!group?.policy.workspace || !types.includes(groupType(group.groupType)) || group.lifecycleStatus === 'deleted') continue;
      for (const id of members.idsByOwnerKey[`community:${baseId}`] ?? []) {
        const member = members.byId[id];
        if (member?.status === 'accepted' && profilesByGroup.get(baseId)?.has(member.userId))
          result.get(member.userId)?.push(groupType(group.groupType));
      }
    }
    return result;
  }

  queryVisibleUsers(viewerId: string): UserDto[] {
    const viewer = this.queryUserById(viewerId);
    if (!viewer) return [];
    return this.queryUserRecordsFromTable(USERS_TABLE_NAME)
      .filter(user => !personalBlockBetween(viewer, user))
      .map(user => WorkspaceUsersMapper.toDto(user));
  }

  isHiddenPeer(viewerId: string, userId: string): boolean {
    const viewer = this.queryUserById(viewerId);
    const peer = this.queryUserById(userId);
    return !!viewer && !!peer && personalBlockBetween(viewer, peer);
  }

  queryPaymentMembers(workspaceGroupId:string|null|undefined,currentUserId:string):UserDto[]{
    const users = this.memoryDb.read()[USERS_TABLE_NAME].byId;
    const viewer = users[currentUserId];
    if (!viewer) return [];
    return Object.values(users)
      .filter(u => !personalBlockBetween(viewer, u))
      .filter(u=>u.id!==currentUserId&&(u.workspaceGroupId??null)===(workspaceGroupId??null)&&!['deleted','blocked','inactive'].includes(u.profileStatus??''))
      .sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id)).map(u=>WorkspaceUsersMapper.toDto(u));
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

  updateInterfaceMode(id: string, interfaceMode: NonNullable<WorkspaceUserRecord['interfaceMode']>): void {
    this.updatePreferences(id, { interfaceMode });
  }

  updateGameSettings(id: string, gameSettings: UserGameSettings): void {
    this.updatePreferences(id, { gameSettings: { ...gameSettings } });
  }

  private updatePreferences(id: string, patch: Pick<WorkspaceUserRecord, 'interfaceMode' | 'gameSettings'>): void {
    this.memoryDb.write(state => {
      const table = state[USERS_TABLE_NAME];
      const profile = table.byId[id];
      if (!profile || (patch.gameSettings && profile.profileStatus !== 'public')) throw new Error('Profile unavailable.');
      return { ...state, [USERS_TABLE_NAME]: {
        ...table, byId: { ...table.byId, [id]: { ...profile, ...patch } }
      } };
    });
  }

  upsertUser(user: WorkspaceUserRecord): WorkspaceUserRecord {
    this.memoryDb.write(state => {
      const usersTable = state[USERS_TABLE_NAME];
      const exists = Object.prototype.hasOwnProperty.call(usersTable.byId, user.id);
      const previous = usersTable.byId[user.id];
      user = { ...user, interfaceMode: previous?.interfaceMode ?? 'lite',
        gameSettings: { ...(previous?.gameSettings ?? user.gameSettings ?? DEFAULT_GAME_SETTINGS) } };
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
              ...this.integrationFields(previous, user),
              blockedUserIds: previous?.blockedUserIds,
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
      })) as WorkspaceMemorySchema[typeof CHATS_TABLE_NAME]['byId'];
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
      })) as WorkspaceMemorySchema[typeof CHAT_MESSAGES_TABLE_NAME]['byId'];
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
    if (normalizedRaterId && !UserProfileState.isPublicGameProfile(rater)) return [];
    const users = this.queryUserRecordsFromTable(USERS_TABLE_NAME)
      .filter(user => !normalizedRaterId || (user.workspaceGroupId ?? null) === (rater?.workspaceGroupId ?? null))
      .filter(user => !rater || !personalBlockBetween(rater, user))
      .filter(user => UserProfileState.isPublicGameProfile(user))
      .map(user => WorkspaceUsersMapper.toDto(user));
    if (!normalizedRaterId) {
      return users;
    }
    const ratedUserIds = new Set(this.ratesRepository.queryRatedGameCardUserIds(normalizedRaterId, 'single'));
    return users
      .filter(user => user.id !== normalizedRaterId)
      .filter(user => !ratedUserIds.has(user.id));
  }
}
