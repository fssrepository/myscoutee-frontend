import { HelpDocuments } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/help/help-documents';
import type { HelpCenterDocumentKind } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import type { HelpCenterRevisionDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import type { HelpCenterRevisionRecord, HelpCenterTable } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/content/content.entity';
import { Injectable, inject } from '@angular/core';

import { APP_STATIC_DATA } from '../../../../common/app-static-data';

import type { HelpCenterAuditEntryDto, HelpCenterRevisionSaveRequestDto, HelpCenterStateDto } from '../../../../contracts';
import { WorkspaceHelpContent } from '../../../../base/builders';

import { WorkspaceHelpCenterRepository } from '../../repositories/help/workspace-help-center.repository';
import { WorkspaceHelpMapper } from '../../mappers';

@Injectable({
  providedIn: 'root'
})
export class WorkspaceLocalHelpCenterService extends HelpDocuments {
  protected get content() { return WorkspaceHelpContent; }
  protected get catalog() { return APP_STATIC_DATA; }

  protected readonly helpCenterRepository = inject(WorkspaceHelpCenterRepository);

  async loadAdminState(
    adminUserId: string,
    kind: HelpCenterDocumentKind = 'help',
    lang = 'en',
    contextKey?: string | null
  ): Promise<HelpCenterStateDto> {
    const documentKind = this.normalizeKind(kind);
    const language = this.normalizeLang(lang);
    const context = this.normalizeContextKey(documentKind, contextKey, false);
    await Promise.all([
      this.helpCenterRepository.whenReady(),
      this.routeDelay.waitForRouteDelay(this.adminRoute(documentKind))
    ]);
    const groupId = this.helpCenterRepository.groupForUser(adminUserId);
    const table = this.table(documentKind === 'privacy' ? null : groupId);
    this.assertBootstrappedState(table, documentKind, language, context);
    this.ensureEditable(table, documentKind, context);
    return this.stateFromTable(table, documentKind, language, context, true);
  }

  async saveRevision(request: HelpCenterRevisionSaveRequestDto, kind: HelpCenterDocumentKind = 'help'): Promise<HelpCenterStateDto> {
    await this.helpCenterRepository.whenReady();
    const groupId = kind === 'privacy' ? null : this.helpCenterRepository.groupForUser(request.actorUserId);
    const documentKind = this.normalizeKind(kind);
    const language = this.normalizeLang(request?.lang);
    const contextKey = this.normalizeContextKey(documentKind, request?.contextKey, true);
    const table = this.table(groupId);
    this.ensureEditable(table, documentKind, contextKey, request.baseRevisionId);
    const nowIso = new Date().toISOString();
    const actorUserId = this.normalizeActor(request.actorUserId);
    const latest = this.latestRevision(table, documentKind, language, contextKey);
    const version = Math.max(0, Math.trunc(Number(latest?.version) || 0)) + 1;
    const revisionId = this.newId(`${documentKind}-rev`);
    const revision: HelpCenterRevisionDto = {
      id: revisionId,
      documentKind,
      contextKey,
      lang: language,
      languageLabel: this.languageLabel(language),
      version,
      title: this.nonEmptyText(request.title, this.defaultTitle(documentKind, version, language)),
      summary: this.nonEmptyText(request.summary, ''),
      description: this.nonEmptyText(request.description, ''),
      headerColor: this.normalizeHeaderColor(request.headerColor),
      presentation: documentKind === 'explanation' && request.presentation === 'tour' ? 'tour' : 'document',
      sections: this.normalizeSections(request.sections, documentKind),
      active: false,
      createdAtIso: nowIso,
      createdByUserId: actorUserId,
      updatedAtIso: nowIso,
      updatedByUserId: actorUserId
    };
    const audit = this.auditEntry({
      action: 'create',
      actorUserId,
      revision,
      message: request.baseRevisionId?.trim()
        ? `Created v${version} from ${request.baseRevisionId.trim()}.`
        : `Created v${version}.`
    });

    this.helpCenterRepository.updateTable(current => {
      return {
        ...current,
        seeded: current.seeded || documentKind === 'help',
        seededKinds: { ...(current.seededKinds ?? {}), [documentKind]: true },
        activeRevisionIdsByKind: { ...(current.activeRevisionIdsByKind ?? {}) },
        revisionsById: {
          ...this.normalizedRevisionsById(current),
          [revisionId]: WorkspaceHelpMapper.toRecord(revision)
        },
        revisionIds: [...current.revisionIds, revisionId],
        auditById: {
          ...current.auditById,
          [audit.id]: WorkspaceHelpMapper.toRecord(audit)
        },
        auditIds: [...current.auditIds, audit.id]
      };
    }, groupId);
    await Promise.all([
      this.helpCenterRepository.flushToIndexedDb(),
      this.routeDelay.waitForRouteDelay(`/admin/${documentKind}/revisions`)
    ]);
    return this.stateFromTable(this.table(groupId), documentKind, language, contextKey, true);
  }

  activateRevision(revisionId: string, actorUserId: string, kind: HelpCenterDocumentKind = 'help') {
    return this.changeRevision('activate', revisionId.trim(), actorUserId, kind);
  }

  deleteRevision(revisionId: string, actorUserId: string, kind: HelpCenterDocumentKind = 'help') {
    return this.changeRevision('delete', revisionId.trim(), actorUserId, kind);
  }

  private async changeRevision(
    action: 'activate' | 'delete', id: string, actorUserId: string, kind: HelpCenterDocumentKind
  ): Promise<HelpCenterStateDto> {
    await this.helpCenterRepository.whenReady();
    const groupId = kind === 'privacy' ? null : this.helpCenterRepository.groupForUser(actorUserId);
    const table = this.table(groupId);
    const row = table.revisionsById[id];
    if (!row || this.content.storedDocumentKind(row.documentKind) !== kind) {
      throw new Error(`${this.documentLabel(kind)} revision not found.`);
    }
    const language = this.revisionLang(row);
    const context = this.revisionContextKey(row);
    this.ensureEditable(table, kind, context, id);
    const previous = this.activeRevisionId(table, kind, language, context);
    const audit = this.auditEntry({
      action, actorUserId, revision: WorkspaceHelpMapper.toDto(row),
      message: `${action === 'activate' ? 'Activated' : 'Deleted'} v${row.version}.`
    });

    this.helpCenterRepository.updateTable(current => {
      const revisionsById = { ...current.revisionsById };
      let revisionIds = current.revisionIds;
      let active: string | null = id;
      if (action === 'delete') {
        delete revisionsById[id];
        revisionIds = revisionIds.filter(key => key !== id);
        active = previous === id
          ? this.latestRevision({ revisionIds, revisionsById }, kind, language, context)?.id ?? null
          : previous;
      }
      if (previous && previous !== active && revisionsById[previous]) {
        revisionsById[previous] = { ...revisionsById[previous], active: false };
      }
      if (active && active !== previous) {
        revisionsById[active] = { ...revisionsById[active], active: true };
      }
      return {
        ...current,
        seeded: action === 'delete' || current.seeded,
        activeRevisionId: kind === 'help' && language === 'en' ? active : current.activeRevisionId,
        activeRevisionIdsByKind: {
          ...current.activeRevisionIdsByKind,
          [this.activeRevisionKey(kind, language, context)]: active
        },
        revisionsById,
        revisionIds,
        auditById: { ...current.auditById, [audit.id]: WorkspaceHelpMapper.toRecord(audit) },
        auditIds: [...current.auditIds, audit.id]
      };
    }, groupId);
    await Promise.all([
      this.helpCenterRepository.flushToIndexedDb(),
      this.routeDelay.waitForRouteDelay(`/admin/${kind}/revisions/${action}`)
    ]);
    return this.stateFromTable(this.table(groupId), kind, language, context, true);
  }

  private ensureEditable(table: HelpCenterTable, kind: HelpCenterDocumentKind, context?: string | null, revisionId?: string | null): void {
    const systemContext = kind === 'explanation' && (
      APP_STATIC_DATA.explainableSurfaces.some(surface => surface.key === context && surface.isSystem)
      || Object.values(table.revisionsById).some(revision => revision.documentKind === kind && revision.contextKey === context && revision.isSystem)
    );
    if (systemContext || table.revisionsById[revisionId?.trim() ?? '']?.isSystem) {
      throw new Error('System content is not editable.');
    }
  }

  private latestRevision(
    table: Pick<HelpCenterTable, 'revisionIds' | 'revisionsById'>,
    kind: HelpCenterDocumentKind, language: string, context: string | null
  ): HelpCenterRevisionRecord | null {
    return table.revisionIds.reduce<HelpCenterRevisionRecord | null>((latest, id) => {
      const row = table.revisionsById[id];
      if (!row || this.content.storedDocumentKind(row.documentKind) !== kind
        || this.revisionLang(row) !== language || this.revisionContextKey(row) !== context) return latest;
      return !latest || (Number(row.version) || 0) > (Number(latest.version) || 0) ? row : latest;
    }, null);
  }

  private auditEntry(options: {
    action: HelpCenterAuditEntryDto['action'];
    actorUserId: string;
    revision: HelpCenterRevisionDto;
    message: string;
  }): HelpCenterAuditEntryDto {
    const documentKind = this.revisionKind(options.revision);
    return WorkspaceHelpMapper.auditEntry(options.revision, options.action, options.message, { id: this.newId(`${documentKind}-audit`), documentKind, lang: this.revisionLang(options.revision), languageLabel: this.languageLabel(this.revisionLang(options.revision)), actorUserId: this.normalizeActor(options.actorUserId) });
  }

  private defaultTitle(kind: HelpCenterDocumentKind, version: number, lang = 'en'): string {
    return WorkspaceHelpContent.defaultTitle(kind, version, lang);
  }

  protected requestContentLang(lang: string | null | undefined): string {
    return WorkspaceHelpContent.requestContentLanguage(lang, this.availableLanguages());
  }

  private adminRoute(kind: HelpCenterDocumentKind): string {
    return `/admin/${kind}`;
  }

  private normalizeActor(actorUserId: string): string {
    return this.nonEmptyText(actorUserId, 'admin');
  }

  private newId(prefix: string): string {
    return `${prefix}-${Date.now().toString(36)}-${secureRandomUuid()}`;
  }
}
