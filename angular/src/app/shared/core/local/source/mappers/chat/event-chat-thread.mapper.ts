import { LocalChatThreadMapper } from '@fssrepository/myscoutee-base/app/shared/core/local/source/mappers/chat/chat-thread.mapper';
import type { ChatDTO } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import type { ChatThreadRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import type { RecordToDtoListMapper } from '@fssrepository/myscoutee-base/app/shared/core/local/source/mappers/common/mapper.types';

export class EventChatThreadMapper extends LocalChatThreadMapper {
  static override toDto(record: ChatThreadRecord): ChatDTO {
    return { ...super.toDto(record), metrics: null };
  }
}

export const eventChatThreadMapper =
  EventChatThreadMapper satisfies RecordToDtoListMapper<ChatThreadRecord, ChatDTO>;
