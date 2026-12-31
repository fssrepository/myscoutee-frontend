import { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import { SeedUserImpressionsBuilder } from './user-impressions-seed.builder';

describe('Seeded participant impressions', () => {
  it('leaves inactive profiles empty and does not invent activity from a game count', () => {
    const user = new UserDto();
    user.activities.game = 7;
    expect(SeedUserImpressionsBuilder.withSeededImpressions(user).impressions).toBeUndefined();
  });

  it('preserves actual host ratings, the score and explicit empty lists without sharing mutable data', () => {
    const user = new UserDto();
    user.impressions = { score: 72, host: { averageRating: 4.5, vibeBadges: [], categoryBadges: ['Music'],
      personalityTraits: [{ id: 'real', label: 'Real', percent: 80 }], personalityBadges: ['Real 80%'] } };
    const result = SeedUserImpressionsBuilder.withSeededImpressions(user).impressions!;
    expect(result).toMatchObject(user.impressions);
    expect(result.host!.personalityTraits![0]).not.toBe(user.impressions.host!.personalityTraits![0]);
    expect(result.host!.categoryBadges).not.toBe(user.impressions.host!.categoryBadges);
    expect(result.member!.totalEvents).toBeGreaterThan(0);
  });

  it('keeps saved member data for a legacy profile without counters', () => {
    const user = new UserDto();
    user.activities = undefined!;
    user.impressions = { member: { peopleMet: 6 } };
    expect(SeedUserImpressionsBuilder.withSeededImpressions(user).impressions).toMatchObject({
      member: { peopleMet: 6, unreadCount: 0 }, host: { unreadCount: 0 }
    });
  });

  it('uses the same ranked traits for badges and detail, with percentages totalling 100', () => {
    const user = new UserDto();
    user.traitLabel = 'The Deep Thinker';
    user.activities = { events: 3, hosting: 1, chats: 3, game: 5, invitations: 1 };
    const { host, member } = SeedUserImpressionsBuilder.withSeededImpressions(user).impressions!;
    expect(host!.unreadCount).toBe(2);
    expect(member!.unreadCount).toBe(3);
    for (const section of [host!, member!]) {
      const traits = section.personalityTraits!;
      expect(traits[0].id).toBe('deep-thinker');
      expect(traits.reduce((sum, item) => sum + item.percent!, 0)).toBe(100);
      expect(section.personalityBadges).toEqual(traits.slice(0, 3).map(item => item.label + ' ' + item.percent + '%'));
    }
  });
});
