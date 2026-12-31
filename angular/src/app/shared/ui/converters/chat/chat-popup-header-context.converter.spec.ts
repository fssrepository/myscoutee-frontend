import { describe, expect, it } from 'vitest';

import type { ChatDTO } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import { ChatPopupHeaderContextConverter } from './chat-popup-header-context.converter';

describe('ChatPopupHeaderContextConverter event lifecycle', () => {
  it('adds a compact title badge to any unpublished event chat', () => {
    const context = ChatPopupHeaderContextConverter.convert(chat({
      channelType: 'groupSubEvent',
      ownerStatus: 'DR'
    }));

    expect(context.titleBadge).toEqual({
      label: 'activities.chat.event.status.underReview',
      tone: 'warning'
    });
    expect(ChatPopupHeaderContextConverter.convert(chat({ ownerStatus: 'A' })).titleBadge).toBeNull();
  });

  it('builds an ordered two-person avatar stack for a draft service chat', () => {
    const members = ChatPopupHeaderContextConverter.memberSummaries([
      {
        id: 'member-1',
        user: {
          id: 'member-1',
          name: 'Nova Social',
          initials: 'NS',
          gender: 'woman',
          images: ['nova.webp'],
          profileStatus: 'public'
        }
      },
      {
        id: 'owner-1',
        user: null,
        fallbackName: 'Casey Bridge',
        imageUrl: 'casey.webp'
      }
    ]);
    const context = ChatPopupHeaderContextConverter.convert(chat({
      channelType: 'serviceEvent',
      serviceContext: 'asset',
      memberIds: ['member-1', 'owner-1'],
      members
    }), { includeThumbs: true });

    expect(context.controls?.[0]?.visual).toEqual({
      kind: 'thumbStack',
      maxVisible: 4,
      thumbs: [
        { id: 'member-1', label: 'Nova Social', initials: 'NS', imageUrl: 'nova.webp' },
        { id: 'owner-1', label: 'Casey Bridge', initials: 'CB', imageUrl: 'casey.webp' }
      ]
    });
  });
  it('counts unique IDs in order but only formats the first four different members', () => {
    const member = { id: 'a', name: 'Alice', gender: 'woman' as const, initials: 'A' };
    const hidden = {
      ...member,
      id: 'e',
      get name(): string {
        throw new Error('invisible thumbnail');
      }
    };
    const dto = chat({
      memberIds: [' a ', '', 'b', 'f'],
      members: [
        member,
        member,
        { ...member, id: ' ' },
        { ...member, id: 'b' },
        { ...member, id: 'c' },
        { ...member, id: 'd' },
        hidden
      ]
    });
    const result = ChatPopupHeaderContextConverter.convert(dto, { includeThumbs: true });
    expect(result.revision).toContain(':a:b:f:c:d:e');
    expect(result.controls?.[0]).toMatchObject({
      summary: '6 members',
      badge: { value: 2 },
      visual: { kind: 'thumbStack', thumbs: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }] }
    });
    expect(ChatPopupHeaderContextConverter.convert(dto).controls?.[0]).toMatchObject({
      summary: '6 members',
      badge: null,
      visual: { kind: 'icon' }
    });
  });
  it('ignores blank and duplicate sources, keeps deleted identities and skips mismatched profiles', () => {
    const user = {
      id: 'gone',
      name: 'Pat',
      gender: 'woman' as const,
      profileStatus: 'deleted' as const,
      initials: 'P',
      images: []
    };
    const summaries = ChatPopupHeaderContextConverter.memberSummaries([
      { id: '', user },
      { id: 'gone', user },
      { id: ' gone ', user },
      { id: 'other', user },
      { id: null! }
    ]);
    expect(summaries).toEqual([
      { id: 'gone', name: 'Pat', initials: 'P', gender: 'deleted', imageUrl: null },
      { id: 'other', name: 'User', initials: 'US', gender: 'man', imageUrl: null }
    ]);
    expect(
      ChatPopupHeaderContextConverter.convert(chat({ id: null!, title: null!, memberIds: undefined }))
    ).toMatchObject({ title: 'Chat', controls: [] });
    const one = ChatPopupHeaderContextConverter.convert(
      chat({
        memberIds: [],
        members: [
          { id: null!, name: '', initials: '', gender: 'man' },
          { id: 'Sam', name: null!, initials: null!, gender: 'man' }
        ]
      }),
      { includeThumbs: true }
    );
    expect(one.controls?.[0]).toMatchObject({
      summary: '1 member',
      visual: { thumbs: [{ id: 'Sam', label: 'Sam', initials: 'SA' }] }
    });
  });
});

function chat(overrides: Partial<ChatDTO> = {}): ChatDTO {
  return {
    id: 'chat-event-1',
    avatar: 'EV',
    title: 'Event chat',
    lastMessage: 'Hello',
    lastSenderId: 'member-1',
    memberIds: ['viewer', 'member-1'],
    unread: 0,
    channelType: 'mainEvent',
    ownerId: 'event-1',
    eventId: 'event-1',
    ...overrides
  };
}
