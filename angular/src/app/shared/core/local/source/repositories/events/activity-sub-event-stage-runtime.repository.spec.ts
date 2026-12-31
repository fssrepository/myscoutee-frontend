import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME } from '../../entity/common/activity.entity';
import { LocalActivitySubEventStageRuntimeMapper as Runtime } from '../../mappers/common/activity.mapper';
import { LocalActivitySubEventStageRuntimeRepository } from './activity-sub-event-stage-runtime.repository';

describe('LocalActivitySubEventStageRuntimeRepository', () => {
  const ref = { ownerId: 'cup', subEventId: 'first' };
  const slot = { ownerId: 'cup:slot:evening', subEventId: 'first' };
  const other = { ownerId: 'cup2', subEventId: 'first' };
  const readAt = '2030-01-02T10:00:00Z';
  let db: WorkspaceLocalMemoryDb;
  let repo: LocalActivitySubEventStageRuntimeRepository;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    repo = TestBed.inject(LocalActivitySubEventStageRuntimeRepository);
  });

  afterEach(() => { TestBed.resetTestingModule(); });

  it('resolves requested refs and owners without reading rows from other events', () => {
    const first = repo.replaceRecord(Runtime.toRecord(ref));
    const final = repo.replaceRecord(Runtime.toRecord({ ...ref, subEventId: 'final' }));
    repo.replaceRecord(Runtime.toRecord(slot));
    repo.replaceRecord(Runtime.toRecord(other));
    const rows = db.read()[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME].byId;
    const unrelated = vi.fn();
    Object.defineProperty(rows, 'cup2:first', { get: unrelated, enumerable: true });
    expect(repo.peekRecord(ref)).toEqual(first);
    expect(repo.queryRecordsByRefs([ref, ref, { ...ref, ownerId: ' ' }, { ...ref, subEventId: 'missing' }])).toEqual([first]);
    expect(repo.queryRecordsByOwnerIds([' cup ', 'cup', '', 'missing'])).toEqual([first, final]);
    expect(unrelated).not.toHaveBeenCalled();
  });

  it('keeps copies detached and marks only the requested group, viewer and resource types', async () => {
    const record = Runtime.toRecord({ ...ref, stageStatus: ' A ', groupsCount: 2 });
    const saved = repo.replaceRecord(record)!;
    saved.stageStatus = 'F';
    record.groupResourceReadAtByUserId['pool'] = { alex: { Transport: 'old' } };
    expect(repo.peekRecord(ref)).toMatchObject({ stageStatus: 'A', groupResourceReadAtByUserId: {} });
    expect(repo.markResourceTypesRead(ref, ' pool ', ' alex ', ['Transport', 'Supplies', 'Transport'], readAt)).toBe(readAt);
    const second = repo.markResourceTypeRead(ref, 'pool', 'ben', 'Transport');
    expect(second).toEqual(expect.any(String));
    repo.markResourceTypesRead(ref, 'other', 'ben', ['Transport'], readAt);
    const before = repo.queryRecordsByRefs([ref])[0];
    const remaining = repo.replaceGroupResources(repo.peekRecord(ref)!, 'pool', ['Transport'])!;
    expect(remaining.groupResourceReadAtByUserId).toEqual({
      pool: { alex: { Supplies: readAt } }, other: { ben: { Transport: readAt } }
    });
    expect(before.groupResourceReadAtByUserId['pool']).toEqual({
      alex: { Transport: readAt, Supplies: readAt }, ben: { Transport: second }
    });
    repo.replaceGroupResources(remaining, 'pool', ['Supplies']);
    expect(repo.peekRecord(ref)?.groupResourceReadAtByUserId).toEqual({ other: { ben: { Transport: readAt } } });
    await repo.flushToIndexedDb();
  });

  it('ignores malformed requests, empty selections and unknown stages', () => {
    expect(repo.peekRecord({ ...ref, subEventId: '' })).toBeNull();
    expect(repo.peekRecord(slot)).toBeNull();
    expect(repo.queryRecordsByRefs([])).toEqual([]);
    expect(repo.queryRecordsByRefs(null!)).toEqual([]);
    expect(repo.queryRecordsByOwnerIds(null!)).toEqual([]);
    expect(repo.queryRecordsByOwnerIds([' '])).toEqual([]);
    expect(repo.replaceRecord({ ...Runtime.toRecord(ref), ownerId: ' ' })).toBeNull();
    expect(repo.replaceGroupResources({ ...Runtime.toRecord(ref), ownerId: ' ' }, 'group', ['Transport'])).toBeNull();
    expect(repo.markResourceTypeRead(ref, 'group', 'alex', 'Supplies')).toBeNull();
    const saved = repo.replaceRecord(Runtime.toRecord(ref));
    expect(repo.markResourceTypesRead(ref, '', 'alex', ['Supplies'])).toBeNull();
    expect(repo.markResourceTypesRead(ref, 'group', '', ['Supplies'])).toBeNull();
    expect(repo.markResourceTypesRead(ref, 'group', 'alex', [])).toBeNull();
    expect(repo.replaceGroupResources(saved!, 'group', [])).toEqual(saved);
    expect(repo.replaceGroupResources(saved!, 'absent', ['Transport'])?.groupResourceReadAtByUserId).toEqual({});
    expect(repo.markRecordsDeletedByParentSubEventIds('', ['first'])).toBe(0);
  });

  it('rejects stale owner associations and ignores stages outside a deletion request', () => {
    repo.replaceRecord(Runtime.toRecord(other));
    const table = db.read()[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME];
    table.idsByOwnerKey['cup'] = ['cup2:first'];
    expect(repo.queryRecordsByOwnerIds(['cup'])).toEqual([]);
    expect(repo.markRecordsDeletedByParentSubEventIds('cup', ['first'])).toBe(0);
    expect(repo.peekRecord(other)?.ownerId).toBe('cup2');
  });

  it('retires a stage once across its event and slots and preserves neighbouring stage state', () => {
    const final = { ...ref, subEventId: 'final' };
    for (const stage of [ref, slot, final, other]) repo.replaceRecord(Runtime.toRecord(stage));
    expect(repo.markRecordsDeletedByParentSubEventIds('cup', [' first ', 'first'])).toBe(2);
    expect(repo.markRecordsDeletedByParentSubEventIds('cup', ['first'])).toBe(0);
    expect(repo.peekRecord(slot)).toBeNull();
    expect(repo.queryRecordsByRefs([ref, slot, final])).toEqual([repo.peekRecord(final)]);
    expect(repo.queryRecordsByOwnerIds(['cup', slot.ownerId])).toEqual([repo.peekRecord(final)]);
    expect(repo.peekRecord(other)?.ownerId).toBe('cup2');
  });
});
