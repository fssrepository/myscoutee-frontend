import { Pipe, type PipeTransform, inject } from '@angular/core';
import { type Observable, of, from, map, shareReplay } from 'rxjs';
import { ChatVoiceClipsService } from '../../../shared/core';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type * as ContractTypes from '../../../shared/core/contracts';

export interface ChatPollOptionState {
  id: string;
  text: string;
  votes: Array<{
    userId: string;
    name?: string;
    initials: string;
    gender: ContractTypes.ChatUserGender;
    imageUrl?: string | null;
  }>;
}

export interface ChatPollState {
  question: string;
  options: ChatPollOptionState[];
}

interface ChatTextSegment {
  id: string;
  text: string;
  url?: string;
}

@Pipe({ name: 'chatTextSegments' })
export class ChatTextSegmentsPipe implements PipeTransform {
  transform(text: string | null | undefined): ChatTextSegment[] {
    const value = `${text ?? ''}`;
    const urlPattern = /(https?:\/\/[^\s<]+|www\.[^\s<]+)/gi;
    const segments: ChatTextSegment[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = urlPattern.exec(value)) !== null) {
      if (match.index > lastIndex) {
        segments.push({
          id: `text:${lastIndex}`,
          text: value.slice(lastIndex, match.index)
        });
      }
      const rawUrl = AppUtils.trimEndCharacters(match[0], "),.;!?");
      const trailing = match[0].slice(rawUrl.length);
      segments.push({
        id: `link:${match.index}`,
        text: rawUrl,
        url: rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`
      });
      if (trailing) {
        segments.push({
          id: `text:${match.index + rawUrl.length}`,
          text: trailing
        });
      }
      lastIndex = match.index + match[0].length;
    }
    if (lastIndex < value.length) {
      segments.push({
        id: `text:${lastIndex}`,
        text: value.slice(lastIndex)
      });
    }
    return segments.length > 0 ? segments : [{ id: 'text:0', text: value }];
  }
}

function normalizeChatUserGender(value: unknown): ContractTypes.ChatUserGender {
  const normalized = `${value ?? ''}`.trim().toLowerCase();
  if (normalized === 'deleted' || normalized === 'du') {
    return 'deleted';
  }
  return normalized === 'woman' || normalized.startsWith('w') || normalized.startsWith('f') ? 'woman' : 'man';
}

export function parsePollState(attachment: ContractTypes.ChatMessageAttachment): ChatPollState {
  const fallbackOptions = `${attachment.subtitle ?? ''}`
    .split('\n')
    .map(option => option.trim())
    .filter(Boolean);
  try {
    const parsed = JSON.parse(`${attachment.description ?? ''}`);
    const question = `${parsed?.question ?? attachment.title ?? ''}`.trim();
    const options = Array.isArray(parsed?.options)
      ? parsed.options
          .map((option: unknown, index: number): ChatPollOptionState | null => {
            const value = option as Partial<ChatPollOptionState>;
            const text = `${value.text ?? ''}`.trim();
            if (!text) {
              return null;
            }
            return {
              id: `${value.id ?? `${attachment.id}:option:${index + 1}`}`,
              text,
              votes: Array.isArray(value.votes)
                ? value.votes
                    .map((vote: unknown): ChatPollOptionState['votes'][number] | null => {
                      const voteValue = vote as {
                        userId?: unknown;
                        name?: unknown;
                        initials?: unknown;
                        gender?: unknown;
                        imageUrl?: unknown;
                      };
                      const userId = `${voteValue.userId ?? ''}`.trim();
                      if (!userId) {
                        return null;
                      }
                      return {
                        userId,
                        name: `${voteValue.name ?? ''}`.trim() || undefined,
                        initials: `${voteValue.initials ?? 'ME'}`.trim() || 'ME',
                        gender: normalizeChatUserGender(voteValue.gender),
                        imageUrl: `${voteValue.imageUrl ?? ''}`.trim() || null
                      };
                    })
                    .filter((vote: ChatPollOptionState['votes'][number] | null): vote is ChatPollOptionState['votes'][number] => vote !== null)
                : []
            };
          })
          .filter((option: ChatPollOptionState | null): option is ChatPollOptionState => option !== null)
      : [];
    if (question && options.length > 0) {
      return { question, options };
    }
  } catch {
    // Older poll data may not be JSON; fall through to the attachment fields.
  }
  return {
    question: `${attachment.title ?? 'Poll'}`.trim() || 'Poll',
    options: fallbackOptions.map((option, index) => ({
      id: `${attachment.id}:option:${index + 1}`,
      text: option,
      votes: []
    }))
  };
}

@Pipe({ name: 'chatPoll' })
export class ChatPollPipe implements PipeTransform {
  transform(attachment: ContractTypes.ChatMessageAttachment, members: number, userId: string) {
    const poll = parsePollState(attachment);
    const total = Math.max(1, members, poll.options.reduce((n, option) => n + option.votes.length, 0));
    return {
      question: poll.question,
      voted: poll.options.some(option => option.votes.some(vote => vote.userId === userId)),
      options: poll.options.map(option => ({
        ...option,
        voters: option.votes.slice(0, 3),
        percent: Math.round(option.votes.length / total * 100)
      }))
    };
  }
}

@Pipe({ name: 'chatDeletedLabel' })
export class ChatDeletedLabelPipe implements PipeTransform {
  transform(message: ContractTypes.ChatMessageDto): string {
    if (message.deliveryState === 'pending') {
      return 'Deleting message';
    }
    return message.mine || message.deletedByName === 'You'
      ? 'You deleted this message'
      : `${message.deletedByName || message.sender} deleted this message`;
  }
}

@Pipe({ name: 'chatEmojiSuggestions' })
export class ChatEmojiSuggestionsPipe implements PipeTransform {
  transform(text: string) {
    return AppUtils.asciiEmojiSuggestionsForToken(AppUtils.trailingAsciiEmojiToken(text), 6);
  }
}

@Pipe({ name: 'chatVoiceSource' })
export class ChatVoiceSourcePipe implements PipeTransform {
  private readonly clips = inject(ChatVoiceClipsService);

  transform(source: string | null | undefined, cache: Map<string, Observable<string>>): Observable<string> {
    const url = source?.trim() || '';
    if (!this.clips.isVoiceClipUrl(url)) return of(url);
    const cached = cache.get(url);
    if (cached) return cached;
    const audio = from(this.clips.loadVoiceClipByUrl(url)).pipe(
      map(clip => clip?.dataUrl ?? ''),
      shareReplay(1)
    );
    cache.set(url, audio);
    return audio;
  }
}
