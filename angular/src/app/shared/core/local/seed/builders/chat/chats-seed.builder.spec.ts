import { describe, expect, it, vi } from 'vitest';
import { DEMO_MEMBERS_BY_ID } from '../accounts/demo-members';

import type { ChatRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import { SeedChatsBuilder } from './chats-seed.builder';

describe('SeedChatsBuilder contextual activity membership', () => {
  it('selects only the viewer’s interleaved team and reads the accepted roster once for all stages', () => {
    const ids = Array.from({ length: 300 }, (_, i) => 'u' + (i + 1));
    let reads = 0;
    const event = eventRecord({
      acceptedMembers: 300, adminIds: ['u1', 'u2'],
      subEvents: [
        { id: 'later', startAt: '2026-08-01T11:00:00Z', groupsCount: 50, capacityMax: 300, tournamentGroupCapacityMax: 6 },
        { id: 'early', startAt: '2026-08-01T10:00:00Z', optional: true, capacityMax: 3 }
      ] as ActivityEventRecord['subEvents']
    });
    Object.defineProperty(event, 'acceptedMemberUserIds', { get() { reads++; return ids; } });
    const chats = SeedChatsBuilder.buildContextualChatItemsForUser('u55', [event]);
    expect(chats.map(item => item.channelType)).toEqual(['serviceEvent', 'mainEvent', 'optionalSubEvent', 'groupSubEvent']);
    expect(chats[2].memberIds).toEqual(['u55', 'u1', 'u2']);
    expect(chats[3]).toMatchObject({ title: 'Group E · Sub Event 1', memberIds: ['u5', 'u55', 'u105', 'u155', 'u205', 'u255'],
      ownerId: 'event-1:later:later-group-5', lastSenderId: 'u5' });
    expect(reads).toBe(1);
  });

  it('does not expose the main event channel to a pending participant', () => {
    const items = SeedChatsBuilder.buildContextualChatItemsForUser(
      'u3',
      [eventRecord({
        userId: 'u3',
        acceptedMemberUserIds: ['u1', 'u2'],
        pendingMemberUserIds: ['u3']
      })]
    );

    expect(items.some(item => item.channelType === 'mainEvent')).toBe(false);
    expect(items.some(item => item.channelType === 'serviceEvent')).toBe(true);
  });

  it('uses only accepted event members and keeps the latest message sender aligned with the chat summary', () => {
    const records = SeedChatsBuilder.buildContextualRecordCollectionForUser(
      'u1',
      [eventRecord({
        userId: 'u1',
        acceptedMemberUserIds: ['u1', 'u2'],
        pendingMemberUserIds: ['u3']
      })]
    );
    const chat = Object.values(records.chats.byId)
      .find(item => item.channelType === 'mainEvent');

    expect(chat?.memberIds).toEqual(['u1', 'u2']);
    expect(chat?.memberIds).not.toContain('u3');

    const messageIds = records.chatMessages.idsByChatKey[`u1:${chat?.id}`] ?? [];
    const latestMessage = messageIds
      .map(messageId => records.chatMessages.byId[messageId])
      .sort((left, right) => right.sentAtIso.localeCompare(left.sentAtIso))[0];

    expect(latestMessage?.senderAvatar.userId).toBe(chat?.lastSenderId);
    expect(latestMessage?.bodyText).toBe(chat?.lastMessage);
  });
});

function eventRecord(overrides: Partial<ActivityEventRecord>): ActivityEventRecord {
  return {
    id: 'event-1',
    userId: 'u1',
    type: 'events',
    status: 'A',
    avatar: 'EV',
    title: 'Fixture Event',
    subtitle: 'Fixture Event',
    timeframe: '',
    activity: 0,
    unread: 0,
    acceptedMembers: 2,
    pendingMembers: 1,
    capacityTotal: 3,
    creatorUserId: 'u1',
    adminIds: ['u1'],
    acceptedMemberUserIds: ['u1', 'u2'],
    pendingMemberUserIds: ['u3'],
    startAtIso: '2026-08-01T10:00:00Z',
    endAtIso: '2026-08-01T12:00:00Z',
    distanceKm: 0,
    distanceMetersExact: 0,
    affinity: 0,
    boost: 0,
    rating: 0,
    imageUrl: '',
    sourceLink: '',
    location: 'Austin',
    visibility: 'Public',
    blindMode: 'Off',
    expired: false,
    autoInviter: false,
    frequency: 'Once',
    ticketing: false,
    approvalRequired: false,
    topics: [],
    policiesEnabled: false,
    policies: [],
    slotsEnabled: false,
    slotTemplates: [],
    generated: false,
    subEventsEnabled: false,
    subEventDefinitions: [],
    subEvents: [],
    mode: 'Social',
    ...overrides
  } as ActivityEventRecord;
}

describe('Contextual channel eligibility', () => {
  it('skips trash and invitations, and keeps a service thread when no members were accepted', () => {
    const event = eventRecord({ creatorUserId: undefined, acceptedMemberUserIds: undefined, adminIds: undefined });
    expect(SeedChatsBuilder.buildContextualChatItemsForUser(' ', [event])).toEqual([]);
    const items = SeedChatsBuilder.buildContextualChatItemsForUser('u1', [
      { ...event, type: 'invitations' }, { ...event, status: 'T' }, event
    ]);
    expect(items).toMatchObject([{ channelType: 'serviceEvent', lastSenderId: 'u1' }]);
  });

  it('limits a draw by both the accepted count and team capacity, keeping optional requests separate', () => {
    const event = eventRecord({
      type: 'hosting', title: '', acceptedMemberUserIds: ['u1','u2','u3','u4','u5'], acceptedMembers: 5, pendingMembers: 0,
      subEvents: [
        { groupsCount: 1, membersAccepted: 5 }, { optional: true, membersPending: 2, suppliesPending: 1 },
        { tournamentGroupCapacityMin: 1, tournamentGroupCapacityMax: 3 }, { capacityMax: 5 }
      ].map(stage => ({ id: '', name: '', description: '', startAt: '', endAt: '', optional: false, capacityMin: 0,
        capacityMax: undefined!, membersAccepted: 0, membersPending: 0, carsPending: 0, accommodationPending: 0, suppliesPending: 0,
        ...stage }))
    });
    const chats = SeedChatsBuilder.buildContextualChatItemsForUser('u5', [event]);
    expect(chats.map(item => item.channelType)).toEqual(['serviceEvent','mainEvent','optionalSubEvent']);
    expect(chats[0]).toMatchObject({ title: 'Notify Participants · Event', serviceContext: 'notification' });
    expect(chats[2]).toMatchObject({ title: 'Sub Event 2 · Optional', memberIds: ['u5'], unread: 3 });
    const first = SeedChatsBuilder.buildContextualChatItemsForUser('u1', [event]);
    expect(first[2]).toMatchObject({memberIds: ['u1','u2','u3','u4'], title: 'Group A · Sub Event 1'});
    const [service] = SeedChatsBuilder.buildContextualChatItemsForUser('u1', [
      { ...event, subEvents: undefined, acceptedMemberUserIds: undefined }
    ]);
    expect(service.memberIds).toContain('u1');
    expect(service.memberIds.length).toBeGreaterThan(1);
  });

  it('does not rebuild persisted conversations when resuming the same event', () => {
    const first = SeedChatsBuilder.buildContextualRecordCollectionForUser(' u1 ', [eventRecord({})]);
    const second = SeedChatsBuilder.buildContextualRecordCollectionForUser('u1', [eventRecord({})], first.chats.byId);
    expect(first.chats.ids).toHaveLength(2);
    expect(second.chats.ids).toEqual([]);
    expect(second.chatMessages.ids).toEqual([]);
  });
});

describe('Chat catalogue fallbacks', () => {
  const thread: ChatRecord = { id: 'help', avatar: '', title: '', lastSenderId: '', lastMessage: '',
    memberIds: [], unread: 30 };

  it('keeps unknown owners empty and uses demo participants for an orphaned thread', () => {
    const { chats, chatMessages } = SeedChatsBuilder.buildRecordCollection({ missing: [thread], u1: [thread] });
    expect(chats.byId['missing:help'].unread).toBe(0);
    expect(chatMessages.idsByChatKey['missing:help']).toBeUndefined();
    expect(chatMessages.idsByChatKey['u1:help']).toHaveLength(14);
    expect(chatMessages.byId['u1:help:help-5'].bodyText).toBe('Update shared in Event.');
    expect(chats.byId['u1:help'].unread).toBeGreaterThan(0);
    expect(chats.byId['u1:help'].unread).toBeLessThan(14);
  });

  it('keeps initials when a participant has no photo', () => {
    const profile = DEMO_MEMBERS_BY_ID.get('u1')!;
    const lookup = vi.spyOn(DEMO_MEMBERS_BY_ID, 'get').mockReturnValueOnce({ ...profile, images: [] });
    try {
      const { chatMessages } = SeedChatsBuilder.buildRecordCollection({ u1: [{...thread, memberIds: ['u2']}] });
      expect(chatMessages.byId['u1:help:help-4'].senderAvatar).toMatchObject({
        userId: 'u1', initials: profile.initials, imageUrl: null
      });
    } finally {
      lookup.mockRestore();
    }
  });

  it('projects blocked, unassigned and single-admin tickets without duplicating readers', () => {
    const { chats, chatMessages } = SeedChatsBuilder.buildRecordCollection({
      'admin-demo-ava': [{ ...thread, memberIds: ['admin-demo-ava'], supportCase: {status: 'blocked'} }],
      u1: [{ ...thread, memberIds: ['u1'], supportCase: {status: 'picked', updatedAtIso: 'invalid'} }]
    });
    expect(chats.byId['admin-demo-ava:help'].supportCase?.updatedAtIso).toBeUndefined();
    expect(chats.byId['u1:help'].supportCase?.updatedAtIso).toBe('invalid');
    expect(chatMessages.byId['admin-demo-ava:help:help-support-3'].bodyText).toContain('blocked');
    expect(chatMessages.byId['u1:help:help-support-4'].bodyText).toBe('Please check this support case.');
    expect(chatMessages.byId['u1:help:help-support-4'].readBy).toHaveLength(1);
  });
});
