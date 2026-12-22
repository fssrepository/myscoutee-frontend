import { HelpDocuments } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/help/help-documents';
import type { HelpCenterDocumentKind } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import type { HelpCenterRevisionDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import SUPPORTED_CONTENT_LANGUAGES from '../../../../common/content-languages.json';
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
    const version = this.nextVersion(table, documentKind, language, contextKey);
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
        revisionIds: [...current.revisionIds.filter(id => id !== revisionId), revisionId],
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

  async activateRevision(revisionId: string, actorUserId: string, kind: HelpCenterDocumentKind = 'help'): Promise<HelpCenterStateDto> {
    await this.helpCenterRepository.whenReady();
    const groupId = kind === 'privacy' ? null : this.helpCenterRepository.groupForUser(actorUserId);
    const documentKind = this.normalizeKind(kind);
    const language = this.normalizeLang(this.table(groupId).revisionsById[revisionId.trim()]?.lang);
    const normalizedRevisionId = revisionId.trim();
    const table = this.table(groupId);
    const revision = table.revisionsById[normalizedRevisionId];
    const revisionDto = revision ? WorkspaceHelpMapper.toDto(revision) : null;
    if (!revisionDto || this.revisionKind(revisionDto) !== documentKind) {
      throw new Error(`${this.documentLabel(documentKind)} revision not found.`);
    }
    const contextKey = this.revisionContextKey(revisionDto);
    this.ensureEditable(table, documentKind, contextKey, normalizedRevisionId);
    const audit = this.auditEntry({
      action: 'activate',
      actorUserId: this.normalizeActor(actorUserId),
      revision: revisionDto,
      message: `Activated v${revisionDto.version}.`
    });
    this.helpCenterRepository.updateTable(current => {
      const revisionsById = Object.fromEntries(
        current.revisionIds
          .filter(id => Boolean(current.revisionsById[id]))
          .map(id => {
            const item = WorkspaceHelpMapper.toDto(current.revisionsById[id]);
            const itemKind = this.revisionKind(item);
            const itemLang = this.revisionLang(item);
            const itemContext = this.revisionContextKey(item);
            return [id, WorkspaceHelpMapper.toRecord({
              ...item,
              documentKind: itemKind,
              contextKey: itemContext,
              lang: itemLang,
              languageLabel: this.languageLabel(itemLang),
              active: itemKind === documentKind && itemLang === language && itemContext === contextKey
                ? id === normalizedRevisionId
                : item.active
            })];
          })
      ) as Record<string, HelpCenterRevisionRecord>;
      return {
        ...current,
        activeRevisionId: documentKind === 'help' && language === 'en' ? normalizedRevisionId : current.activeRevisionId,
        activeRevisionIdsByKind: {
          ...(current.activeRevisionIdsByKind ?? {}),
          [this.activeRevisionKey(documentKind, language, contextKey)]: normalizedRevisionId
        },
        revisionsById,
        auditById: {
          ...current.auditById,
          [audit.id]: WorkspaceHelpMapper.toRecord(audit)
        },
        auditIds: [...current.auditIds, audit.id]
      };
    }, groupId);
    await Promise.all([
      this.helpCenterRepository.flushToIndexedDb(),
      this.routeDelay.waitForRouteDelay(`/admin/${documentKind}/revisions/activate`)
    ]);
    return this.stateFromTable(this.table(groupId), documentKind, language, contextKey, true);
  }

  async deleteRevision(revisionId: string, actorUserId: string, kind: HelpCenterDocumentKind = 'help'): Promise<HelpCenterStateDto> {
    await this.helpCenterRepository.whenReady();
    const groupId = kind === 'privacy' ? null : this.helpCenterRepository.groupForUser(actorUserId);
    const documentKind = this.normalizeKind(kind);
    const normalizedRevisionId = revisionId.trim();
    const table = this.table(groupId);
    const revision = table.revisionsById[normalizedRevisionId];
    const revisionDto = revision ? WorkspaceHelpMapper.toDto(revision) : null;
    const language = this.normalizeLang(revisionDto?.lang);
    const contextKey = this.revisionContextKey(revisionDto);
    if (!revisionDto || this.revisionKind(revisionDto) !== documentKind) {
      throw new Error(`${this.documentLabel(documentKind)} revision not found.`);
    }
    const remainingIds = table.revisionIds.filter(id => id !== normalizedRevisionId);
    const remainingRevisions = remainingIds
      .map(id => table.revisionsById[id])
      .filter((item): item is HelpCenterRevisionRecord => Boolean(item))
      .map(item => WorkspaceHelpMapper.toDto(item))
      .filter(item => this.revisionKind(item) === documentKind && this.revisionLang(item) === language && this.revisionContextKey(item) === contextKey)
      .sort((left, right) => right.version - left.version);
    const currentActiveRevisionId = this.activeRevisionId(table, documentKind, language, contextKey);
    const nextActiveRevisionId = currentActiveRevisionId === normalizedRevisionId
      ? (remainingRevisions[0]?.id ?? null)
      : currentActiveRevisionId;
    this.ensureEditable(table, documentKind, contextKey, normalizedRevisionId);
    const audit = this.auditEntry({
      action: 'delete',
      actorUserId: this.normalizeActor(actorUserId),
      revision: revisionDto,
      message: `Deleted v${revisionDto.version}.`
    });

    this.helpCenterRepository.updateTable(current => {
      const { [normalizedRevisionId]: _removed, ...revisionsById } = current.revisionsById;
      const normalizedRevisionsById = Object.fromEntries(
        remainingIds
          .filter(id => Boolean(revisionsById[id]))
          .map(id => {
            const item = WorkspaceHelpMapper.toDto(revisionsById[id]);
            const itemKind = this.revisionKind(item);
            const itemLang = this.revisionLang(item);
            const itemContext = this.revisionContextKey(item);
            return [id, WorkspaceHelpMapper.toRecord({
              ...item,
              documentKind: itemKind,
              contextKey: itemContext,
              lang: itemLang,
              languageLabel: this.languageLabel(itemLang),
              active: itemKind === documentKind && itemLang === language && itemContext === contextKey
                ? id === nextActiveRevisionId
                : item.active
            })];
          })
      ) as Record<string, HelpCenterRevisionRecord>;
      return {
        ...current,
        seeded: true,
        activeRevisionId: documentKind === 'help' && language === 'en' ? nextActiveRevisionId : current.activeRevisionId,
        activeRevisionIdsByKind: {
          ...(current.activeRevisionIdsByKind ?? {}),
          [this.activeRevisionKey(documentKind, language, contextKey)]: nextActiveRevisionId
        },
        revisionsById: normalizedRevisionsById,
        revisionIds: remainingIds,
        auditById: {
          ...current.auditById,
          [audit.id]: WorkspaceHelpMapper.toRecord(audit)
        },
        auditIds: [...current.auditIds, audit.id]
      };
    }, groupId);
    await Promise.all([
      this.helpCenterRepository.flushToIndexedDb(),
      this.routeDelay.waitForRouteDelay(`/admin/${documentKind}/revisions/delete`)
    ]);
    return this.stateFromTable(this.table(groupId), documentKind, language, contextKey, true);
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

  private nextVersion(table: HelpCenterTable, kind: HelpCenterDocumentKind, lang = 'en', contextKey?: string | null): number {
    const currentMax = this.revisionsForKind(table, kind, this.normalizeLang(lang), this.normalizeContextKey(kind, contextKey, false))
      .map(revision => revision.version ?? 0)
      .reduce((max, version) => Math.max(max, Math.trunc(Number(version) || 0)), 0);
    return currentMax + 1;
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
