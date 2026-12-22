import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { UserImpressionsBuilder } from '../../../shared/core/base/builders/accounts/user-impressions.builder';
import { I18nPipe } from '@fssrepository/myscoutee-components';
import { clampNumber, PopupComponent, type PopupModel } from '@fssrepository/myscoutee-components';
import {
  CommonModule
} from '@angular/common';
import {
  Component,
  HostListener,
  OnDestroy,
  computed,
  effect,
  inject,
  signal,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  MatRippleModule
} from '@angular/material/core';
import {
  MatIconModule
} from '@angular/material/icon';
import {
  APP_STATIC_DATA
} from '../../../shared/core/common/app-static-data';
import {
  AppUtils
} from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { I18nService, type UserDto, type UserImpressionsDto, type UserImpressionsSectionDto } from '../../../shared/core';

import {
  resolveSideMenuPresentation,
  type SideMenuPresentation
} from '../../../shared/ui/components/side-menu/side-menu-presenters';

import {
  WorkspaceProfileStore
} from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';

interface ProfileImpressionsPulseFlags {
  hostTop: boolean;
  memberTop: boolean;
  hostChips: boolean;
  memberChips: boolean;
}

interface ProfileImpressionsViewModel {
  title: string;
  initials: string;
  avatarClasses: string[];
  user: UserDto;
  profilePhotos: string[];
  activeProfilePhoto: string;
  profilePhotoIndex: number;
  hasAvailableData: boolean;
  pulseFlags: ProfileImpressionsPulseFlags;
  hostTierPresentation: SideMenuPresentation;
  traitPresentation: SideMenuPresentation;
  memberImpressionTitle: string;
  hostAverageRating: string;
  hostTotalEvents: number;
  hostPeopleMet: number;
  hostRepeatSummary: string;
  hostAttendanceNoShowSummary: string;
  hostVibeBadgeItems: string[];
  hostTraitCards: ProfileImpressionsTraitCardViewModel[];
  hostTraitIndex: number;
  hostActiveTraitCard: ProfileImpressionsTraitCardViewModel | null;
  hostPersonalityBadgeItems: string[];
  hostCategoryBadgeItems: string[];
  memberTotalEvents: number;
  memberPeopleMet: number;
  memberReturneesSummary: string;
  memberNoShowCount: number;
  memberVibeBadgeItems: string[];
  memberTraitCards: ProfileImpressionsTraitCardViewModel[];
  memberTraitIndex: number;
  memberActiveTraitCard: ProfileImpressionsTraitCardViewModel | null;
  memberPersonalityBadgeItems: string[];
  memberCategoryBadgeItems: string[];
}

interface ProfileImpressionsTraitCardViewModel {
  id: string;
  label: string;
  labelKey: string;
  icon: string;
  coreVibe: string;
  highlights: string[];
  percent: number;
  evidenceCount: number;
  lastRatedAtIso: string | null;
  toneClass: string;
}

@Component({
  selector: 'app-profile-impressions-popup',
  standalone: true,
  imports: [CommonModule, MatIconModule, MatRippleModule, PopupComponent, I18nPipe],
  templateUrl: './impressions-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './impressions-popup.component.scss'
})
export class ProfileImpressionsPopupComponent implements OnDestroy {
  private static readonly PULSE_DURATION_MS = 460;
  private static readonly DEFAULT_PULSE_FLAGS: ProfileImpressionsPulseFlags = {
    hostTop: false,
    memberTop: false,
    hostChips: false,
    memberChips: false
  };

  private readonly i18nService = inject(I18nService);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly profileStore = inject(WorkspaceProfileStore);
  private readonly explanationGuide = inject(ExplanationGuideService);
  private unregisterExplanationContext: (() => void) | null = null;
  private readonly personalityTraitCatalog = APP_STATIC_DATA.personalityTraitCatalog;
  private readonly pulseFlagsRef = signal<ProfileImpressionsPulseFlags>({
    ...ProfileImpressionsPopupComponent.DEFAULT_PULSE_FLAGS
  });
  private readonly hostTraitIndexRef = signal(0);
  private readonly memberTraitIndexRef = signal(0);
  private readonly profilePhotoIndexRef = signal(0);
  private lastPopupOpen = false;
  private lastTrackedUserId = '';
  private lastTrackedImpressions: UserDto['impressions'] | null = null;
  private readonly pulseTimers: Partial<
    Record<keyof ProfileImpressionsPulseFlags, ReturnType<typeof setTimeout>>
  > = {};

  protected readonly popupOpen = this.profileStore.impressionsPopupOpen;
  protected readonly viewModel = computed<ProfileImpressionsViewModel | null>(() => {
    this.i18nService.revision();
    const selectedUserId = this.profileStore.impressionsPopupUserId().trim() || this.userProfileStore.activeUserId().trim();
    const user = selectedUserId
      ? (this.userProfileStore.getUserProfile(selectedUserId) ?? (selectedUserId === this.userProfileStore.activeUserId().trim() ? this.userProfileStore.activeUserProfile() : null))
      : null;
    if (!user) {
      return null;
    }
    const hasAvailableData = this.hasUserImpressionsData(user);
    const hostTraitCards = hasAvailableData ? this.resolveTraitCards(user, 'host') : [];
    const memberTraitCards = hasAvailableData ? this.resolveTraitCards(user, 'member') : [];
    const hostTraitIndex = this.normalizeTraitIndex(this.hostTraitIndexRef(), hostTraitCards.length);
    const memberTraitIndex = this.normalizeTraitIndex(this.memberTraitIndexRef(), memberTraitCards.length);
    const profilePhotos = this.profilePhotos(user);
    const profilePhotoIndex = this.normalizeTraitIndex(this.profilePhotoIndexRef(), profilePhotos.length);
    const hostTierPresentation = resolveSideMenuPresentation('hostTier', user.hostTier);
    const traitPresentation = resolveSideMenuPresentation('trait', user.traitLabel ?? '');
    return {
      user,
      title: this.displayTitle(user),
      initials: this.profileInitials(user),
      avatarClasses: this.profileAvatarClass(user),
      profilePhotos,
      activeProfilePhoto: profilePhotos[profilePhotoIndex] ?? '',
      profilePhotoIndex,
      hasAvailableData,
      pulseFlags: this.pulseFlagsRef(),
      hostTierPresentation,
      traitPresentation,
      memberImpressionTitle: traitPresentation.memberTitle ?? 'Attendee',
      hostAverageRating: this.resolveHostAverageRating(user),
      hostTotalEvents: this.resolveHostTotalEvents(user),
      hostPeopleMet: this.resolveHostPeopleMet(user),
      hostRepeatSummary: this.resolveHostRepeatSummary(user),
      hostAttendanceNoShowSummary: this.resolveHostAttendanceNoShowSummary(user),
      hostVibeBadgeItems: this.resolveHostVibeBadgeItems(user),
      hostTraitCards,
      hostTraitIndex,
      hostActiveTraitCard: hostTraitCards[hostTraitIndex] ?? null,
      hostPersonalityBadgeItems: this.resolveHostPersonalityBadgeItems(user),
      hostCategoryBadgeItems: this.resolveHostCategoryBadgeItems(user),
      memberTotalEvents: this.resolveMemberTotalEvents(user),
      memberPeopleMet: this.resolveMemberPeopleMet(user),
      memberReturneesSummary: this.resolveMemberReturneesSummary(user),
      memberNoShowCount: this.resolveMemberNoShowCount(user),
      memberVibeBadgeItems: this.resolveMemberVibeBadgeItems(user),
      memberTraitCards,
      memberTraitIndex,
      memberActiveTraitCard: memberTraitCards[memberTraitIndex] ?? null,
      memberPersonalityBadgeItems: this.resolveMemberPersonalityBadgeItems(user),
      memberCategoryBadgeItems: this.resolveMemberCategoryBadgeItems(user)
    };
  });

  protected readonly impressionsPopupModel = computed<PopupModel | null>(() => {
    const vm = this.viewModel();
    if (!vm) return null;
    const context = this.profileStore.impressionsPopupContext();
    const contextLabel = `${context?.contextLabel ?? ''}`.trim();
    const sourceLabel = `${context?.sourceLabel ?? ''}`.trim();
    const title = contextLabel
      ? `${vm.title} · ${contextLabel}`
      : `${vm.title} · Impressions`;
    return {
      title,
      subtitle: sourceLabel || null,
      ariaLabel: title,
      closeAriaLabel: 'close',
      translateTitle: false,
      translateSubtitle: false,
      size: 'wide',
      height: 'auto',
      headerTone: 'accent',
      onClose: () => this.closePopup()
    };
  });

  protected readonly impressionsPopupZIndex: number = 2640;

  protected displayTitle(user: UserDto): string {
    const name = `${user.name ?? ''}`.trim() || this.i18nService.translate('profile');
    return user.age > 0 ? `${name}, ${user.age}` : name;
  }

  protected profileInitials(user: UserDto): string {
    const source = `${user.initials ?? ''}`.trim() || `${user.name ?? ''}`.trim() || this.i18nService.translate('profile');
    return AppUtils.initialsFromText(source);
  }

  protected profileAvatarClass(user: UserDto): string[] {
    return [`user-color-${user.gender === 'woman' ? 'woman' : 'man'}`];
  }

  protected selectProfilePhoto(index: number, event: Event): void {
    event.stopPropagation();
    const photos = this.viewModel()?.profilePhotos ?? [];
    if (photos.length <= 1) {
      return;
    }
    this.profilePhotoIndexRef.set(Math.max(0, Math.min(index, photos.length - 1)));
  }

  constructor() {
    effect(() => {
      const isOpen = this.popupOpen();
      const selectedUserId = this.profileStore.impressionsPopupUserId().trim() || this.userProfileStore.activeUserId().trim();
      const user = selectedUserId
        ? (this.userProfileStore.getUserProfile(selectedUserId) ?? (selectedUserId === this.userProfileStore.activeUserId().trim() ? this.userProfileStore.activeUserProfile() : null))
        : null;
      const userId = user?.id.trim() ?? selectedUserId;
      const currentImpressions = userId
        ? (this.userProfileStore.getUserImpressions(userId) ?? user?.impressions ?? null)
        : null;

      if (!isOpen || !userId) {
        this.unregisterExplanationContext?.();
        this.unregisterExplanationContext = null;
        if (this.lastPopupOpen && this.lastTrackedUserId) {
          this.finalizePopupSession(this.lastTrackedUserId);
        }
        this.lastPopupOpen = false;
        this.lastTrackedUserId = userId;
        this.lastTrackedImpressions = this.cloneImpressions(currentImpressions);
        this.resetTraitCarouselIndices();
        this.resetPulseFlags();
        return;
      }

      this.unregisterExplanationContext ??= this.explanationGuide.registerContext('profile.impressions');

      if (!this.lastPopupOpen || this.lastTrackedUserId !== userId) {
        if (this.lastPopupOpen && this.lastTrackedUserId && this.lastTrackedUserId !== userId) {
          this.finalizePopupSession(this.lastTrackedUserId);
        }
        this.lastPopupOpen = true;
        this.lastTrackedUserId = userId;
        this.lastTrackedImpressions = this.cloneImpressions(currentImpressions);
        this.resetTraitCarouselIndices();
        this.resetPulseFlags();
        return;
      }

      const previous = this.lastTrackedImpressions;
      const nextHost = currentImpressions?.host;
      const nextMember = currentImpressions?.member;
      if (this.hasImpressionsTopMetricsChanged(previous?.host, nextHost)) {
        this.triggerPulse('hostTop');
      }
      if (this.hasImpressionsTopMetricsChanged(previous?.member, nextMember)) {
        this.triggerPulse('memberTop');
      }
      if (this.hasImpressionsChipListsChanged(previous?.host, nextHost)) {
        this.triggerPulse('hostChips');
      }
      if (this.hasImpressionsChipListsChanged(previous?.member, nextMember)) {
        this.triggerPulse('memberChips');
      }

      this.lastPopupOpen = true;
      this.lastTrackedUserId = userId;
      this.lastTrackedImpressions = this.cloneImpressions(currentImpressions);
    });
  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onWindowEscape(event: Event): void {
    if (!this.popupOpen()) {
      return;
    }
    (event as KeyboardEvent).stopPropagation();
    this.closePopup();
  }

  protected closePopup(): void {
    const userId = this.profileStore.impressionsPopupUserId().trim() || this.userProfileStore.activeUserId().trim();
    this.userProfileStore.markUserRealtimeImpressionsClosed(userId);
    this.profileStore.closeImpressionsPopup();
  }

  ngOnDestroy(): void {
    this.unregisterExplanationContext?.();
    this.unregisterExplanationContext = null;
    this.clearPulseTimers();
  }

  private hasUserImpressionsData(user: UserDto): boolean {
    return this.hasImpressionsData(
      this.userProfileStore.getUserImpressions(user.id) ?? user.impressions
    );
  }

  private hasImpressionsData(impressions: UserImpressionsDto | undefined): boolean {
    return this.hasImpressionsSectionData(impressions?.host)
      || this.hasImpressionsSectionData(impressions?.member);
  }

  private hasImpressionsSectionData(section: UserImpressionsSectionDto | undefined): boolean {
    return UserImpressionsBuilder.hasImpressionsSectionData(section);
  }

  protected selectHostTrait(index: number): void {
    const vm = this.viewModel();
    if (!vm || index < 0 || index >= vm.hostTraitCards.length) {
      return;
    }
    this.hostTraitIndexRef.set(index);
  }

  protected selectMemberTrait(index: number): void {
    const vm = this.viewModel();
    if (!vm || index < 0 || index >= vm.memberTraitCards.length) {
      return;
    }
    this.memberTraitIndexRef.set(index);
  }

  private activeUserImpressionsSection(user: UserDto, kind: 'host' | 'member'): UserImpressionsSectionDto | null {
    const impressions = this.userProfileStore.getUserImpressions(user.id) ?? user.impressions ?? null;
    if (!impressions) {
      return null;
    }
    return impressions[kind] ?? null;
  }

  private finalizePopupSession(userId: string): void {
    this.userProfileStore.clearUserImpressionChangeFlags(userId);
    const current = this.userProfileStore.getUserImpressions(userId);
    if (current) {
      this.userProfileStore.setUserImpressions(userId, {
        ...current,
        host: current.host
          ? {
              ...current.host,
              unreadCount: 0
            }
          : undefined,
        member: current.member
          ? {
              ...current.member,
              unreadCount: 0
            }
          : undefined
      });
    }
  }

  private resetPulseFlags(): void {
    this.clearPulseTimers();
    this.pulseFlagsRef.set({
      ...ProfileImpressionsPopupComponent.DEFAULT_PULSE_FLAGS
    });
  }

  private resetTraitCarouselIndices(): void {
    this.hostTraitIndexRef.set(0);
    this.memberTraitIndexRef.set(0);
    this.profilePhotoIndexRef.set(0);
  }

  private profilePhotos(user: UserDto): string[] {
    return [...new Set(
      (Array.isArray(user.images) ? user.images : [])
        .map(image => `${image ?? ''}`.trim())
        .filter(Boolean)
    )];
  }

  private clearPulseTimers(): void {
    for (const timer of Object.values(this.pulseTimers)) {
      if (timer) {
        clearTimeout(timer);
      }
    }
    for (const key of Object.keys(this.pulseTimers) as Array<keyof ProfileImpressionsPulseFlags>) {
      delete this.pulseTimers[key];
    }
  }

  private triggerPulse(key: keyof ProfileImpressionsPulseFlags): void {
    this.pulseFlagsRef.update(state => ({
      ...state,
      [key]: true
    }));
    const existingTimer = this.pulseTimers[key];
    if (existingTimer) {
      clearTimeout(existingTimer);
    }
    this.pulseTimers[key] = setTimeout(() => {
      this.pulseFlagsRef.update(state => ({
        ...state,
        [key]: false
      }));
      delete this.pulseTimers[key];
    }, ProfileImpressionsPopupComponent.PULSE_DURATION_MS);
  }

  private cloneImpressions(impressions: UserDto['impressions'] | null | undefined): UserDto['impressions'] | null {
    if (!impressions) {
      return null;
    }
    return {
      host: impressions.host
        ? {
            ...impressions.host,
            vibeBadges: [...(impressions.host.vibeBadges ?? [])],
            personalityBadges: [...(impressions.host.personalityBadges ?? [])],
            personalityTraits: (impressions.host.personalityTraits ?? []).map(trait => ({ ...trait })),
            categoryBadges: [...(impressions.host.categoryBadges ?? [])]
          }
        : undefined,
      member: impressions.member
        ? {
            ...impressions.member,
            vibeBadges: [...(impressions.member.vibeBadges ?? [])],
            personalityBadges: [...(impressions.member.personalityBadges ?? [])],
            personalityTraits: (impressions.member.personalityTraits ?? []).map(trait => ({ ...trait })),
            categoryBadges: [...(impressions.member.categoryBadges ?? [])]
          }
        : undefined
    };
  }

  private impressionSectionMetric(value: number | undefined): number | null {
    if (!Number.isFinite(value)) {
      return null;
    }
    return Math.max(0, Math.trunc(Number(value)));
  }

  private impressionSectionRating(value: number | undefined): number | null {
    if (!Number.isFinite(value)) {
      return null;
    }
    return clampNumber(Number(value), 0, 5);
  }

  private impressionSectionBadgeList(items: readonly string[] | undefined): string[] | null {
    if (!Array.isArray(items)) {
      return null;
    }
    const normalized = items
      .map(item => item.trim())
      .filter(item => item.length > 0);
    return normalized.length > 0 ? normalized : null;
  }

  private sortImpressionsBadgeItems(items: readonly string[]): string[] {
    const parsed = items.map(item => this.parseImpressionsBadgeItem(item));
    parsed.sort((left, right) => {
      if (left.percent !== null && right.percent !== null && left.percent !== right.percent) {
        return right.percent - left.percent;
      }
      if (left.percent !== null && right.percent === null) {
        return -1;
      }
      if (left.percent === null && right.percent !== null) {
        return 1;
      }
      return left.label.localeCompare(right.label);
    });
    return parsed.map(entry => entry.original);
  }

  private parseImpressionsBadgeItem(item: string): { original: string; label: string; percent: number | null } {
    const original = item.trim();
    const percentMatch = original.match(/^(.*?)(\d{1,3})%$/);
    if (!percentMatch) {
      return {
        original,
        label: original.toLowerCase(),
        percent: null
      };
    }
    return {
      original,
      label: percentMatch[1].trim().toLowerCase(),
      percent: Math.max(0, Math.min(100, Number.parseInt(percentMatch[2], 10) || 0))
    };
  }

  private normalizeTraitIndex(index: number, length: number): number {
    if (length <= 0) {
      return 0;
    }
    return Math.max(0, Math.min(length - 1, Math.trunc(Number(index) || 0)));
  }

  private resolveTraitCards(
    user: UserDto,
    kind: 'host' | 'member'
  ): ProfileImpressionsTraitCardViewModel[] {
    const section = this.activeUserImpressionsSection(user, kind);
    const cardsById = new Map<string, ProfileImpressionsTraitCardViewModel>();
    for (const trait of section?.personalityTraits ?? []) {
      const card = this.resolveTraitCard(trait.id ?? trait.label ?? '', trait.label ?? '');
      if (!card) {
        continue;
      }
      const nextCard: ProfileImpressionsTraitCardViewModel = {
        ...card,
        percent: Math.max(0, Math.trunc(Number(trait.percent) || 0)),
        evidenceCount: Math.max(0, Math.trunc(Number(trait.evidenceCount) || 0)),
        lastRatedAtIso: trait.lastRatedAtIso?.trim() || null
      };
      const existing = cardsById.get(nextCard.id);
      if (!existing || this.sortResolvedTraitCards(nextCard, existing) < 0) {
        cardsById.set(nextCard.id, nextCard);
      }
    }
    return [...cardsById.values()]
      .sort((left, right) => this.sortResolvedTraitCards(left, right))
      .slice(0, 3);
  }

  private resolveTraitCard(
    traitKey: string,
    fallbackLabel: string
  ): ProfileImpressionsTraitCardViewModel | null {
    const normalizedKey = `${traitKey ?? ''}`.trim().toLowerCase();
    const normalizedLabel = `${fallbackLabel ?? ''}`.trim().toLowerCase();
    const match = this.personalityTraitCatalog.find(trait =>
      trait.id === normalizedKey
      || trait.label.toLowerCase() === normalizedKey
      || trait.label.toLowerCase() === normalizedLabel
      || trait.aliases.some(alias => alias.toLowerCase() === normalizedKey || alias.toLowerCase() === normalizedLabel)
    );
    if (!match) {
      return null;
    }
    return {
      id: match.id,
      label: match.label,
      labelKey: match.labelKey,
      icon: match.icon,
      coreVibe: match.coreVibeKey,
      highlights: [...match.highlightKeys],
      percent: 0,
      evidenceCount: 0,
      lastRatedAtIso: null,
      toneClass: match.toneClass
    };
  }

  private resolveHostAverageRating(user: UserDto): string {
    const loaded = this.impressionSectionRating(this.activeUserImpressionsSection(user, 'host')?.averageRating);
    if (loaded !== null) {
      return loaded.toFixed(1);
    }
    return '0.0';
  }

  private resolveHostTotalEvents(user: UserDto): number {
    const loaded = this.impressionSectionMetric(this.activeUserImpressionsSection(user, 'host')?.totalEvents);
    if (loaded !== null) {
      return loaded;
    }
    return 0;
  }

  private resolveHostAttendanceNoShowSummary(user: UserDto): string {
    const loaded = this.impressionSectionMetric(this.activeUserImpressionsSection(user, 'host')?.noShowCount);
    if (loaded !== null) {
      return `${loaded}`;
    }
    return '0';
  }

  private resolveHostRepeatSummary(user: UserDto): string {
    const loaded = this.impressionSectionMetric(this.activeUserImpressionsSection(user, 'host')?.repeatCount);
    if (loaded !== null) {
      return `${loaded}`;
    }
    return '0';
  }

  private resolveHostPeopleMet(user: UserDto): number {
    const loaded = this.impressionSectionMetric(this.activeUserImpressionsSection(user, 'host')?.peopleMet);
    if (loaded !== null) {
      return loaded;
    }
    return 0;
  }

  private resolveHostVibeBadgeItems(user: UserDto): string[] {
    const loaded = this.impressionSectionBadgeList(this.activeUserImpressionsSection(user, 'host')?.vibeBadges);
    if (loaded) {
      return this.sortImpressionsBadgeItems(loaded);
    }
    return [];
  }

  private resolveHostPersonalityBadgeItems(user: UserDto): string[] {
    const traitCards = this.resolveTraitCards(user, 'host');
    if (traitCards.length > 0) {
      return traitCards.map(trait => `${this.i18nService.translate(trait.labelKey)} ${trait.percent}%`);
    }
    const loaded = this.impressionSectionBadgeList(this.activeUserImpressionsSection(user, 'host')?.personalityBadges);
    if (loaded) {
      return this.sortImpressionsBadgeItems(loaded);
    }
    return [];
  }

  private resolveHostCategoryBadgeItems(user: UserDto): string[] {
    const loaded = this.impressionSectionBadgeList(this.activeUserImpressionsSection(user, 'host')?.categoryBadges);
    if (loaded) {
      return this.sortImpressionsBadgeItems(loaded);
    }
    return [];
  }

  private resolveMemberTotalEvents(user: UserDto): number {
    const loaded = this.impressionSectionMetric(this.activeUserImpressionsSection(user, 'member')?.totalEvents);
    if (loaded !== null) {
      return loaded;
    }
    return 0;
  }

  private resolveMemberNoShowCount(user: UserDto): number {
    const loaded = this.impressionSectionMetric(this.activeUserImpressionsSection(user, 'member')?.noShowCount);
    if (loaded !== null) {
      return loaded;
    }
    return 0;
  }

  private resolveMemberPeopleMet(user: UserDto): number {
    const loaded = this.impressionSectionMetric(this.activeUserImpressionsSection(user, 'member')?.peopleMet);
    if (loaded !== null) {
      return loaded;
    }
    return 0;
  }

  private resolveMemberReturneesSummary(user: UserDto): string {
    const loaded = this.impressionSectionMetric(this.activeUserImpressionsSection(user, 'member')?.repeatCount);
    if (loaded !== null) {
      return `${loaded}`;
    }
    return '0';
  }

  private resolveMemberVibeBadgeItems(user: UserDto): string[] {
    const loaded = this.impressionSectionBadgeList(this.activeUserImpressionsSection(user, 'member')?.vibeBadges);
    if (loaded) {
      return this.sortImpressionsBadgeItems(loaded);
    }
    return [];
  }

  private resolveMemberPersonalityBadgeItems(user: UserDto): string[] {
    const traitCards = this.resolveTraitCards(user, 'member');
    if (traitCards.length > 0) {
      return traitCards.map(trait => `${this.i18nService.translate(trait.labelKey)} ${trait.percent}%`);
    }
    const loaded = this.impressionSectionBadgeList(this.activeUserImpressionsSection(user, 'member')?.personalityBadges);
    if (loaded) {
      return this.sortImpressionsBadgeItems(loaded);
    }
    return [];
  }

  private resolveMemberCategoryBadgeItems(user: UserDto): string[] {
    const loaded = this.impressionSectionBadgeList(this.activeUserImpressionsSection(user, 'member')?.categoryBadges);
    if (loaded) {
      return this.sortImpressionsBadgeItems(loaded);
    }
    return [];
  }

  private hasImpressionsTopMetricsChanged(
    previous: UserImpressionsSectionDto | undefined,
    next: UserImpressionsSectionDto | undefined
  ): boolean {
    if (!next) {
      return false;
    }
    if (!previous) {
      return true;
    }
    return (
      (this.impressionSectionRating(previous.averageRating) ?? -1) !== (this.impressionSectionRating(next.averageRating) ?? -1)
      || (this.impressionSectionMetric(previous.peopleMet) ?? -1) !== (this.impressionSectionMetric(next.peopleMet) ?? -1)
      || (this.impressionSectionMetric(previous.totalEvents) ?? -1) !== (this.impressionSectionMetric(next.totalEvents) ?? -1)
      || (this.impressionSectionMetric(previous.repeatCount) ?? -1) !== (this.impressionSectionMetric(next.repeatCount) ?? -1)
      || (this.impressionSectionMetric(previous.noShowCount) ?? -1) !== (this.impressionSectionMetric(next.noShowCount) ?? -1)
    );
  }

  private hasImpressionsChipListsChanged(
    previous: UserImpressionsSectionDto | undefined,
    next: UserImpressionsSectionDto | undefined
  ): boolean {
    if (!next) {
      return false;
    }
    if (!previous) {
      return true;
    }
    return (
      JSON.stringify(this.sortImpressionsBadgeItems(previous.vibeBadges ?? []))
      !== JSON.stringify(this.sortImpressionsBadgeItems(next.vibeBadges ?? []))
      || JSON.stringify(this.normalizeImpressionTraits(previous.personalityTraits))
      !== JSON.stringify(this.normalizeImpressionTraits(next.personalityTraits))
      || JSON.stringify(this.sortImpressionsBadgeItems(previous.personalityBadges ?? []))
      !== JSON.stringify(this.sortImpressionsBadgeItems(next.personalityBadges ?? []))
      || JSON.stringify(this.sortImpressionsBadgeItems(previous.categoryBadges ?? []))
      !== JSON.stringify(this.sortImpressionsBadgeItems(next.categoryBadges ?? []))
    );
  }

  private normalizeImpressionTraits(
    traits: UserImpressionsSectionDto['personalityTraits'] | undefined
  ): Array<{ id: string; percent: number; evidenceCount: number; lastRatedAtIso: string | null }> {
    return [...(traits ?? [])]
      .map(trait => ({
        id: this.resolveTraitIdentity(trait.id ?? '', trait.label ?? ''),
        percent: Math.max(0, Math.trunc(Number(trait.percent) || 0)),
        evidenceCount: Math.max(0, Math.trunc(Number(trait.evidenceCount) || 0)),
        lastRatedAtIso: trait.lastRatedAtIso?.trim() || null
      }))
      .filter(trait => trait.id.length > 0)
      .sort((left, right) =>
        this.sortResolvedTraitCards(
          {
            label: left.id,
            percent: left.percent,
            evidenceCount: left.evidenceCount,
            lastRatedAtIso: left.lastRatedAtIso
          },
          {
            label: right.id,
            percent: right.percent,
            evidenceCount: right.evidenceCount,
            lastRatedAtIso: right.lastRatedAtIso
          }
        )
      );
  }

  private resolveTraitIdentity(traitId: string, traitLabel: string): string {
    return this.resolveTraitCard(traitId, traitLabel)?.id ?? `${traitId ?? traitLabel ?? ''}`.trim();
  }

  private sortResolvedTraitCards(
    left: Pick<ProfileImpressionsTraitCardViewModel, 'label' | 'percent' | 'evidenceCount' | 'lastRatedAtIso'>,
    right: Pick<ProfileImpressionsTraitCardViewModel, 'label' | 'percent' | 'evidenceCount' | 'lastRatedAtIso'>
  ): number {
    if (left.percent !== right.percent) {
      return right.percent - left.percent;
    }
    if (left.evidenceCount !== right.evidenceCount) {
      return right.evidenceCount - left.evidenceCount;
    }
    const leftRatedAt = this.toSortableIsoDate(left.lastRatedAtIso);
    const rightRatedAt = this.toSortableIsoDate(right.lastRatedAtIso);
    if (leftRatedAt !== rightRatedAt) {
      return rightRatedAt - leftRatedAt;
    }
    return left.label.localeCompare(right.label);
  }

  private toSortableIsoDate(value: string | null | undefined): number {
    const parsed = Date.parse(value?.trim() ?? '');
    return Number.isFinite(parsed) ? parsed : 0;
  }
}
