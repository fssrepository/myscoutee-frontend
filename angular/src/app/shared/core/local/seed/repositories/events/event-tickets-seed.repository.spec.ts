import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import { EVENTS_TABLE_NAME } from '../../../source/entity/events/event.entity';
import { EVENT_TICKETS_TABLE_NAME } from '../../../source/entity/events/event-ticket.entity';
import { SeedEventTicketsRepository } from './event-tickets-seed.repository';

describe('Demo ticket issuance', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('uses the owner copy and preserves tickets when the repository is recreated', async () => {
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    const event = { id: 'class', userId: 'owner', creatorUserId: 'owner', startAtIso: 'invalid',
      ticketing: true, acceptedMemberUserIds: ['owner', 'guest', ' guest '] } as ActivityEventRecord;
    const records = {
      viewer: { ...event, userId: 'viewer', acceptedMemberUserIds: ['other'] },
      owner: event,
      empty: { ...event, id: 'empty', acceptedMemberUserIds: undefined },
      trashed: { ...event, id: 'trashed', trashedAtIso: '2027-01-03T00:00:00Z' }
    };
    db.write(state => ({ ...state, [EVENTS_TABLE_NAME]: { ids: Object.keys(records), byId: records } }));
    const repo = TestBed.inject(SeedEventTicketsRepository);
    expect(repo.seedDefaults()).toBe(true);
    const tickets = db.read()[EVENT_TICKETS_TABLE_NAME];
    expect(tickets.ids).toHaveLength(1);
    expect(tickets.byId[tickets.ids[0]]).toMatchObject({ eventId: 'class', holderUserId: 'guest',
      issuedAtIso: '1970-01-01T00:00:00.000Z' });
    expect(repo.seedDefaults()).toBe(false);
    expect(TestBed.runInInjectionContext(() => new SeedEventTicketsRepository()).seedDefaults()).toBe(false);
    expect(db.read()[EVENT_TICKETS_TABLE_NAME]).toBe(tickets);
  });
});
