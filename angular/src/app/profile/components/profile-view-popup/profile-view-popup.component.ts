import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, HostListener, OnDestroy, computed, effect, inject, input, resource, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

import { ActivityUtils } from '../../../shared/core/base/activity-utils';
import { APP_STATIC_DATA } from '../../../shared/core/common/app-static-data';
import {
  AppMenuComponent,
  I18nPipe,
  IndicatorComponent,
  PopupComponent,
  type PopupModel
} from '@fssrepository/myscoutee-components';

import { ContactsService, I18nService, type ExperienceEntry, type ProfileViewData, type ProfileDetailFormGroup, type ProfileDetailFormRow, type UserDto } from '../../../shared/core';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { WorkspaceProfileStore, type ProfileViewTarget } from '../../../shared/ui/context/stores/profile/workspace-profile.store';

interface ProfileViewRow {
  label: string;
  labelKey: string;
  value: string;
  icon?: string;
}

interface ProfileViewDetailGroup extends ProfileDetailFormGroup {
  titleKey: string;
}

@Component({
  selector: 'app-profile-view-popup',
  standalone: true,
  imports: [
    CommonModule,
    AppMenuComponent,
    MatIconModule,
    I18nPipe,
    IndicatorComponent,
    PopupComponent
  ],
  templateUrl: './profile-view-popup.component.html',
  styleUrl: './profile-view-popup.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ProfileViewPopupComponent implements OnDestroy {
  private readonly profileStore = inject(WorkspaceProfileStore);
  private readonly viewer = inject(WorkspaceUserProfileStore);
  private readonly contactsService = inject(ContactsService);
  private readonly i18nService = inject(I18nService);
  private readonly explanationGuide = inject(ExplanationGuideService);
  private unregisterExplanationContext: (() => void) | null = null;
  private explanationContextActive = false;

  readonly embedded = input(false);
  readonly profileTarget = input<ProfileViewTarget | null>(null);
  protected readonly target = computed(() => this.profileTarget() ?? this.profileStore.profileViewTarget());
  private readonly targetUserId = computed(() => this.target()?.userId?.trim() || undefined);
  private readonly profileResource = resource<ProfileViewData, string | undefined>({
    params: () => this.targetUserId(),
    defaultValue: {
      user: null,
      experiences: []
    },
    loader: async ({ params }) => {
      const userId = `${params ?? ''}`.trim();
      if (!userId) {
        return {
          user: null,
          experiences: []
        };
      }
      try {
        return await this.contactsService.loadContactProfile(userId);
      } catch {
        return {
          user: null,
          experiences: []
        };
      }
    }
  });
  protected readonly user = computed(() => {
    const user = this.profileResource.value().user;
    const targetUserId = this.targetUserId();
    return targetUserId && user?.id?.trim() === targetUserId ? user : null;
  });
  protected readonly loadingUser = computed(() => Boolean(this.targetUserId()) && this.profileResource.isLoading());
  private readonly hiddenFields = computed(() => new Set(this.profileResource.value().hiddenFields ?? []));
  protected readonly experiences = computed(() => this.user() ? this.profileResource.value().experiences : []);
  protected readonly loadingExperiences = computed(() => this.loadingUser() && Boolean(this.user()));
  protected readonly activePhotoIndex = signal(0);
  protected readonly photos = computed(() => this.profilePhotos(this.user()));
  protected readonly activePhoto = computed(() => {
    const photos = this.photos();
    if (photos.length === 0) {
      return '';
    }
    const index = Math.max(0, Math.min(this.activePhotoIndex(), photos.length - 1));
    return photos[index] ?? photos[0] ?? '';
  });
  protected readonly avatar = computed(() => ({
    initials: this.initials(this.user()), classes: this.avatarClass(this.user())
  }));
  protected readonly photoLabels = computed(() => {
    this.i18nService.revision();
    return this.photos().map((_, index) => this.photoAriaLabel(index));
  });
  protected readonly basicsRows = computed(() => {
    this.i18nService.revision();
    return this.buildBasicsRows(this.user()).map(row => ({
      ...row, key: this.rowKey(row), badges: this.badgeParts(row.label, row.value)
    }));
  });
  protected readonly aboutRows = computed(() => {
    this.i18nService.revision();
    return this.buildAboutRows(this.user()).map(row => ({ ...row, key: this.rowKey(row) }));
  });
  protected readonly detailGroups = computed(() => {
    this.i18nService.revision();
    return this.buildDetailGroups(this.user()).map(group => ({
      ...group, classes: this.detailGroupClass(group.title),
      rows: group.rows.map(row => ({
        ...row, key: this.rowKey(row), badges: this.badgeParts(row.labelKey, row.value),
        displayValue: this.displayDetailValue(row)
      }))
    }));
  });
  protected readonly experienceRows = computed(() => {
    this.i18nService.revision();
    return this.experiences().map(item => ({
      ...item, classes: this.experienceTypeClass(item.type), icon: this.experienceTypeIcon(item.type),
      dates: this.formattedExperienceDates(item)
    }));
  });

  constructor() {
    effect(() => {
      this.setExplanationContext(!!this.target());
    });
  }

  ngOnDestroy(): void {
    this.clearExplanationContext();
  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onEscape(event: Event): void {
    if (this.embedded() || !this.target() || this.profileStore.settingsPopup() === 'report-user') {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.closePopup();
  }

  protected closePopup(event?: Event): void {
    event?.stopPropagation();
    this.profileStore.closeProfileView();
  }

  private setExplanationContext(isOpen: boolean): void {
    if (this.explanationContextActive === isOpen) {
      return;
    }
    this.clearExplanationContext();
    if (isOpen) {
      this.explanationContextActive = true;
      this.unregisterExplanationContext = this.explanationGuide.registerContext('profile.view');
    }
  }

  private clearExplanationContext(): void {
    this.unregisterExplanationContext?.();
    this.unregisterExplanationContext = null;
    this.explanationContextActive = false;
  }

  private readonly reportSubject = computed(() => {
    const user = this.user();
    const actor = this.viewer.activeUserId();
    if (!actor || !user || user.id === actor || this.embedded()) return null;
    return { targetUserId: user.id, targetName: user.name.trim() || this.target()?.label || this.displayTitle(user),
      sourceType: 'profile', sourceId: user.id };
  });

  protected readonly profileViewPopupModel = computed<PopupModel>(() => {
    this.i18nService.revision();
    const user = this.user();
    const title = this.headerTitle(user);
    return {
      title,
      subtitle: this.headerSubtitle(user),
      ariaLabel: title,
      closeAriaLabel: 'close.profile',
      translateTitle: false,
      translateSubtitle: false,
      size: 'wide',
      height: 'full',
      mobilePresentation: 'fullscreen',
      headerTone: 'accent',
      bodyLayout: 'flush',
      headerControls: this.reportSubject() ? [{ kind: 'menu', id: 'report-user', menuKind: 'inline', items: [
        { id: 'report-user', kind: 'action', icon: 'shield', palette: 'red', ariaLabel: 'report.user' }
      ] }] : [],
      onMenuSelect: event => {
        const subject = this.reportSubject();
        if (event.itemSelect.id === 'report-user' && subject) this.profileStore.openReportUserPopup(subject);
      },
      onClose: event => this.closePopup(event)
    };
  });

  protected scrollToDetails(body: HTMLElement, details: HTMLElement): void {
    const reducedMotion = body.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches;
    body.scrollTo({ top: body.scrollTop + details.getBoundingClientRect().top - body.getBoundingClientRect().top,
      behavior: reducedMotion ? 'instant' : 'smooth' });
    details.focus({ preventScroll: true });
  }

  protected displayTitle(user: UserDto): string {
    const name = `${user.name ?? ''}`.trim() || this.target()?.label || this.i18nService.translate('profile');
    return user.age > 0 ? `${name}, ${user.age}` : name;
  }

  protected headerTitle(user: UserDto | null): string {
    if (!user) {
      return this.i18nService.translate('profile');
    }
    return this.displayTitle(user);
  }

  protected headerSubtitle(user: UserDto | null): string {
    if (!user) {
      return this.i18nService.translate('loading.profile');
    }
    return `${user.city ?? ''}`.trim() || this.i18nService.translate('profile.city.empty.description');
  }

  protected initials(user: UserDto | null): string {
    const source = `${user?.initials ?? ''}`.trim() || `${user?.name ?? this.target()?.label ?? 'Profile'}`.trim();
    return ActivityUtils.initialsFromText(source || 'Profile');
  }

  protected avatarClass(user: UserDto | null): string[] {
    return [`user-color-${user?.gender === 'woman' ? 'woman' : 'man'}`];
  }

  protected selectPhoto(index: number, event: Event): void {
    event.stopPropagation();
    const photos = this.photos();
    if (photos.length <= 1) {
      return;
    }
    this.activePhotoIndex.set(Math.max(0, Math.min(index, photos.length - 1)));
  }

  protected photoAriaLabel(index: number): string {
    return this.i18nService.translateParams('profile.photo.show.aria', { index: index + 1 });
  }

  private rowKey(row: ProfileViewRow | ProfileDetailFormRow): string {
    return `${'label' in row ? row.label : row.labelKey}:${row.value}`;
  }

  protected badgeParts(labelKey: string, value: string): string[] {
    if (!this.isBadgeListKey(labelKey)) {
      return [];
    }
    return this.splitListValue(value).map(item => {
      const key = APP_STATIC_DATA.profileOptionLabelKeys[item];
      return key ? this.i18nService.translate(key) : item;
    });
  }

  protected displayDetailValue(row: ProfileDetailFormRow): string {
    const value = `${row.value ?? ''}`.trim();
    if (row.labelKey === 'profile.details.children') {
      const labelKey = APP_STATIC_DATA.childrenValueLabels[value.toLowerCase()];
      return labelKey ? this.i18nService.translate(labelKey) : value || this.i18nService.translate('not.set');
    }
    const labelKey = APP_STATIC_DATA.profileOptionLabelKeys[value];
    return labelKey ? this.i18nService.translate(labelKey) : value || this.i18nService.translate('not.set');
  }

  protected detailGroupClass(title: string): string {
    const normalized = ActivityUtils.normalizeText(title).replace(/\s+/g, '-');
    return normalized ? `profile-view-section-${normalized}` : 'profile-view-section-default';
  }

  protected formattedExperienceDates(item: ExperienceEntry): string {
    const from = `${item.dateFrom ?? ''}`.trim();
    const to = `${item.dateTo ?? ''}`.trim();
    if (from && to) {
      return `${from} - ${to}`;
    }
    return from || to || this.i18nService.translate('profile.experience.dates.empty');
  }

  protected experienceTypeIcon(type: ExperienceEntry['type']): string {
    switch (type) {
      case 'Workspace':
        return 'apartment';
      case 'School':
        return 'school';
      case 'Online Session':
        return 'videocam';
      default:
        return 'rocket_launch';
    }
  }

  protected experienceTypeClass(type: ExperienceEntry['type']): string {
    switch (type) {
      case 'Workspace':
        return 'profile-view-experience-workspace';
      case 'School':
        return 'profile-view-experience-school';
      case 'Online Session':
        return 'profile-view-experience-online';
      default:
        return 'profile-view-experience-project';
    }
  }

  protected readonly isExperienceEmpty = computed<boolean>(() => !this.loadingExperiences() && this.experiences().length === 0);

  private profilePhotos(user: UserDto | null): string[] {
    return [...new Set(
      (Array.isArray(user?.images) ? user.images : [])
        .map(image => `${image ?? ''}`.trim())
        .filter(Boolean)
    )];
  }

  private buildBasicsRows(user: UserDto | null): ProfileViewRow[] {
    if (!user) {
      return [];
    }
    return [
      { label: 'Name', labelKey: 'profile.name', value: this.valueOrNotSet(user.name), icon: 'badge' },
      { label: 'Birthday', labelKey: 'profile.birthday', value: this.formatDate(user.birthday) || this.i18nService.translate('not.set'), icon: 'cake' },
      { label: 'City', labelKey: 'profile.city', value: this.valueOrNotSet(user.city), icon: 'location_on' },
      { label: 'Height', labelKey: 'profile.height', value: this.heightLabel(user.height), icon: 'height' },
      { label: 'Physique', labelKey: 'profile.physique', value: this.profileOptionLabel(user.physique), icon: 'accessibility_new' },
      { label: 'profile.gender', labelKey: 'profile.gender', value: this.i18nService.translate(user.gender === 'woman' ? 'gender.woman' : 'gender.man'), icon: 'person' },
      { label: 'Languages', labelKey: 'profile.languages', value: this.listLabel(user.languages), icon: 'translate' },
      { label: 'profile.profession', labelKey: 'profile.profession', value: this.valueOrNotSet(this.profileDetailGroupsForUser(user)
        .flatMap(group => group.rows).find(row => row.labelKey === 'profile.profession')?.value), icon: 'work' },
      { label: 'profile.experience.workplace', labelKey: 'profile.experience.workplace', value: this.experienceSummary('Workspace'), icon: 'business' },
      { label: 'profile.experience.school', labelKey: 'profile.experience.school', value: this.experienceSummary('School'), icon: 'school' },
      { label: 'Horoscope', labelKey: 'profile.horoscope', value: this.profileOptionLabel(user.horoscope), icon: 'auto_awesome' }
    ].filter(row => !this.hiddenFields().has(row.label));
  }

  private experienceSummary(type: ExperienceEntry['type']): string {
    return this.valueOrNotSet(this.experiences()
      .filter(entry => entry.type === type)
      .map(entry => entry.org || entry.title)
      .filter((value, index, values) => values.indexOf(value) === index)
      .join(', '));
  }

  private buildAboutRows(user: UserDto | null): ProfileViewRow[] {
    if (!user) {
      return [];
    }
    return [
      { label: 'Headline', labelKey: 'headline', value: this.valueOrNotSet(user.headline), icon: 'short_text' },
      { label: 'About', labelKey: 'about', value: this.valueOrNotSet(user.about), icon: 'notes' },
      { label: 'Status', labelKey: 'profile.status.label', value: this.valueOrNotSet(user.statusText), icon: 'campaign' }
    ];
  }

  private buildDetailGroups(user: UserDto | null): ProfileViewDetailGroup[] {
    if (!user) {
      return [];
    }
    const groups = this.profileDetailGroupsForUser(user);
    const duplicatedBasics = new Set([
      'profile.name',
      'profile.city',
      'profile.birthday',
      'profile.height',
      'profile.physique',
      'profile.languages',
      'profile.gender',
      'profile.profession',
      'profile.experience.workplace',
      'profile.experience.school',
      'profile.horoscope'
    ]);
    return groups
      .map(group => ({
        ...group,
        rows: (group.rows ?? [])
          .filter(row => !this.hiddenFields().has(row.labelKey))
          .filter(row => !duplicatedBasics.has(ActivityUtils.normalizeText(row.labelKey)))
          .filter(row => `${row.value ?? ''}`.trim().length > 0)
      }))
      .filter(group => group.rows.length > 0);
  }

  private profileDetailGroupsForUser(user: UserDto): ProfileViewDetailGroup[] {
    const persisted = this.hydratePersistedProfileDetails(user);
    if (persisted.length > 0) {
      return persisted;
    }
    if (!this.hasProfileSeedBase(user)) {
      return [];
    }
    return APP_STATIC_DATA.profileDetailGroupTemplates.map(group => ({
      title: group.title,
      titleKey: group.titleKey,
      rows: group.rows.map(row => ({
        labelKey: row.labelKey,
        value: this.profileDetailSeedValue(user, row.labelKey, ''),
        privacy: row.privacy,
        options: this.profileDetailOptionsForKey(row.labelKey)
      }))
    }));
  }

  private hydratePersistedProfileDetails(user: UserDto): ProfileViewDetailGroup[] {
    if (!Array.isArray(user.profileDetails) || user.profileDetails.length === 0) {
      return [];
    }
    const rowByKey = new Map<string, ProfileDetailFormRow>();
    for (const group of user.profileDetails) {
      for (const row of group.rows ?? []) {
        const normalizedKey = ActivityUtils.normalizeText(`${row.labelKey ?? ''}`.trim());
        if (!normalizedKey) {
          continue;
        }
        rowByKey.set(normalizedKey, {
          labelKey: row.labelKey,
          value: row.value,
          privacy: row.privacy,
          options: [...(row.options ?? [])]
        });
      }
    }
    return APP_STATIC_DATA.profileDetailGroupTemplates.map(group => ({
      title: group.title,
      titleKey: group.titleKey,
      rows: group.rows.map(row => {
        const persisted = rowByKey.get(ActivityUtils.normalizeText(row.labelKey));
        return {
          labelKey: row.labelKey,
          value: persisted?.value ?? this.profileDetailSeedValue(user, row.labelKey, ''),
          privacy: persisted?.privacy ?? row.privacy,
          options: this.profileDetailOptionsForKey(row.labelKey, persisted?.options ?? [])
        };
      })
    }));
  }

  private profileDetailOptionsForKey(labelKey: string, persistedOptions: readonly string[] = []): string[] {
    const defaults = labelKey === 'profile.details.values'
      ? this.beliefsValuesAllOptions()
      : labelKey === 'profile.details.interest'
        ? this.interestAllOptions()
        : APP_STATIC_DATA.profileDetailValueOptions[labelKey] ?? [];
    const merged = [...defaults];
    for (const option of persistedOptions) {
      const normalized = `${option ?? ''}`.trim();
      if (normalized && !merged.includes(normalized)) {
        merged.push(normalized);
      }
    }
    return merged;
  }

  private profileDetailSeedValue(user: UserDto, labelKey: string, fallback: string): string {
    switch (labelKey) {
      case 'profile.name':
        return user.name;
      case 'profile.city':
        return user.city;
      case 'profile.birthday':
        return this.formatDate(user.birthday) || fallback;
      case 'profile.height':
        return user.height;
      case 'profile.physique':
        return user.physique;
      case 'profile.languages':
        return user.languages.join(', ');
      case 'profile.horoscope':
        return user.horoscope;
      case 'profile.gender':
        return user.gender === 'woman' ? 'Woman' : 'Man';
      case 'profile.details.interest':
        return this.seededOptionsForUser(user, this.interestAllOptions(), 3, labelKey).join(', ');
      case 'profile.details.values':
        return this.seededOptionsForUser(user, this.beliefsValuesAllOptions(), 3, labelKey).join(', ');
      default: {
        const options = APP_STATIC_DATA.profileDetailValueOptions[labelKey] ?? [];
        if (options.length === 0) {
          return fallback;
        }
        return this.seededOptionForUser(user, options, labelKey);
      }
    }
  }

  private seededOptionForUser(user: UserDto, options: string[], context: string): string {
    if (options.length === 0) {
      return '';
    }
    const seed = ActivityUtils.hashText(`profile-detail:${user.id}:${context}`);
    return options[seed % options.length] ?? options[0];
  }

  private seededOptionsForUser(user: UserDto, options: string[], count: number, context: string): string[] {
    if (options.length === 0 || count <= 0) {
      return [];
    }
    const start = ActivityUtils.hashText(`profile-detail-list:${user.id}:${context}`) % options.length;
    const selected: string[] = [];
    let index = start;
    while (selected.length < Math.min(count, options.length)) {
      const option = options[index % options.length];
      if (!selected.includes(option)) {
        selected.push(option);
      }
      index += 3;
    }
    return selected;
  }

  private beliefsValuesAllOptions(): string[] {
    return APP_STATIC_DATA.beliefsValuesOptionGroups.flatMap(group => group.options);
  }

  private interestAllOptions(): string[] {
    return APP_STATIC_DATA.interestOptionGroups.flatMap(group => group.options);
  }

  private hasProfileSeedBase(user: UserDto): boolean {
    return [
      user.name,
      user.birthday,
      user.city,
      user.height,
      user.physique,
      user.horoscope,
      user.headline,
      user.about,
      ...(user.languages ?? []),
      ...(user.images ?? [])
    ].some(value => `${value ?? ''}`.trim().length > 0);
  }

  private isBadgeListKey(labelKey: string): boolean {
    const normalized = ActivityUtils.normalizeText(labelKey);
    return labelKey === 'profile.languages'
      || labelKey === 'profile.details.interest'
      || labelKey === 'profile.details.values'
      || normalized === 'languages'
      || normalized === 'interest'
      || normalized === 'values';
  }

  private splitListValue(value: string): string[] {
    return `${value ?? ''}`
      .split(',')
      .map(item => item.trim())
      .filter(Boolean);
  }

  private profileOptionLabel(value: string): string {
    const key = APP_STATIC_DATA.profileOptionLabelKeys[value];
    return key ? this.i18nService.translate(key) : this.valueOrNotSet(value);
  }

  private listLabel(values: readonly string[] | null | undefined): string {
    const normalizedValues = (Array.isArray(values) ? values : []).map(value => `${value ?? ''}`.trim()).filter(Boolean);
    return normalizedValues.length > 0 ? normalizedValues.map(value => this.profileOptionLabel(value)).join(', ') : this.i18nService.translate('not.set');
  }

  private heightLabel(value: string): string {
    const normalized = `${value ?? ''}`.trim();
    if (!normalized) {
      return this.i18nService.translate('not.set');
    }
    return /\bcm\b/i.test(normalized) ? normalized : `${normalized} cm`;
  }

  private valueOrNotSet(value: string | null | undefined): string {
    const normalized = `${value ?? ''}`.trim();
    return normalized || this.i18nService.translate('not.set');
  }

  private formatDate(value: string | null | undefined): string {
    const normalized = `${value ?? ''}`.trim();
    if (!normalized) {
      return '';
    }
    const parsed = new Date(normalized);
    if (Number.isNaN(parsed.getTime())) {
      return normalized;
    }
    return parsed.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  }

}
