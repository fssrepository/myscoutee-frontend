import { TestBed } from '@angular/core/testing';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { SeedOperatorRegistryBuilder } from './operator-registry-seed.builder';

describe('Operator registry bootstrap', () => {
  const now = new Date('2026-08-01T10:00:00Z');
  const bootstrap = () => SeedOperatorRegistryBuilder.buildBootstrapMemory({
    appState: TestBed.inject(WorkspaceLocalMemoryDb)['createEmptyState'](), registryRecord: null
  }, now);
  afterEach(() => TestBed.resetTestingModule());

  it('keeps the existing operator and does not append another id on a profile upgrade', () => {
    const initial = bootstrap();
    const id = initial.registryRecord.claimIdentity.claimantUserId;
    const users = initial.appState[USERS_TABLE_NAME];
    const operator = users.byId[id];
    expect(initial.usersChanged).toBe(true);
    expect(SeedOperatorRegistryBuilder.buildBootstrapMemory(initial, now).appState).toBe(initial.appState);
    for (const patch of [
      { admin: true }, { operator: false }, { hostTier: undefined },
      { statusText: undefined }, { statusText: '   ' }, { profileFormVersion: undefined },
      { profileFormVersion: 1, statusText: '  My status  ' }
    ]) {
      // Restored legacy records may be missing fields required by the current schema.
      users.byId[id] = Object.assign({ ...operator }, patch);
      const restored = SeedOperatorRegistryBuilder.buildBootstrapMemory(initial, now);
      const table = restored.appState[USERS_TABLE_NAME];
      expect(restored.usersChanged).toBe(true);
      expect(table.ids).toEqual([id]);
      expect(table.byId[id]).toMatchObject({
        admin: false, operator: true, hostTier: 'Operator',
        statusText: patch.statusText?.trim() || operator.statusText, profileFormVersion: 2
      });
    }
  });

  it('moves the registered deployment and its group together, preserving the original snapshot', () => {
    const initial = bootstrap();
    const record = initial.registryRecord;
    const previous = record.claimIdentity.nodeId;
    record.status.enabled = true;
    record.status.lifecycle = 'REGISTERED';
    record.status.enrollment = {
      deploymentCode: ' site-1 ', installationTestBatchId: 'batch', installationTestAcceptedAt: null,
      installationTestLedgerIndex: null, completedAt: now.toISOString()
    };
    record.groupLinks.push({ nodeId: previous, operatorGroupId: 'local', linkedAt: now.toISOString() });
    record.ledger.push({ ...record.ledger[0], nodeId: 'site-1' });
    const updated = SeedOperatorRegistryBuilder.buildBootstrapMemory(initial, now).registryRecord;
    expect(updated.claimIdentity.nodeId).toBe('site-1');
    expect(updated.groupLinks.at(-1)).toMatchObject({ nodeId: 'site-1', operatorGroupId: 'local' });
    expect(updated.ledger.filter(row => row.nodeId === 'site-1')).toMatchObject([{ active: true }]);
    expect(record.groupLinks.at(-1)?.nodeId).toBe(previous);
  });

  it('bounds growth from zero and leaves a flat period unchanged', () => {
    expect(SeedOperatorRegistryBuilder['growthBasisPoints'](0, 0)).toBe(0);
    expect(SeedOperatorRegistryBuilder['growthBasisPoints'](0, 10)).toBe(20_000);
    expect(SeedOperatorRegistryBuilder['growthBasisPoints'](200, 150)).toBe(-2500);
  });
});
