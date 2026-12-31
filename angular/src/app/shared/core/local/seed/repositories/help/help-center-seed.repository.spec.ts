import { vi } from 'vitest';
import { WorkspaceHelpMapper } from '../../../source/mappers/help/workspace-help-center.mapper';
import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { HELP_CENTER_TABLE_NAME, type HelpCenterTable } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/content/content.entity';
import { WorkspaceHelpSeedRepository } from './workspace-help-center-seed.repository';

describe('Integration guide seed upgrades', () => {
  let db: WorkspaceLocalMemoryDb;
  let seed: WorkspaceHelpSeedRepository;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    seed = TestBed.inject(WorkspaceHelpSeedRepository);
    await seed.seedDefaults();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('does not remap already stored workspace documents when resuming in the same language', async () => {
    const convert = vi.spyOn(WorkspaceHelpMapper, 'toRecord');
    try {
      expect(await seed.seedDefaults('en')).toBe(false);
      expect(convert).not.toHaveBeenCalled();
    } finally {
      convert.mockRestore();
    }
  });

  it('repairs a previously missing English fallback and refreshes both system policies together', async () => {
    const original = db.read()[HELP_CENTER_TABLE_NAME];
    const id = 'myscoutee-work';
    const work = original.baseGroups![id];
    const revisionsById = { ...original.revisionsById };
    const policies = ['terms:en', 'privacy:en'].map(key => original.activeRevisionIdsByKind![key]!);
    for (const key of policies) {
      revisionsById[key] = { ...revisionsById[key], sections: [], updatedAtIso: '2000-01-01T00:00:00Z' };
    }
    db.write(state => ({ ...state, [HELP_CENTER_TABLE_NAME]: {
      ...original, revisionsById, baseGroups: { ...original.baseGroups, [id]: { ...work, activeRevisionId: null } }
    } }));
    expect(await seed.seedDefaults('en')).toBe(true);
    const updated = db.read()[HELP_CENTER_TABLE_NAME];
    expect(updated.baseGroups![id].activeRevisionId).toBe(work.activeRevisionId);
    for (const key of policies) expect(updated.revisionsById[key].sections.length).toBeGreaterThan(0);
    expect(await seed.seedDefaults('en')).toBe(false);
  });

  it('updates the shipped privacy text in place and preserves consent keys and edited terms', async () => {
    const original = db.read()[HELP_CENTER_TABLE_NAME];
    const id = original.activeRevisionIdsByKind!['privacy:en'];
    const terms = original.activeRevisionIdsByKind!['terms:en'];
    if (!id || !terms) throw new Error('Missing system documents');
    const originalRow = original.revisionsById[id];
    expect(originalRow.version).toBe(1);
    expect(originalRow.sections[0].contentHtml).toContain('18');
    db.write(state => ({ ...state, [HELP_CENTER_TABLE_NAME]: {
      ...original, revisionsById: { ...original.revisionsById,
        [id]: { ...originalRow, sections: [], updatedAtIso: originalRow.createdAtIso },
        [terms]: { ...original.revisionsById[terms], sections: [], updatedAtIso: originalRow.createdAtIso,
          updatedByUserId: 'admin' }
      }
    } }));
    await seed.seedDefaults('en');
    const next = db.read()[HELP_CENTER_TABLE_NAME];
    expect(next.activeRevisionIdsByKind!['privacy:en']).toBe(id);
    expect(next.revisionsById[id]).toEqual(originalRow);
    expect(next.revisionsById[terms].sections).toEqual([]);
    expect(next.revisionIds).toEqual(original.revisionIds);
  });

  for (const edited of [true, false]) {
    it(`${edited ? 'retains administrator edits' : 'advances untouched system guides'} when a new seed arrives`, async () => {
      const key = 'explanation:en:profile.integration-help';
      const expected: Array<{ baseId: string | null; shippedId: string; previousId: string }> = [];
      const stagePrevious = (table: HelpCenterTable, baseId: string | null): HelpCenterTable => {
        const shippedId = table.activeRevisionIdsByKind![key];
        if (!shippedId) throw new Error(`Missing seeded guide for ${baseId ?? 'Dating'}`);
        const shipped = table.revisionsById[shippedId];
        const previousId = `${shippedId}-previous`;
        expected.push({ baseId, shippedId, previousId });
        const revisionsById = { ...table.revisionsById };
        delete revisionsById[shippedId];
        revisionsById[previousId] = { ...shipped, id: previousId, version: shipped.version - 1,
          title: 'Retained administrator guide', createdByUserId: 'system',
          updatedByUserId: edited ? 'qa-admin' : 'system', active: true };
        return { ...table, revisionsById,
          revisionIds: [...table.revisionIds.filter(id => id !== shippedId), previousId],
          activeRevisionIdsByKind: { ...table.activeRevisionIdsByKind, [key]: previousId } };
      };
      db.write(state => {
        const root = state[HELP_CENTER_TABLE_NAME];
        return { ...state, [HELP_CENTER_TABLE_NAME]: {
          ...stagePrevious(root, null),
          baseGroups: Object.fromEntries(Object.entries(root.baseGroups ?? {})
            .map(([id, table]) => [id, stagePrevious(table, id)]))
        } };
      });

      await seed.seedDefaults();

      const root = db.read()[HELP_CENTER_TABLE_NAME];
      expect(expected).toHaveLength(3);
      for (const { baseId, shippedId, previousId } of expected) {
        const table = baseId ? root.baseGroups![baseId] : root;
        expect(table.activeRevisionIdsByKind![key]).toBe(edited ? previousId : shippedId);
        expect(table.revisionsById[previousId].title).toBe('Retained administrator guide');
        expect(table.revisionsById[previousId].active).toBe(edited);
        expect(table.revisionsById[shippedId].active).toBe(!edited);
      }
    });
  }
});

describe('Incremental workspace help languages', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('populates the English fallback when English loads after German and keeps German active', async () => {
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    const seed = TestBed.inject(WorkspaceHelpSeedRepository);
    await seed.seedDefaults('de');
    const before = db.read()[HELP_CENTER_TABLE_NAME].baseGroups!;
    await seed.seedDefaults('en');
    const after = db.read()[HELP_CENTER_TABLE_NAME].baseGroups!;
    for (const id of ['myscoutee-work', 'myscoutee-community']) {
      const current = after[id];
      expect(current.activeRevisionIdsByKind!['help:de']).toBe(before[id].activeRevisionIdsByKind!['help:de']);
      expect(current.activeRevisionIdsByKind!['help:en']).toBeTruthy();
      expect(current.activeRevisionId).toBe(current.activeRevisionIdsByKind!['help:en']);
      expect(current.revisionIds).toHaveLength(new Set(current.revisionIds).size);
    }
  });
});
