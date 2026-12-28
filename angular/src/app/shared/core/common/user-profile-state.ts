import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { UserDto } from '../contracts/accounts/workspace-user.interface';

export class UserProfileState {
  private static readonly HARD_HIDDEN_PROFILE_STATUSES = new Set(['blocked', 'inactive', 'deleted', 'onboarding']);
  private static readonly INSIDE_NETWORK_GAME_PROFILE_STATUSES = new Set(['public', 'friends only']);

  static isFriendOfActiveUser(userId: string, activeUserId: string): boolean {
    if (
      !userId
      || userId === activeUserId
    ) {
      return false;
    }
    const [firstId, secondId] = [activeUserId.trim(), userId.trim()].sort(AppUtils.compareCodeUnits);
    const seed = AppUtils.hashText(`friend-pair:${firstId}:${secondId}`);
    return (seed % 100) < 32;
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
    limit = 12
  ): T[] {
    const normalizedActiveUserId = activeUserId.trim();
    if (!normalizedActiveUserId || limit <= 0) {
      return [];
    }
    const seedableUsers = users.filter(user => !this.isEmptyOnboardingProfile(user));
    const activeUser = seedableUsers.find(user => user.id === normalizedActiveUserId) ?? null;
    return seedableUsers
      .filter(user => user.id.trim().length > 0 && user.id !== normalizedActiveUserId)
      .map(user => ({
        user,
        score: this.friendAffinityScore(activeUser, user)
      }))
      .sort((left, right) => right.score - left.score || left.user.id.localeCompare(right.user.id))
      .slice(0, Math.max(0, Math.trunc(limit)))
      .map(entry => entry.user);
  }

  private static friendAffinityScore<T extends Pick<UserDto, 'id' | 'city' | 'gender'>>(
    activeUser: T | null,
    candidate: T
  ): number {
    const normalizedCandidateId = candidate.id.trim();
    if (!normalizedCandidateId) {
      return Number.NEGATIVE_INFINITY;
    }
    const normalizedActiveUserId = activeUser?.id?.trim() ?? '';
    const [firstId, secondId] = [normalizedActiveUserId, normalizedCandidateId].sort(AppUtils.compareCodeUnits);
    const pairSeed = AppUtils.hashText(`friend-pair:${firstId}:${secondId}`);
    const cityBonus = activeUser?.city?.trim() && activeUser.city === candidate.city ? 220 : 0;
    const genderBonus = activeUser?.gender && activeUser.gender === candidate.gender ? 40 : 0;
    return 10_000 - pairSeed + cityBonus + genderBonus;
  }
}
