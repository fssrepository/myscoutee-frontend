import { LocalChatThreadMapper } from '@fssrepository/myscoutee-base/app/shared/core/local/source/mappers/chat/chat-thread.mapper';
import type { ChatDTO } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import type { ChatMetricsDTO } from '../../../../contracts/chat/event-chat.interface';
import type { ChatThreadRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import type { RecordToDtoListMapper } from '@fssrepository/myscoutee-base/app/shared/core/local/source/mappers/common/mapper.types';

export class EventChatThreadMapper extends LocalChatThreadMapper {
  static override toDto(record: ChatThreadRecord): ChatDTO {
    return { ...super.toDto(record), metrics: null };
  }

  static withMetrics(dto: ChatDTO, metrics: ChatMetricsDTO | null | undefined): ChatDTO {
    return {
      ...dto,
      memberIds: [...(dto.memberIds ?? [])],
      members: this.cloneMembers(dto.members),
      supportCase: this.cloneSupportCase(dto.supportCase),
      metrics: this.cloneMetrics(metrics)
    };
  }

  private static cloneMetrics(metrics: ChatMetricsDTO | null | undefined): ChatMetricsDTO | null {
    return metrics
      ? {
          members: metrics.members ? { ...metrics.members } : null,
          transport: metrics.transport ? { ...metrics.transport } : null,
          accommodation: metrics.accommodation ? { ...metrics.accommodation } : null,
          supplies: metrics.supplies ? { ...metrics.supplies } : null,
          groupsCount: metrics.groupsCount ?? null,
          pendingTotal: Math.max(0, Math.trunc(Number(metrics.pendingTotal) || 0))
        }
      : null;
  }
}

export const eventChatThreadMapper =
  EventChatThreadMapper satisfies RecordToDtoListMapper<ChatThreadRecord, ChatDTO>;
