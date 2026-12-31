import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { UserRealtimeUiConverter } from '../../../shared/ui/converters/profile/user-realtime-ui.converter';
import { UserImpressionsBuilder, cloneImpressions } from '../../../shared/core/base/builders/accounts/user-impressions.builder';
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
  untracked,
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
import { I18nService, type UserDto, type UserImpressionsSectionDto, type UserPersonalityTraitDto } from '../../../shared/core';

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
  highlights: readonly string[];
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
  private lastTrackedUserId = '';
  private lastTrackedImpressions: UserDto['impressions'] | null = null;
  private readonly pulseTimers: Partial<
    Record<keyof ProfileImpressionsPulseFlags, ReturnType<typeof setTimeout>>
  > = {};

  protected readonly popupOpen = this.profileStore.impressionsPopupOpen;
  private readonly selectedId = computed(() =>
    this.profileStore.impressionsPopupUserId().trim() || this.userProfileStore.activeUserId().trim()
  );
  private readonly selection = computed(() => {
    const id = this.popupOpen() ? this.selectedId() : '';
    if (!id) return null;
    const user = this.userProfileStore.getUserProfile(id)
      ?? (id === this.userProfileStore.activeUserId().trim() ? this.userProfileStore.activeUserProfile() : null);
    const userId = user?.id.trim() ?? id;
    const impressions = this.userProfileStore.getUserImpressions(userId)
      ?? (user?.impressions ? cloneImpressions(user.impressions) : null);
    return { user, userId, impressions };
  });

  private readonly details = computed(() => {
    const selection = this.selection();
    if (!selection?.user) return null;
    this.i18nService.revision();
    const { user, impressions } = selection;
    const host = impressions?.host;
    const member = impressions?.member;
    const hasAvailableData = UserImpressionsBuilder.hasImpressionsSectionData(host)
      || UserImpressionsBuilder.hasImpressionsSectionData(member);
    const hostTraitCards = hasAvailableData ? this.resolveTraitCards(host) : [];
    const memberTraitCards = hasAvailableData ? this.resolveTraitCards(member) : [];
    const hostTierPresentation = resolveSideMenuPresentation('hostTier', user.hostTier);
    const traitPresentation = resolveSideMenuPresentation('trait', user.traitLabel ?? '');
    return {
      user,
      title: this.displayTitle(user),
      initials: this.profileInitials(user),
      avatarClasses: this.profileAvatarClass(user),
      profilePhotos: this.profilePhotos(user),
      hasAvailableData,
      hostTierPresentation,
      traitPresentation,
      memberImpressionTitle: traitPresentation.memberTitle!,
      hostAverageRating: (this.impressionSectionRating(host?.averageRating) ?? 0).toFixed(1),
      hostTotalEvents: this.impressionSectionMetric(host?.totalEvents) ?? 0,
      hostPeopleMet: this.impressionSectionMetric(host?.peopleMet) ?? 0,
      hostRepeatSummary: String(this.impressionSectionMetric(host?.repeatCount) ?? 0),
      hostAttendanceNoShowSummary: String(this.impressionSectionMetric(host?.noShowCount) ?? 0),
      hostVibeBadgeItems: this.impressionSectionBadgeList(host?.vibeBadges),
      hostTraitCards,
      hostPersonalityBadgeItems: this.personalityBadges(hostTraitCards, host),
      hostCategoryBadgeItems: this.impressionSectionBadgeList(host?.categoryBadges),
      memberTotalEvents: this.impressionSectionMetric(member?.totalEvents) ?? 0,
      memberPeopleMet: this.impressionSectionMetric(member?.peopleMet) ?? 0,
      memberReturneesSummary: String(this.impressionSectionMetric(member?.repeatCount) ?? 0),
      memberNoShowCount: this.impressionSectionMetric(member?.noShowCount) ?? 0,
      memberVibeBadgeItems: this.impressionSectionBadgeList(member?.vibeBadges),
      memberTraitCards,
      memberPersonalityBadgeItems: this.personalityBadges(memberTraitCards, member),
      memberCategoryBadgeItems: this.impressionSectionBadgeList(member?.categoryBadges)
    };
  });

  protected readonly viewModel = computed<ProfileImpressionsViewModel | null>(() => {
    const details = this.details();
    if (!details) return null;
    const { hostTraitCards, memberTraitCards, profilePhotos } = details;
    const hostTraitIndex = this.normalizeTraitIndex(this.hostTraitIndexRef(), hostTraitCards.length);
    const memberTraitIndex = this.normalizeTraitIndex(this.memberTraitIndexRef(), memberTraitCards.length);
    const profilePhotoIndex = this.normalizeTraitIndex(this.profilePhotoIndexRef(), profilePhotos.length);
    return {
      ...details,
      activeProfilePhoto: profilePhotos[profilePhotoIndex] ?? '',
      profilePhotoIndex,
      pulseFlags: this.pulseFlagsRef(),
      hostTraitIndex,
      hostActiveTraitCard: hostTraitCards[hostTraitIndex] ?? null,
      memberTraitIndex,
      memberActiveTraitCard: memberTraitCards[memberTraitIndex] ?? null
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
      const selection = this.selection();
      const userId = selection?.userId ?? '';
      const currentImpressions = selection?.impressions ?? null;
      if (userId !== this.lastTrackedUserId) {
        if (this.lastTrackedUserId) {
          untracked(() => this.finalizePopupSession(this.lastTrackedUserId));
        }
        this.lastTrackedUserId = userId;
        this.lastTrackedImpressions = currentImpressions;
        this.resetTraitCarouselIndices();
        this.resetPulseFlags();
      } else if (selection) {
        this.updatePulses(currentImpressions);
      }
      if (selection) {
        this.unregisterExplanationContext ??= this.explanationGuide.registerContext('profile.impressions');
      } else {
        this.unregisterExplanationContext?.();
        this.unregisterExplanationContext = null;
      }
    });
  }

  private updatePulses(currentImpressions: UserDto['impressions'] | null): void {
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

    this.lastTrackedImpressions = currentImpressions;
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
    this.userProfileStore.markUserRealtimeImpressionsClosed(this.selectedId());
    this.profileStore.closeImpressionsPopup();
  }

  ngOnDestroy(): void {
    this.unregisterExplanationContext?.();
    this.unregisterExplanationContext = null;
    this.clearPulseTimers();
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

  private finalizePopupSession(userId: string): void {
    this.userProfileStore.clearUserImpressionChangeFlags(userId);
    const current = this.userProfileStore.getUserImpressions(userId);
    if (current) {
      this.userProfileStore.setUserImpressions(userId, UserRealtimeUiConverter.toSeenImpressions(current));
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
    for (const key of Object.keys(this.pulseTimers) as Array<keyof ProfileImpressionsPulseFlags>) {
      clearTimeout(this.pulseTimers[key]);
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

  private impressionSectionBadgeList(items?: readonly string[]): string[] {
    return this.sortImpressionsBadgeItems(items).filter(Boolean);
  }

  private sortImpressionsBadgeItems(items: readonly string[] = []): string[] {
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

  private resolveTraitCards(section?: UserImpressionsSectionDto): ProfileImpressionsTraitCardViewModel[] {
    const cardsById = new Map<string, ProfileImpressionsTraitCardViewModel>();
    for (const trait of section?.personalityTraits ?? []) {
      const card = this.matchTrait(trait);
      if (!card) {
        continue;
      }
      const nextCard: ProfileImpressionsTraitCardViewModel = {
        id: card.id,
        label: card.label,
        labelKey: card.labelKey,
        icon: card.icon,
        coreVibe: card.coreVibeKey,
        highlights: card.highlightKeys,
        toneClass: card.toneClass,
        ...this.traitMetrics(trait)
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

  private traitMetrics(trait: UserPersonalityTraitDto) {
    return {
      percent: Math.max(0, Math.trunc(Number(trait.percent) || 0)),
      evidenceCount: Math.max(0, Math.trunc(Number(trait.evidenceCount) || 0)),
      lastRatedAtIso: trait.lastRatedAtIso?.trim() || null
    };
  }

  private matchTrait(value: UserPersonalityTraitDto) {
    const normalizedLabel = (value.label ?? '').trim().toLowerCase();
    const normalizedKey = value.id?.trim().toLowerCase() ?? normalizedLabel;
    return this.personalityTraitCatalog.find(trait =>
      trait.id === normalizedKey
      || trait.label.toLowerCase() === normalizedKey
      || trait.label.toLowerCase() === normalizedLabel
      || trait.aliases.some(alias => alias.toLowerCase() === normalizedKey || alias.toLowerCase() === normalizedLabel)
    );
  }

  private personalityBadges(cards: ProfileImpressionsTraitCardViewModel[], section?: UserImpressionsSectionDto): string[] {
    return cards.length
      ? cards.map(trait => `${this.i18nService.translate(trait.labelKey)} ${trait.percent}%`)
      : this.impressionSectionBadgeList(section?.personalityBadges);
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
      this.impressionSectionRating(previous.averageRating) !== this.impressionSectionRating(next.averageRating)
      || this.impressionSectionMetric(previous.peopleMet) !== this.impressionSectionMetric(next.peopleMet)
      || this.impressionSectionMetric(previous.totalEvents) !== this.impressionSectionMetric(next.totalEvents)
      || this.impressionSectionMetric(previous.repeatCount) !== this.impressionSectionMetric(next.repeatCount)
      || this.impressionSectionMetric(previous.noShowCount) !== this.impressionSectionMetric(next.noShowCount)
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
      JSON.stringify(this.sortImpressionsBadgeItems(previous.vibeBadges))
      !== JSON.stringify(this.sortImpressionsBadgeItems(next.vibeBadges))
      || JSON.stringify(this.normalizeImpressionTraits(previous.personalityTraits))
      !== JSON.stringify(this.normalizeImpressionTraits(next.personalityTraits))
      || JSON.stringify(this.sortImpressionsBadgeItems(previous.personalityBadges))
      !== JSON.stringify(this.sortImpressionsBadgeItems(next.personalityBadges))
      || JSON.stringify(this.sortImpressionsBadgeItems(previous.categoryBadges))
      !== JSON.stringify(this.sortImpressionsBadgeItems(next.categoryBadges))
    );
  }

  private normalizeImpressionTraits(traits: UserPersonalityTraitDto[] = []) {
    return traits.map(trait => ({
      label: this.matchTrait(trait)?.id ?? (trait.id ?? '').trim(),
      ...this.traitMetrics(trait)
    })).filter(trait => trait.label.length > 0)
      .sort((left, right) => this.sortResolvedTraitCards(left, right));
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
