import { Injectable } from '@angular/core';

import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import type { WorkspaceUserRecord } from '../../../source/entity/accounts/workspace-user.entity';
import type { AssetRecord } from '../../../source/entity/assets/asset.entity';

@Injectable({
  providedIn: 'root'
})
export class SeedBootstrapRegistryService {
  private users: readonly WorkspaceUserRecord[] = [];
  private userIds: readonly string[] = [];
  private eventsByUserId = new Map<string, readonly ActivityEventRecord[]>();
  private assetsByUserId = new Map<string, readonly AssetRecord[]>();

  clear(): void {
    this.users = [];
    this.userIds = [];
    this.eventsByUserId.clear();
    this.assetsByUserId.clear();
  }

  registerUsers(users: readonly WorkspaceUserRecord[]): void {
    this.users = users.map(user => ({ ...user, images: [...(user.images ?? [])] }));
    this.userIds = this.users
      .map(user => user.id.trim())
      .filter(userId => userId.length > 0);
  }

  getUsers(): readonly WorkspaceUserRecord[] {
    return this.users;
  }

  getUserIds(): readonly string[] {
    return this.userIds;
  }

  registerEventsByUserId(eventsByUserId: ReadonlyMap<string, readonly ActivityEventRecord[]>): void {
    this.eventsByUserId = new Map(eventsByUserId);
  }

  getEventsByUserId(): ReadonlyMap<string, readonly ActivityEventRecord[]> {
    return this.eventsByUserId;
  }

  registerAssetsByUserId(assetsByUserId: ReadonlyMap<string, readonly AssetRecord[]>): void {
    this.assetsByUserId = new Map(assetsByUserId);
  }

  getAssetsByUserId(): ReadonlyMap<string, readonly AssetRecord[]> {
    return this.assetsByUserId;
  }
}
