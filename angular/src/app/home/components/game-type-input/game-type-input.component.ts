import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import type { ControlValueAccessor } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { AppMenuComponent, I18nPipe, type AppMenuItem } from '@fssrepository/myscoutee-components';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { ActivityInvitePopupStore } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { DEFAULT_GAME_TYPE, type GameType } from '../../shared/home-game-filter.shared';

@Component({
  selector: 'app-game-type-input',
  imports: [AppMenuComponent, I18nPipe, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './game-type-input.component.html',
  styleUrl: './game-type-input.component.scss'
})
export class GameTypeInputComponent implements ControlValueAccessor {
  private readonly picker = inject(ActivityInvitePopupStore);
  private readonly workspace = inject(GroupWorkspaceContextService);
  private readonly user = inject(WorkspaceUserProfileStore);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly profiles = inject(WorkspaceProfileStore);
  protected readonly value = signal<GameType>(DEFAULT_GAME_TYPE);
  protected readonly disabled = signal(false);
  protected readonly opening = signal(false);
  protected readonly failed = signal(false);
  private change!: (value: GameType) => void;
  private touch!: () => void;

  writeValue(value: GameType): void { this.value.set(value); }
  setDisabledState(disabled: boolean): void { this.disabled.set(disabled); }
  registerOnChange(fn: (value: GameType) => void): void { this.change = fn; }
  registerOnTouched(fn: () => void): void { this.touch = fn; }

  protected readonly chooseItems = computed<readonly AppMenuItem[]>(() => [{
    id: 'choose', label: 'event.following.choose', layout: 'pill', icon: 'tune', palette: 'violet',
    disabled: this.disabled() || this.opening()
  }]);

  protected readonly people = computed<readonly AppMenuItem[]>(() =>
    this.value().people.map(member => ({
      id: member.userId, label: member.name, imageUrl: member.avatarUrl, imageAlt: member.name,
      imageFallback: member.initials, imageShape: 'circle', layout: 'pill', palette: 'cyan',
      trailingIcon: 'chevron_right', disabled: this.disabled()
    }))
  );

  protected toggleFriends(): void {
    this.update({ friends: !this.value().friends });
  }

  protected update(patch: Partial<GameType>): void {
    const next = { ...this.value(), ...patch };
    if (!next.friends) next.people = [];
    else if (!next.pair && next.people.length > 1) next.people = next.people.slice(0, 1);
    this.value.set(next);
    this.change(next);
    this.touch();
  }

  protected async choose(): Promise<void> {
    if (this.opening() || this.disabled()) return;
    this.opening.set(true);
    this.failed.set(false);
    const profileId = this.user.activeUserId();
    const current = () => !this.destroyRef.destroyed && profileId === this.user.activeUserId() && this.value().friends;
    try {
      await this.picker.ensureAssetMemberPickerPopupLoaded();
      if (!current()) return;
      const { pair, people } = this.value();
      this.picker.openActivityInvitePopup({
        ownerType: 'chat', ownerId: this.workspace.accountId(profileId), headerTitle: 'game.type.met',
        selectionLimit: pair ? 2 : 1, initialSelection: people,
        onApply: selected => { if (current()) this.update({ people: selected }); }
      });
    } catch {
      this.failed.set(true);
    } finally {
      this.opening.set(false);
    }
  }
}
