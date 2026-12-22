import { Injectable, inject } from '@angular/core';
import { LocationTracking } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/location-tracking';
import type { UserDto } from '../../../contracts/accounts/workspace-user.interface';
import { GroupWorkspaceContextService } from '../groups/group-workspace-context.service';
import { WorkspaceUserProfileStore } from '../../../../ui/context/stores/profile/workspace-user-profile.store';
import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER } from '../../product-adapters';

@Injectable({ providedIn: 'root' })
export class WorkspaceLocationService extends LocationTracking<UserDto> {
  protected readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly workspace = inject(GroupWorkspaceContextService);
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);

  protected override accountId(userId: string): string {
    return this.workspace.accountId(userId);
  }

  protected localUsersService() {
    return this.transportAdapters.get(LOCAL_ADAPTER.USERS);
  }

  protected httpUsersService() {
    return this.transportAdapters.get(HTTP_ADAPTER.USERS);
  }

  protected buildFirebaseBootstrapUser(userId: string, name: string, initials: string, imageUrl?: string): UserDto {
    return {
      id: userId.trim(),
      name: name.trim() || 'Firebase User',
      age: 0,
      birthday: '',
      city: '',
      height: '',
      physique: '',
      languages: [],
      horoscope: '',
      initials: initials.trim() || 'U',
      gender: 'woman',
      statusText: '',
      hostTier: '',
      traitLabel: '',
      completion: 0,
      headline: '',
      about: '',
      images: imageUrl?.trim() ? [imageUrl.trim()] : [],
      profileStatus: 'onboarding',
      activities: {
        game: 0,
        chats: 0,
        invitations: 0,
        events: 0,
        hosting: 0,
        cars: 0,
        accommodation: 0,
        supplies: 0,
        tickets: 0,
        contacts: 0,
        feedback: 0
      }
    };
  }
}
