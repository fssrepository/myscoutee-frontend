import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ActivityEventDTO } from '../../../../core/contracts/common/activity.interface';
import { POPUP_ADAPTER, POPUP_ADAPTERS } from '../../popup-adapter-loaders';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { ActivityStore } from './activity.store';
import {
  ActivitiesPopupStore, eventChatHeaderStateFromChat, eventChatPopupRequestFromChat,
  type EventChatHeaderState
} from './activities-popup.store';

function setup() {
  const account = { id: 'alice', activities: { chats: 3, game: 4, chat: { contacts: 2, all: 3 } } };
  const profile = {
    activeUserId: signal('alice'),
    activeUserProfile: signal<{ id: string; activities?: typeof account.activities } | null>(account),
    liteChatCount: signal<number | null>(null), datingLite: signal(false),
    getUserProfile: vi.fn((id: string) => id === account.id ? account : null),
    patchUserActivityCounters: vi.fn()
  };
  const load = vi.fn();
  TestBed.configureTestingModule({ providers: [
    ActivityStore, ActivitiesPopupStore,
    { provide: WorkspaceUserProfileStore, useValue: profile },
    { provide: POPUP_ADAPTERS, useValue: { load } }
  ] });
  return { store: TestBed.inject(ActivitiesPopupStore), activity: TestBed.inject(ActivityStore), profile, load };
}

afterEach(() => TestBed.resetTestingModule());

describe('activities popup state', () => {
  it('derives home badges from profile counts, local changes and the Lite chat count', () => {
    const { store, activity, profile } = setup();
    expect(store.homeChatItem().counter).toEqual({ value: 3, max: 99 });
    expect(store.homeRatingsItem().counter).toEqual({ value: 4, max: 99 });
    activity.patchUserCounterOverrides('alice', { chats: 0, game: 8 });
    expect(store.homeChatItem().counter).toBeNull();
    expect(store.homeRatingsItem().counter?.value).toBe(8);
    profile.activeUserProfile.set({ id: 'guest' });
    expect(store.homeChatItem().counter).toBeNull();
    expect(store.homeRatingsItem().counter).toBeNull();
    profile.activeUserProfile.set(null);
    expect(store.homeChatItem().counter).toBeNull();
    expect(store.homeRatingsItem().counter).toBeNull();
    profile.liteChatCount.set(100);
    expect(store.homeChatItem().counter).toEqual({ value: 100, max: 99 });
  });

  it('maps legacy hosting and invitation shortcuts to event scopes and honors explicit scopes', () => {
    const { store } = setup();
    store.openActivities();
    expect(store.activitiesPrimaryFilter()).toBe('chats');
    store.openActivities('hosting');
    expect(store.activitiesPrimaryFilter()).toBe('events');
    expect(store.activitiesEventScope()).toBe('my-events');
    store.setActivitiesHostingPublicationFilter('drafts');
    expect(store.activitiesHostingPublicationFilter()).toBe('drafts');
    store.openActivities('invitations');
    expect(store.activitiesEventScope()).toBe('invitations');
    store.openActivities('hosting', 'drafts');
    expect(store.activitiesEventScope()).toBe('drafts');
    expect(store.activitiesHostingPublicationFilter()).toBe('drafts');
    expect(store.isActivitiesOpen).toBe(true);
    store.closeActivities();
    expect(store.activitiesOpenBoolean()).toBe(false);
  });

  it('keeps the distance label through sorting and clears it on a calendar switch', () => {
    const { store } = setup();
    store.openActivities('events');
    store.setActivitiesView('distance');
    store.setActivitiesStickyValue('3 km');
    store.setActivitiesSecondaryFilter('past');
    expect(store.activitiesSecondaryFilter()).toBe('past');
    expect(store.activitiesStickyValue()).toBe('3 km');
    store.setActivitiesView('week');
    expect(store.activitiesStickyValue()).toBe('');
  });

  it('holds administrators in service chat while allowing support status changes', () => {
    const { store } = setup();
    store.openActivities('events', undefined, undefined, false, { adminServiceOnly: true });
    store.setActivitiesChatContextFilter('contacts');
    for (const filter of ['pending', 'picked', 'warned', 'solved', 'blocked', 'all'] as const) {
      store.setActivitiesSupportCaseFilter(filter);
      expect(store.activitiesSupportCaseFilter()).toBe(filter);
      expect(store.activitiesChatContextFilter()).toBe('service');
    }
    store.setActivitiesPrimaryFilter('rates');
    expect(store.activitiesPrimaryFilter()).toBe('chats');
    store.closeActivities();
    store.openActivities('chats');
    store.setActivitiesChatContextFilter('contacts');
    store.setActivitiesSupportCaseFilter('all');
    expect(store.activitiesChatContextFilter()).toBe('contacts');
  });

  it('preserves independent social filters across rating groups and clears the fullscreen selection', () => {
    const { store, profile } = setup();
    store.openActivities('rates', undefined, 'pair-received', true);
    expect(store.activitiesPairRateSocialBadgeEnabled()).toBe(true);
    store.setActivitiesRateSocialBadgeEnabledForGroup('pair', false);
    expect(store.activitiesRateSocialBadgeEnabled()).toBe(false);
    store.setActivitiesRateFilter('individual-met');
    expect(store.activitiesRateSocialBadgeEnabled()).toBe(true);
    store.setActivitiesRateSocialBadgeEnabledForGroup('individual', false);
    expect(store.activitiesIndividualRateSocialBadgeEnabled()).toBe(false);
    store.setActivitiesRateSocialBadgeEnabled(true);
    expect(store.activitiesPairRateSocialBadgeEnabled()).toBe(true);
    store.setActivitiesSelectedRateId('rated');
    store.setActivitiesRatesFullscreenMode(true);
    expect(store.activitiesSelectedRateId()).toBe('rated');
    store.setActivitiesRatesFullscreenMode(false);
    expect(store.activitiesSelectedRateId()).toBeNull();
    profile.datingLite.set(true);
    store.openActivities('rates', undefined, 'pair-given', true);
    store.setActivitiesRateSocialBadgeEnabled(true);
    store.setActivitiesRateSocialBadgeEnabledForGroup('pair', true);
    expect(store.activitiesRateFilter()).toBe('individual-given');
    expect(store.activitiesRateSocialBadgeEnabled()).toBe(false);
    expect(store.activitiesPairRateSocialBadgeEnabled()).toBe(false);
  });

  it('distinguishes saves, removal and clearing, ignoring missing event ids', () => {
    const { store } = setup();
    const event = { id: 'trip' } as ActivityEventDTO;
    store.emitActivityEventSaveResult(event);
    store.emitActivityEventRemoval(' ');
    expect(store.activityEventSave()).toBe(event);
    store.emitActivityEventRemoval(' trip ');
    expect(store.activityEventSync()).toEqual({ kind: 'remove', sourceId: 'trip' });
    expect(store.activityEventSave()).toBeNull();
    store.clearActivityEventSave();
    expect(store.activityEventSync()).toBeNull();
  });

  it('validates feedback targets and falls back to a default title', () => {
    const { store } = setup();
    store.openFeedbackRatedDetail({ userId: ' ', eventId: 'trip', eventTitle: 'Trip' });
    store.openFeedbackRatedDetail({ userId: ' bob ', eventId: ' ', eventTitle: 'Trip' });
    expect(store.feedbackRatedDetailSession()).toBeNull();
    store.openFeedbackRatedDetail({ userId: ' bob ', eventId: ' trip ', eventTitle: ' ' });
    expect(store.feedbackRatedDetailSession()).toMatchObject({ userId: 'bob', eventId: 'trip', eventTitle: 'Event' });
    store.openFeedbackRatedDetail({ userId: 'bob', eventId: 'trip', eventTitle: ' Trip ' });
    expect(store.feedbackRatedDetailSession()?.eventTitle).toBe('Trip');
    store.closeFeedbackRatedDetail();
    expect(store.feedbackRatedDetailSession()).toBeNull();
  });
});

describe('activity chat snapshots', () => {
  function room(): Parameters<typeof eventChatHeaderStateFromChat>[0] {
    const bucket = { accepted: 2, pending: 1, capacityMin: 1, capacityMax: 5 };
    return {
      id: 'room', ownerId: 'trip', ownerUserId: 'bob', channelType: 'groupSubEvent', revision: 3.8,
      title: 'Weekend', avatar: 'W', memberIds: ['bob'],
      members: [{ id: 'bob', initials: 'B', gender: 'man' }], lastMessage: 'Hi', lastSenderId: 'bob', unread: 2,
      dateIso: '2030-07-12', contextStartAtIso: '2030-07-11', contextEndAtIso: '2030-07-13',
      serviceContext: 'event', assetId: 'asset', caseOfferId: 'offer', eventId: 'trip', subEventId: 'day',
      groupId: 'team', ownerStatus: 'A',
      supportCase: { status: 'picked', assignee: { userId: 'bob', initials: 'B', name: 'Bob' } },
      metrics: { members: bucket, transport: bucket, accommodation: bucket, supplies: bucket, groupsCount: 2, pendingTotal: 4.5 },
      navigationContext: {
        eventId: 'trip', eventTitle: 'Trip', eventTarget: 'events', eventPendingMembers: 1,
        subEvent: { id: 'day' } as NonNullable<EventChatHeaderState['navigationContext']>['subEvent'],
        group: { id: 'team', name: 'Team', ...bucket }
      }
    };
  }

  it('detaches the header from the chat and keeps nested changes local to the stacked session', () => {
    const { store } = setup();
    const chat = room();
    const request = eventChatPopupRequestFromChat(chat);
    const header = eventChatHeaderStateFromChat(chat);
    expect(header).toMatchObject({ ...request, revision: 3, metrics: { pendingTotal: 4 } });
    chat.members![0].initials = 'C';
    chat.metrics!.transport!.accepted = 20;
    chat.navigationContext!.group!.name = 'New';
    chat.supportCase!.assignee!.name = 'Other';
    expect(header.members![0].initials).toBe('B');
    expect(header.metrics!.transport!.accepted).toBe(2);
    expect(header.navigationContext!.group!.name).toBe('Team');
    expect(header.supportCase!.assignee!.name).toBe('Bob');
    store.openEventChat(request, header);
    store.openStackedEventChat({ ...request, chatId: ' second ', targetMessageId: ' m ', parentZIndex: 300.8 }, header);
    expect(store.stackedEventChatSession()?.request).toMatchObject({ chatId: 'second', targetMessageId: 'm', parentZIndex: 300 });
    store.patchStackedEventChatHeader(draft => {
      draft.memberIds!.push('carol');
      draft.members![0].initials = 'C';
      draft.supportCase!.assignee!.name = 'Carol';
      draft.metrics!.members!.pending = 0;
      draft.navigationContext!.group!.name = 'Group';
      return draft;
    });
    expect(store.stackedEventChatHeader()?.members?.[0].initials).toBe('C');
    expect(store.eventChatHeader()).toMatchObject(header);
    expect(store.eventChatHeader()?.memberIds).toEqual(['bob']);
    store.patchEventChatHeader(draft => ({ ...draft, title: 'Changed' }));
    expect(store.eventChatHeader()?.title).toBe('Changed');
    expect(store.stackedEventChatHeader()?.title).toBe('Weekend');
    store.closeStackedEventChat();
    expect(store.stackedEventChatOpen()).toBe(false);
    expect(store.eventChatOpen()).toBe(true);
    store.openStackedEventChat(request, header);
    store.closeEventChat();
    expect(store.stackedEventChatHeader()).toBeNull();
    expect(store.eventChatSession()).toBeNull();
  });

  it('keeps partial support, metric and navigation data when optional fields are absent', () => {
    const { store } = setup();
    const chat = room();
    chat.supportCase = { status: 'pending' };
    chat.metrics = { pendingTotal: Number.NaN };
    const navigation = chat.navigationContext!;
    chat.navigationContext = { ...navigation, group: null, subEvent: undefined! };
    const header = eventChatHeaderStateFromChat(chat);
    store.openEventChat(header, header);
    expect(store.eventChatHeader()).toMatchObject({
      supportCase: { status: 'pending' }, navigationContext: { group: null },
      metrics: { pendingTotal: 0, groupsCount: null, transport: null, members: null }
    });
    expect(eventChatHeaderStateFromChat({ id: 'empty' } as typeof chat)).toMatchObject({
      chatId: 'empty', channelType: null, ownerId: null, memberIds: [], members: [], revision: 1
    });
  });

  it('ignores malformed requests and patching without an open session', () => {
    const { store } = setup();
    const empty = {} as EventChatHeaderState;
    expect(ActivitiesPopupStore.cloneEventChatHeader(empty)).toMatchObject({ chatId: '', parentZIndex: null });
    store.openEventChat(empty, empty);
    store.openStackedEventChat(empty, empty);
    const patch = vi.fn((header: EventChatHeaderState) => header);
    store.patchEventChatHeader(patch);
    store.patchStackedEventChatHeader(patch);
    expect(patch).not.toHaveBeenCalled();
    const serviceChat = { serviceContext: 'event' as const, targetUserId: 'bob', title: 'Help', lastMessage: '' };
    store.openEventChat({ chatId: '', ownerId: ' trip ', serviceChat }, empty);
    serviceChat.title = 'Other';
    expect(store.eventChatSession()?.request).toMatchObject({ ownerId: 'trip', serviceChat: { title: 'Help' } });
    store.openStackedEventChat({ chatId: 'second' }, empty);
    store.openEventChat({ chatId: 'next' }, empty);
    expect(store.stackedEventChatSession()).toBeNull();
    expect(store.eventChatHeader()?.chatId).toBe('next');
    store.closeActivities();
    expect(store.eventChatOpen()).toBe(false);
  });
});

describe('activity chat counters', () => {
  it('only replaces the main header when its unread value changes', () => {
    const { store } = setup();
    store.setEventChatUnread('room', 2);
    expect(store.eventChatHeader()).toBeNull();
    store.openEventChat({ chatId: ' room ' }, { chatId: 'room', unread: 2, memberIds: ['alice'] });
    const initial = store.eventChatHeader();
    store.setEventChatUnread('other', 1);
    store.setEventChatUnread('room', 2);
    expect(store.eventChatHeader()).toBe(initial);
    store.setEventChatUnread(' room ', 1);
    expect(store.eventChatHeader()?.unread).toBe(1);
    expect(store.eventChatHeader()?.memberIds).toBe(initial?.memberIds);
    expect(initial?.unread).toBe(2);
  });

  it('routes owner-only updates by owner and channel when a chat id is unavailable', () => {
    const { store, profile } = setup();
    const main = { chatId: '', ownerId: 'trip', channelType: 'mainEvent' } as const;
    const second = { chatId: 'group', ownerId: 'trip', channelType: 'groupSubEvent' } as const;
    store.openEventChat(main, { ...main, ownerUserId: 'bob' });
    store.openStackedEventChat(second, { ...second, ownerUserId: 'carol' });
    store.emitEventChatRowPatch({ ...second, chatId: '', unreadDelta: 1 });
    expect(profile.patchUserActivityCounters).toHaveBeenLastCalledWith('carol', expect.objectContaining({ chats: 1 }));
    store.emitEventChatRowPatch({ chatId: '', ownerId: ' trip ', unreadDelta: 2 });
    expect(profile.patchUserActivityCounters).toHaveBeenLastCalledWith('bob', expect.objectContaining({ chats: 2 }));
    store.emitEventChatRowPatch({ chatId: '', ownerId: 'other', unreadDelta: 1 });
    expect(profile.patchUserActivityCounters).toHaveBeenLastCalledWith('alice', expect.objectContaining({ chats: 4 }));
  });

  it('updates only the matching context while accumulating local deltas', () => {
    const { store, activity } = setup();
    const contexts = [
      ['mainEvent', 'event'], ['optionalSubEvent', 'subEvent'], ['groupSubEvent', 'group'],
      ['serviceEvent', 'service'], ['campaign', 'campaign'], ['case', 'cases'],
      ['contact', 'contacts'], ['groupSupport', 'groupSupport'], ['appSupport', 'appSupport'],
      ['supportCase', 'appSupport'], ['general', null]
    ] as const;
    const expected: Record<string, number> = { contacts: 2, all: 3 };
    for (const [channelType, key] of contexts) {
      store.emitEventChatRowPatch({ chatId: 'room', channelType, unreadDelta: 1 });
      expected['all']++;
      if (key) expected[key] = (expected[key] ?? 0) + 1;
      expect(activity.getUserCounterOverrides('alice')).toMatchObject({ chats: expected['all'], chat: expected });
    }
    store.emitEventChatRowPatch({ chatId: 'room', channelType: 'contact', unreadDelta: -50 });
    expect(activity.getUserCounterOverrides('alice')).toMatchObject({ chats: 0, chat: { contacts: 0, all: 0, group: 1 } });
  });

  it('routes trimmed chat ids to the owner of the matching stacked header', () => {
    const { store, profile } = setup();
    store.openEventChat({ chatId: 'main' }, { chatId: 'main', ownerUserId: 'alice' });
    store.openStackedEventChat({ chatId: 'second' }, { chatId: 'second', ownerUserId: 'bob' });
    store.emitEventChatRowPatch({ chatId: ' second ', channelType: 'contact', unreadDelta: 1 });
    expect(store.eventChatRowPatch()).toMatchObject({ chatId: 'second', revision: 1 });
    expect(profile.patchUserActivityCounters).toHaveBeenCalledWith('bob', expect.objectContaining({ chats: 1 }));
  });

  it('publishes valid rows without applying unusable or anonymous counter deltas', () => {
    const { store, profile } = setup();
    store.emitEventChatRowPatch({} as Parameters<typeof store.emitEventChatRowPatch>[0]);
    store.emitEventChatRowPatch({ chatId: '  ' });
    expect(store.eventChatRowPatch()).toBeNull();
    store.emitEventChatRowPatch({ chatId: '', ownerId: ' trip ' });
    expect(store.eventChatRowPatch()).toMatchObject({ ownerId: 'trip', revision: 1 });
    for (const unreadDelta of [0, null, Number.NaN]) {
      store.emitEventChatRowPatch({ chatId: 'room', unreadDelta });
    }
    profile.activeUserId.set('');
    store.emitEventChatRowPatch({ chatId: 'room', unreadDelta: 1 });
    expect(profile.patchUserActivityCounters).not.toHaveBeenCalled();
    expect(store.eventChatRowPatch()?.revision).toBe(5);
  });

  it('ignores non-finite initial counters before applying a valid delta', () => {
    const { store, profile } = setup();
    profile.getUserProfile.mockReturnValueOnce({
      id: 'alice', activities: { chats: Number.POSITIVE_INFINITY, game: 0, chat: { contacts: 0, all: 0 } }
    });
    store.emitEventChatRowPatch({ chatId: 'room', unreadDelta: 1 });
    expect(profile.patchUserActivityCounters).toHaveBeenCalledWith('alice', expect.objectContaining({ chats: 1 }));
  });
});

it('loads each popup adapter once and reuses the loaded component', async () => {
  const { store, load } = setup();
  const popups = [
    [POPUP_ADAPTER.ACTIVITIES_POPUP, 'ActivitiesPopupComponent', () => store.ensureActivitiesPopupLoaded(), store.activitiesPopupComponent],
    [POPUP_ADAPTER.EVENT_CHAT_POPUP, 'EventChatPopupComponent', () => store.ensureEventChatPopupLoaded(), store.eventChatPopupComponent],
    [POPUP_ADAPTER.EVENT_EXPLORE_POPUP, 'EventExplorePopupComponent', () => store.ensureEventExplorePopupLoaded(), store.eventExplorePopupComponent],
    [POPUP_ADAPTER.EVENT_MEMBERS_POPUP, 'EventMembersPopupComponent', () => store.ensureEventMembersPopupLoaded(), store.eventMembersPopupComponent],
    [POPUP_ADAPTER.FEEDBACK_POPUP, 'FeedbackPopupComponent', () => store.ensureFeedbackPopupLoaded(), store.feedbackPopupComponent],
    [POPUP_ADAPTER.FEEDBACK_RATED_DETAIL_POPUP, 'FeedbackRatedDetailPopupComponent', () => store.ensureFeedbackRatedDetailPopupLoaded(), store.feedbackRatedDetailPopupComponent]
  ] as const;
  for (const [path, name, ensure, component] of popups) {
    class Popup {}
    load.mockResolvedValueOnce({ [name]: Popup });
    expect(component()).toBeNull();
    await ensure();
    await ensure();
    expect(load).toHaveBeenLastCalledWith(path);
    expect(component()).toBe(Popup);
  }
  expect(load).toHaveBeenCalledTimes(popups.length);
});
