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

// Timestamp collisions are uncommon. Only those buckets need attachment keys.
function contentKey(row: ChatMessageDto): string {
  return JSON.stringify([trimmed(row.senderAvatar?.id), trimmed(row.text), attachmentIdentity(row)]);
}

export class ChatMessageIndex {
  private readonly byId = new Map<string, number>();
  private readonly byClient = new Map<string, number>();
  private readonly byTime = new Map<string, number | Map<string, number>>();
  private readonly pendingByClient = new Map<string, number>();
  private readonly pendingByText = new Map<string, number[]>();
  // Offsets from the end stay valid when a new message arrives at the front.
  private readonly pendingOffsets: number[] = [];
  private readonly pinnedOffsets: number[] = [];

  constructor(public rows: readonly ChatMessageDto[]) {
    rows.forEach((row, index) => this.indexRow(row, index - rows.length));
  }

  prepend(row: ChatMessageDto): ChatMessageDto[] {
    const rows = [row, ...this.rows];
    this.rows = rows;
    this.indexRow(row, -rows.length, true);
    return rows;
  }

  // A single outstanding send normally keeps its position and client key.
  // Leave reordering, collisions and overlapping sends to the full merge.
  confirmPending(position: number, saved: ChatMessageDto): ChatMessageDto[] | null {
    const offset = position - this.rows.length;
    const pending = this.rows[position];
    if (this.pendingOffsets.length !== 1 || this.pendingOffsets[0] !== offset
      || pending.clientId !== saved.clientId || pending.pinnedAtIso || saved.pinnedAtIso
      || this.byId.has(saved.id)) return null;

    const time = trimmed(pending.sentAtIso);
    const newTime = trimmed(saved.sentAtIso);
    if (this.byTime.get(time) !== offset || (time !== newTime && this.byTime.has(newTime))) return null;
    const sentAt = UiDateUtils.toSortableDate(saved.sentAtIso);
    if ((position > 0 && sentAt > UiDateUtils.toSortableDate(this.rows[position - 1].sentAtIso))
      || (position + 1 < this.rows.length && sentAt < UiDateUtils.toSortableDate(this.rows[position + 1].sentAtIso))) {
      return null;
    }

    const rows = this.rows.slice();
    rows[position] = saved;
    this.rows = rows;
    this.byId.delete(trimmed(pending.id));
    this.byTime.delete(time);
    this.pendingOffsets.length = 0;
    this.pendingByClient.clear();
    this.pendingByText.clear();
    this.indexRow(saved, offset);
    return rows;
  }

  private indexRow(row: ChatMessageDto, offset: number, prepend = false): void {
    const id = trimmed(row.id);
    const client = trimmed(row.clientId);
    const time = trimmed(row.sentAtIso);
    if (id && (prepend || !this.byId.has(id))) this.byId.set(id, offset);
    if (client && (prepend || !this.byClient.has(client))) this.byClient.set(client, offset);
    if (time) {
      const previous = this.byTime.get(time);
      if (previous === undefined) {
        this.byTime.set(time, offset);
      } else {
        const bucket = typeof previous === 'number'
          ? new Map([[contentKey(this.rows.at(previous)!), previous]]) : previous;
        const key = contentKey(row);
        if (prepend || !bucket.has(key)) bucket.set(key, offset);
        this.byTime.set(time, bucket);
      }
    }
    if (row.pinnedAtIso) {
      if (prepend) this.pinnedOffsets.unshift(offset);
      else this.pinnedOffsets.push(offset);
    }
    if (!awaitingConfirmation(row)) return;
    if (prepend) this.pendingOffsets.unshift(offset);
    else this.pendingOffsets.push(offset);
    if (!row.mine) return;
    if (client && (prepend || !this.pendingByClient.has(client))) this.pendingByClient.set(client, offset);
    const sameText = this.pendingByText.get(row.text);
    if (!sameText) this.pendingByText.set(row.text, [offset]);
    else if (prepend) sameText.unshift(offset);
    else sameText.push(offset);
  }

  get hasPins(): boolean {
    return this.pinnedOffsets.length > 0;
  }

  pinnedMessages(): ChatMessageDto[] {
    return this.pinnedOffsets.map(offset => this.rows.at(offset)!)
      .sort((a, b) => UiDateUtils.toSortableDate(b.pinnedAtIso!) - UiDateUtils.toSortableDate(a.pinnedAtIso!));
  }

  forEachPending(visit: (row: ChatMessageDto) => void): void {
    this.pendingOffsets.forEach(offset => visit(this.rows.at(offset)!));
  }

  position(id: string): number {
    const offset = this.byId.get(trimmed(id));
    return offset === undefined ? -1 : this.rows.length + offset;
  }

  get(id: string): ChatMessageDto | undefined {
    return this.rows[this.position(id)];
  }

  match(message: ChatMessageDto): ChatMessageDto | undefined {
    // Preserve first-match order even when legacy and client identifiers disagree.
    const first = Math.min(this.byId.get(trimmed(message.id)) ?? Infinity,
      this.byClient.get(trimmed(message.clientId)) ?? Infinity);
    const time = this.byTime.get(trimmed(message.sentAtIso));
    if (typeof time === 'number') {
      if (time < first && isSameChatMessage(this.rows.at(time)!, message)) return this.rows.at(time);
    } else if (time) {
      return this.rows.at(Math.min(first, time.get(contentKey(message)) ?? Infinity));
    }
    return this.rows.at(first);
  }

  matchPending(message: ChatMessageDto): ChatMessageDto | undefined {
    if (!message.mine) return undefined;
    const exact = this.pendingByClient.get(trimmed(message.clientId));
    if (exact !== undefined) return this.rows.at(exact);
    // Older acknowledgements only carry text and time. Ignore unrelated history.
    const candidates = this.pendingByText.get(message.text);
    if (!candidates) return undefined;
    const sentAt = UiDateUtils.toSortableDate(message.sentAtIso);
    let nearest: ChatMessageDto | undefined;
    let distance = Number.POSITIVE_INFINITY;
    candidates.forEach(offset => {
      const row = this.rows.at(offset)!;
      const diff = Math.abs(UiDateUtils.toSortableDate(row.sentAtIso) - sentAt);
      if (diff <= pendingMatchWindowMs && diff < distance) {
        nearest = row;
        distance = diff;
      }
    });
    return nearest;
  }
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
