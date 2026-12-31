import { Injectable, inject } from '@angular/core';
import { DialogStore } from '@fssrepository/myscoutee-components';
import type { NotificationActions } from '@fssrepository/myscoutee-base/app/shared/ui/components/notification-center-popup/notification-center-popup.component';
import type { NotificationDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/notifications/notification.interface';
import { NotificationCenterStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/notification/notification-center.store';
import { workspaceNotificationRowConverter } from '../../converters/notification/workspace-notification-row.converter';
import * as AppConstants from '../../../core/common/workspace-constants';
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
import { ActivitiesPopupStore, eventChatHeaderStateFromChat, eventChatPopupRequestFromChat } from '../../context/stores/activity/activities-popup.store';
import { EventSubeventsPopupStore } from '../../context/stores/event/event-subevents-popup.store';
import { FeedbackStore } from '../../context/stores/feedback/feedback.store';
import { SubEventResourcePopupStore } from '../../context/stores/event/sub-event-resource-popup.store';

@Injectable()
export class WorkspaceNotificationActions implements NotificationActions {
  readonly converter = workspaceNotificationRowConverter;
  private readonly store = inject(NotificationCenterStore);
  private readonly router = inject(Router);
  private readonly profiles = inject(WorkspaceUserProfileStore);
  private readonly paymentHistory = inject(PaymentMethodsPopupStore);
  private readonly chats = inject(EventChatsService);
  private readonly contactChatAccess = inject(ContactChatAccessStore);
  private readonly announcements = inject(CommunityAnnouncementsStore);
  private readonly cases = inject(CommunityCasesStore);
  private readonly campaigns = inject(CampaignsStore);
  private readonly feedbackStore = inject(FeedbackStore);
  private readonly communityGroups = inject(CommunityGroupsStore);
  private readonly groupWorkspaces = inject(GroupWorkspaceStore);
  private readonly dialogStore = inject(DialogStore);
  private readonly activitiesStore = inject(ActivitiesPopupStore);
  private readonly eventSubeventsStore = inject(EventSubeventsPopupStore);
  private readonly resourcePopupStore = inject(SubEventResourcePopupStore);

  unreadLabelKey(count: number): string {
    return count === 1 ? 'notifications.badge.single' : 'notifications.unread.count';
  }

  toolbarControls(): ReturnType<NotificationActions['toolbarControls']> {
    const workspace = this.store.workspace();
    const items = this.groupWorkspaces.menuItems(workspace, true);
    const current = items.find(item => item.id === workspace);
    return [{
      kind: 'menu',
      id: 'notification-workspace',
      menuKind: 'select',
      align: 'end',
      panelAlign: 'end',
      trigger: {
        label: current?.label,
        icon: current?.icon,
        imageFallback: current?.imageFallback,
        imageShape: current?.imageShape,
        palette: current?.palette,
        layout: 'pill',
        rotateIcon: false,
        ariaLabel: 'groups.workspace.select'
      },
      items: items.map(({ id, label, icon, imageFallback, imageShape, palette, kind, active, checked, surface }) => ({
        id, label, icon, imageFallback, imageShape, palette, kind, active, checked, surface, showCheck: true,
        context: { action: 'set-workspace' as const, workspace: id }
      }))
    }];
  }

  async open(notification: NotificationDto, actionId: string, markRead: () => Promise<void>): Promise<void> {
    if (actionId === 'openNotificationRoleTarget') {
      const path = this.converter.roleTargetPath(notification);
      const profile = this.profiles.activeUserProfile();
      if (!path || (path.startsWith('/operator') ? !profile?.operator : !profile?.admin)) return;
      if (this.router.url === path || await this.router.navigateByUrl(path)) {
        this.store.close();
        await markRead();
      }
      return;
    }
    if (actionId === 'openNotificationGroup') {
      this.store.close();
      await this.communityGroups.openInvitation(notification.sourceId!);
      await markRead();
      return;
    }
    const workspaceId = `${notification.payload?.['workspaceGroupId'] ?? ''}`.trim() || null;
    if (!await this.groupWorkspaces.select(workspaceId)) return;
    const profileId = this.profiles.activeUserId();
    if (actionId === 'openNotificationChat') {
      const chat = await this.chats.queryChatById(notification.payload!['chatId']);
      if (!chat || profileId !== this.profiles.activeUserId()) return;
      this.store.close();
      this.activitiesStore.openEventChat({
        ...eventChatPopupRequestFromChat(chat),
        targetMessageId: notification.payload?.['messageId']
      }, eventChatHeaderStateFromChat(chat));
      await markRead();
      return;
    }
    if (actionId === 'openNotificationPayments') {
      this.store.close();
      await this.paymentHistory.openHistory();
      await markRead();
      return;
    }
    if (actionId === 'openNotificationFeedback') {
      this.store.close();
      this.feedbackStore.open();
      await markRead();
      return;
    }
    if (actionId === 'openNotificationAnnouncement' || actionId === 'openNotificationCase' || actionId === 'openNotificationRatings') {
      this.store.close();
      if (actionId === 'openNotificationAnnouncement') await this.announcements.openReference(notification.sourceId!);
      else if (actionId === 'openNotificationCase') await this.cases.openReference(notification.sourceId!);
      else {
        const id = notification.payload?.['campaignId'];
        if (id) await this.campaigns.loadReference(id);
        if (profileId !== this.profiles.activeUserId()) return;
        await this.activitiesStore.ensureActivitiesPopupLoaded();
        if (profileId !== this.profiles.activeUserId()) return;
        this.campaigns.activityCampaign.set(id ? this.campaigns.known()[id] ?? null : null);
        this.activitiesStore.openActivities('rates');
      }
      await markRead();
      return;
    }
    if (actionId === 'openNotificationChatRequests' || actionId === 'openNotificationChats') {
      this.store.close();
      this.contactChatAccess.requestsOpen.set(actionId === 'openNotificationChatRequests');
      this.activitiesStore.openActivities('chats');
      await this.activitiesStore.ensureActivitiesPopupLoaded();
      await markRead();
      return;
    }
    const eventId = this.converter.eventId(notification);
    if (!eventId) {
      return;
    }
    const payload = notification.payload;
    const eventTitle = `${payload?.['eventTitle'] ?? notification.title ?? ''}`.trim() || 'Event';
    const invitation = actionId === 'openNotificationInvitation';
    this.store.close();
    try {
      await this.activitiesStore.ensureActivitiesPopupLoaded();
      if (profileId !== this.profiles.activeUserId()) return;
      this.activitiesStore.openActivities(
        'events',
        invitation ? 'invitations' : 'active-events'
      );
      this.eventSubeventsStore.openEventSubeventsListPopup({
        eventId,
        host: 'activities',
        target: 'events',
        title: eventTitle,
        startAtIso: `${payload?.['startAtIso'] ?? ''}`.trim() || null,
        editorAction: 'view'
      });
      const resourceType = this.notificationResourceType(actionId);
      const ownerId = `${payload?.['ownerId'] ?? ''}`.trim();
      const subEventId = `${payload?.['subEventId'] ?? ''}`.trim();
      if (!resourceType || !ownerId || !subEventId) {
        return;
      }
      this.resourcePopupStore.requestSubEventResourcePopup({
        type: resourceType,
        ownerId,
        eventId,
        subEventId,
        parentTitle: eventTitle,
        popupHeader: {
          title: `${eventTitle} - ${resourceType}`
        },
        subEventHeader: {
          title: resourceType
        }
      });
    } catch (error) {
      if (profileId !== this.profiles.activeUserId()) return;
      this.dialogStore.openInfo(
        error instanceof Error && error.message.trim()
          ? error.message
          : 'Unable to open this notification.',
        {
          title: 'notifications.target.unavailable.title',
          confirmTone: 'danger'
        }
      );
    }
  }

  private notificationResourceType(actionId: string): AppConstants.AssetType | null {
    switch (actionId) {
      case 'openNotificationTransport':
        return AppConstants.ASSET_TYPE_TRANSPORT;
      case 'openNotificationAccommodation':
        return AppConstants.ASSET_TYPE_ACCOMMODATION;
      case 'openNotificationSupplies':
        return AppConstants.ASSET_TYPE_SUPPLIES;
      default:
        return null;
    }
  }
}
