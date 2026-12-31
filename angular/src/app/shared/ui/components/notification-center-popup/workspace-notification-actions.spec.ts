import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceNotificationActions } from './workspace-notification-actions';
import { DialogStore } from '@fssrepository/myscoutee-components';
import type { NotificationDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/notifications/notification.interface';
import { NotificationCenterStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/notification/notification-center.store';
import { Router } from '@angular/router';
import { WorkspaceUserProfileStore } from '../../context/stores/profile/workspace-user-profile.store';
import { PaymentMethodsPopupStore } from '../../context/stores/payment/payment-methods-popup.store';
import { CommunityAnnouncementsStore } from '../../context/stores/community/community-announcements.store';
import { EventChatsService } from '../../../core/base/services/chat/event-chats.service';
import { CommunityCasesStore } from '../../context/stores/community/community-cases.store';
import { CampaignsStore } from '../../context/stores/activity/campaigns.store';
import { CommunityGroupsStore } from '../../context/stores/community/community-groups.store';
import { ContactChatAccessStore } from '../../context/stores/chat/contact-chat-access.store';
import { GroupWorkspaceStore } from '../../context/stores/community/group-workspace.store';
import { ActivitiesPopupStore } from '../../context/stores/activity/activities-popup.store';
import { EventSubeventsPopupStore } from '../../context/stores/event/event-subevents-popup.store';
import { FeedbackStore } from '../../context/stores/feedback/feedback.store';
import { SubEventResourcePopupStore } from '../../context/stores/event/sub-event-resource-popup.store';

afterEach(() => TestBed.resetTestingModule());

function actions() {
  const store = { close: vi.fn(), workspace: signal('group') };
  const groupWorkspaces = { menuItems: vi.fn(), select: vi.fn().mockResolvedValue(true) };
  const profiles = { activeUserProfile: vi.fn(), activeUserId: signal('user') };
  const router = {
    events: { subscribe: () => ({ unsubscribe: vi.fn() }) },
    url: '/',
    navigateByUrl: vi.fn().mockResolvedValue(true)
  };
  const paymentHistory = { openHistory: vi.fn() };
  const chats = { queryChatById: vi.fn() };
  const contactChatAccess = { requestsOpen: signal(false) };
  const announcements = { openReference: vi.fn() };
  const cases = { openReference: vi.fn() };
  const campaigns = { loadReference: vi.fn(), known: vi.fn(), activityCampaign: signal<unknown>('old') };
  const feedbackStore = { open: vi.fn() };
  const communityGroups = { openInvitation: vi.fn() };
  const dialogStore = { openInfo: vi.fn() };
  const activitiesStore = {
    ensureActivitiesPopupLoaded: vi.fn(),
    openActivities: vi.fn(),
    openEventChat: vi.fn()
  };
  const eventSubeventsStore = { openEventSubeventsListPopup: vi.fn() };
  const resourcePopupStore = { requestSubEventResourcePopup: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      WorkspaceNotificationActions,
      { provide: NotificationCenterStore, useValue: store },
      { provide: Router, useValue: router },
      { provide: WorkspaceUserProfileStore, useValue: profiles },
      { provide: PaymentMethodsPopupStore, useValue: paymentHistory },
      { provide: EventChatsService, useValue: chats },
      { provide: ContactChatAccessStore, useValue: contactChatAccess },
      { provide: CommunityAnnouncementsStore, useValue: announcements },
      { provide: CommunityCasesStore, useValue: cases },
      { provide: CampaignsStore, useValue: campaigns },
      { provide: FeedbackStore, useValue: feedbackStore },
      { provide: CommunityGroupsStore, useValue: communityGroups },
      { provide: GroupWorkspaceStore, useValue: groupWorkspaces },
      { provide: DialogStore, useValue: dialogStore },
      { provide: ActivitiesPopupStore, useValue: activitiesStore },
      { provide: EventSubeventsPopupStore, useValue: eventSubeventsStore },
      { provide: SubEventResourcePopupStore, useValue: resourcePopupStore }
    ]
  });
  const service = TestBed.inject(WorkspaceNotificationActions);
  const markRead = vi.fn().mockResolvedValue(undefined);
  const open = (action: string, patch: Partial<NotificationDto> = {}) =>
    service.open(
      {
        id: 'notice',
        recipientUserId: 'user',
        kind: 'chat-message',
        category: 'chat',
        title: 'Title',
        message: 'New message',
        createdAtIso: '2026-07-31T08:00:00.000Z',
        readAtIso: null,
        revision: 1,
        ...patch
      },
      'openNotification' + action,
      markRead
    );
  return {
    service,
    open,
    markRead,
    store,
    router,
    profiles,
    paymentHistory,
    chats,
    contactChatAccess,
    announcements,
    cases,
    campaigns,
    feedbackStore,
    communityGroups,
    groupWorkspaces,
    dialogStore,
    activitiesStore,
    eventSubeventsStore,
    resourcePopupStore
  };
}

describe('Workspace notification targets', () => {
  it('uses the active workspace and attaches each choice to its own menu item', () => {
    const { service, groupWorkspaces } = actions();
    expect(service.unreadLabelKey(1)).toBe('notifications.badge.single');
    expect(service.unreadLabelKey(2)).toBe('notifications.unread.count');
    const group = { id: 'group', label: 'Walks', icon: 'groups', palette: 'blue', active: true };
    groupWorkspaces.menuItems.mockReturnValue([{ id: 'all', label: 'All' }, group]);
    expect(service.toolbarControls()).toMatchObject([
      {
        id: 'notification-workspace',
        trigger: { label: 'Walks', icon: 'groups', palette: 'blue' },
        items: [
          { showCheck: true, context: { action: 'set-workspace', workspace: 'all' } },
          { ...group, context: { action: 'set-workspace', workspace: 'group' } }
        ]
      }
    ]);
    expect(groupWorkspaces.menuItems).toHaveBeenCalledWith('group', true);
  });

  it('requires the matching role and a successful navigation before marking a target read', async () => {
    const { open, router, profiles, store, markRead, groupWorkspaces } = actions();
    const admin = { sourceType: 'security', kind: 'security-login', actionPath: '/admin' };
    const operator = { sourceType: 'operator', kind: 'node-member-joined', actionPath: '/operator' };
    await open('RoleTarget');
    await open('RoleTarget', admin);
    profiles.activeUserProfile.mockReturnValue({ admin: true });
    await open('RoleTarget', operator);
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    router.navigateByUrl.mockResolvedValueOnce(false);
    await open('RoleTarget', admin);
    expect(store.close).not.toHaveBeenCalled();
    expect(markRead).not.toHaveBeenCalled();
    await open('RoleTarget', admin);
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/admin');
    router.url = '/operator';
    profiles.activeUserProfile.mockReturnValue({ operator: true });
    await open('RoleTarget', operator);
    expect(router.navigateByUrl).toHaveBeenCalledTimes(2);
    expect(markRead).toHaveBeenCalledTimes(2);
    expect(groupWorkspaces.select).not.toHaveBeenCalled();
  });

  it('opens the group invitation before switching workspaces', async () => {
    const { open, communityGroups, groupWorkspaces, markRead } = actions();
    await open('Group', { sourceId: 'invitation' });
    expect(communityGroups.openInvitation).toHaveBeenCalledWith('invitation');
    expect(groupWorkspaces.select).not.toHaveBeenCalled();
    expect(markRead).toHaveBeenCalledOnce();
  });

  it('waits for the selected workspace and opens the requested message only if the chat exists', async () => {
    const { open, groupWorkspaces, chats, activitiesStore, store, markRead } = actions();
    const payload = { workspaceGroupId: ' group ', chatId: 'room', messageId: 'target' };
    groupWorkspaces.select.mockResolvedValueOnce(false);
    await open('Chat', { payload });
    expect(groupWorkspaces.select).toHaveBeenCalledWith('group');
    expect(chats.queryChatById).not.toHaveBeenCalled();
    await open('Chat', { payload });
    expect(markRead).not.toHaveBeenCalled();
    expect(store.close).not.toHaveBeenCalled();
    chats.queryChatById.mockResolvedValue({ id: 'room', title: 'Team' });
    await open('Chat', { payload });
    expect(chats.queryChatById).toHaveBeenCalledWith('room');
    expect(activitiesStore.openEventChat).toHaveBeenCalledWith(
      expect.objectContaining({ chatId: 'room', targetMessageId: 'target' }),
      expect.objectContaining({ chatId: 'room', title: 'Team' })
    );
    expect(markRead).toHaveBeenCalledOnce();
  });

  it('dispatches payment, feedback, announcement and case actions to their owners', async () => {
    const { open, paymentHistory, feedbackStore, announcements, cases, markRead, groupWorkspaces } =
      actions();
    await open('Payments');
    expect(groupWorkspaces.select).toHaveBeenCalledWith(null);
    expect(paymentHistory.openHistory).toHaveBeenCalledOnce();
    await open('Feedback');
    expect(feedbackStore.open).toHaveBeenCalledOnce();
    await open('Announcement', { sourceId: 'news' });
    expect(announcements.openReference).toHaveBeenCalledWith('news');
    await open('Case', { sourceId: 'repairs' });
    expect(cases.openReference).toHaveBeenCalledWith('repairs');
    expect(markRead).toHaveBeenCalledTimes(4);
  });

  it('selects a known rating campaign and clears it when the reference is absent or outdated', async () => {
    const { open, campaigns, activitiesStore, markRead } = actions();
    const campaign = { id: 'offer' };
    campaigns.known.mockReturnValue({ offer: campaign });
    await open('Ratings', { payload: { campaignId: 'offer' } });
    expect(campaigns.loadReference).toHaveBeenCalledWith('offer');
    expect(campaigns.activityCampaign()).toBe(campaign);
    await open('Ratings', { payload: { campaignId: 'gone' } });
    expect(campaigns.activityCampaign()).toBeNull();
    await open('Ratings');
    expect(campaigns.loadReference).toHaveBeenCalledTimes(2);
    expect(campaigns.activityCampaign()).toBeNull();
    expect(activitiesStore.openActivities).toHaveBeenCalledWith('rates');
    expect(markRead).toHaveBeenCalledTimes(3);
  });

  it('separates chat requests and normal conversations in the same activities popup', async () => {
    const { open, contactChatAccess, activitiesStore, markRead } = actions();
    await open('ChatRequests');
    expect(contactChatAccess.requestsOpen()).toBe(true);
    await open('Chats');
    expect(contactChatAccess.requestsOpen()).toBe(false);
    expect(activitiesStore.openActivities).toHaveBeenCalledWith('chats');
    expect(markRead).toHaveBeenCalledTimes(2);
  });

  it('ignores a missing event and opens invitations separately from active events', async () => {
    const { open, store, activitiesStore, eventSubeventsStore, resourcePopupStore } = actions();
    await open('Event');
    expect(store.close).not.toHaveBeenCalled();
    const payload = { eventId: ' trip ' };
    await open('Invitation', { payload });
    expect(activitiesStore.openActivities).toHaveBeenCalledWith('events', 'invitations');
    expect(eventSubeventsStore.openEventSubeventsListPopup).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: 'trip', title: 'Title', startAtIso: null, editorAction: 'view' })
    );
    await open('Event', { payload, title: undefined });
    expect(activitiesStore.openActivities).toHaveBeenLastCalledWith('events', 'active-events');
    expect(eventSubeventsStore.openEventSubeventsListPopup).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'Event' })
    );
    await open('Transport', { payload });
    await open('Transport', { payload: { ...payload, ownerId: 'trip' } });
    expect(resourcePopupStore.requestSubEventResourcePopup).not.toHaveBeenCalled();
  });

  it.each(['Transport', 'Accommodation', 'Supplies'])('opens %s under the right stage', async type => {
    const { open, resourcePopupStore, eventSubeventsStore } = actions();
    const payload = {
      eventId: 'trip',
      eventTitle: ' Hike ',
      startAtIso: ' date ',
      ownerId: ' owner ',
      subEventId: ' walk '
    };
    await open(type, { payload });
    expect(eventSubeventsStore.openEventSubeventsListPopup).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Hike', startAtIso: 'date', target: 'events' })
    );
    expect(resourcePopupStore.requestSubEventResourcePopup).toHaveBeenCalledWith(
      expect.objectContaining({
        type,
        ownerId: 'owner',
        eventId: 'trip',
        subEventId: 'walk',
        parentTitle: 'Hike',
        popupHeader: { title: 'Hike - ' + type }
      })
    );
  });

  it('explains unavailable events and keeps the failed action unread', async () => {
    const { open, dialogStore, activitiesStore, markRead } = actions();
    const fallback = 'Unable to open this notification.';
    for (const reason of [new Error('Event cancelled'), new Error(' '), 'offline']) {
      activitiesStore.ensureActivitiesPopupLoaded.mockRejectedValueOnce(reason);
      await open('Event', { payload: { eventId: 'trip' } });
      expect(dialogStore.openInfo).toHaveBeenLastCalledWith(
        reason instanceof Error && reason.message.trim() ? 'Event cancelled' : fallback,
        { title: 'notifications.target.unavailable.title', confirmTone: 'danger' }
      );
    }
    expect(markRead).not.toHaveBeenCalled();
  });

  it.each(['Chat', 'Ratings', 'Invitation'])(
    'ignores a delayed %s target after the active profile changes',
    async action => {
      const { open, profiles, chats, campaigns, activitiesStore, eventSubeventsStore, markRead } = actions();
      const switchProfile = () => profiles.activeUserId.set('another-user');
      chats.queryChatById.mockImplementation(async () => {
        switchProfile();
        return { id: 'room', title: 'Team' };
      });
      campaigns.loadReference.mockImplementation(async () => switchProfile());
      campaigns.known.mockReturnValue({});
      activitiesStore.ensureActivitiesPopupLoaded.mockImplementation(async () => switchProfile());
      await open(action, { payload: { chatId: 'room', campaignId: 'old', eventId: 'old' } });
      expect(activitiesStore.openEventChat).not.toHaveBeenCalled();
      expect(campaigns.activityCampaign()).toBe('old');
      expect(activitiesStore.openActivities).not.toHaveBeenCalled();
      expect(eventSubeventsStore.openEventSubeventsListPopup).not.toHaveBeenCalled();
      expect(markRead).not.toHaveBeenCalled();
    }
  );

  it('discards late activity imports and their errors after another profile becomes active', async () => {
    const { open, activitiesStore, profiles, campaigns, dialogStore, markRead } = actions();
    activitiesStore.ensureActivitiesPopupLoaded
      .mockImplementationOnce(async () => profiles.activeUserId.set('next'))
      .mockImplementationOnce(async () => {
        profiles.activeUserId.set('last');
        throw new Error('Cannot open');
      });
    await open('Ratings');
    await open('Event', { payload: { eventId: 'trip' } });
    expect(campaigns.activityCampaign()).toBe('old');
    expect(activitiesStore.openActivities).not.toHaveBeenCalled();
    expect(dialogStore.openInfo).not.toHaveBeenCalled();
    expect(markRead).not.toHaveBeenCalled();
  });
});
