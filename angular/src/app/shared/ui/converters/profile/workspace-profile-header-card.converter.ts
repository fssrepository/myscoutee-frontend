import type { HeaderCardModel } from '@fssrepository/myscoutee-components';
import { ProfileHeaderCardConverter, type ProfileHeaderUser, type ProfileHeaderCardConverterOptions } from '@fssrepository/myscoutee-base/app/shared/ui/converters/profile/profile-header-card.converter';

export class WorkspaceProfileHeaderCardConverter extends ProfileHeaderCardConverter {
  static override convert(
    user: ProfileHeaderUser & { age?: number | string | null },
    options: ProfileHeaderCardConverterOptions = {}
  ): HeaderCardModel {
    const card = super.convert(user, options);
    if (options.admin) return card;
    const completion = options.completionPercent ?? user.completion;
    return {
      ...card,
      title: `${card.title}, ${options.age ?? user.age}`,
      badgeLabel: `${completion}%`,
      badgeStyle: { ...this.completionBadgeStyle(completion), whiteSpace: 'nowrap' }
    };
  }
}
