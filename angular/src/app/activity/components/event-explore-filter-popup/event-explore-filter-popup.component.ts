import { PanelScrollDirective } from '../../../shared/ui/panel-scroll.directive';
import { type WritableSignal, DestroyRef, inject, input, computed, signal, ChangeDetectionStrategy, Component, EventEmitter, HostListener, Input, OnInit, Output } from '@angular/core';
import type { EventExploreFilterDraft } from '../../../shared/core/contracts/common/activity.interface';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { FollowingStore } from '../../../shared/ui/context/stores/activity/following.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { ActivityInvitePopupStore } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import { MatIconModule } from '@angular/material/icon';
import { GameService } from '../../../shared/core/base/services/accounts/game.service';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { APP_STATIC_DATA } from '../../../shared/core/common/app-static-data';
import {
  AppMenuComponent,
  I18nPipe,
  PopupComponent,
  buildTabbedMenuModel,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type PopupModel
} from '@fssrepository/myscoutee-components';
import { EventModeMenuConverter } from '../../../shared/ui/converters/event/event-mode-menu.converter';

@Component({
  selector: 'app-event-explore-filter-popup',
  standalone: true,
  imports: [PanelScrollDirective, AppMenuComponent, MatIconModule, I18nPipe, PopupComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './event-explore-filter-popup.component.html',
  styleUrl: './event-explore-filter-popup.component.scss'
})
export class EventExploreFilterPopupComponent implements OnInit {
  @Input({ required: true }) filters!: EventExploreFilterDraft;
  readonly saving = input(false);
  private readonly game = inject(GameService);
  private readonly viewer = inject(WorkspaceUserProfileStore);
  readonly ownerId = input.required<string>();
  private readonly following = inject(FollowingStore);
  private readonly profiles = inject(WorkspaceProfileStore);
  private readonly picker = inject(ActivityInvitePopupStore);
  private readonly i18n = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly preparing = signal(false);
  protected readonly loadFailed = signal(false);
  @Output() readonly membersOpened = new EventEmitter<void>();
  @Input() error = false;
  @Output() readonly closed = new EventEmitter<EventExploreFilterDraft | null>();
  protected draft!: WritableSignal<EventExploreFilterDraft>;
  protected readonly modeItems = computed(() => EventModeMenuConverter.items(this.draft().mode, true));

  ngOnInit(): void {
    this.draft = signal({ ...this.filters });
  }

  @HostListener('window:keydown.escape', ['$event'])
  protected escape(event: Event): void {
    if (event.defaultPrevented || this.picker.activityInvitePopup() || this.profiles.profileViewOpen()) return;
    event.preventDefault();
    event.stopPropagation();
    this.close();
  }

  protected readonly model = computed<PopupModel>(() => {
    return {
      title: 'event.explore.filters', size: 'small', height: 'auto', mobilePresentation: 'compact', headerTone: 'accent',
      bodyLayout: 'overflow',
      backdropTone: 'dim', closeOnBackdrop: !this.saving(),
      headerControls: [{ kind: 'menu', id: 'apply-filters', menuKind: 'inline', items: [{
        id: 'apply', icon: 'check', kind: 'action', palette: 'green', disabled: this.saving(),
        ariaLabel: 'event.filters.apply',
        progress: this.saving() ? { state: 'loading', shape: 'circle' } : null
      }] }],
      onClose: () => this.close(),
      onMenuSelect: () => { if (!this.saving()) this.closed.emit({ ...this.draft() }); }
    };
  });

  protected readonly toggles = computed<readonly AppMenuItem[]>(() => {
    return [
      { id: 'friendsOnly', label: 'friends.going', icon: 'groups', palette: 'green' as const },
      { id: 'openSpotsOnly', label: 'open.spots', icon: 'hotel', palette: 'blue' as const }
    ].map(item => ({ ...item, kind: 'toggle', layout: 'pill', showToggleIndicator: true, closeOnSelect: false,
      disabled: this.saving(), checked: this.draft()[item.id as 'friendsOnly' | 'openSpotsOnly'] })) as AppMenuItem[];
  });

  protected readonly chooseItems = computed<readonly AppMenuItem[]>(() => [{
    id: 'choose', label: 'event.following.choose', layout: 'pill', icon: 'tune', palette: 'violet',
    disabled: this.saving() || this.preparing() || !this.following.memberCount(),
    progress: this.preparing() ? { state: 'loading', shape: 'circle' } : null
  }]);

  protected readonly allLabel = computed(() => this.i18n.translateParams('event.following.all', {
    count: this.following.memberCount()
  }));

  protected readonly preview = computed(() => {
    return this.following.state().organizerIds.slice(0, 3).flatMap(id => {
      const user = this.game.getGameCardUserById(id) ?? (id === this.ownerId() ? this.viewer.activeUserProfile() : null);
      const url = user?.images?.[0];
      return url ? [{ id, url }] : [];
    });
  });

  protected readonly organizerItems = computed<readonly AppMenuItem[]>(() =>
    (this.draft().followedOrganizers ?? []).map(member => ({
      id: member.userId, label: member.name, imageUrl: member.avatarUrl, imageAlt: member.name,
      imageFallback: member.initials, imageShape: 'circle', layout: 'pill', palette: 'cyan',
      trailingIcon: 'chevron_right', disabled: this.saving() || this.preparing()
    }))
  );

  protected openOrganizer(event: AppMenuItemSelectEvent): void {
    void this.profiles.openProfileView({ userId: event.id });
  }

  protected toggleFollowed(): void {
    this.draft.update(filters => ({ ...filters, followedOnly: !filters.followedOnly }));
  }

  protected async chooseOrganizers(): Promise<void> {
    if (this.saving() || this.preparing()) return;
    this.preparing.set(true);
    this.loadFailed.set(false);
    const draft = this.draft();
    try {
      const candidates = await this.following.members();
      if (this.destroyRef.destroyed || !this.draft().followedOnly || this.saving()) return;
      await this.picker.ensureAssetMemberPickerPopupLoaded();
      if (this.destroyRef.destroyed || !this.draft().followedOnly || this.saving()) return;
      const selected = new Set(draft.followedOrganizers?.map(member => member.userId));
      this.picker.openActivityInvitePopup({
        ownerId: this.ownerId(), headerTitle: 'event.following.organizers', allowSelectAll: true,
        initialCandidates: candidates, initialSelection: candidates.filter(member => selected.has(member.userId)),
        onApply: members => {
          if (this.destroyRef.destroyed) return;
          const all = members.length === candidates.length;
          this.draft.update(filters => ({ ...filters, followedOrganizers: all ? [] : members }));
        }
      });
    } catch {
      this.loadFailed.set(true);
    } finally {
      this.preparing.set(false);
    }
  }

  protected toggle(event: AppMenuItemSelectEvent): void {
    if (this.saving() || (event.id !== 'friendsOnly' && event.id !== 'openSpotsOnly')) return;
    this.draft.set({ ...this.draft(), [event.id]: !this.draft()[event.id] });
  }

  protected readonly modeTrigger = computed(() => ({
    ...EventModeMenuConverter.trigger(this.draft().mode), disabled: this.saving()
  }));

  protected selectMode(event: AppMenuItemSelectEvent): void {
    if (this.saving()) return;
    if (event.id === '' || event.id === 'Casual' || event.id === 'Tournament' || event.id === 'Mingle') {
      this.draft.set({ ...this.draft(), mode: event.id });
    }
  }

  protected readonly topics = computed(() => buildTabbedMenuModel<string, string>({
      idPrefix: 'explore-topic', groups: APP_STATIC_DATA.interestOptionGroups,
      selected: this.draft().topic ? [this.draft().topic] : [], maxSelected: 1, kind: 'radio',
      context: topic => topic, itemLabel: topic => `#${topic.replace(/^#+\s*/, '')}`,
      summary: { emptyLabel: 'any', maxLabels: 1, counter: 'none' }
  }));

  protected selectTopic(event: AppMenuItemSelectEvent): void {
    if (this.saving() || typeof event.context !== 'string') return;
    const topic = event.context;
    this.draft.set({ ...this.draft(), topic: event.action === 'remove' || this.draft().topic === topic ? '' : topic });
  }

  private close(): void {
    if (!this.saving()) this.closed.emit(null);
  }
}
