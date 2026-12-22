import { chatCounters, transportCount } from '@fssrepository/myscoutee-base/app/shared/core/common/chat-counters';
import type { UserChatCountersDto } from '../contracts/accounts/workspace-user.interface';

export const WORKSPACE_CHAT_CHANNELS = [
  'event', 'subEvent', 'group', 'service', 'campaign', 'cases', 'groupSupport'
] as const;

export function workspaceChatCounters(counters: UserChatCountersDto | null | undefined, count = transportCount) {
  const channels = {} as Record<typeof WORKSPACE_CHAT_CHANNELS[number], number>;
  for (const channel of WORKSPACE_CHAT_CHANNELS) channels[channel] = count(counters?.[channel]);
  return { ...chatCounters(counters, count), ...channels };
}
