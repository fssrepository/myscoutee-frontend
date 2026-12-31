import { personalBlockBetween } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { Injectable, inject } from '@angular/core';

import type { ActivityInviteCandidatesQuery } from '../../../../contracts/common/activity.interface';
import type { ActivityRateDTO } from '../../../../contracts/common/activity.interface';
import type { LocalActivityInviteCandidateRecord } from '../../mappers';
import { WorkspaceUsersMapper } from '../../mappers';
import { WorkspaceChatsRepository } from '../chat/workspace-chats.repository';
import { WorkspaceContactsRepository } from '../accounts/workspace-contacts.repository';
import { LocalActivityMembersRepository } from './activity-members.repository';
import { LocalRatesRepository } from '../affinity/rates.repository';
import { WorkspaceUsersRepository } from '../accounts/workspace-users.repository';

import type { WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
import type { ActivityMemberRecord } from '../../entity/common/activity.entity';

type Candidate = Omit<LocalActivityInviteCandidateRecord, 'user'> & { user: WorkspaceUserRecord };

export interface LocalActivityInviteCandidatesPage {
  items: LocalActivityInviteCandidateRecord[];
  total: number;
  page: number;
  pageSize: number;
}

@Injectable({
  providedIn: 'root'
})
export class LocalActivityInviteCandidatesRepository {
  private readonly usersRepository = inject(WorkspaceUsersRepository);
  private readonly ratesRepository = inject(LocalRatesRepository);
  private readonly chatsRepository = inject(WorkspaceChatsRepository);
  private readonly contactsRepository = inject(WorkspaceContactsRepository);
  private readonly activityMembersRepository = inject(LocalActivityMembersRepository);

  async queryCandidateRecords(
    query: ActivityInviteCandidatesQuery
  ): Promise<LocalActivityInviteCandidatesPage> {
    const activeUserId = query.activeUserId.trim();
    const ownerId = query.owner.ownerId.trim();
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const pageSize = Math.max(1, Math.min(100, Math.trunc(Number(query.pageSize) || 16)));
    if (!activeUserId || !ownerId) {
      return { items: [], total: 0, page, pageSize };
    }

    const activeUser = this.usersRepository.queryUserById(activeUserId);
    if (!activeUser) {
      return { items: [], total: 0, page, pageSize };
    }

    if (query.owner.ownerType === 'chat') {
      const excluded = new Set<string>([activeUserId]);
      if (ownerId !== activeUserId) {
        const room = this.chatsRepository.queryChatItemById(activeUserId, ownerId);
        if (!room || room.channelType !== 'contact' || !room.memberIds.includes(activeUserId))
          return this.toPage([], page, pageSize);
        for (const id of room.memberIds) excluded.add(id);
        for (const id of room.pendingMemberIds ?? []) excluded.add(id);
      }
      return this.metPage(query, activeUser, excluded, [], page, pageSize);
    }

    if (query.purpose === 'payment') {
      if (ownerId !== activeUserId || query.owner.ownerType !== 'asset')
        return this.toPage([], page, pageSize);
      const users = this.usersRepository.queryPaymentMembers(activeUser.workspaceGroupId, activeUserId);
      const start = page * pageSize;
      const items = users
        .slice(start, start + pageSize)
        .map(user => ({ user, metAtIso: '', metWhere: '', userRateAffinity: 0 }));
      return { items, total: users.length, page, pageSize };
    }
    const records = this.activityMembersRepository.peekRecordsByOwner({
      ownerType: query.owner.ownerType,
      ownerId
    });
    const excluded = new Set(query.existingMemberUserIds.map(id => id.trim()));
    excluded.add(activeUserId);
    const candidates: Candidate[] = [];
    const addMember = (userId: string, record?: ActivityMemberRecord, fallback = 'Pending invitation') => {
      const user = this.usersRepository.queryUserById(userId);
      if (!user || personalBlockBetween(activeUser, user)) return;
      excluded.add(userId);
      candidates.push({
        user,
        metAtIso: record?.actionAtIso || record?.metAtIso || new Date().toISOString(),
        metWhere: record?.metWhere || query.owner.title || fallback,
        userRateAffinity: 0
      });
    };
    const parent = query.parentOwner;
    if (query.owner.ownerType !== 'event' && parent?.ownerId.trim()) {
      const pending = new Map<string, ActivityMemberRecord | undefined>();
      query.pendingInviteUserIds.forEach(id => pending.set(id.trim(), undefined));
      pending.delete('');
      pending.delete(activeUserId);
      if (pending.size) {
        for (const record of records) {
          const id = record.userId.trim();
          if (pending.has(id) && !pending.get(id)) pending.set(id, record);
        }
      }
      pending.forEach((record, id) => addMember(id, record));
      const accepted = this.activityMembersRepository
        .peekRecordsByOwner({
          ownerType: parent.ownerType,
          ownerId: parent.ownerId.trim()
        })
        .filter(record => record.status === 'accepted' && !excluded.has(record.userId.trim()));
      accepted.sort(
        (a, b) =>
          UiDateUtils.toSortableDate(b.actionAtIso) - UiDateUtils.toSortableDate(a.actionAtIso) ||
          a.userId.localeCompare(b.userId)
      );
      accepted.forEach(record => addMember(record.userId.trim(), record, 'Parent member'));
      return this.toPage(candidates, page, pageSize);
    }

    const conflicts =
      query.owner.ownerType === 'event'
        ? this.activityMembersRepository.eventInviteConflict(records)
        : undefined;
    records
      .filter(
        record =>
          record.status === 'pending' &&
          record.userId.trim() !== activeUserId &&
          (query.owner.ownerType !== 'community' || record.requestKind === 'invite')
      )
      .sort(
        (a, b) =>
          UiDateUtils.toSortableDate(b.actionAtIso || b.metAtIso) -
          UiDateUtils.toSortableDate(a.actionAtIso || a.metAtIso)
      )
      .forEach(record => addMember(record.userId.trim(), record));

    if (query.owner.ownerType === 'asset') {
      for (const contact of this.contactsRepository.queryContactRecordsByUser(activeUserId)) {
        const id = (contact.userId || contact.id || '').trim();
        if (id) excluded.add(id);
      }
    }
    return this.metPage(query, activeUser, excluded, candidates, page, pageSize, conflicts);
  }

  private metPage(
    query: ActivityInviteCandidatesQuery,
    activeUser: WorkspaceUserRecord,
    excluded: Set<string>,
    pending: Candidate[],
    page: number,
    pageSize: number,
    conflicts?: (id: string) => boolean
  ): LocalActivityInviteCandidatesPage {
    const latest = new Map<string, { at: number; item: ActivityRateDTO; affinity: number }>();
    const items = this.ratesRepository.queryMetRateItems(activeUser.id);
    const now = Date.now();
    for (const item of items) {
      const id = item.userId?.trim();
      if (!id || excluded.has(id)) continue;
      const at = item.happenedAt?.trim() ? UiDateUtils.toSortableDate(item.happenedAt.trim()) : now;
      if (at > now) continue;
      const previous = latest.get(id);
      const affinity = this.normalizeRateItemAffinity(item);
      if (!previous || at > previous.at || (at === previous.at && affinity > previous.affinity)) {
        latest.set(id, { at, item, affinity });
      }
    }
    const candidates = conflicts ? pending.filter(row => !conflicts(row.user.id)) : pending;
    const relevant = query.sort === 'relevant';
    const met = [...latest.entries()].sort(([, a], [, b]) =>
      relevant ? b.affinity - a.affinity || b.at - a.at : b.at - a.at || b.affinity - a.affinity
    );
    for (const [id, { item, affinity }] of met) {
      if (conflicts?.(id)) continue;
      const user = this.usersRepository.queryUserById(id);
      if (user && !personalBlockBetween(activeUser, user))
        candidates.push({
          user,
          metAtIso: item.happenedAt?.trim() || new Date(now).toISOString(),
          metWhere: item.eventName?.trim() || 'Met on MyScoutee',
          userRateAffinity: affinity
        });
    }
    return this.toPage(candidates, page, pageSize);
  }

  private toPage(
    candidates: readonly Candidate[],
    page: number,
    pageSize: number
  ): LocalActivityInviteCandidatesPage {
    const start = page * pageSize;
    return {
      items: candidates
        .slice(start, start + pageSize)
        .map(row => ({ ...row, user: WorkspaceUsersMapper.toDto(row.user) })),
      total: candidates.length,
      page,
      pageSize
    };
  }

  private normalizeRateItemAffinity(item: ActivityRateDTO): number {
    const scoreGiven = Number.isFinite(Number(item.scoreGiven)) ? Math.max(0, Number(item.scoreGiven)) : 0;
    const scoreReceived = Number.isFinite(Number(item.scoreReceived))
      ? Math.max(0, Number(item.scoreReceived))
      : 0;
    const score =
      scoreGiven > 0 && scoreReceived > 0
        ? (2 * scoreGiven * scoreReceived) / (scoreGiven + scoreReceived)
        : scoreGiven > 0
          ? scoreGiven
          : scoreReceived > 0
            ? scoreReceived
            : 5;
    return Math.max(40, Math.min(100, Math.round(score * 10)));
  }
}
