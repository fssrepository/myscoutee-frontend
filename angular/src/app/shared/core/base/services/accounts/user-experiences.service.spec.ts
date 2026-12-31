import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { environment } from '../../../../../../environments/environment';
import type { ExperienceEntry } from '../../../contracts/accounts/profile.interface';
import { ADAPTER_LOADERS, HTTP_ADAPTER, LOCAL_ADAPTER } from '../../product-adapters';
import { HttpUserExperiencesService } from '../../../http/services/accounts/user-experiences.service';
import { LocalUserExperiencesService } from '../../../local/source/services/accounts/user-experiences.service';
import { WorkspaceLocalMemoryDb } from '../../../common/workspace.db';
import { PROFILE_EXPERIENCES_TABLE_NAME } from '../../../local/source/entity/accounts/workspace-profile.entity';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { ExperienceDocumentImportService } from './experience-document-import.service';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { UserExperiencesService } from './user-experiences.service';

describe('UserExperiencesService adapter boundary', () => {
  const originalMode = environment.activitiesDataSource;
  const entries: ExperienceEntry[] = [{ id: 'experience', type: 'Workspace', title: 'Engineer',
    org: 'Team', city: '', dateFrom: '', dateTo: 'Present', description: '' }];

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [
      { provide: SessionService, useValue: {} },
      { provide: ExperienceDocumentImportService, useValue: { parseFile: vi.fn() } },
      { provide: LocalUserExperiencesService, useValue: {
        queryUserExperiences: vi.fn().mockResolvedValue(entries),
        saveUserExperiences: vi.fn().mockResolvedValue(entries)
      } },
      { provide: HttpUserExperiencesService, useValue: {
        queryUserExperiences: vi.fn().mockResolvedValue(entries),
        saveUserExperiences: vi.fn().mockResolvedValue(entries)
      } }
    ] });
    vi.spyOn(ADAPTER_LOADERS, LOCAL_ADAPTER.USER_EXPERIENCES).mockResolvedValue(LocalUserExperiencesService);
    vi.spyOn(ADAPTER_LOADERS, HTTP_ADAPTER.USER_EXPERIENCES).mockResolvedValue(HttpUserExperiencesService);
  });

  afterEach(() => {
    environment.activitiesDataSource = originalMode;
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it.each(['local', 'http'] as const)('loads and saves through only the %s adapter', async mode => {
    environment.activitiesDataSource = mode;
    const service = TestBed.inject(UserExperiencesService);
    expect(ADAPTER_LOADERS[LOCAL_ADAPTER.USER_EXPERIENCES]).not.toHaveBeenCalled();
    expect(ADAPTER_LOADERS[HTTP_ADAPTER.USER_EXPERIENCES]).not.toHaveBeenCalled();
    expect(await service.loadUserExperiences(' actor ')).toEqual(entries);
    expect(await service.saveUserExperiences(' actor ', entries)).toEqual(entries);
    const selected = mode === 'local' ? TestBed.inject(LocalUserExperiencesService) : TestBed.inject(HttpUserExperiencesService);
    expect(selected.queryUserExperiences).toHaveBeenCalledWith('actor');
    expect(selected.saveUserExperiences).toHaveBeenCalledWith('actor', entries);
    const usedKey = mode === 'local' ? LOCAL_ADAPTER.USER_EXPERIENCES : HTTP_ADAPTER.USER_EXPERIENCES;
    const unusedKey = mode === 'local' ? HTTP_ADAPTER.USER_EXPERIENCES : LOCAL_ADAPTER.USER_EXPERIENCES;
    expect(ADAPTER_LOADERS[usedKey]).toHaveBeenCalledTimes(1);
    expect(ADAPTER_LOADERS[unusedKey]).not.toHaveBeenCalled();
  });

  it.each(['local', 'http'] as const)('preserves an explicit %s override in the opposite profile', async mode => {
    environment.activitiesDataSource = mode === 'http' ? 'local' : 'http';
    const service = TestBed.inject(UserExperiencesService);
    await service.loadUserExperiences('actor', { mode });
    const usedKey = mode === 'local' ? LOCAL_ADAPTER.USER_EXPERIENCES : HTTP_ADAPTER.USER_EXPERIENCES;
    const unusedKey = mode === 'local' ? HTTP_ADAPTER.USER_EXPERIENCES : LOCAL_ADAPTER.USER_EXPERIENCES;
    expect(ADAPTER_LOADERS[usedKey]).toHaveBeenCalledTimes(1);
    expect(ADAPTER_LOADERS[unusedKey]).not.toHaveBeenCalled();
  });

  it('does not download adapters for empty user IDs', async () => {
    const service = TestBed.inject(UserExperiencesService);
    expect(await service.loadUserExperiences(' ')).toEqual([]);
    expect(await service.saveUserExperiences('', entries)).toEqual([]);
    expect(ADAPTER_LOADERS[LOCAL_ADAPTER.USER_EXPERIENCES]).not.toHaveBeenCalled();
    expect(ADAPTER_LOADERS[HTTP_ADAPTER.USER_EXPERIENCES]).not.toHaveBeenCalled();
  });

  it('keeps local persisted records isolated when callers edit returned entries', async () => {
    environment.activitiesDataSource = 'local';
    let state = { [PROFILE_EXPERIENCES_TABLE_NAME]: {
      byUserId: { actor: entries.map(entry => ({ ...entry })) }, userIds: ['actor']
    } };
    TestBed.configureTestingModule({ providers: [
      { provide: WorkspaceLocalMemoryDb, useValue: {
        read: () => state,
        write: (update: (value: typeof state) => typeof state) => { state = update(state); }
      } },
      { provide: RouteDelayService, useValue: { waitForRouteDelay: () => Promise.resolve() } }
    ] });
    TestBed.configureTestingModule({ providers: [LocalUserExperiencesService] });
    const service = TestBed.inject(UserExperiencesService);
    const loaded = await service.loadUserExperiences('actor');
    loaded[0].title = 'Unsaved edit';
    expect((await service.loadUserExperiences('actor'))[0].title).toBe('Engineer');
    const saved = await service.saveUserExperiences('actor', [{ ...entries[0], title: 'Saved edit' }]);
    saved[0].title = 'Another unsaved edit';
    expect((await service.loadUserExperiences('actor'))[0].title).toBe('Saved edit');
  });

  it('keeps the HTTP cache isolated when callers edit returned entries', async () => {
    environment.activitiesDataSource = 'http';
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    TestBed.configureTestingModule({ providers: [HttpUserExperiencesService] });
    const service = TestBed.inject(UserExperiencesService);
    const transport = TestBed.inject(HttpTestingController);
    const first = service.loadUserExperiences('actor');
    const firstRequest = await vi.waitFor(() => transport.expectOne(request => request.url.endsWith('/auth/me/experiences')));
    firstRequest.flush({ entries });
    (await first)[0].title = 'Unsaved edit';
    const second = service.loadUserExperiences('actor');
    const secondRequest = await vi.waitFor(() => transport.expectOne(request => request.url.endsWith('/auth/me/experiences')));
    secondRequest.flush(null, { status: 503, statusText: 'Unavailable' });
    expect((await second)[0].title).toBe('Engineer');
    transport.verify();
  });
  it('previews new entries without mutating existing cards or saving before confirmation', async () => {
    const service = TestBed.inject(UserExperiencesService);
    const parse = vi.mocked(TestBed.inject(ExperienceDocumentImportService).parseFile);
    const school = { ...entries[0], type: 'School' as const, title: ' BSc ' };
    parse.mockResolvedValue({ entries: [{ ...entries[0], title: ' ENGINEER ' }, school, school], warnings: ['review'] });
    const file = new File([], 'cv.txt');
    const onProgress = vi.fn();
    const draft = await service.prepareUserExperienceImport(file, entries, onProgress);
    expect(parse).toHaveBeenCalledWith(file, onProgress);
    expect(draft.statistics).toMatchObject({ detectedCount: 3, importedCount: 1, duplicateCount: 2,
      countsByType: { School: 2, Workspace: 1 } });
    expect(draft.importedIds).toEqual([expect.stringMatching(/^exp-/)]);
    expect(draft.importedIds[0]).toBe(draft.nextEntries[1].id);
    expect(draft.warnings).toEqual(['review']);
    draft.nextEntries[0].title = 'Changed';
    draft.importedEntries[0].title = 'Changed';
    expect(entries[0].title).toBe('Engineer');
    expect(draft.nextEntries[1].title).toBe('BSc');
    expect(ADAPTER_LOADERS[LOCAL_ADAPTER.USER_EXPERIENCES]).not.toHaveBeenCalled();
    expect(ADAPTER_LOADERS[HTTP_ADAPTER.USER_EXPERIENCES]).not.toHaveBeenCalled();
  });

  it('warns when every item already exists and supports browsers without randomUUID', async () => {
    const service = TestBed.inject(UserExperiencesService);
    const parse = vi.mocked(TestBed.inject(ExperienceDocumentImportService).parseFile);
    parse.mockResolvedValue({ entries, warnings: [] });
    const file = new File([], 'cv.rtf');
    const duplicate = await service.prepareUserExperienceImport(file, entries);
    expect(duplicate.importedEntries).toEqual([]);
    expect(duplicate.warnings).toContain('The upload did not add any new experience cards.');
    const getRandomValues = crypto.getRandomValues.bind(crypto);
    vi.stubGlobal('crypto', { getRandomValues });
    try {
      expect((await service.prepareUserExperienceImport(file, [])).importedIds[0]).toMatch(/^exp-\d+-/);
    } finally { vi.unstubAllGlobals(); }
  });

  it('keeps normalized local data separate from returned values for both new and known accounts', async () => {
    let state = { [PROFILE_EXPERIENCES_TABLE_NAME]: { byUserId: {} as Record<string, ExperienceEntry[]>, userIds: [] as string[] } };
    TestBed.configureTestingModule({ providers: [
      { provide: WorkspaceLocalMemoryDb, useValue: {
        read: () => state, write: (update: (value: typeof state) => typeof state) => { state = update(state); }
      } },
      { provide: RouteDelayService, useValue: { waitForRouteDelay: async () => undefined } }
    ] });
    TestBed.configureTestingModule({ providers: [LocalUserExperiencesService] });
    const service = TestBed.inject(LocalUserExperiencesService);
    expect(await service.queryUserExperiences('')).toEqual([]);
    expect(await service.queryUserExperiences('new')).toEqual([]);
    expect(await service.saveUserExperiences(' ', entries)).toEqual([]);
    const input = [{ id: ' trim ', type: 'Additional Project' }, { ...entries[0], type: 'Online Session' },
      { ...entries[0], type: 'School' }, { id: '' }] as ExperienceEntry[];
    const saved = await service.saveUserExperiences(' new ', input);
    expect(saved).toHaveLength(3);
    expect(saved[0]).toMatchObject({ id: 'trim', title: '', dateTo: 'Present', type: 'Additional Project' });
    expect(state[PROFILE_EXPERIENCES_TABLE_NAME].userIds).toEqual(['new']);
    saved[1].title = 'Changed';
    expect((await service.queryUserExperiences('new'))[1].title).toBe('Engineer');
  });

  it('keeps the HTTP fallback per user and adopts the server representation after a save', async () => {
    const url = environment.apiBaseUrl;
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    TestBed.configureTestingModule({ providers: [HttpUserExperiencesService] });
    Object.assign(environment, { apiBaseUrl: undefined });
    try {
      const service = TestBed.inject(HttpUserExperiencesService);
      const transport = TestBed.inject(HttpTestingController);
      const request = () => transport.expectOne(r => r.url === '/api/auth/me/experiences');
      const fail = () => request().flush(null, { status: 503, statusText: 'Unavailable' });
      expect(await service.queryUserExperiences(' ')).toEqual([]);
      expect(await service.saveUserExperiences('', entries)).toEqual([]);
      const empty = service.queryUserExperiences('guest');
      request().flush({ entries: [null, {}] });
      expect(await empty).toEqual([]);
      const noEntries = service.queryUserExperiences('guest');
      request().flush({});
      expect(await noEntries).toEqual([]);
      const missing = service.queryUserExperiences('other');
      fail();
      expect(await missing).toEqual([]);
      const save = service.saveUserExperiences(' actor ', entries);
      const post = request();
      expect(post.request.body).toEqual({ userId: 'actor', entries });
      post.flush({ entries: [{ ...entries[0], title: 'Stored' }] });
      expect((await save)[0].title).toBe('Stored');
      const compact = service.saveUserExperiences('actor', entries);
      request().flush({});
      expect(await compact).toEqual(entries);
      const offline = service.saveUserExperiences('actor', entries);
      fail();
      (await offline)[0].title = 'Changed';
      const fallback = service.queryUserExperiences('actor');
      fail();
      expect(await fallback).toEqual(entries);
      transport.verify();
    } finally { environment.apiBaseUrl = url; }
  });
});
