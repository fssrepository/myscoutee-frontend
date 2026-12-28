import type { ChatRecord, ChatThreadRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import { Injectable, inject } from '@angular/core';

import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import type { ChatMessageMutation, ChatMessageDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';

import { WorkspaceChatsRepository } from '../../repositories/chat/workspace-chats.repository';
import { LocalShareTokensRepository } from '../../repositories/content/share-tokens.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { WorkspaceUsersMapper } from '../../mappers';

@Injectable({
  providedIn: 'root'
})
export class LocalAdminSupportSessionService {
  private readonly usersRepository = inject(WorkspaceUsersRepository);
  private readonly chatsRepository = inject(WorkspaceChatsRepository);
  private readonly shareTokensRepository = inject(LocalShareTokensRepository);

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

  async appendChatMessage(chat: ChatRecord, message: ChatMessageDto): Promise<ChatMessageDto | null> {
    const saved = this.chatsRepository.appendChatMessage(chat, message);
    await this.chatsRepository.flushToIndexedDb();
    return saved;
  }

  async updateChatMessage(
    chat: ChatRecord,
    messageId: string,
    mutation: ChatMessageMutation
  ): Promise<ChatMessageDto | null> {
    const saved = this.chatsRepository.updateChatMessage(chat, messageId, mutation);
    await this.chatsRepository.flushToIndexedDb();
    return saved;
  }

  async upsertSupportChatMessage(
    chat: ChatThreadRecord,
    message: ChatMessageDto,
    unreadForOwner: boolean
  ): Promise<void> {
    this.chatsRepository.upsertSupportChatMessage(chat, message, unreadForOwner);
    await this.chatsRepository.flushToIndexedDb();
  }

  supportChatExists(adminId: string, userId: string): boolean {
    return Boolean(this.findSupportChat(adminId, userId));
  }

  supportChatUnread(adminId: string, userId: string): number {
    const chat = this.findSupportChat(adminId, userId);
    return Math.max(0, Math.trunc(Number(chat?.unread) || 0));
  }

  ensureAdminHelpToken(request: {
    adminId: string;
    userId: string;
    targetKey: string;
    targetUrl: string;
  }): string {
    return this.shareTokensRepository.ensureAdminHelpToken(request);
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
