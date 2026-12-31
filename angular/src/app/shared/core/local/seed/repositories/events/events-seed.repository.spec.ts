import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import { EVENTS_TABLE_NAME } from '../../../source/entity/events/event.entity';
import { SeedEventsBuilder } from '../../builders/events/events-seed.builder';
import { SeedEventsRepository } from './events-seed.repository';

describe('SeedEventsRepository', () => {
  let db: WorkspaceLocalMemoryDb;
  let repo: SeedEventsRepository;
  const record = (id: string, userId = 'a') => ({ id, userId, topics: ['dance'] } as ActivityEventRecord);
  const fixture = () => ({
    ids: ['one', 'missing', 'two'],
    byId: { one: record('one'), two: record('two', 'b') }
  });

  beforeEach(async () => {
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    await db.whenReady();
    repo = TestBed.inject(SeedEventsRepository);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('only constructs the full event set on initialization or after storage was cleared', () => {
    const build = vi.spyOn(SeedEventsBuilder, 'buildRecordCollection').mockImplementation(fixture);
    expect(repo.seedDefaults()).toBe(true);
    expect(repo.seedDefaults()).toBe(false);
    expect(build).toHaveBeenCalledTimes(1);
    db.write(state => ({ ...state, [EVENTS_TABLE_NAME]: { ids: [], byId: {} } }));
    expect(repo.seedDefaults()).toBe(true);
    expect(build).toHaveBeenCalledTimes(2);
  });

  it('updates changed fixtures, repairs missing rows and keeps custom records in order', () => {
    const existing = { ids: ['mine', 'one', 'two'], byId: { mine: record('mine'), one: record('old') } };
    db.write(state => ({ ...state, [EVENTS_TABLE_NAME]: existing }));
    const data = fixture();
    vi.spyOn(SeedEventsBuilder, 'buildRecordCollection').mockReturnValue({
      ids: [...data.ids, 'three'], byId: { ...data.byId, three: record('three') }
    });
    expect(repo.seedDefaults()).toBe(true);
    const table = db.read()[EVENTS_TABLE_NAME];
    expect(table.ids).toEqual(['mine', 'one', 'two', 'three']);
    expect(table.ids.map(id => table.byId[id].id)).toEqual(table.ids);
    expect(existing.byId.one.id).toBe('old');
    const fresh = TestBed.runInInjectionContext(() => new SeedEventsRepository());
    expect(table.byId['one'].moderationStatus).toBe('accepted');
    expect(fresh.seedDefaults()).toBe(false);
    expect(db.read()[EVENTS_TABLE_NAME]).toBe(table);
    data.byId.one.topics = ['music'];
    expect(table.byId['one'].topics).toEqual(['dance']);
    const updated = TestBed.runInInjectionContext(() => new SeedEventsRepository());
    expect(updated.seedDefaults()).toBe(true);
    expect(db.read()[EVENTS_TABLE_NAME].byId['one']).toMatchObject({ topics: ['music'], moderationStatus: 'accepted' });
  });

  it('returns independent records for normalized owners without loading unrelated rows', () => {
    db.write(state => ({ ...state, [EVENTS_TABLE_NAME]: fixture() }));
    expect(repo.queryItemsByUsers([]).size).toBe(0);
    expect(repo.queryItemsByUser(null!)).toEqual([]);
    expect(repo.queryItemsByUser(' ')).toEqual([]);
    const items = repo.queryItemsByUsers([' a', 'a', ' ', null!, 'none']);
    expect([...items.keys()]).toEqual(['a', 'none']);
    expect(items.get('none')).toEqual([]);
    expect(items.get('a')!.map(row => row.id)).toEqual(['one']);
    items.get('a')![0].topics!.push('new');
    expect(repo.queryItemsByUser(' a ')[0].topics).toEqual(['dance']);
  });
});
