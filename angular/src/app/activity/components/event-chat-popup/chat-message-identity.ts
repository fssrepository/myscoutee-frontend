import { UiDateUtils } from '@fssrepository/myscoutee-components/foundation';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { ChatMessageDto } from '../../../shared/core/contracts';
import { mergeChatReadAvatars } from './chat-message-read-state';

const pendingMatchWindowMs = 45_000;

function trimmed(value?: string | null): string {
  return `${value ?? ''}`.trim();
}

function attachmentIdentity(message: ChatMessageDto): string {
  return (message.attachments ?? [])
    .map(item => [trimmed(item.id), trimmed(item.type), trimmed(item.title)].join(':'))
    .join(',');
}

export function fallbackChatMessageId(message: ChatMessageDto, chatId?: string): string {
  const seed = [trimmed(chatId), trimmed(message.senderAvatar?.id), trimmed(message.sentAtIso),
    trimmed(message.text), attachmentIdentity(message)].join('|');
  return `chat-message:${AppUtils.hashText(seed)}`;
}

export function isSameChatMessage(first: ChatMessageDto, second: ChatMessageDto): boolean {
  const id = trimmed(first.id);
  if (id && id === trimmed(second.id)) return true;
  const clientId = trimmed(first.clientId);
  if (clientId && clientId === trimmed(second.clientId)) return true;
  const sent = trimmed(first.sentAtIso);
  return !!sent && sent === trimmed(second.sentAtIso)
    && trimmed(first.senderAvatar?.id) === trimmed(second.senderAvatar?.id)
    && trimmed(first.text) === trimmed(second.text)
    && attachmentIdentity(first) === attachmentIdentity(second);
}

function awaitingConfirmation(message: ChatMessageDto): boolean {
  return message.deliveryState === 'pending' || message.deliveryState === 'timed-out';
}

export function matchPendingMessageId(messages: readonly ChatMessageDto[], message: ChatMessageDto): string | null {
  if (!message.mine) return null;
  const clientId = trimmed(message.clientId);
  if (clientId) {
    const exact = messages.find(row => row.mine && awaitingConfirmation(row) && trimmed(row.clientId) === clientId);
    if (exact) return exact.id;
  }
  // Old acknowledgements can lack a client ID. Prefer the closest send with the same text.
  const sentAt = UiDateUtils.toSortableDate(message.sentAtIso);
  let nearest: string | null = null;
  let distance = Number.POSITIVE_INFINITY;
  for (const row of messages) {
    if (!row.mine || !awaitingConfirmation(row) || row.text !== message.text) continue;
    const diff = Math.abs(UiDateUtils.toSortableDate(row.sentAtIso) - sentAt);
    if (diff > pendingMatchWindowMs || diff >= distance) continue;
    nearest = row.id;
    distance = diff;
  }
  return nearest;
}

function mergeDuplicate(existing: ChatMessageDto, candidate: ChatMessageDto): ChatMessageDto {
  const preferred = awaitingConfirmation(candidate) && !awaitingConfirmation(existing) ? existing : candidate;
  const fallback = preferred === existing ? candidate : existing;
  const reactions = preferred.reactions ?? [];
  const previous = fallback.reactions ?? [];
  return {
    ...preferred,
    clientId: preferred.clientId || fallback.clientId,
    reactions: reactions.length >= previous.length ? reactions : previous,
    readBy: mergeChatReadAvatars(existing.readBy, candidate.readBy)
  };
}

export function deduplicateChatMessages(messages: readonly ChatMessageDto[]): ChatMessageDto[] {
  const rows: ChatMessageDto[] = [];
  const byId = new Map<string, number>();
  const byClient = new Map<string, number>();
  for (const message of messages) {
    let id = trimmed(message.id);
    let client = trimmed(message.clientId);
    const index = byId.get(id) ?? byClient.get(client) ?? rows.length;
    if (index === rows.length) {
      rows.push(message);
    } else {
      const merged = mergeDuplicate(rows[index], message);
      rows[index] = merged;
      id = trimmed(merged.id);
      client = trimmed(merged.clientId);
    }
    if (id) byId.set(id, index);
    if (client) byClient.set(client, index);
  }
  return rows;
}
