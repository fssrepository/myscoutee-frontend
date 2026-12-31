import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy, Component, ElementRef, HostListener, OnDestroy, afterRenderEffect,
  computed, effect, inject, input, linkedSignal, resource, signal, viewChild
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

import { ActivityUtils } from '../../../shared/core/base/activity-utils';
import { profileDetailValues } from '../../../shared/core/common/profile-detail-values';
import { APP_STATIC_DATA } from '../../../shared/core/common/app-static-data';
import {
  AppMenuComponent,
  I18nPipe,
  IndicatorComponent,
  LazyBgImageDirective,
  scheduleAfterPaint,
  PopupComponent,
  type PopupModel
} from '@fssrepository/myscoutee-components';

import { ContactsService, I18nService, type ExperienceEntry, type ProfileViewData, type UserDto } from '../../../shared/core';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { WorkspaceProfileStore, type ProfileViewTarget } from '../../../shared/ui/context/stores/profile/workspace-profile.store';

type DetailRow = Pick<ProfileViewRow, 'labelKey' | 'value'>;

interface ProfileViewRow {
  label: string;
  labelKey: string;
  value: string;
  icon?: string;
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
    LazyBgImageDirective,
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
  private readonly profileScroll = viewChild<ElementRef<HTMLElement>>('profileScroll');
  protected readonly opening = signal(true);
  protected readonly bodyPainted = signal(false);
  readonly profileTarget = input<ProfileViewTarget | null>(null);
  protected readonly target = computed(() => this.profileTarget() ?? this.profileStore.profileViewTarget());
  private readonly targetUserId = computed(() => this.target()?.userId?.trim() || undefined);
  private readonly profileResource = resource<ProfileViewData, string | undefined>({
    params: () => this.targetUserId(),
    defaultValue: {
      user: null,
      experiences: []
    },
    loader: async ({ params: userId }) => {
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
  protected readonly activePhotoIndex = linkedSignal({ source: this.targetUserId, computation: () => 0 });
  protected readonly photos = computed(() => this.profilePhotos(this.user()));
  protected readonly activePhoto = computed(() => {
    return this.photos()[this.activePhotoIndex()] ?? '';
  });
  protected readonly avatar = computed(() => ({
    initials: this.initials(this.user()), classes: this.avatarClass(this.user())
  }));
  protected readonly photoLabels = computed(() => {
    this.i18nService.revision();
    return this.photos().map((_, index) => this.photoAriaLabel(index));
  });
  private readonly details = computed(() => profileDetailValues(this.user()?.profileDetails));
  protected readonly basicsRows = computed(() => {
    this.i18nService.revision();
    return this.buildBasicsRows(this.user(), this.details().get('profile.profession')).map(row => ({
      ...row, key: this.rowKey(row), badges: this.badgeParts(row.labelKey, row.value)
    }));
  });
  protected readonly aboutRows = computed(() => {
    this.i18nService.revision();
    return this.buildAboutRows(this.user()).map(row => ({ ...row, key: this.rowKey(row) }));
  });
  protected readonly detailGroups = computed(() => {
    this.i18nService.revision();
    const details = this.details();
    if (!details.size) return [];
    const hidden = this.hiddenFields();
    return APP_STATIC_DATA.profileDetailGroupTemplates.map(group => {
      const rows = group.rows.flatMap(({ labelKey }) => {
        if (!labelKey.startsWith('profile.details.') || hidden.has(labelKey)) return [];
        const value = details.get(labelKey.toLowerCase());
        if (!value) return [];
        const row = { labelKey, value };
        return [{
          ...row, key: this.rowKey(row), badges: this.badgeParts(labelKey, value),
          displayValue: this.displayDetailValue(row)
        }];
      });
      return { title: group.title, titleKey: group.titleKey, classes: this.detailGroupClass(group.title), rows };
    }).filter(group => group.rows.length > 0);
  });
  protected readonly experienceRows = computed(() => {
    this.i18nService.revision();
    return this.experiences().map(item => ({
      ...item, classes: this.experienceTypeClass(item.type), icon: this.experienceTypeIcon(item.type),
      dates: this.formattedExperienceDates(item)
    }));
  });

  constructor() {
    // Load the data immediately, but keep the photo and details off the
    // opening frame. Embedded cards have no popup transition to wait for.
    afterRenderEffect(onCleanup => {
      const body = this.profileScroll()?.nativeElement;
      const dialog = !this.embedded() && body ? body.closest('[role="dialog"]') : null;
      const slide = dialog?.getAnimations?.().find(animation =>
        'transitionProperty' in animation && animation.transitionProperty === 'translate');
      this.opening.set(!body || !!slide);
      if (!slide) return;
      let active = true;
      const ready = () => { if (active) this.opening.set(false); };
      void slide.finished.then(ready, ready);
      onCleanup(() => { active = false; });
    });
    afterRenderEffect(onCleanup => {
      this.bodyPainted.set(false);
      if (this.target() && !this.opening() && !this.loadingUser()) {
        onCleanup(scheduleAfterPaint(() => this.bodyPainted.set(true)));
      }
    });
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
    return { targetUserId: user.id, targetName: user.name?.trim() || this.target()?.label || this.displayTitle(user),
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

  private rowKey(row: ProfileViewRow | DetailRow): string {
    return `${'label' in row ? row.label : row.labelKey}:${row.value}`;
  }

  protected badgeParts(labelKey: string, value: string): string[] {
    if (labelKey !== 'profile.languages' && labelKey !== 'profile.details.interest' && labelKey !== 'profile.details.values') {
      return [];
    }
    return value.split(',').map(item => item.trim()).filter(Boolean).map(item => this.profileOptionLabel(item));
  }

  protected displayDetailValue(row: DetailRow): string {
    if (row.labelKey === 'profile.details.children') {
      const labelKey = APP_STATIC_DATA.childrenValueLabels[row.value.toLowerCase()];
      return labelKey ? this.i18nService.translate(labelKey) : row.value;
    }
    return this.profileOptionLabel(row.value);
  }

  private detailGroupClass(title: string): string {
    return `profile-view-section-${ActivityUtils.normalizeText(title).replace(/\s+/g, '-')}`;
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

  protected readonly isExperienceEmpty = computed<boolean>(() => this.experiences().length === 0);

  private profilePhotos(user: UserDto | null): string[] {
    return [...new Set(
      (Array.isArray(user?.images) ? user.images : [])
        .map(image => `${image ?? ''}`.trim())
        .filter(Boolean)
    )];
  }

  private buildBasicsRows(user: UserDto | null, profession?: string): ProfileViewRow[] {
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
      { label: 'profile.profession', labelKey: 'profile.profession', value: this.valueOrNotSet(profession), icon: 'work' },
      { label: 'profile.experience.workplace', labelKey: 'profile.experience.workplace', value: this.experienceSummary('Workspace'), icon: 'business' },
      { label: 'profile.experience.school', labelKey: 'profile.experience.school', value: this.experienceSummary('School'), icon: 'school' },
      { label: 'Horoscope', labelKey: 'profile.horoscope', value: this.profileOptionLabel(user.horoscope), icon: 'auto_awesome' }
    ].filter(row => !this.hiddenFields().has(row.label));
  }

  private experienceSummary(type: ExperienceEntry['type']): string {
    const names = new Set<string>();
    for (const entry of this.experiences()) {
      if (entry.type === type) names.add(entry.org || entry.title);
    }
    return this.valueOrNotSet([...names].join(', '));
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
