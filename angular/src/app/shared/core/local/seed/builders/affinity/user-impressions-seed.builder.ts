import { UserImpressionsBuilder } from '../../../../base/builders/accounts/user-impressions.builder';
import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { resolvePersonalityTraitId } from '../../../../common/game-user-facet';
import { APP_STATIC_DATA } from '../../../../common/app-static-data';
import { environment } from '../../../../../../../environments/environment';
import { SEED_SCHEDULE_REFERENCE_DATE } from '../../seed-constants';
import type { UserDto, UserImpressionsDto, UserImpressionsSectionDto, UserPersonalityTraitDto } from '../../../../contracts/accounts/workspace-user.interface';

export class SeedUserImpressionsBuilder {
  private static readonly personalityTraitCatalog = APP_STATIC_DATA.personalityTraitCatalog;

  static withSeededImpressions(user: UserDto): UserDto {
    if (!this.hasImpressionActivity(user) && !this.hasImpressionsData(user.impressions)) {
      return {
        ...user,
        impressions: undefined
      };
    }
    const defaults = this.buildDefaultImpressions(user);
    const current = user.impressions ?? {};
    return {
      ...user,
      impressions: {
        score: current.score,
        host: this.mergeImpressionsSection(defaults.host, current.host),
        member: this.mergeImpressionsSection(defaults.member, current.member)
      }
    };
  }

  private static hasImpressionsData(impressions: UserImpressionsDto | undefined): boolean {
    return UserImpressionsBuilder.hasImpressionsSectionData(impressions?.host)
      || UserImpressionsBuilder.hasImpressionsSectionData(impressions?.member);
  }

  private static hasImpressionActivity(user: UserDto): boolean {
    const activities = user.activities ?? {};
    return [
      activities.chats,
      activities.invitations,
      activities.events,
      activities.hosting,
      activities.tickets,
      activities.feedback
    ].some(value => Number.isFinite(value) && Math.trunc(Number(value)) > 0);
  }

  private static seededMetric(
    user: Pick<UserDto, 'id' | 'name' | 'city'>,
    offset: number,
    min: number,
    max: number
  ): number {
    const source = `${user.id}-${user.name}-${user.city}-${offset}`;
    let hash = 0;
    for (let index = 0; index < source.length; index += 1) {
      hash = (hash * 31 + source.charCodeAt(index)) >>> 0;
    }
    return min + (hash % (max - min + 1));
  }

  private static buildDefaultImpressions(user: UserDto) {
    const traitId = resolvePersonalityTraitId(user.traitLabel);
    const dominant = Math.max(0, this.personalityTraitCatalog.findIndex(trait => trait.id === traitId));
    const hostTraits = this.buildSeededTraitList(user, 'host', dominant);
    const memberTraits = this.buildSeededTraitList(user, 'member', dominant);
    const { hosting = 0, events = 0, game = 0, chats = 0, invitations = 0 } = user.activities ?? {};
    const hostTotalEvents = this.seededMetric(user, 9, 12, 80);
    const hostAttendanceTotal = hostTotalEvents * this.seededMetric(user, 18, 8, 14);
    const hostAttendanceAttended = Math.floor(hostAttendanceTotal * (this.seededMetric(user, 2, 74, 96) / 100));
    const hostNoShowCount = Math.max(0, hostAttendanceTotal - hostAttendanceAttended);
    const hostPeopleMet = this.seededMetric(user, 32, 90, 520);
    const hostRepeatCount = Math.floor(
      this.seededMetric(user, 19, 60, 220) * (this.seededMetric(user, 4, 36, 84) / 100)
    );

    const memberTotalEvents = hostTotalEvents;
    const memberPeopleMet = this.seededMetric(user, 24, 80, 460);
    const memberAttendanceTotal = 100;
    const memberAttendanceAttended = this.seededMetric(user, 23, 4, 96);
    const memberNoShowCount = Math.max(0, memberAttendanceTotal - memberAttendanceAttended);
    const memberRepeatCount = Math.floor(memberPeopleMet * (this.seededMetric(user, 33, 18, 72) / 100));

    return {
      host: {
        unreadCount: Math.max(0, Math.trunc((hosting + events) / 2)),
        averageRating: this.seededMetric(user, 1, 38, 50) / 10,
        peopleMet: hostPeopleMet,
        totalEvents: hostTotalEvents,
        repeatCount: hostRepeatCount,
        noShowCount: hostNoShowCount,
        vibeBadges: [`Music ${this.seededMetric(user, 20, 18, 86)}%`],
        personalityTraits: hostTraits,
        personalityBadges: this.toPersonalityBadges(hostTraits),
        categoryBadges: [
          `Sports ${this.seededMetric(user, 21, 8, 48)}%`,
          `Road Trip ${this.seededMetric(user, 22, 6, 36)}%`
        ]
      },
      member: {
        unreadCount: Math.max(0, Math.trunc((game + chats + invitations) / 3)),
        peopleMet: memberPeopleMet,
        totalEvents: memberTotalEvents,
        repeatCount: memberRepeatCount,
        noShowCount: memberNoShowCount,
        vibeBadges: [
          `Outdoors ${this.seededMetric(user, 29, 40, 95)}%`,
          `Games ${this.seededMetric(user, 30, 35, 95)}%`
        ],
        personalityTraits: memberTraits,
        personalityBadges: this.toPersonalityBadges(memberTraits),
        categoryBadges: [`Culture ${this.seededMetric(user, 31, 25, 90)}%`]
      }
    };
  }

  private static mergeImpressionsSection(
    defaults: UserImpressionsSectionDto,
    incoming: UserImpressionsSectionDto | undefined
  ): UserImpressionsSectionDto {
    if (!incoming) return defaults;
    return {
      ...defaults,
      ...incoming,
      vibeBadges: incoming.vibeBadges?.slice() ?? defaults.vibeBadges,
      personalityBadges: incoming.personalityBadges?.slice() ?? defaults.personalityBadges,
      personalityTraits: incoming.personalityTraits?.map(trait => ({ ...trait })) ?? defaults.personalityTraits,
      categoryBadges: incoming.categoryBadges?.slice() ?? defaults.categoryBadges
    };
  }

  private static buildSeededTraitList(user: UserDto, scope: 'host' | 'member', dominantIndex: number) {
    const scopeOffset = scope === 'host' ? 37 : 61;
    const secondaryIndex = (dominantIndex + 2 + (this.seededMetric(user, scopeOffset, 0, 1))) % this.personalityTraitCatalog.length;
    const tertiaryIndex = (dominantIndex + 5 + (this.seededMetric(user, scopeOffset + 1, 0, 2))) % this.personalityTraitCatalog.length;
    const ordered = this.personalityTraitCatalog
      .map((trait, index) => ({
        trait,
        score: 3 + (index === dominantIndex ? (scope === 'host' ? 34 : 42) : 0)
          + (index === secondaryIndex ? 18 : 0) + (index === tertiaryIndex ? 10 : 0)
      }))
      .sort((left, right) => right.score - left.score || left.trait.label.localeCompare(right.trait.label));
    const total = ordered.reduce((sum, entry) => sum + entry.score, 0);
    const percents = ordered.map(entry => Math.max(1, Math.round(entry.score * 100 / total)));
    // Assign the rounding remainder to the leading trait.
    const delta = 100 - percents.reduce((sum, value) => sum + value, 0);
    return ordered.map((entry, index) => ({
      id: entry.trait.id,
      label: entry.trait.label,
      percent: index === 0 ? Math.max(1, percents[0] + delta) : percents[index],
      evidenceCount: this.seededMetric(user, 90 + index + (scope === 'host' ? 0 : 13), 2, 12),
      lastRatedAtIso: UiDateUtils.shiftDate(
          new Date(Date.UTC(2026, 2, this.seededMetric(user, 120 + index + (scope === 'host' ? 0 : 13), 1, 24), 12, 0, 0)),
          SEED_SCHEDULE_REFERENCE_DATE,
          environment.bootstrapOffsetInDays
        )
        .toISOString()
    }));
  }

  private static toPersonalityBadges(traits: readonly UserPersonalityTraitDto[]): string[] {
    return traits.slice(0, 3).map(trait => `${trait.label} ${trait.percent}%`);
  }
}
