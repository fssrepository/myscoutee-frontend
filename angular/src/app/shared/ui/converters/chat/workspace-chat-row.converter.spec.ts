import { describe, expect, it } from 'vitest';

import type { ChatDTO } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import type { SubEventDTO } from '../../../core/contracts/events/event.interface';
import type { UserDto } from '../../../core/contracts/accounts/workspace-user.interface';
import { WorkspaceChatRowConverter } from './workspace-chat-row.converter';

describe('WorkspaceChatRowConverter group context', () => {
  it('shows the last activity time independently of the event schedule and skips missing dates', () => {
    const convert = (dateIso?: string) => WorkspaceChatRowConverter.convert(
      { ...groupChat(), dateIso, contextStartAtIso: '2027-01-03T08:30:00Z' },
      { activeUser: { id: 'viewer' } as UserDto }
    );
    const sent = '2026-03-20T14:15:00Z';
    expect(convert(sent).timestampLabel).toBe(new Intl.DateTimeFormat(navigator.languages, {
      dateStyle: 'short', timeStyle: 'short'
    }).format(new Date(sent)));
    expect(convert().timestampLabel).toBeNull();
    expect(convert().dateIso).toBeUndefined();
  });

  it('offers departure only to an eligible participant in linked rooms', () => {
    const room = { ...groupChat(), channelType: 'mainEvent' as const, ownerId: 'ev', canLeave: true };
    const actions = (dto: ChatDTO) => WorkspaceChatRowConverter.convert(dto, { activeUser: { id: 'viewer' } as UserDto }).menuActions;
    expect(actions(room)).toEqual(['inviteMembers', 'leaveResource']);
    expect(actions({ ...room, canLeave: false })).not.toContain('leaveResource');
    expect(actions({ ...room, memberIds: [] })).not.toContain('leaveResource');
    expect(actions({ ...groupChat(), canLeave: true })).toEqual(['inviteMembers', 'leaveResource']);
  });

  it.each(['mainEvent', 'optionalSubEvent', 'groupSubEvent'] as const)('uses the real inviter for %s', channelType => {
    const room = { ...groupChat(), channelType, memberIds: ['viewer', 'member-1', 'host'],
      members: [{ id: 'host', name: 'Dana', initials: 'D', gender: 'woman' as const }] };
    const convert = (dto: ChatDTO) => WorkspaceChatRowConverter.convert(dto, { activeUser: { id: 'viewer' } as UserDto });
    expect(convert(room).menuActions).toEqual(['inviteMembers']);
    expect(convert({ ...room, invitedByUserId: 'host', canLeave: true })).toMatchObject({
      blockTarget: { id: 'host', name: 'Dana', inviter: true }, menuActions: ['inviteMembers', 'blockUser', 'leaveResource']
    });
    expect(convert({ ...room, memberIds: ['host'] }).menuActions).toEqual([]);
  });

  it('preserves direct block actions in the workspace list', () => {
    const peer = { id: 'peer', name: 'Bob', initials: 'B', gender: 'man' as const };
    const row = WorkspaceChatRowConverter.convert({
      ...groupChat(), channelType: 'contact', memberIds: ['viewer','peer'], members: [peer]
    }, { activeUser: { id: 'viewer' } as UserDto });
    expect(row.palette).toBe('purple');
    expect(row.menuActions).toEqual(['inviteMembers', 'blockUser', 'leaveResource']);
    const group = WorkspaceChatRowConverter.convert({
      ...groupChat(), channelType: 'contact', contactGroup: true, memberIds: ['viewer','peer','third']
    }, { activeUser: { id: 'viewer' } as UserDto });
    expect(group.palette).toBe('purple');
    expect(WorkspaceChatRowConverter.convert(groupChat(), { activeUser: { id: 'viewer' } as UserDto }).surfaceTone).toBe('success');
    expect(group.menuActions).toEqual(['inviteMembers', 'leaveResource']);
    const invited = WorkspaceChatRowConverter.convert({
      ...groupChat(), channelType: 'contact', contactGroup: true, memberIds: ['viewer','third','peer'],
      invitedByUserId: 'peer', members: [peer], lastSenderId: 'third'
    }, { activeUser: { id: 'viewer' } as UserDto });
    expect(invited).toMatchObject({ blockTarget: { id: 'peer', name: 'Bob', inviter: true } });
    expect(invited.menuActions).toEqual(['inviteMembers', 'blockUser', 'leaveResource']);
  });

  it('uses the group name without the channel suffix and keeps its parent context on a separate row', () => {
    const row = WorkspaceChatRowConverter.convert(groupChat(), {
      activeUser: {
        id: 'viewer',
        name: 'Viewer',
        initials: 'VI',
        gender: 'female'
      } as unknown as UserDto
    });

    expect(row.subtitle).toBe('Group B');
    expect(row.detail).toContain('Seattle Wildflower Meetup');
    expect(row.detail).toContain('Kickoff');
    expect(row.metaRows).toEqual(['Perfect, locking this in.']);
  });
});

describe('WorkspaceChatRowConverter identity', () => {
  it('keeps the unread badge on an admin support row', () => {
    const row = WorkspaceChatRowConverter.convert({
      ...groupChat(),
      channelType: 'appSupport',
      unread: 3,
      supportCase: {
        status: 'blocked',
        assignee: { userId: 'admin-1', name: 'Ava Moderation', initials: 'AM' }
      }
    }, {
      activeUser: {
        id: 'admin-1',
        name: 'Ava Moderation',
        initials: 'AM',
        gender: 'woman'
      } as unknown as UserDto,
      adminServiceMode: true
    });

    expect(row.unread).toBe(3);
    expect(row.badgeCount).toBe(3);
  });

  it('shows the draft lifecycle as a compact inline Under review badge on a sub-event chat', () => {
    const row = WorkspaceChatRowConverter.convert({
      ...groupChat(),
      channelType: 'optionalSubEvent',
      ownerId: 'event-1:stage-1',
      ownerStatus: 'DR'
    }, {
      activeUser: {
        id: 'viewer',
        name: 'Viewer',
        initials: 'VI',
        gender: 'woman'
      } as unknown as UserDto
    });

    expect(row.badges).toEqual([expect.objectContaining({
      label: 'Under review',
      tone: 'warning',
      position: 'inline'
    })]);
  });

  it('keeps service chats distinct when they belong to the same event', () => {
    const ownerId = 'event-1';
    const assetChatKey = WorkspaceChatRowConverter.smartListKeyForIdentity(
      'serviceEvent',
      ownerId,
      'c-service-asset-car-1-stage-1-viewer'
    );
    const eventChatKey = WorkspaceChatRowConverter.smartListKeyForIdentity(
      'serviceEvent',
      ownerId,
      'c-service-event-event-1-viewer'
    );

    expect(assetChatKey).toBe('chats:serviceEvent:c-service-asset-car-1-stage-1-viewer');
    expect(eventChatKey).toBe('chats:serviceEvent:c-service-event-event-1-viewer');
    expect(assetChatKey).not.toBe(eventChatKey);
  });

  it('retains owner-scoped identities for event, sub-event, and group channels', () => {
    expect(WorkspaceChatRowConverter.smartListKeyForIdentity(
      'mainEvent',
      'event-1',
      'viewer-specific-chat-id'
    )).toBe('chats:mainEvent:event-1');
    expect(WorkspaceChatRowConverter.smartListKeyForIdentity(
      'optionalSubEvent',
      'event-1:stage-1',
      'viewer-specific-chat-id'
    )).toBe('chats:optionalSubEvent:event-1:stage-1');
    expect(WorkspaceChatRowConverter.smartListKeyForIdentity(
      'groupSubEvent',
      'event-1:stage-1:group:2',
      'viewer-specific-chat-id'
    )).toBe('chats:groupSubEvent:event-1:stage-1:group:2');
  });
});

describe('WorkspaceChatRowConverter member summaries', () => {
  it('renders the initial random-room message with the system identity instead of the first member', () => {
    const row = WorkspaceChatRowConverter.convert({
      ...groupChat(),
      channelType: 'mainEvent',
      ownerId: 'random-room:source-event:stage:group:2',
      eventId: 'random-room:source-event:stage:group:2',
      title: 'Random Room R2',
      lastMessage: 'Welcome! MyScoutee created this room.',
      lastSenderId: '',
      members: [{
        id: 'member-1',
        name: 'Sophia Lane',
        initials: 'SL',
        gender: 'woman',
        imageUrl: '/media/sophia.webp'
      }]
    }, {
      activeUser: {
        id: 'viewer',
        name: 'Viewer',
        initials: 'VI',
        gender: 'woman'
      } as unknown as UserDto
    });

    expect(row.title).toBe('MyScoutee System');
    expect(row.subtitle).toBe('Random Room R2');
    expect(row.icon).toBe('auto_awesome');
    expect(row.avatarUrl).toBeNull();
    expect(row.avatarInitials).toBeNull();
    expect(row.avatarToneClass).toBe('notification-system-avatar');
  });

  it('renders a real random-room sender after a member writes a message', () => {
    const row = WorkspaceChatRowConverter.convert({
      ...groupChat(),
      channelType: 'mainEvent',
      ownerId: 'random-room:source-event:stage:group:2',
      eventId: 'random-room:source-event:stage:group:2',
      title: 'Random Room R2',
      lastSenderId: 'member-1',
      members: [{
        id: 'member-1',
        name: 'Sophia Lane',
        initials: 'SL',
        gender: 'woman',
        imageUrl: '/media/sophia.webp'
      }]
    }, {
      activeUser: {
        id: 'viewer',
        name: 'Viewer',
        initials: 'VI',
        gender: 'woman'
      } as unknown as UserDto
    });

    expect(row.title).toBe('Sophia Lane');
    expect(row.avatarUrl).toBe('/media/sophia.webp');
    expect(row.icon).toBeNull();
  });

  it('renders a tournament room with its managed trophy avatar and tournament welcome text', () => {
    const imageUrl = '/media/public?key=images/system/tournament-room/v1/large.webp';
    const welcome = 'Welcome to your tournament group for QA TOURNAMENT-002.';
    const row = WorkspaceChatRowConverter.convert({
      ...groupChat(),
      avatar: imageUrl,
      channelType: 'mainEvent',
      ownerId: 'random-room:source-event:stage:group:1',
      eventId: 'random-room:source-event:stage:group:1',
      title: 'Tournament Group R1',
      lastMessage: welcome,
      lastSenderId: ''
    }, {
      activeUser: {
        id: 'viewer',
        name: 'Viewer',
        initials: 'VI',
        gender: 'woman'
      } as unknown as UserDto
    });

    expect(row.title).toBe('MyScoutee System');
    expect(row.subtitle).toBe('Tournament Group R1');
    expect(row.detail).toBe(welcome);
    expect(row.avatarUrl).toBe(imageUrl);
    expect(row.icon).toBeNull();
    expect(row.avatarToneClass).toBeNull();
  });

  it('uses the API member summary for the last sender without a profile cache resolver', () => {
    const row = WorkspaceChatRowConverter.convert({
      ...groupChat(),
      lastSenderId: 'member-1',
      members: [{
        id: 'member-1',
        name: 'Kai Morgan',
        initials: 'KM',
        gender: 'man',
        imageUrl: '/media/kai.webp'
      }]
    }, {
      activeUser: {
        id: 'viewer',
        name: 'Nagy Eszter',
        initials: 'NE',
        gender: 'woman'
      } as unknown as UserDto
    });

    expect(row.title).toBe('Kai Morgan');
    expect(row.title).not.toBe('Nagy Eszter');
    expect(row.avatarUrl).toBe('/media/kai.webp');
    expect(row.avatarInitials).toBe('KM');
  });

  it('counts member summaries when legacy member ids are absent', () => {
    const row = WorkspaceChatRowConverter.convert({
      ...groupChat(),
      memberIds: [],
      members: [{
        id: 'viewer',
        name: 'Nagy Eszter',
        initials: 'NE',
        gender: 'woman'
      }, {
        id: 'member-1',
        name: 'Kai Morgan',
        initials: 'KM',
        gender: 'man'
      }]
    }, {
      activeUser: {
        id: 'viewer',
        name: 'Nagy Eszter',
        initials: 'NE',
        gender: 'woman'
      } as unknown as UserDto
    });

    expect(row.memberCount).toBe(2);
  });
});

function groupChat(): ChatDTO {
  return {
    id: 'chat-group-b',
    avatar: 'GB',
    title: 'Group B · Group Channel',
    lastMessage: 'Perfect, locking this in.',
    lastSenderId: 'member-1',
    memberIds: ['viewer', 'member-1'],
    unread: 0,
    channelType: 'groupSubEvent',
    ownerId: 'event-1:stage-1:stage-1:group:2',
    eventId: 'event-1',
    subEventId: 'stage-1',
    groupId: 'stage-1:group:2',
    navigationContext: {
      eventId: 'event-1',
      eventTitle: 'Seattle Wildflower Meetup',
      eventTarget: 'hosting',
      eventPendingMembers: 0,
      subEvent: {
        id: 'stage-1',
        name: 'Kickoff',
        startAt: '2026-07-23T13:30:00Z',
        endAt: '2026-07-23T14:15:00Z'
      } as SubEventDTO,
      group: {
        id: 'stage-1:group:2',
        name: 'Group B',
        source: 'generated',
        accepted: 2,
        pending: 1,
        capacityMin: 0,
        capacityMax: 5
      }
    }
  };
}
