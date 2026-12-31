import { Injectable, inject } from '@angular/core';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { ActivityEventDetailDTO } from '../../../../contracts/common/activity.interface';
import { WORK_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
import { LocalActivityEventDetailsMapper } from '../../../source/mappers/events/event.mapper';
import { BaseUserRatesMapper } from '../../../../base/mappers/affinity/rate.mapper';
import { LocalRatesRepository } from '../../../source/repositories/affinity/rates.repository';
import { LocalEventsRepository } from '../../../source/repositories/events/events.repository';
import { SeedUsersRepository } from '../accounts/users-seed.repository';
import type { ActivityMemberRecord } from '../../../source/entity/common/activity.entity';
import source from '../../data/work-activity.json';

@Injectable({ providedIn: 'root' })
export class SeedWorkActivityRepository {
  private readonly db = inject(WorkspaceLocalMemoryDb);
  private readonly rates = inject(LocalRatesRepository);
  private readonly events = inject(LocalEventsRepository);
  private readonly usersSeed = inject(SeedUsersRepository);
  seedDefaults(): void {
    const state = this.db.read();
    const users = new Map(Object.values(state.users.byId).filter(u => u.workspaceGroupId === WORK_BASE_GROUP_ID).map(u => [u.name, u]));
    const date = '2026-10-01T10:00:00.000Z';
    const rates = source.ratings.flatMap(r => {
      const from = users.get(r.from);
      const to = users.get(r.to);
      if (!from || !to || !state.campaigns.byId[r.campaignId]) return [];
      const record = BaseUserRatesMapper.toRecord({ kind: 'game-card', raterUserId: from.id,
        ratedUserId: to.id, campaignId: r.campaignId, rating: r.rating })!;
      if (state.userRates.byId[record.id]) return [];
      return [{ ...record, createdAtIso: date, updatedAtIso: date, happenedAtIso: date }];
    });
    this.rates.upsertGameCardRatings(rates);
    for (const template of source.events) {
      if (this.events.eventKeys(state.events, template.id).length) continue;
      const campaign = state.campaigns.byId[template.campaignId];
      const owner = campaign && state.users.byId[campaign.ownerUserId];
      if (!owner) continue;
      const participants = template.participants.map(name => users.get(name)).filter(user => user !== undefined);
      if (participants.length !== template.participants.length) continue;
      const roster = [owner, ...participants];
      const event = new ActivityEventDetailDTO();
      Object.assign(event, template, { userId: owner.id, type: 'hosting', status: 'A', published: true,
        creatorUserId: owner.id, organizerUserId: owner.id, creatorName: owner.name, creatorInitials: owner.initials,
        creatorCity: owner.city, creatorGender: owner.gender, adminIds: [owner.id], subtitle: campaign.description,
        capacityTotal: template.capacity, capacityMax: template.capacity, capacityMin: 1, location: owner.city,
        locationCoordinates: owner.locationCoordinates, acceptedMembers: roster.length, acceptedMemberUserIds: roster.map(u => u.id),
        subEventsEnabled: false, visibility: 'Invitation only', mode: 'Casual' });
      this.events.saveEventSnapshot(LocalActivityEventDetailsMapper.toRecord(event));
      const members: ActivityMemberRecord[] = roster.map(user => ({
        id: `event:${event.id}:${user.id}`, ownerKey: `event:${event.id}`, ownerType: 'event', ownerId: event.id, userId: user.id,
        name: user.name, initials: user.initials, gender: user.gender, city: user.city, statusText: '',
        role: user === owner ? 'Admin' : 'Member', status: 'accepted', requestKind: null, pendingSource: null,
        invitedByActiveUser: false, invitedByUserId: owner.id, metWhere: event.title, metAtIso: date, actionAtIso: date,
        avatarUrl: user.images?.[0] ?? '', organizerOnly: false, createdMs: Date.parse(date), updatedMs: Date.parse(date),
        createdAtIso: date, updatedAtIso: date
      }));
      this.db.write(current => {
        const table = current.activityMembers;
        return { ...current, activityMembers: { byId: { ...table.byId, ...Object.fromEntries(members.map(m => [m.id, m])) },
          ids: [...new Set([...table.ids, ...members.map(m => m.id)])],
          idsByOwnerKey: { ...table.idsByOwnerKey, [`event:${event.id}`]: members.map(m => m.id) } } };
      });
    }
    // Work profiles are created after the account seed counters are stamped.
    // Include retained seed events so their pending feedback is counted on reload too.
    for (const user of users.values()) {
      this.usersSeed.stampSeededActivityCountsForUser(user.id);
    }
    // The general seed stamp also derives legacy event counts. Finish with the
    // event repository's current-list counters, including retained seed events.
    const counters = new Map([...users.values()].map(user => [user.id, this.events.queryUserEventCounterSnapshot(user.id)]));
    if (counters.size) this.db.write(current => ({ ...current, users: { ...current.users, byId: {
      ...current.users.byId, ...Object.fromEntries([...counters].map(([id, eventCounters]) => [id, {
        ...current.users.byId[id], activities: { ...current.users.byId[id].activities, ...eventCounters }
      }]))
    } } }));
  }
}
