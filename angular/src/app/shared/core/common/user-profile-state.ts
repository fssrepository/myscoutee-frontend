import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { UserDto } from '../contracts/accounts/workspace-user.interface';

export class UserProfileState {
  private static readonly HARD_HIDDEN_PROFILE_STATUSES = new Set(['blocked', 'inactive', 'deleted', 'onboarding']);
  private static readonly INSIDE_NETWORK_GAME_PROFILE_STATUSES = new Set(['public', 'friends only']);

  static isFriendOfActiveUser(userId: string, activeUserId: string): boolean {
    const owner = activeUserId.trim();
    const candidate = userId?.trim();
    return !!candidate && candidate !== owner && this.friendPairSeed(owner, candidate) % 100 < 32;
  }

  private static friendPairSeed(left: string, right: string): number {
    return AppUtils.hashText(left < right ? `friend-pair:${left}:${right}` : `friend-pair:${right}:${left}`);
  }

  static isPublicGameProfile(
    user: (Pick<UserDto, 'profileStatus' | 'gameSettings' | 'operator'> & { status?: string }) | null | undefined
  ): boolean {
    return Boolean(user) && user?.operator !== true && user?.gameSettings?.enabled !== false && user?.gameSettings?.newContacts !== false && this.visibilityStatus(user) === 'public';
  }

  static isInsideNetworkGameProfile(
    user: (Pick<UserDto, 'profileStatus' | 'gameSettings' | 'operator'> & { status?: string }) | null | undefined
  ): boolean {
    return Boolean(user) && user?.operator !== true && user?.gameSettings?.enabled !== false && user?.gameSettings?.newContacts !== false
      && this.INSIDE_NETWORK_GAME_PROFILE_STATUSES.has(this.visibilityStatus(user));
  }

  static isActivityRateVisibleProfile(
    user: (Pick<UserDto, 'profileStatus' | 'operator'> & { status?: string }) | null | undefined
  ): boolean {
    return Boolean(user)
      && user?.operator !== true
      && !this.HARD_HIDDEN_PROFILE_STATUSES.has(this.visibilityStatus(user));
  }

  private static visibilityStatus(user: (Pick<UserDto, 'profileStatus'> & { status?: string }) | null | undefined): string {
    if (user?.profileStatus === 'blocked' || user?.profileStatus === 'onboarding') return user.profileStatus;
    // Match the backend's persisted lifecycle status precedence, including older local seeds.
    switch (user?.status) {
      case 'D': return 'deleted';
      case 'B': return 'blocked';
      case 'I': return 'inactive';
      case 'F': return 'friends only';
      case 'A': return 'public';
      default: return user?.profileStatus ?? '';
    }
  }

  static isEmptyOnboardingProfile(
    user: Partial<Pick<
      UserDto,
      | 'id'
      | 'name'
      | 'birthday'
      | 'city'
      | 'height'
      | 'physique'
      | 'languages'
      | 'statusText'
      | 'completion'
      | 'profileFormVersion'
      | 'images'
      | 'profileDetails'
    >>
  ): boolean {
    const statusText = `${user.statusText ?? ''}`.trim().toLowerCase();
    const completion = Math.max(0, Math.trunc(Number(user.completion) || 0));
    const profileFormVersion = Math.max(0, Math.trunc(Number(user.profileFormVersion) || 0));
    const profileDetails = Array.isArray(user.profileDetails) ? user.profileDetails : [];
    const hasProfileData = Boolean(
      `${user.name ?? ''}`.trim()
      || `${user.birthday ?? ''}`.trim()
      || `${user.city ?? ''}`.trim()
      || `${user.height ?? ''}`.trim()
      || `${user.physique ?? ''}`.trim()
      || (user.languages ?? []).some(language => `${language ?? ''}`.trim().length > 0)
      || (user.images ?? []).some(image => `${image ?? ''}`.trim().length > 0)
      || profileDetails.some(group => (group.rows ?? []).some(row => `${row.value ?? ''}`.trim().length > 0))
    );
    return !hasProfileData
      && (
        statusText === 'new'
        || statusText === 'new profile'
        || (completion === 0 && profileFormVersion === 0)
      );
  }

  static friendUsersForActiveUser<T extends Pick<UserDto, 'id' | 'city' | 'gender'>>(
    users: readonly T[],
    activeUserId: string,
    limit: number,
    activeUser: T | undefined
  ): T[] {
    const owner = activeUserId.trim();
    if (!owner || limit <= 0) return [];
    const active = activeUser && !this.isEmptyOnboardingProfile(activeUser) ? activeUser : undefined;
    const seedId = active?.id.trim() ?? '';
    const city = active?.city?.trim() && active.city;
    // Seeding needs one fallback. Explore needs at most eight prioritized owners.
    const best: { user: T; score: number }[] = [];
    for (const user of users) {
      const id = user.id.trim();
      if (!id || id === owner || this.isEmptyOnboardingProfile(user)) continue;
      const cityBonus = city && city === user.city ? 220 : 0;
      const genderBonus = active?.gender && active.gender === user.gender ? 40 : 0;
      const score = cityBonus + genderBonus - this.friendPairSeed(seedId, id);
      let index = best.length;
      while (index > 0) {
        const previous = best[index - 1];
        if (previous.score > score || (previous.score === score && previous.user.id.localeCompare(user.id) <= 0)) break;
        index--;
      }
      if (index >= limit) continue;
      best.splice(index, 0, { user, score });
      if (best.length > limit) best.pop();
    }
    return best.map(entry => entry.user);
  }
}
