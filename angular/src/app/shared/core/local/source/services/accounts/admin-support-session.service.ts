import type { ChatThreadRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import { Injectable, inject } from '@angular/core';

import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import type { ChatMessageDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';

import { WorkspaceChatsRepository } from '../../repositories/chat/workspace-chats.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { WorkspaceUsersMapper } from '../../mappers';

@Injectable({
  providedIn: 'root'
})
export class LocalAdminSupportSessionService {
  private readonly usersRepository = inject(WorkspaceUsersRepository);
  private readonly chatsRepository = inject(WorkspaceChatsRepository);

  findUser(userId: string): UserDto | null {
    const user = this.usersRepository.queryUserById(userId);
    return user ? WorkspaceUsersMapper.toDto(user) : null;
  }

  async saveUser(user: UserDto): Promise<UserDto> {
    const saved = WorkspaceUsersMapper.toDto(
      this.usersRepository.upsertUser(WorkspaceUsersMapper.toRecord(user))
    );
    await this.usersRepository.flushToIndexedDb();
    return saved;
  }

  findChatById(userId: string, chatId: string): ChatThreadRecord | null {
    return this.chatsRepository.queryChatItemById(userId, chatId);
  }

  findChatMessage(chat: ChatThreadRecord, messageId: string) {
    return this.chatsRepository.queryChatMessage(chat, messageId);
  }

  reportEvidence(reporter: string, target: string, chatId: string, messageId: string) {
    if (!chatId || !messageId || !target || !reporter) return null;
    const chat = this.findChatById(reporter, chatId);
    if (!chat?.memberIds.includes(target)) return null;
    const message = this.findChatMessage(chat, messageId);
    return message?.senderAvatar?.userId === target ? { chat, message } : null;
  }

  async upsertSupportChatMessage(
    chat: ChatThreadRecord,
    message: ChatMessageDto,
    unreadForOwner: boolean
  ): Promise<void> {
    this.chatsRepository.upsertSupportChatMessage(chat, message, unreadForOwner);
    await this.chatsRepository.flushToIndexedDb();
  }

  supportChatSummary(adminId: string, userId: string) {
    const chat = this.findSupportChat(adminId, userId);
    return {
      hasSupportChat: Boolean(chat),
      supportChatUnread: Math.max(0, Math.trunc(Number(chat?.unread) || 0)),
      supportChatId: chat?.id ?? null
    };
  }

  private findSupportChat(adminId: string, userId: string): ChatThreadRecord | null {
    const normalizedUserId = `${userId ?? ''}`.trim();
    const normalizedAdminId = `${adminId ?? ''}`.trim();
    if (!normalizedUserId || !normalizedAdminId) {
      return null;
    }
    return this.chatsRepository.queryChatItemById(normalizedAdminId, `c-support-admin-${normalizedUserId}`);
  }
}
