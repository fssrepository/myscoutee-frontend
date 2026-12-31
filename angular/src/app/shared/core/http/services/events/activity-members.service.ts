import { requestWithAbort } from '@fssrepository/myscoutee-base/app/shared/core/http/request-lifecycle';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

import { environment } from '../../../../../../environments/environment';
import type {
  ActivityMemberActionResultDTO,
  ActivityMembersInviteResultDTO,
  ActivityMemberCounts,
  ActivityMemberOwnerRef,
  ActivityMemberSyncKnownItemDTO,
  ActivityMembersQueryOptions,
  ActivityMembersSyncResultDTO,
  ActivityMembersSummaryDto
} from '../../../contracts/common/activity.interface';
import type * as ActivityContracts from '../../../contracts/common/activity.interface';

interface CachedRoster extends ActivityMemberCounts {
  members: Map<string, ActivityContracts.ActivityMemberDTO>;
}

@Injectable({
  providedIn: 'root'
})
export class HttpActivityMembersService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = environment.apiBaseUrl ?? '/api';
  private readonly cachedMembersByOwnerKey: Record<string, CachedRoster> = {};

  peekMembersByOwner(owner: ActivityMemberOwnerRef): ActivityContracts.ActivityMemberDTO[] {
    const roster = this.cachedRoster(owner);
    return roster ? Array.from(roster.members.values(), entry => this.cloneEntry(entry)) : [];
  }

  async queryMembersByOwner(
    owner: ActivityMemberOwnerRef,
    options?: ActivityMembersQueryOptions
  ): Promise<ActivityContracts.ActivityMemberDTO[]> {
    const normalizedOwner = this.normalizeOwnerRef(owner);
    if (!normalizedOwner) {
      return [];
    }
    const pendingOnly = options?.pendingOnly === true;
    let params = new HttpParams()
      .set('ownerType', normalizedOwner.ownerType)
      .set('ownerId', normalizedOwner.ownerId);
    const eventId = `${options?.eventId ?? ''}`.trim();
    const subEventId = `${options?.subEventId ?? ''}`.trim();
    if (eventId) {
      params = params.set('eventId', eventId);
    }
    if (subEventId) {
      params = params.set('subEventId', subEventId);
    }
    if (options?.assetRequestId) {
      params = params.set('assetRequestId', options.assetRequestId);
    }
    try {
      const response = await this.http
        .get<ActivityContracts.ActivityMemberDTO[] | null>(`${this.apiBaseUrl}/activities/events/members`, {
          params: pendingOnly ? params.set('pendingOnly', 'true') : params
        })
        .toPromise();
      const members = Array.isArray(response) ? response : [];
      if (!pendingOnly && !options?.assetRequestId) {
        this.cacheMembers(normalizedOwner, members);
      }
      return this.cloneEntries(members);
    } catch (error) {
      if (options?.assetRequestId) {
        throw error;
      }
      if (pendingOnly) {
        return [];
      }
      return this.peekMembersByOwner(normalizedOwner);
    }
  }

  async syncMembersByOwner(
    owner: ActivityMemberOwnerRef,
    knownItems: readonly ActivityMemberSyncKnownItemDTO[],
    options?: ActivityMembersQueryOptions,
    signal?: AbortSignal
  ): Promise<ActivityMembersSyncResultDTO> {
    const normalizedOwner = this.normalizeOwnerRef(owner);
    if (!normalizedOwner) {
      return { upserts: [], removedIds: [], total: 0 };
    }
    const response = await requestWithAbort(
      this.http.post<ActivityMembersSyncResultDTO | null>(
        `${this.apiBaseUrl}/activities/events/members/sync`,
        {
          owner: normalizedOwner,
          knownItems: knownItems.map(item => ({
            id: `${item.id ?? ''}`.trim(),
            revision: `${item.revision ?? ''}`
          })).filter(item => item.id.length > 0),
          eventId: `${options?.eventId ?? ''}`.trim() || null,
          assetRequestId: `${options?.assetRequestId ?? ''}`.trim() || null,
          subEventId: `${options?.subEventId ?? ''}`.trim() || null
        }
      ),
      signal
    );
    const result: ActivityMembersSyncResultDTO = {
      upserts: this.cloneEntries(Array.isArray(response?.upserts) ? response.upserts : []),
      removedIds: Array.isArray(response?.removedIds)
        ? response.removedIds.map(id => `${id ?? ''}`.trim()).filter(Boolean)
        : [],
      total: Math.max(0, Math.trunc(Number(response?.total) || 0))
    };
    if (!options?.assetRequestId && (result.upserts.length || result.removedIds.length)) {
      this.applySyncToCache(normalizedOwner, result);
    }
    return result;
  }

  private cachedRoster(owner: ActivityMemberOwnerRef): CachedRoster | null {
    const normalized = this.normalizeOwnerRef(owner);
    if (!normalized) return null;
    const key = this.ownerKey(normalized);
    return this.cachedMembersByOwnerKey[key] ?? null;
  }

  peekCountsByOwner(owner: ActivityMemberOwnerRef): ActivityMemberCounts | null {
    const summary = this.cachedRoster(owner);
    if (!summary) return null;
    const { ownerType, ownerId, acceptedMembers, pendingMembers, capacityTotal } = summary;
    return { ownerType, ownerId, acceptedMembers, pendingMembers, capacityTotal };
  }

  peekSummaryByOwner(owner: ActivityMemberOwnerRef): ActivityMembersSummaryDto | null {
    const summary = this.cachedRoster(owner);
    if (!summary) return null;
    const { members, ...counts } = summary;
    const acceptedMemberUserIds: string[] = [];
    const pendingMemberUserIds: string[] = [];
    for (const member of members.values()) {
      if (member.status === 'accepted' && !member.organizerOnly) acceptedMemberUserIds.push(member.userId);
      if (member.status === 'pending') pendingMemberUserIds.push(member.userId);
    }
    return { ...counts, acceptedMemberUserIds, pendingMemberUserIds };
  }

  async replaceMembersByOwner(
    owner: ActivityMemberOwnerRef,
    members: readonly ActivityContracts.ActivityMemberDTO[],
    capacityTotal?: number | null,
    actorUserId = '',
    options?: ActivityMembersQueryOptions
  ): Promise<void> {
    const normalizedOwner = this.normalizeOwnerRef(owner);
    if (!normalizedOwner) {
      return;
    }
    await this.http
      .post<void>(`${this.apiBaseUrl}/activities/events/members/replace`, {
        owner: normalizedOwner,
        members: this.cloneEntries(members),
        capacityTotal: this.normalizeCount(capacityTotal),
        actorUserId: actorUserId.trim(),
        eventId: `${options?.eventId ?? ''}`.trim() || null,
        subEventId: `${options?.subEventId ?? ''}`.trim() || null
      })
      .toPromise();
    this.cacheMembers(normalizedOwner, members, capacityTotal);
  }

  async inviteEventMembers(
    owner: ActivityMemberOwnerRef,
    actorUserId: string,
    userIds: readonly string[],
    message?: string
  ): Promise<ActivityMembersInviteResultDTO> {
    const normalizedOwner = this.normalizeOwnerRef(owner);
    const normalizedUserIds = [...new Set(userIds.map(userId => userId.trim()).filter(Boolean))];
    if (!normalizedOwner || !['event', 'community', 'chat'].includes(normalizedOwner.ownerType) || normalizedUserIds.length === 0) {
      return {
        members: normalizedOwner ? this.peekMembersByOwner(normalizedOwner) : [],
        invitedUserIds: [],
        rejections: []
      };
    }
    const response = await this.http
      .post<ActivityMembersInviteResultDTO | ActivityContracts.ActivityMemberDTO[] | null>(
        `${this.apiBaseUrl}/activities/events/members/invite`,
        {
          owner: normalizedOwner,
          actorUserId: actorUserId.trim(),
          userIds: normalizedUserIds,
          ...(message ? { message } : {})
        }
      )
      .toPromise();
    if (normalizedOwner.ownerType === 'chat' && response && !Array.isArray(response)) return response;
    const legacyMembers = Array.isArray(response) ? response : null;
    const structuredResponse: ActivityMembersInviteResultDTO | null = response && !Array.isArray(response)
      ? response
      : null;
    const members = legacyMembers ?? (Array.isArray(structuredResponse?.members) ? structuredResponse.members : []);
    const memberUserIds = legacyMembers && new Set(legacyMembers.map(member => member.userId.trim()));
    const invitedUserIds = memberUserIds
      ? normalizedUserIds.filter(userId => memberUserIds.has(userId))
      : this.normalizeUserIds(structuredResponse?.invitedUserIds);
    const rejections = memberUserIds
      ? normalizedUserIds
        .filter(userId => !memberUserIds.has(userId))
        .map(userId => ({ userId, reason: 'unknown' as const }))
      : (Array.isArray(structuredResponse?.rejections) ? structuredResponse.rejections : [])
        .map(rejection => ({
          userId: `${rejection?.userId ?? ''}`.trim(),
          reason: rejection?.reason === 'capacity-full' || rejection?.reason === 'already-member'
            ? rejection.reason
            : 'unknown' as const
        }))
        .filter(rejection => rejection.userId.length > 0);
    this.cacheMembers(normalizedOwner, members);
    return {
      members: this.cloneEntries(members),
      invitedUserIds,
      group: structuredResponse?.group ?? null,
      rejections
    };
  }

  async applyMemberAction(
    owner: ActivityMemberOwnerRef,
    actorUserId: string,
    targetUserId: string,
    action: 'restore' | 'accept' | 'remove' | 'disqualify' | 'reinstate' | 'grant-vote' | 'revoke-vote' | 'promote-admin' | 'revoke-admin' | 'take-over' | 'step-down-admin' | 'set-organizer-only' | 'set-participant',
    reason?: string | null,
    options?: ActivityMembersQueryOptions
  ): Promise<ActivityMemberActionResultDTO> {
    const normalizedOwner = this.normalizeOwnerRef(owner);
    const normalizedTargetUserId = targetUserId.trim();
    if (!normalizedOwner || !normalizedTargetUserId) {
      return {
        members: normalizedOwner ? this.peekMembersByOwner(normalizedOwner) : [],
        counterOverrides: null
      };
    }
    let response: ActivityMemberActionResultDTO | ActivityContracts.ActivityMemberDTO[] | null | undefined;
    try {
      response = await this.http
        .post<ActivityMemberActionResultDTO | ActivityContracts.ActivityMemberDTO[] | null>(`${this.apiBaseUrl}/activities/events/members/action`, {
          owner: normalizedOwner,
          actorUserId: actorUserId.trim(),
          targetUserId: normalizedTargetUserId,
          action,
          reason: reason?.trim() || null,
          eventId: `${options?.eventId ?? ''}`.trim() || null,
          assetRequestId: `${options?.assetRequestId ?? ''}`.trim() || null,
          subEventId: `${options?.subEventId ?? ''}`.trim() || null,
          targetMemberId: `${options?.targetMemberId ?? ''}`.trim() || null
        })
        .toPromise();
    } catch (error) {
      const errorRecord = error as {
        message?: unknown;
        error?: { message?: unknown; detail?: unknown; reason?: unknown } | string | null;
      };
      const remoteError = typeof errorRecord?.error === 'string'
        ? errorRecord.error
        : [
            errorRecord?.message,
            errorRecord?.error?.message,
            errorRecord?.error?.detail,
            errorRecord?.error?.reason
          ].map(value => `${value ?? ''}`).join(' ');
      if (remoteError.includes('tournament-registration-closed')) {
        throw new Error('event.tournament.registration.closed.message');
      }
      throw error;
    }
    const members = Array.isArray(response) ? response : (Array.isArray(response?.members) ? response.members : []);
    if (!options?.assetRequestId) {
      this.cacheMembers(normalizedOwner, members);
    }
    return {
      members: this.cloneEntries(members),
      group: !Array.isArray(response) ? response?.group ?? null : null,
      counterOverrides: !Array.isArray(response) && response?.counterOverrides
        ? { ...response.counterOverrides }
        : null
    };
  }

  private ownerKey(owner: ActivityMemberOwnerRef): string {
    return `${owner.ownerType}:${owner.ownerId}`;
  }

  private normalizeOwnerRef(owner: ActivityMemberOwnerRef | null | undefined): ActivityMemberOwnerRef | null {
    const ownerType = owner?.ownerType;
    const ownerId = owner?.ownerId?.trim() ?? '';
    if ((ownerType !== 'event' && ownerType !== 'subEvent' && ownerType !== 'group' && ownerType !== 'asset' && ownerType !== 'community' && ownerType !== 'chat') || !ownerId) {
      return null;
    }
    return {
      ownerType,
      ownerId
    };
  }

  private cacheMembers(
    owner: ActivityMemberOwnerRef,
    members: readonly ActivityContracts.ActivityMemberDTO[],
    capacityTotal?: number | null
  ): void {
    this.applySyncToCache(owner, { upserts: members, removedIds: [] }, true, capacityTotal);
  }

  private applySyncToCache(
    owner: ActivityMemberOwnerRef,
    result: { upserts: readonly ActivityContracts.ActivityMemberDTO[]; removedIds: readonly string[] },
    replace = false,
    capacityTotal?: number | null
  ): void {
    const key = this.ownerKey(owner);
    // Polls contain only changes. Preserve Map order and touch only changed membership IDs.
    const current = this.cachedMembersByOwnerKey[key];
    const capacity = capacityTotal ?? current?.capacityTotal;
    const roster: CachedRoster = !replace && current ? current : {
      ...owner, members: new Map(), acceptedMembers: 0, pendingMembers: 0, capacityTotal: 0
    };
    const count = (member: ActivityContracts.ActivityMemberDTO, delta: number) => {
      if (member.status === 'accepted' && !member.organizerOnly) roster.acceptedMembers += delta;
      if (member.status === 'pending') roster.pendingMembers += delta;
    };
    for (const id of result.removedIds) {
      const previous = roster.members.get(id);
      if (previous) {
        count(previous, -1);
        roster.members.delete(id);
      }
    }
    for (const member of result.upserts) {
      const previous = roster.members.get(member.id);
      if (previous) count(previous, -1);
      roster.members.set(member.id, this.cloneEntry(member));
      count(member, 1);
    }
    roster.capacityTotal = Math.max(roster.acceptedMembers, this.normalizeCount(capacity) ?? 0);
    this.cachedMembersByOwnerKey[key] = roster;
  }

  private cloneEntry(entry: ActivityContracts.ActivityMemberDTO): ActivityContracts.ActivityMemberDTO {
    return {
      ...entry,
      involvements: Array.isArray(entry.involvements)
        ? entry.involvements.map(involvement => ({ ...involvement }))
        : []
    };
  }

  private cloneEntries(entries: readonly ActivityContracts.ActivityMemberDTO[]): ActivityContracts.ActivityMemberDTO[] {
    return entries.map(entry => this.cloneEntry(entry));
  }

  private normalizeUserIds(userIds: readonly string[] | undefined): string[] {
    if (!Array.isArray(userIds)) {
      return [];
    }
    return Array.from(new Set(userIds
      .map(userId => `${userId ?? ''}`.trim())
      .filter(userId => userId.length > 0)));
  }

  private normalizeCount(value: unknown): number | null {
    if (!Number.isFinite(Number(value))) {
      return null;
    }
    return Math.max(0, Math.trunc(Number(value)));
  }
}
