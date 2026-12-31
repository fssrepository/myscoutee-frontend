import { TestBed } from '@angular/core/testing';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import type { HelpCenterTable } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/content/content.entity';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { WorkspaceHelpCenterRepository } from '../../repositories/help/workspace-help-center.repository';
import { WorkspaceHelpSeedRepository } from '../../../seed/repositories/help/workspace-help-center-seed.repository';
import { SeedHelpCenterContentBuilder } from '../../../seed/builders/help/help-center-content-seed.builder';
import { type HelpCenterRevisionRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/content/content.entity';
import { WorkspaceHelpMapper } from '../../mappers/help/workspace-help-center.mapper';
import { WorkspaceLocalHelpCenterService } from './workspace-help-center.service';


describe('Workspace help catalog', () => {
  it.each(['de', 'es'])('selects the %s tour without interpreting untyped workspace rows as help', lang => {
    const source = SeedHelpCenterContentBuilder.defaultRevision('explanation', lang, 'landing.home');
    const tour = WorkspaceHelpMapper.toRecord(source);
    const legacy: HelpCenterRevisionRecord = { ...tour, id: 'legacy', documentKind: undefined };
    const table = { revisionIds: [tour.id, legacy.id], revisionsById: { [tour.id]: tour, legacy } };
    const seed = Object.create(WorkspaceHelpSeedRepository.prototype);
    const reader = Object.create(WorkspaceLocalHelpCenterService.prototype);
    const normalized = seed.normalizedRevisionsById(table);
    expect(normalized[legacy.id].documentKind).toBeUndefined();
    expect(reader.revisionsForKind(table, 'help', lang)).toEqual([]);
    expect(reader.revisionsForKind(table, 'explanation', lang, 'landing.home'))
      .toMatchObject([{ id: tour.id, lang, contextKey: 'landing.home' }]);
  });

  function setup() {
    const table: HelpCenterTable = {
      seeded: false,
      activeRevisionId: null,
      revisionIds: [],
      revisionsById: {},
      auditById: {},
      auditIds: []
    };
    let data = {
      helpCenter: table,
      users: { byId: { profile: { accountUserId: 'account', workspaceGroupId: 'group' } } },
      communityGroups: { byId: { group: { groupType: 'work' } } }
    };
    const db = {
      read: () => data,
      write: (update: (input: typeof data) => typeof data) => {
        data = update(data);
      },
      whenReady: async () => {},
      flushToIndexedDb: async () => {}
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: WorkspaceLocalMemoryDb, useValue: db },
        { provide: RouteDelayService, useValue: { waitForRouteDelay: async () => {} } }
      ]
    });
    return {
      service: TestBed.inject(WorkspaceLocalHelpCenterService),
      repo: TestBed.inject(WorkspaceHelpCenterRepository)
    };
  }
  const draft = {
    actorUserId: 'owner',
    title: 'User guide',
    description: 'Guide',
    summary: 'Summary',
    sections: []
  };

  it('resolves the account for privacy and the product group for group help', () => {
    const { repo } = setup();
    expect(repo.accountForUser('profile')).toBe('account');
    expect(repo.accountForUser(' unknown ')).toBe('unknown');
    expect(repo.groupForUser('profile')).toBe('myscoutee-work');
  });

  it('keeps global privacy separate while deleting active and inactive help revisions', async () => {
    const { service, repo } = setup();
    const privacy = (await service.saveRevision(draft, 'privacy')).revisions[0];
    await service.activateRevision(privacy.id, 'owner', 'privacy');
    expect((await service.loadAdminState('profile', 'privacy')).activeRevision?.id).toBe(privacy.id);
    const save = async () => (await service.saveRevision(draft)).revisions[0].id;
    const first = await save();
    const second = await save();
    const third = await save();
    await service.activateRevision(first, 'owner');
    expect((await service.loadAdminState('owner')).activeRevision?.id).toBe(first);
    // Imported revisions may be newest first.
    repo.updateTable(table => ({ ...table, revisionIds: [...table.revisionIds].reverse() }));
    expect((await service.deleteRevision(first, 'owner')).activeRevision?.id).toBe(third);
    expect((await service.deleteRevision(second, 'owner')).activeRevision?.id).toBe(third);
    expect((await service.deleteRevision(third, 'owner')).activeRevision).toBeNull();
    expect(repo.readTable().revisionIds).toEqual([privacy.id]);
    expect((await service.deleteRevision(privacy.id, 'owner', 'privacy')).activeRevision).toBeNull();
  });

  it('keeps tour versions separate and prevents overwriting system guides', async () => {
    const { service, repo } = setup();
    const tour = { ...draft, contextKey: 'chats', presentation: 'tour' as const };
    await expect(
      service.saveRevision({ ...tour, contextKey: 'admin.navigation' }, 'explanation')
    ).rejects.toThrow('System content');
    await service.saveRevision(draft);
    await service.saveRevision({ ...tour, contextKey: 'landing.home' }, 'explanation');
    const saved = await service.saveRevision(tour, 'explanation');
    const row = saved.revisions.find(item => item.contextKey === 'chats')!;
    expect(row).toMatchObject({ presentation: 'tour', version: 1 });
    await service.activateRevision(row.id, 'owner', 'explanation');
    repo.updateTable(table => ({
      ...table,
      revisionsById: {
        ...table.revisionsById,
        [row.id]: { ...table.revisionsById[row.id], isSystem: true }
      }
    }));
    await expect(service.saveRevision(tour, 'explanation')).rejects.toThrow('System content');
    await expect(service.saveRevision({ ...draft, baseRevisionId: row.id })).rejects.toThrow(
      'System content'
    );
    await expect(service.deleteRevision(row.id, 'owner')).rejects.toThrow('revision not found');
  });

  it('leaves untyped legacy rows out of Help when activating or removing a revision', async () => {
    const { service, repo } = setup();
    const row = (await service.saveRevision(draft)).revisions[0];
    const legacy = { ...WorkspaceHelpMapper.toRecord(row), id: 'legacy', documentKind: undefined, version: 50 };
    repo.updateTable(table => ({
      ...table,
      activeRevisionIdsByKind: undefined,
      revisionIds: [...table.revisionIds, legacy.id],
      revisionsById: { ...table.revisionsById, legacy }
    }));
    expect((await service.activateRevision(row.id, 'owner')).revisions.map(item => item.id)).toEqual([row.id]);
    expect((await service.deleteRevision(row.id, 'owner')).activeRevision).toBeNull();
    expect(repo.readTable().revisionsById[legacy.id]).toBe(legacy);
  });

  it('continues version numbering past imported zero versions', async () => {
    const { service, repo } = setup();
    const row = (await service.saveRevision(draft)).revisions[0];
    const zero = { ...WorkspaceHelpMapper.toRecord(row), id: 'zero', version: 0 };
    const other = { ...zero, id: 'other' };
    repo.updateTable(table => ({
      ...table,
      revisionIds: [zero.id, row.id, other.id],
      revisionsById: { ...table.revisionsById, zero, other }
    }));
    expect((await service.saveRevision(draft)).revisions[0].version).toBe(2);
  });
});
