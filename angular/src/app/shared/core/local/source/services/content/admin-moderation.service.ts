import { baseGroupId, groupType, isBaseGroupId } from '../../../../contracts/groups/group-type';
import type { ChatThreadRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import type { NotificationRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/notifications/notification.entity';
import { Injectable, inject } from '@angular/core';

import type { AdminUserDto } from '../../../../contracts/administration/admin.interface';
import type { AdminModerationActionResult, AdminModerationUserPatch } from '../../../../base/services/content/admin-moderation.service';
import type { ChatMessageDto, SupportCaseStatus } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';

import { LocalAdminModerationRepository } from '../../repositories/content/admin-moderation.repository';
import { WorkspaceNotificationsRepository } from '../../repositories/notifications/workspace-notifications.repository';
import { LocalAdminSupportSessionService } from '../accounts/admin-support-session.service';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';
import { WorkspaceLocalUsersService } from '../accounts/workspace-users.service';
import { LocalCommunityGroupsRepository } from '../../repositories/groups/community-groups.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';

const ADMIN_MODERATION_WARN_ROUTE = '/admin/reports/warn';
const ADMIN_MODERATION_BLOCK_ROUTE = '/admin/reports/block';
const ADMIN_MODERATION_UNBLOCK_ROUTE = '/admin/reports/unblock';

@Injectable({
  providedIn: 'root'
})
export class LocalAdminModerationService extends LocalRouteDelayService {
  private readonly moderationRepository = inject(LocalAdminModerationRepository);
  private readonly notificationsRepository = inject(WorkspaceNotificationsRepository);
  private readonly supportSession = inject(LocalAdminSupportSessionService);
  private readonly usersService = inject(WorkspaceLocalUsersService);
  private readonly groups = inject(LocalCommunityGroupsRepository);
  private readonly users = inject(WorkspaceUsersRepository);

  baseGroupId(userId: string): string | null {
    const groupId = this.users.queryUserById(userId)?.workspaceGroupId;
    return isBaseGroupId(groupId) ? groupId! : baseGroupId(groupType(groupId ? this.groups.find(groupId)?.groupType : null));
  }

  requireScope(adminId: string, userId: string): void {
    if (this.users.queryUserById(adminId)?.admin !== true) throw new Error('App-admin access required');
    if (this.baseGroupId(adminId) !== this.baseGroupId(userId)) throw new Error('Case not found in this workspace');
  }

  async warnUser(
    userId: string,
    admin: AdminUserDto | null | undefined,
    message: string,
    reportId?: string | null
  ): Promise<AdminModerationActionResult | null> {
    return this.withRouteDelay(ADMIN_MODERATION_WARN_ROUTE, async (): Promise<AdminModerationActionResult | null> => {
      const normalizedUserId = userId.trim();
      if (!normalizedUserId) {
        return null;
      }
      const resolvedAdmin = this.resolveAdmin(admin);
      if (!resolvedAdmin) {
        return null;
      }
      this.requireScope(resolvedAdmin.id, normalizedUserId);
      const supportPatch = await this.appendSupportMessage(normalizedUserId, resolvedAdmin, message, 'warned');
      const normalizedReportId = `${reportId ?? ''}`.trim();
      if (normalizedReportId) {
        await this.moderationRepository.whenReady();
        await this.moderationRepository.setReportWarned(
          normalizedReportId,
          resolvedAdmin.id,
          new Date().toISOString()
        );
      }
      return { userPatch: supportPatch };
    });
  }

  async blockUser(
    userId: string,
    admin: AdminUserDto | null | undefined,
    message: string
  ): Promise<AdminModerationActionResult | null> {
    return this.withRouteDelay(ADMIN_MODERATION_BLOCK_ROUTE, async (): Promise<AdminModerationActionResult | null> => {
      const normalizedUserId = userId.trim();
      if (!normalizedUserId) {
        return null;
      }
      const resolvedAdmin = this.resolveAdmin(admin);
      if (!resolvedAdmin) {
        return null;
      }
      this.requireScope(resolvedAdmin.id, normalizedUserId);
      const user = this.supportSession.findUser(normalizedUserId);
      if (!user || user.profileStatus === 'blocked') return null;
      await this.supportSession.saveUser({
        ...user,
        previousProfileStatus: user.profileStatus,
        profileStatus: 'blocked'
      });
      const supportPatch = await this.appendSupportMessage(normalizedUserId, resolvedAdmin, message, 'blocked');
      return {
        userPatch: {
          ...supportPatch,
          profileStatus: 'blocked',
          blockedAtIso: new Date().toISOString()
        }
      };
    });
  }

  async unblockUser(
    userId: string,
    admin: AdminUserDto | null | undefined
  ): Promise<AdminModerationActionResult | null> {
    return this.withRouteDelay(ADMIN_MODERATION_UNBLOCK_ROUTE, async (): Promise<AdminModerationActionResult | null> => {
      const normalizedUserId = userId.trim();
      if (!normalizedUserId) {
        return null;
      }
      const resolvedAdmin = this.resolveAdmin(admin);
      if (!resolvedAdmin) {
        return null;
      }
      this.requireScope(resolvedAdmin.id, normalizedUserId);
      const user = this.supportSession.findUser(normalizedUserId);
      if (user?.profileStatus !== 'blocked') return null;
      const nextStatus = user.previousProfileStatus && user.previousProfileStatus !== 'blocked'
        ? user.previousProfileStatus
        : 'public';
      await this.supportSession.saveUser({
        ...user,
        previousProfileStatus: undefined,
        profileStatus: nextStatus
      });
      return {
        userPatch: {
          userId: normalizedUserId,
          profileStatus: nextStatus,
          blockedAtIso: null,
          ...this.supportSession.supportChatSummary(resolvedAdmin.id, normalizedUserId)
        }
      };
    });
  }

  async sendSupportMessage(
    userId: string,
    admin: AdminUserDto | null | undefined,
    message: string,
    status: SupportCaseStatus,
    stableMessageId?: string
  ): Promise<AdminModerationUserPatch | null> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return null;
    }
    const resolvedAdmin = this.resolveAdmin(admin);
    if (!resolvedAdmin) {
      return null;
    }
    return await this.appendSupportMessage(normalizedUserId, resolvedAdmin, message, status, stableMessageId);
  }

  async sendFeedbackResolvedNotification(
    feedbackId: string,
    userId: string,
    admin: AdminUserDto | null | undefined,
    message: string,
    subject?: string | null
  ): Promise<void> {
    const normalizedFeedbackId = feedbackId.trim();
    const normalizedUserId = userId.trim();
    if (!normalizedFeedbackId || !normalizedUserId) {
      return;
    }
    const resolvedAdmin = this.resolveAdmin(admin);
    if (!resolvedAdmin) {
      return;
    }
    await this.notificationsRepository.whenReady();
    const normalizedSubject = `${subject ?? ''}`.trim();
    const nowIso = new Date().toISOString();
    const notification: NotificationRecord = {
      id: `feedback-resolved:${normalizedFeedbackId}:${normalizedUserId}:${Date.now()}`,
      recipientUserId: normalizedUserId,
      kind: 'feedback-resolved',
      category: 'app-admin',
      title: normalizedSubject || 'Feedback',
      message,
      createdAtIso: nowIso,
      readAtIso: null,
      senderUserId: resolvedAdmin.id,
      senderName: resolvedAdmin.name,
      senderAvatarUrl: resolvedAdmin.images?.[0] ?? null,
      actionPath: '/game',
      sourceType: 'feedback',
      sourceId: normalizedFeedbackId,
      payload: {
        feedbackId: normalizedFeedbackId,
        ...(normalizedSubject ? { feedbackSubject: normalizedSubject } : {}),
        senderUserId: resolvedAdmin.id,
        senderName: resolvedAdmin.name,
        notification_tone: 'success',
        notification_status_badge_fallback: 'Resolved',
        notification_status_badge_tone: 'success'
      }
    };
    const appended = this.notificationsRepository.append([notification]);
    if (appended.length > 0) {
      this.usersService.syncRealtimeNotificationCount(
        normalizedUserId,
        this.notificationsRepository.unreadCount(normalizedUserId)
      );
      await this.notificationsRepository.flushToIndexedDb();
    }
  }

  private async appendSupportMessage(
    userId: string,
    admin: AdminUserDto,
    text: string,
    status: SupportCaseStatus,
    stableMessageId?: string
  ): Promise<AdminModerationUserPatch> {
    const reportedUser = this.supportSession.findUser(userId);
    const workspaceGroupId = this.users.queryUserById(userId)?.workspaceGroupId;
    const moderator = this.users.queryUserById(admin.id);
    const appSupport = moderator?.admin === true;
    if (appSupport) this.requireScope(admin.id, userId);
    if (!appSupport && workspaceGroupId && moderator?.workspaceGroupId !== workspaceGroupId) {
      throw new Error('Moderator and recipient must belong to the same workspace.');
    }
    const now = new Date();
    const nowIso = now.toISOString();
    const groupSupport = !appSupport && workspaceGroupId;
    const chatId = `${groupSupport ? 'c-moderation-group-' : 'c-support-admin-'}${userId}`;
    const chatTitle = groupSupport ? (this.groups.find(groupSupport)?.name ?? groupSupport) : 'MyScoutee Support';
    const messageId = stableMessageId || `m-admin-${Date.now()}`;
    const adminAvatar = {
      id: admin.id,
      initials: admin.initials,
      gender: admin.id.includes('noel') ? 'man' as const : 'woman' as const
    };
    const userChat: ChatThreadRecord = {
      id: chatId,
      avatar: admin.initials,
      title: chatTitle,
      lastMessage: text,
      lastSenderId: admin.id,
      memberIds: [userId, admin.id],
      unread: 1,
      dateIso: nowIso,
      channelType: groupSupport ? 'groupSupport' : 'appSupport',
      ownerUserId: userId,
      supportBaseGroupId: appSupport ? this.baseGroupId(admin.id) : null,
      supportCase: groupSupport ? undefined : this.supportCase(status, admin, nowIso)
    };
    const userMessage: ChatMessageDto = {
      id: messageId,
      sender: admin.name,
      senderAvatar: adminAvatar,
      text,
      time: now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
      sentAtIso: nowIso,
      mine: false,
      readBy: []
    };
    const adminChat: ChatThreadRecord = {
      ...userChat,
      avatar: reportedUser?.initials || 'U',
      title: `${chatTitle} · ${reportedUser?.name || 'Reported user'}`,
      unread: 0,
      ownerUserId: admin.id
    };
    const adminMessage: ChatMessageDto = {
      ...userMessage,
      mine: true,
      readBy: []
    };
    if (userId !== admin.id) await this.supportSession.upsertSupportChatMessage(userChat, userMessage, true);
    await this.supportSession.upsertSupportChatMessage(adminChat, adminMessage, false);
    return {
      userId,
      hasSupportChat: true,
      supportChatUnread: 0,
      supportChatId: chatId
    };
  }

  private supportCase(status: SupportCaseStatus, admin: AdminUserDto, updatedAtIso: string): ChatThreadRecord['supportCase'] {
    return {
      status,
      assignee: {
        userId: admin.id,
        name: admin.name,
        initials: admin.initials
      },
      updatedAtIso
    };
  }

  private resolveAdmin(admin: AdminUserDto | null | undefined): AdminUserDto | null {
    const id = `${admin?.id ?? ''}`.trim();
    if (!id) {
      return null;
    }
    return {
      id,
      name: `${admin?.name ?? ''}`.trim() || 'Admin',
      initials: `${admin?.initials ?? ''}`.trim() || 'AD',
      email: `${admin?.email ?? ''}`.trim() || `${id}@myscoutee.local`,
      headline: admin?.headline ?? null,
      about: admin?.about ?? null,
      images: [...(admin?.images ?? [])]
    };
  }
}
