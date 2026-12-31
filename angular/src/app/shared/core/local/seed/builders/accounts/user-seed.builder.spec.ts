import { LocalCountryPartitionsRepository } from '@fssrepository/myscoutee-base/app/shared/core/local/source/repositories/platform/country-partitions.repository';
import { AdminProfileSeedBuilder } from '../admin/admin-profile-seed.builder';
import { SeedOperatorRegistryBuilder } from '../operator/operator-registry-seed.builder';
import { UserAffinityBuilder } from '../../../../base/builders/accounts/user-affinity.builder';
import { SeedUserBuilder } from './user-seed.builder';

describe('Pre-registered demo location seed', () => {
  const partitions = new LocalCountryPartitionsRepository();

  it('seeds supported coordinates for every demo profile, including admin and operator', () => {
    const users = SeedUserBuilder.buildExpandedDemoUsers(50);
    expect(users).toHaveLength(50);
    users.push(AdminProfileSeedBuilder.buildDemoAdminUser({ id: 'admin-demo-ava', name: 'Ava', initials: 'AV' }),
      AdminProfileSeedBuilder.buildDemoAdminUser({ id: 'admin-demo-noel', name: 'Noel', initials: 'NS' }),
      SeedOperatorRegistryBuilder.buildDemoOperatorUser());
    expect(new Set(users.map(user => user.partitionKey)))
      .toEqual(new Set(['country:hu', 'country:de', 'country:es', 'country:gb']));
    for (const user of users) {
      expect(user.locationCoordinates, user.id).toBeDefined();
      expect(partitions.queryPartitionByCountryCode(user.partitionKey!.slice(-2))?.partitionKey, user.id).toBe(user.partitionKey);
      for (const coordinate of Object.values(user.locationCoordinates!)) {
        expect(coordinate, user.id).toBe(Number(coordinate.toFixed(6)));
      }
    }
  });

  it('recomputes affinity for a generated identity without replacing the original profile score', () => {
    const [original] = SeedUserBuilder.buildExpandedDemoUsers(1);
    const users = SeedUserBuilder.buildExpandedDemoUsers(3, [{ ...original, affinity: 42 }]);
    expect(users[0].affinity).toBe(42);
    for (const user of users.slice(1)) {
      expect(user.affinity, user.id).toBe(UserAffinityBuilder.resolveUserAffinity(user));
    }
  });

  it('keeps every account location and partition unchanged when the seed is rebuilt', () => {
    const locations = () => SeedUserBuilder.buildExpandedDemoUsers(50).map(user => ({
      id: user.id, city: user.city, locationCoordinates: user.locationCoordinates, partitionKey: user.partitionKey
    }));
    expect(locations()).toEqual(locations());
  });

  it('preserves explicitly supplied fixture coordinates', () => {
    const [user] = SeedUserBuilder.buildExpandedDemoUsers(1);
    const unsupported = { latitude: 30.2672, longitude: -97.7431 };
    const [control] = SeedUserBuilder.buildExpandedDemoUsers(1, [{ ...user, locationCoordinates: unsupported }]);
    expect(control.locationCoordinates).toEqual(unsupported);
  });

  it('handles incomplete imported records, unknown locations and duplicate custom uploads', () => {
    const [guest] = SeedUserBuilder.buildExpandedDemoUsers(1);
    const legacy = { ...guest, images: undefined, locationCoordinates: undefined, age: 0, height: '',
      city: '', affinity: undefined, languages: undefined, completion: 0 };
    const generated = SeedUserBuilder.buildExpandedDemoUsers(4, [
      legacy as any, { ...guest, images: ['upload.png'] }, { ...guest, images: ['upload.png', ''] }
    ]);
    expect(generated[0].images).toEqual([]);
    expect(generated[0].locationCoordinates).toEqual(SeedUserBuilder.resolveDemoLocationCoordinates('', guest.id));
    expect(Number.isFinite(generated[0].affinity)).toBe(true);
    expect(generated[2].images).toEqual(['upload.png', '']);
    expect(SeedUserBuilder.resolveDemoLocationCoordinates('Vienna', '   ')).toEqual(
      SeedUserBuilder.resolveDemoLocationCoordinates('Vienna', 'Vienna'));
    expect(SeedUserBuilder.resolveDemoLocationCoordinates('', '')).toEqual(
      SeedUserBuilder.resolveDemoLocationCoordinates('Budapest', 'demo-user'));
  });

  it('keeps bounded portrait selection working when all portrait URLs have been used', () => {
    const users = SeedUserBuilder.buildExpandedDemoUsers(205);
    expect(users).toHaveLength(205);
    expect(users.every(user => user.images?.length)).toBe(true);
    expect(users[203].profileStatus).toBe('blocked');
    expect(users[204].profileStatus).toBe('deleted');
    expect(SeedUserBuilder.resolveDemoLocation('u205')).toEqual(expect.objectContaining({
      city: users[204].city, partitionKey: users[204].partitionKey
    }));
  });
});
