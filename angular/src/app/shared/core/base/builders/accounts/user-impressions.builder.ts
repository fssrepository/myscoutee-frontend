import type { UserImpressionsDto, UserImpressionsSectionDto } from '../../../contracts/accounts/workspace-user.interface';

export function cloneImpressions(impressions: UserImpressionsDto): UserImpressionsDto {
  return {
    score: impressions.score,
    host: cloneImpressionsSection(impressions.host),
    member: cloneImpressionsSection(impressions.member)
  };
}

function cloneImpressionsSection(
  section: UserImpressionsSectionDto | undefined
): UserImpressionsSectionDto | undefined {
  if (!section) {
    return undefined;
  }
  return {
    ...section,
    vibeBadges: [...(section.vibeBadges ?? [])],
    personalityBadges: [...(section.personalityBadges ?? [])],
    personalityTraits: (section.personalityTraits ?? []).map(trait => ({ ...trait })),
    categoryBadges: [...(section.categoryBadges ?? [])]
  };
}

export class UserImpressionsBuilder {
  static hasImpressionsSectionData(section: UserImpressionsSectionDto | undefined): boolean {
    if (!section) {
      return false;
    }
    const hasPositiveMetric = [
      section.averageRating,
      section.peopleMet,
      section.totalEvents,
      section.repeatCount,
      section.noShowCount
    ].some(value => Number.isFinite(value) && Number(value) > 0);
    const hasBadges = [
      section.vibeBadges,
      section.personalityBadges,
      section.categoryBadges
    ].some(items => (items ?? []).some(item => item.trim().length > 0));
    const hasTraits = (section.personalityTraits ?? []).some(trait =>
      `${trait.id ?? trait.label ?? ''}`.trim().length > 0
      && (
        (Number.isFinite(trait.percent) && Number(trait.percent) > 0)
        || (Number.isFinite(trait.evidenceCount) && Number(trait.evidenceCount) > 0)
      )
    );
    return hasPositiveMetric || hasBadges || hasTraits;
  }
}
