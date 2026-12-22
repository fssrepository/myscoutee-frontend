import { LocalChatMessageMapper } from '@fssrepository/myscoutee-base/app/shared/core/local/source/mappers/chat/chat-message.mapper';
import type { ChatMessageAttachment } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import type {
  ChatMessageAttachmentRecord
} from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';

export class EventChatMessageMapper extends LocalChatMessageMapper {
  protected static override attachmentToDto(record: ChatMessageAttachmentRecord): ChatMessageAttachment {
    return { ...super.attachmentToDto(record), assetType: record.assetType };
  }

  protected static override attachmentToRecord(dto: ChatMessageAttachment): ChatMessageAttachmentRecord {
    return { ...super.attachmentToRecord(dto), assetType: dto.assetType ?? null };
  }
}
