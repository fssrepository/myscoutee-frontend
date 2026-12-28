import { ContactChatAccessState } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/chat/contact-chat-access.store';
import { GroupWorkspaceContextService } from '../../../../core/base/services/groups/group-workspace-context.service';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { ContactsService } from '../../../../core/base/services/accounts/contacts.service';
import type { ContactChatAccessSnapshot, StoredContact } from '../../../../core/contracts/accounts/contact.interface';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { ActivityStore } from '../activity/activity.store';
import { WorkspaceProfileStore } from '../profile/workspace-profile.store';

@Injectable({ providedIn: 'root' })
export class ContactChatAccessStore extends ContactChatAccessState {
  protected readonly service = inject(ContactsService);
  private readonly user = inject(WorkspaceUserProfileStore);
  private readonly workspace = inject(GroupWorkspaceContextService);
  readonly accountUserId = computed(() => this.workspace.accountId(this.user.activeUserId()));
  private readonly activities = inject(ActivityStore);
  private readonly profile = inject(WorkspaceProfileStore);
  readonly contacts = signal<StoredContact[] | null>(null);
  readonly contactCount = computed(() => this.activities.getUserCounterOverride(this.accountUserId(), 'contacts')
    ?? this.user.activeUserProfile()?.activities.contacts ?? 0);
  readonly blockedCount = computed(() => this.activities.getUserCounterOverride(this.accountUserId(), 'blockedCount')
    ?? this.user.activeUserProfile()?.activities.blockedCount ?? 0);
  readonly chatRequestCount = computed(() => this.activities.getUserCounterOverride(this.accountUserId(), 'contactRequestsPending')
    ?? this.user.activeUserProfile()?.activities.contactRequestsPending ?? 0);
  readonly pendingCount = computed(() => {
    const profile = this.user.activeUserProfile();
    const invitations = this.activities.getUserCounterOverride(this.user.activeUserId(), 'invitations')
      ?? profile?.activities.invitations ?? 0;
    return this.chatRequestCount() + invitations;
  });
  protected readonly notificationCount = computed(() => this.activities.getUserCounterOverride(this.accountUserId(), 'notifications')
    ?? this.user.activeUserProfile()?.activities.notifications ?? 0);
  private refreshKey = '';

  protected override get snapshotKey(): string {
    return `${super.snapshotKey}:${this.contactCount()}`;
  }

  constructor() {
    super();
    effect(() => {
      const actor = this.accountUserId();
      const open = this.profile.contactsPopupOpen();
      const key = this.snapshotKey;
      untracked(() => {
        if (!open || !actor) {
          this.refreshKey = '';
          return;
        }
        if (key === this.refreshKey || this.busy()) return;
        this.refreshKey = key;
        void this.load().catch(() => { /* The shared request state exposes the error to the popup. */ });
      });
    });
  }

  protected override ensureActor(actor: string): void {
    if (actor !== this.contactsOwner) {
      this.contactsOwner = actor;
      this.contacts.set(null);
    }
    super.ensureActor(actor);
  }

  private contactsOwner = '';

  replaceContacts(contacts: StoredContact[]): void {
    const actor = this.accountUserId();
    this.ensureActor(actor);
    this.invalidateRead();
    this.contacts.set(contacts);
    this.activities.setUserCounterOverride(actor, 'contacts', contacts.length);
    this.refreshKey = this.snapshotKey;
  }

  protected applyCounters(snapshot: ContactChatAccessSnapshot, actor: string): void {
    this.contacts.set(snapshot.contacts);
    this.activities.setUserCounterOverride(actor, 'contacts', snapshot.contacts.length);
    this.activities.setUserCounterOverride(actor, 'contactRequestsPending', snapshot.pendingCount);
    if (snapshot.blockedCount !== undefined) this.activities.setUserCounterOverride(actor, 'blockedCount', snapshot.blockedCount);
    this.refreshKey = this.snapshotKey;
  }
}
