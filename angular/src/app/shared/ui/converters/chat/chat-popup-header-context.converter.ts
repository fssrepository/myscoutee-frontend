import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { ChatDTO, ChatMemberSummaryDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import type { UserDto } from '../../../core/contracts/accounts/workspace-user.interface';
import type {
  PopupHeaderContext,
  PopupHeaderControl,
  PopupHeaderThumb
} from './popup-header.model';

export interface ChatPopupHeaderContextConverterOptions {
  includeThumbs?: boolean;
}

export interface ChatMemberSummarySource {
  id: string;
  user?: Pick<UserDto, 'id' | 'name' | 'initials' | 'gender' | 'images' | 'profileStatus'> | null;
  fallbackName?: string | null;
  imageUrl?: string | null;
}

export class ChatPopupHeaderContextConverter {
  static memberSummaries(sources: readonly ChatMemberSummarySource[]): ChatMemberSummaryDto[] {
    const seenUserIds = new Set<string>();
    return sources.flatMap(source => {
      const id = `${source.id ?? ''}`.trim();
      if (!id || seenUserIds.has(id)) {
        return [];
      }
      seenUserIds.add(id);
      const user = source.user?.id?.trim() === id ? source.user : null;
      const name = `${user?.name ?? source.fallbackName ?? ''}`.trim() || 'User';
      return [{
        id,
        name,
        initials: `${user?.initials ?? ''}`.trim() || AppUtils.initialsFromText(name),
        gender: user?.profileStatus === 'deleted'
          ? 'deleted' as const
          : user?.gender === 'woman' ? 'woman' as const : 'man' as const,
        imageUrl: AppUtils.firstImageUrl(user?.images) || `${source.imageUrl ?? ''}`.trim() || null
      }];
    });
  }

  static convert(
    chat: ChatDTO,
    options: ChatPopupHeaderContextConverterOptions = {}
  ): PopupHeaderContext {
    const chatId = `${chat.id ?? ''}`.trim();
    const title = `${chat.title ?? ''}`.trim() || 'Chat';
    const memberIds = new Set<string>();
    const controls: PopupHeaderControl[] = [];
    const thumbs: PopupHeaderThumb[] = [];
    const maxVisibleThumbs = 4;
    chat.memberIds?.forEach(value => {
      const id = value.trim();
      if (id) memberIds.add(id);
    });
    chat.members?.forEach(member => {
      const id = member.id?.trim();
      if (!id) return;
      memberIds.add(id);
      if (!options.includeThumbs || thumbs.length === maxVisibleThumbs || thumbs.some(thumb => thumb.id === id)) return;
      const label = member.name?.trim() || id;
      thumbs.push({
        id, label,
        initials: member.initials?.trim() || AppUtils.initialsFromText(label),
        imageUrl: member.imageUrl?.trim() || null
      });
    });

    if (chatId && memberIds.size > 0) {
      const hiddenThumbCount = thumbs.length > 0 ? Math.max(0, memberIds.size - thumbs.length) : 0;

      controls.push({
        id: 'members',
        label: 'members',
        summary: this.memberCountLabel(memberIds.size),
        visual: thumbs.length > 0
          ? { kind: 'thumbStack', thumbs, maxVisible: maxVisibleThumbs }
          : { kind: 'icon', icon: 'groups' },
        badge: hiddenThumbCount > 0 ? { value: hiddenThumbCount, tone: 'danger' } : null,
        lookup: {
          type: 'chat',
          id: chatId
        }
      });
    }

    return {
      revision: this.chatHeaderRevision(chatId, title, memberIds, chat.ownerStatus),
      title,
      titleBadge: chat.ownerStatus === 'DR'
        ? { label: 'activities.chat.event.status.underReview', tone: 'warning' }
        : null,
      controls
    };
  }

  private static memberCountLabel(count: number): string {
    return count === 1 ? '1 member' : `${count} members`;
  }

  private static chatHeaderRevision(
    chatId: string,
    title: string,
    memberIds: ReadonlySet<string>,
    ownerStatus: ChatDTO['ownerStatus']
  ): string {
    return ['chat-header', chatId, title, ownerStatus ?? '', ...memberIds].join(':');
  }
}
