import type { HelpCenterRevisionDto, HelpCenterAuditEntryDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import { LocalHelpCenterMapper } from '@fssrepository/myscoutee-base/app/shared/core/local/source/mappers/help/help-center.mapper';

export class WorkspaceHelpMapper extends LocalHelpCenterMapper {
  static auditEntry(
    revision: HelpCenterRevisionDto,
    action: HelpCenterAuditEntryDto['action'],
    message: string,
    identity: Pick<HelpCenterAuditEntryDto, 'id' | 'documentKind' | 'lang' | 'languageLabel' | 'actorUserId'>
  ): HelpCenterAuditEntryDto {
    return { ...identity, revisionId: revision.id, version: revision.version, action, createdAtIso: new Date().toISOString(), message };
  }
}
