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
});
