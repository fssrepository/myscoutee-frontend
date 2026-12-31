import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import { HelpCenterSeed } from '@fssrepository/myscoutee-base/app/shared/core/local/seed/repositories/help/help-seed';
import type { HelpCenterDocumentKind } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import type { HelpCenterRevisionDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import { WorkspaceHelpContent } from '../../../../base/builders/help/workspace-help-center-content.builder';
import WORK_HELP from '../../data/work-help-center.json';
import COMMUNITY_HELP from '../../data/community-help-center.json';
import { HELP_CENTER_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/content/content.entity';
import type { HelpCenterGuideFieldRecord, HelpCenterTable } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/content/content.entity';
import { Injectable, inject } from '@angular/core';

import { APP_STATIC_DATA } from '../../../../common/app-static-data';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';

import { WorkspaceHelpMapper } from '../../../source/mappers/help/workspace-help-center.mapper';
import { SeedHelpCenterContentBuilder } from '../../builders/help/help-center-content-seed.builder';
import GUIDE_FIELDS_BY_PAGE from '../../data/help-center-guide-fields.json';

@Injectable({
  providedIn: 'root'
})
export class WorkspaceHelpSeedRepository extends HelpCenterSeed<WorkspaceMemorySchema> {
  protected get content() { return WorkspaceHelpContent; }
  protected get seedBuilder() { return SeedHelpCenterContentBuilder; }
  protected get catalog() { return APP_STATIC_DATA; }

  protected guideFields(): HelpCenterGuideFieldRecord[] {
    return Object.values(GUIDE_FIELDS_BY_PAGE).flat();
  }

  protected override seedAdditionalGroups(language?: string): boolean {
    const work = this.ensureBaseSeeded('myscoutee-work', WORK_HELP, language);
    const community = this.ensureBaseSeeded('myscoutee-community', COMMUNITY_HELP, language);
    return this.refreshSystemPolicies(language) || work || community;
  }

  private refreshSystemPolicies(language?: string): boolean {
    const current = this.memoryDb.read()[HELP_CENTER_TABLE_NAME];
    const refresh = (table: HelpCenterTable): HelpCenterTable => {
      let result = table;
      for (const row of Object.values(table.revisionsById)) {
        const kind = row.documentKind;
        if ((kind !== 'terms' && kind !== 'privacy') || !row.active || (language && row.lang !== language)
          || row.createdByUserId !== 'system' || row.updatedByUserId !== 'system') continue;
        const seed = this.cloneRevision(this.seedBuilder.defaultRevision(kind, row.lang), kind);
        if (row.version !== seed.version || row.updatedAtIso >= seed.updatedAtIso) continue;
        if (result === table) result = { ...table, revisionsById: { ...table.revisionsById } };
        result.revisionsById[row.id] = { ...row, sections: WorkspaceHelpMapper.toRecord(seed).sections,
          updatedAtIso: seed.updatedAtIso };
      }
      return result;
    };
    const root = refresh(current);
    const groups = Object.entries(current.baseGroups!);
    const baseGroups = Object.fromEntries(groups.map(([key, table]) => [key, refresh(table)]));
    if (root === current && groups.every(([key, table]) => baseGroups[key] === table)) return false;
    this.memoryDb.write(state => ({ ...state, [HELP_CENTER_TABLE_NAME]: { ...root, baseGroups } }));
    return true;
  }

  protected override legacyRevision(kind: HelpCenterDocumentKind, language: string, context: string | null) {
    if (kind !== 'explanation' || context !== 'activities.rates') return null;
    return this.cloneRevision(language === 'hu'
      ? APP_STATIC_DATA.legacyActivityRatesRevisionsByLang.hu
      : APP_STATIC_DATA.legacyActivityRatesRevisionsByLang.en, kind);
  }

  protected readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  private ensureBaseSeeded(baseId: string, sourceRows: typeof WORK_HELP, language?: string): boolean {
    const current = this.memoryDb.read()[HELP_CENTER_TABLE_NAME];
    const existing = current.baseGroups?.[baseId];
    const missing = sourceRows.filter(source =>
      (!language || source.lang === language) && !existing?.revisionsById[source._id]);
    const english = existing?.activeRevisionIdsByKind?.['help:en'];
    if (existing && !missing.length && existing.guideFieldsById === current.guideFieldsById
      && (!english || existing.activeRevisionId === english)) return false;

    const merged: HelpCenterTable = {
      ...(existing ?? {
        seeded: true, seededKinds: { help: true, privacy: true, terms: true, explanation: true },
        auditById: {}, auditIds: [], privacyConsentsById: {}, privacyConsentIds: []
      }),
      activeRevisionId: english ?? existing?.activeRevisionId ?? null,
      activeRevisionIdsByKind: { ...existing?.activeRevisionIdsByKind },
      revisionsById: { ...existing?.revisionsById },
      revisionIds: [...(existing?.revisionIds ?? [])],
      guideFieldsById: current.guideFieldsById, guideFieldIds: current.guideFieldIds
    };
    for (const source of missing) {
      const row = WorkspaceHelpMapper.toRecord({
        isSystem: 'isSystem' in source && source.isSystem === true,
        id: source._id, documentKind: source.documentType as HelpCenterDocumentKind,
        contextKey: 'contextKey' in source ? String(source.contextKey) : null,
        lang: source.lang, languageLabel: source.languageLabel, version: source.version,
        title: source.title, summary: source.summary, description: source.description,
        headerColor: source.headerColor,
        presentation: 'presentation' in source && source.presentation === 'tour' ? 'tour' : 'document',
        sections: source.sections, active: source.active,
        createdAtIso: source.createdDate, createdByUserId: source.createdUser,
        updatedAtIso: source.updatedDate, updatedByUserId: source.updatedUser
      } as HelpCenterRevisionDto);
      merged.revisionIds.push(row.id);
      // Advance shipped guides without replacing a revision edited by an administrator.
      const key = this.activeRevisionKey(source.documentType as HelpCenterDocumentKind, source.lang, row.contextKey);
      const previousId = existing?.activeRevisionIdsByKind?.[key];
      const previous = previousId ? merged.revisionsById[previousId] : undefined;
      const activate = !previous || previous.createdByUserId === 'system' && previous.updatedByUserId === 'system'
        && previous.version < row.version;
      merged.revisionsById[row.id] = activate ? row : { ...row, active: false };
      if (activate) {
        merged.activeRevisionIdsByKind![key] = row.id;
        if (key === 'help:en') merged.activeRevisionId = row.id;
        if (previous) merged.revisionsById[previous.id] = { ...previous, active: false };
      }
    }
    this.memoryDb.write(state => ({ ...state, [HELP_CENTER_TABLE_NAME]: {
      ...state[HELP_CENTER_TABLE_NAME], baseGroups: { ...state[HELP_CENTER_TABLE_NAME].baseGroups, [baseId]: merged }
    } }));
    return true;
  }
}
