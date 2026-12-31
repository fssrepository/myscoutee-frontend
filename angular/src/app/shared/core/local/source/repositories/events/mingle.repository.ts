import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { completedMinglePeerIds } from '../../mappers/events/mingle.mapper';
import {groupPriorityEnabled} from '../../../../contracts/groups/group-type';
import { LocalUserRatesMapper } from '../../mappers/affinity/rate.mapper';
import { Injectable, inject } from '@angular/core';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { ActivityEventDetailDTO, type ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import type { MingleStateDTO } from '../../../../contracts/events/event.interface';
import { ACTIVITY_MEMBERS_TABLE_NAME, type ActivityMemberRecord } from '../../entity/common/activity.entity';
import { MINGLE_SESSIONS_TABLE_NAME, type LocalMingleSession, type LocalMingleRound, type LocalMingleTable } from '../../entity/events/mingle.entity';
import { USER_RATES_TABLE_NAME } from '../../entity/affinity/rate.entity';
import { USERS_TABLE_NAME, personalBlockBetween } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { planMingleTables } from '../../planners/events/mingle-table-planner';
import { LocalActivityMembersRepository } from './activity-members.repository';
import { LocalEventsRepository } from './events.repository';
import { LocalRatesRepository } from '../affinity/rates.repository';
import { WorkspaceNotificationsRepository } from '../notifications/workspace-notifications.repository';

@Injectable({ providedIn: 'root' })
export class LocalMingleRepository {
  private readonly db = inject(WorkspaceLocalMemoryDb);
  private readonly members = inject(LocalActivityMembersRepository);
  private readonly events = inject(LocalEventsRepository);
  private readonly rates = inject(LocalRatesRepository);
  private readonly notifications = inject(WorkspaceNotificationsRepository);

  completedPeers(userId: string, eventIds: readonly string[]): Record<string, string[]> {
    const sessions = this.db.read()[MINGLE_SESSIONS_TABLE_NAME];
    return Object.fromEntries(eventIds.map(id => [id, completedMinglePeerIds(sessions.byId[id], userId)]));
  }

  async flushToIndexedDb(): Promise<void> { await this.db.flushToIndexedDb(); }

  query(userId: string, eventId?: string | null, roundNumber?: number | null): MingleStateDTO | null {
    userId = userId.trim();
    eventId = eventId?.trim();
    if (!userId) return null;
    const sessions = this.db.read()[MINGLE_SESSIONS_TABLE_NAME];
    const candidates = eventId ? [sessions.byId[eventId]] : sessions.ids.map(id => sessions.byId[id])
      .filter(session => session.status !== 'COMPLETED').sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
    for (const candidate of candidates) {
      if (!candidate) continue;
      const event = this.events.queryEventRecordById(userId, candidate.eventId);
      if (!event || event.mode !== 'Mingle') continue;
      const manager = this.canManage(event, userId);
      if (!manager && !this.members.hasAcceptedParticipant('event', event.id, userId)) continue;
      let session = candidate;
      // The local adapter has no server scheduler: resume elapsed phases on the next read.
      // Phase boundaries, rather than the observation time, preserve timers after reload.
      while (session.phaseEndsAtIso && Date.parse(session.phaseEndsAtIso) <= Date.now()
        && (session.status === 'ROUND' || session.status === 'BREAK')) {
        try { session = this.mutate(event, session, 'next', Date.parse(session.phaseEndsAtIso)); }
        catch { break; } // Keep a failed assignment visible and retry when membership/configuration changes.
      }
      return this.toState(event, session, userId, roundNumber);
    }
    return null;
  }

  apply(eventId: string, actorId: string, action: string, expectedRevision?: number): MingleStateDTO {
    actorId = actorId.trim(); eventId = eventId.trim();
    const event = this.events.queryEventRecordById(actorId, eventId);
    if (!event || event.mode !== 'Mingle') return this.fail('MINGLE_EVENT_NOT_FOUND');
    if (!this.canManage(event, actorId)) return this.fail('MINGLE_MANAGE_FORBIDDEN');
    const session = this.db.read()[MINGLE_SESSIONS_TABLE_NAME].byId[eventId] ?? null;
    if (expectedRevision != null && expectedRevision !== (session?.revision ?? 0)) {
      return this.fail('MINGLE_STATE_CHANGED');
    }
    return this.toState(event, this.mutate(event, session, action.trim().toLowerCase(), Date.now(),actorId), actorId);
  }

  private mutate(event: ActivityEventRecord, current: LocalMingleSession | null, action: string, now: number, actorId='system'): LocalMingleSession {
    if (!event.mingleConfiguration) return this.fail('MINGLE_CONFIGURATION_REQUIRED');
    const config = ActivityEventDetailDTO.normalizeMingleConfiguration(event.mingleConfiguration)!;
    if (!current && action !== 'start') return this.fail('MINGLE_SESSION_NOT_STARTED');
    const iso = new Date(now).toISOString();
    const next: LocalMingleSession = current ? structuredClone(current) : {
      eventId: event.id, status: 'COMPLETED', roundNumber: 0, phaseStartedAtIso: iso,
      phaseEndsAtIso: null, pausedFromStatus: null, pausedRemainingSeconds: 0, revision: 0, updatedAtIso: iso, rounds: []
    };
    let installRound: (() => void) | undefined;
    let completedRound: LocalMingleRound | null = null;
    const phase = (status: 'ROUND' | 'BREAK', minutes: number) => {
      next.status = status; next.phaseStartedAtIso = iso;
      next.phaseEndsAtIso = new Date(now + minutes * 60_000).toISOString();
      next.pausedFromStatus = null; next.pausedRemainingSeconds = 0;
    };
    const finishRound = () => {
      const round = next.rounds.find(item => item.roundNumber === next.roundNumber);
      if (round && !round.completedAtIso) {
        round.tables = this.actualTables(event.id, round);
        round.completedAtIso = iso;
        completedRound = round;
      }
    };
    const complete = () => {
      if (next.status === 'ROUND' || (next.status === 'PAUSED' && next.pausedFromStatus === 'ROUND')) finishRound();
      next.status = 'COMPLETED'; next.phaseEndsAtIso = null;
      next.pausedFromStatus = null; next.pausedRemainingSeconds = 0;
    };
    const startRound = () => {
      if (next.roundNumber >= config.plannedRounds) return this.fail('MINGLE_ROUND_LIMIT_REACHED');
      const members = this.acceptedMembers(event.id);
      if (members.size < 2) return this.fail('MINGLE_MEMBERS_INSUFFICIENT', { required: 2, accepted: members.size });
      const scores = new Map<string, number>();
      const state = this.db.read();
      const users = state[USERS_TABLE_NAME].byId;
      const group = users[event.creatorUserId ?? event.userId]?.workspaceGroupId;
      const priorityEnabled = groupPriorityEnabled(state.communityGroups.byId[group ?? '']);
      const pairKey = (a: string, b: string) => a < b ? a + '\n' + b : b + '\n' + a;
      if (priorityEnabled) {
        const rates = state[USER_RATES_TABLE_NAME];
        const summarizedPairs = new Set<string>();
        // Each summary is indexed for both people. Read it once, from its source.
        if (!event.campaignId) {
          for (const id of members.keys()) {
            for (const rate of rates.campaignProjection?.[id] ?? []) {
              if (rate.fromUserId !== id || !members.has(rate.toUserId)) continue;
              const key = pairKey(id, rate.toUserId);
              scores.set(key, LocalUserRatesMapper.affinityWeight(rate));
              summarizedPairs.add(key);
            }
          }
        }
        for (const id of members.keys()) {
          for (const rateId of rates.idsByRelevantUserId[id] ?? []) {
            const rate = rates.byId[rateId];
            if (rate.fromUserId !== id || !members.has(rate.toUserId)) continue;
            const key = pairKey(id, rate.toUserId);
            if (event.campaignId ? rate.campaignId !== event.campaignId
              : rate.aggregated || (rate.mode === 'single' && summarizedPairs.has(key))) continue;
            scores.set(key, Math.max(scores.get(key) ?? 0, LocalUserRatesMapper.affinityWeight(rate)));
          }
        }
      }
      const tables = planMingleTables({
        blocked: (left, right) => !!users[left] && !!users[right] && personalBlockBetween(users[left], users[right]),
        userIds: [...members.keys()],
        genders: new Map([...members].map(([id, member]) => [id, member.gender])),
        groupSize: config.groupSize, roundNumber: next.roundNumber + 1,
        requireGenderBalance: config.requireGenderBalance,
        previousTables: next.rounds.filter(round => round.completedAtIso).flatMap(round => round.tables),
        randomMixing:!priorityEnabled,
        affinity: (left, right) => scores.get(pairKey(left, right)) ?? 0
      });
      if (!tables.length) return this.fail(config.requireGenderBalance
        ? 'MINGLE_TABLE_ASSIGNMENT_UNAVAILABLE_GENDER_BALANCE' : 'MINGLE_TABLE_ASSIGNMENT_UNAVAILABLE',
      { accepted: members.size, groupSize: config.groupSize });
      next.roundNumber++;
      const createdRound = { roundNumber: next.roundNumber, startedAtIso: iso, completedAtIso: null, tables };
      next.rounds.push(createdRound);
      installRound = () => this.installMembers(event, createdRound, iso, actorId, members);
      phase('ROUND', config.roundDurationMinutes);
    };
    switch (action) {
      case 'start':
        if (current && current.status !== 'COMPLETED') return current;
        startRound(); break;
      case 'next': case 'advance':
        if (next.status === 'ROUND') {
          finishRound();
          if (next.roundNumber >= config.plannedRounds) complete(); else phase('BREAK', config.breakDurationMinutes);
        } else if (next.status === 'BREAK' || next.status === 'COMPLETED') startRound();
        else return this.fail('MINGLE_STATE_CANNOT_ADVANCE');
        break;
      case 'pause':
        if (next.status !== 'ROUND' && next.status !== 'BREAK') return next;
        next.pausedRemainingSeconds = Math.max(0, Math.ceil((Date.parse(next.phaseEndsAtIso!) - now) / 1000));
        next.pausedFromStatus = next.status; next.status = 'PAUSED'; next.phaseEndsAtIso = null; break;
      case 'resume':
        if (next.status !== 'PAUSED') return next;
        phase(next.pausedFromStatus ?? 'ROUND', next.pausedRemainingSeconds / 60); break;
      case 'complete': case 'stop':
        if (next.status === 'COMPLETED') return next;
        complete(); break;
      default: return this.fail('MINGLE_ACTION_UNSUPPORTED');
    }
    next.revision++; next.updatedAtIso = iso;
    this.db.write(state => ({ ...state, [MINGLE_SESSIONS_TABLE_NAME]: {
      byId: { ...state[MINGLE_SESSIONS_TABLE_NAME].byId, [event.id]: next },
      ids: [...new Set([...state[MINGLE_SESSIONS_TABLE_NAME].ids, event.id])]
    } }));
    installRound?.();
    if (completedRound) this.rates.projectMetTables((completedRound as LocalMingleRound).tables, event.title, iso);
    return next;
  }

  private installMembers(
    event: ActivityEventRecord, round: LocalMingleRound, iso: string, actorId: string,
    byUser: Map<string, ActivityMemberRecord>
  ): void {
    const assignments = new Map<string, number>();
    this.db.write(state => {
      const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const byId = { ...table.byId }, ids = new Set(table.ids), idsByOwnerKey = { ...table.idsByOwnerKey };
      for (const assignment of round.tables) {
        const ownerId = this.groupId(event.id, round.roundNumber, assignment.tableNumber);
        const ownerKey = `group:${ownerId}`;
        idsByOwnerKey[ownerKey] = [];
        for (const userId of assignment.memberUserIds) {
          const id = `${ownerKey}:${userId}`;
          const member = byUser.get(userId)!;
          assignments.set(userId, assignment.tableNumber);
          byId[id] = { ...member, id, ownerId, ownerKey, ownerType: 'group', role: 'Member',
            organizerOnly: false, createdAtIso: iso, updatedAtIso: iso, createdMs: Date.parse(iso), updatedMs: Date.parse(iso) };
          ids.add(id); idsByOwnerKey[ownerKey].push(id);
        }
      }
      return { ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: { ...table, byId, ids: [...ids], idsByOwnerKey } };
    });
    this.notifications.append([...byUser.keys()].filter(id => id !== actorId).map(userId => {
      const table = assignments.get(userId);
      return {
        id: `mingle:${event.id}:${round.roundNumber}:${userId}`, recipientUserId: userId,
        kind: table ? 'mingle-table-assignment' : 'mingle-table-waiting', category: 'event',
        title: table ? 'Your Speed meeting table is ready' : 'Speed meeting round started',
        message: table ? `Go to Table ${table} for round ${round.roundNumber}.` : 'Waiting for a table assignment.',
        senderUserId:actorId, createdAtIso: iso, sourceType: 'event', sourceId: event.id, actionPath: `/game?mingleEventId=${event.id}`,
        payload: { eventId: event.id, roundNumber: String(round.roundNumber), tableNumber: table ? String(table) : '', mingle: 'true' }
      };
    }));
  }

  private actualTables(eventId: string, round: LocalMingleRound): LocalMingleTable[] {
    if (round.completedAtIso) return round.tables;
    const members = this.db.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    return round.tables.map(table => ({ tableNumber: table.tableNumber, memberUserIds:
      [...new Set((members.idsByOwnerKey[`group:${this.groupId(eventId, round.roundNumber, table.tableNumber)}`] ?? [])
        .map(id => members.byId[id]).filter(member => member?.status === 'accepted' && !member.organizerOnly)
        .map(member => member.userId))].sort(AppUtils.compareCodeUnits)
    }));
  }

  private toState(event: ActivityEventRecord, session: LocalMingleSession, actor: string, requestedRound?: number | null): MingleStateDTO {
    const round = session.rounds.find(item => item.roundNumber === (requestedRound ?? session.roundNumber));
    const tables = round ? this.actualTables(event.id, round) : [];
    const own = tables.find(table => table.memberUserIds.includes(actor));
    const manager = this.canManage(event, actor);
    const users = this.db.read()[USERS_TABLE_NAME];
    return { eventId: event.id, eventTitle: event.title, status: session.status,
      roundNumber: round?.roundNumber ?? session.roundNumber, plannedRounds: event.mingleConfiguration?.plannedRounds ?? session.roundNumber,
      phaseStartedAtIso: session.phaseStartedAtIso, phaseEndsAtIso: session.phaseEndsAtIso,
      remainingSeconds: session.status === 'PAUSED' ? session.pausedRemainingSeconds
        : Math.max(0, Math.ceil((Date.parse(session.phaseEndsAtIso ?? '') - Date.now()) / 1000)) || 0,
      tableNumber: own?.tableNumber ?? null, canManage: manager,
      waitingForTable: !own && this.members.hasAcceptedParticipant('event', event.id, actor), revision: session.revision,
      tables: (manager ? tables : own ? [own] : []).map(table => ({ tableNumber: table.tableNumber,
        subEventId: `mingle-round-${round!.roundNumber}`, memberOwnerId: this.groupId(event.id, round!.roundNumber, table.tableNumber),
        participants: table.memberUserIds.map(userId => { const user = users.byId[userId];
          return { userId, name: user?.name ?? userId, initials: user?.initials ?? '', avatarUrl: user?.images?.[0] ?? null }; })
      })) };
  }

  private acceptedMembers(eventId: string): Map<string, ActivityMemberRecord> {
    const members = this.db.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    return new Map((members.idsByOwnerKey[`event:${eventId}`] ?? []).map(id => members.byId[id])
      .filter(member => member?.status === 'accepted' && !member.organizerOnly).map(member => [member.userId, member]));
  }
  private canManage(event: ActivityEventRecord, userId: string): boolean {
    return event.creatorUserId === userId || (event.adminIds ?? []).includes(userId);
  }
  private groupId(eventId: string, round: number, table: number): string { return `${eventId}:mingle-round-${round}:table:${table}`; }
  private fail(code: string, parameters: Record<string, number> = {}): never {
    throw Object.assign(new Error(code), { code, parameters });
  }
}
