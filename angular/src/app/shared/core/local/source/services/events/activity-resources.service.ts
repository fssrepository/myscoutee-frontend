import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { Injectable, inject } from '@angular/core';

import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';
import type { ActivityMemberRecord, ActivitySubEventResourceRecord } from '../../entity/common/activity.entity';
import type { NotificationRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/notifications/notification.entity';
import { LocalActivityResourcesMapper } from '../../mappers';
import { LocalActivityResourcesRepository } from '../../repositories/events/activity-resources.repository';
import { LocalActivitySubEventStageRuntimeMapper } from '../../mappers/common/activity.mapper';
import { LocalActivitySubEventStageRuntimeRepository } from '../../repositories/events/activity-sub-event-stage-runtime.repository';
import { LocalAssetsRepository } from '../../repositories/assets/assets.repository';
import { LocalEventsRepository } from '../../repositories/events/events.repository';
import { LocalActivityMembersRepository } from '../../repositories/events/activity-members.repository';
import { WorkspaceNotificationsRepository } from '../../repositories/notifications/workspace-notifications.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { ActivityResourceBuilder } from '../../../../base/builders/events/activity-resource.builder';
import * as AppConstants from '../../../../common/workspace-constants';

import type * as AppDTOs from '../../../../contracts';

interface GroupResourceScope {
  runtimeOwnerId: string;
  subEventId: string;
  groupId: string;
}

interface ResourceNotificationContext {
  actorId: string;
  eventId: string;
  recipients: string[];
}

interface SupplyContributionChange {
  assetId: string;
  entry: AppDTOs.SubEventSupplyContributionEntryDTO;
}

@Injectable({
  providedIn: 'root'
})
export class LocalActivityResourcesService extends LocalRouteDelayService {

  private static readonly ROUTE = '/activities/events/subevent-resources';
  private readonly repository = inject(LocalActivityResourcesRepository);
  private readonly stageRuntimeRepository = inject(LocalActivitySubEventStageRuntimeRepository);
  private readonly assetsRepository = inject(LocalAssetsRepository);
  private readonly eventsRepository = inject(LocalEventsRepository);
  private readonly activityMembersRepository = inject(LocalActivityMembersRepository);
  private readonly notificationsRepository = inject(WorkspaceNotificationsRepository);
  private readonly usersRepository = inject(WorkspaceUsersRepository);

  peekSubEventResourceState(
    ref: AppDTOs.ActivitySubEventResourceStateRefDTO
  ): AppDTOs.ActivitySubEventResourceStateDTO | null {
    const record = this.repository.peekSubEventResourceRecord(ref);
    return record ? LocalActivityResourcesMapper.toState(record) : null;
  }

  async querySubEventResourceScope(
    ref: AppDTOs.ActivitySubEventResourceStateRefDTO
  ): Promise<AppDTOs.ActivitySubEventResourceScopeDTO | null> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalActivityResourcesService.ROUTE),
      this.peekSubEventResourceScope(ref)
    ]);
    return response;
  }

  private peekSubEventResourceScope(
    ref: AppDTOs.ActivitySubEventResourceStateRefDTO
  ): AppDTOs.ActivitySubEventResourceScopeDTO | null {
    const viewerRef = ActivityResourceBuilder.normalizeRef(ref);
    if (!viewerRef) {
      return null;
    }
    const visibleStates = this.repository
      .peekSubEventResourceRecords(viewerRef.ownerId, viewerRef.subEventId)
      .map(record => this.toVisibleState(record))
      .filter((state): state is AppDTOs.ActivitySubEventResourceStateDTO => Boolean(state));
    const viewerState = visibleStates.find(state => state.assetOwnerUserId === viewerRef.assetOwnerUserId)
      ?? ActivityResourceBuilder.createEmptyState(viewerRef);
    return ActivityResourceBuilder.normalizeScope({ viewerState, visibleStates }, viewerRef);
  }

  peekAssignedAssetManagerUserId(ownerId: string, subEventId: string, assetId: string): string | null {
    return this.assignedAsset(ownerId, subEventId, assetId.trim(), false)?.manager ?? null;
  }

  private assignedAsset(ownerId: string, subEventId: string, assetId: string, requireAssignment = true) {
    if (!assetId) return null;
    // A settings-only entry can identify a manager, but cannot be transferred or removed as an assignment.
    let manager = '';
    for (const record of this.repository.activeResources(ownerId, subEventId)) {
      const provider = record.assetOwnerUserId.trim();
      if (!provider) continue;
      let assigned = false;
      for (const type of AppConstants.ASSET_TYPES) {
        manager ||= record.assetSettingsByType[type]?.[assetId]?.addedByUserId?.trim() ?? '';
        assigned ||= record.assetAssignmentIds[type]?.includes(assetId) ?? false;
      }
      if (assigned || (manager && !requireAssignment)) return { record, manager: manager || provider };
    }
    return null;
  }

  async transferAssignedAssetManager(
    ownerId: string,
    subEventId: string,
    assetId: string,
    expectedManagerUserId: string,
    successorUserId: string
  ): Promise<boolean> {
    const normalizedAssetId = assetId.trim();
    const normalizedExpectedManagerUserId = expectedManagerUserId.trim();
    const normalizedSuccessorUserId = successorUserId.trim();
    if (!normalizedExpectedManagerUserId || !normalizedSuccessorUserId
      || normalizedExpectedManagerUserId === normalizedSuccessorUserId) return false;
    const assignment = this.assignedAsset(ownerId, subEventId, normalizedAssetId);
    if (!assignment) return false;
    const state = this.toVisibleState(assignment.record)!;
    let changed = false;
    const nextSettingsByType = { ...state.assetSettingsByType };
    for (const type of AppConstants.ASSET_TYPES) {
      const settingsByAssetId = { ...(nextSettingsByType[type] ?? {}) };
      const settings = settingsByAssetId[normalizedAssetId];
      if (`${settings?.addedByUserId ?? ''}`.trim() !== normalizedExpectedManagerUserId) {
        continue;
      }
      settingsByAssetId[normalizedAssetId] = {
        ...settings,
        addedByUserId: normalizedSuccessorUserId
      };
      nextSettingsByType[type] = settingsByAssetId;
      changed = true;
    }
    if (!changed) {
      return false;
    }
    return Boolean(await this.writeSubEventResourceState({
      ...state,
      assetSettingsByType: nextSettingsByType
    }, undefined, normalizedSuccessorUserId));
  }

  async removeAssignedAsset(
    ownerId: string,
    subEventId: string,
    assetId: string,
    expectedManagerUserId: string
  ): Promise<boolean> {
    const normalizedAssetId = assetId.trim();
    const normalizedExpectedManagerUserId = expectedManagerUserId.trim();
    if (!normalizedExpectedManagerUserId) return false;
    const assignment = this.assignedAsset(ownerId, subEventId, normalizedAssetId);
    if (assignment?.manager !== normalizedExpectedManagerUserId) return false;
    const state = this.toVisibleState(assignment.record)!;
    const nextAssignmentIds = { ...state.assetAssignmentIds };
    const nextSettingsByType = { ...state.assetSettingsByType };
    for (const type of AppConstants.ASSET_TYPES) {
      nextAssignmentIds[type] = (nextAssignmentIds[type] ?? [])
        .filter(id => id.trim() !== normalizedAssetId);
      const settingsByAssetId = { ...(nextSettingsByType[type] ?? {}) };
      delete settingsByAssetId[normalizedAssetId];
      nextSettingsByType[type] = settingsByAssetId;
    }
    const nextSupplyEntries = { ...state.supplyContributionEntriesByAssetId };
    delete nextSupplyEntries[normalizedAssetId];
    return Boolean(await this.writeSubEventResourceState({
      ...state,
      assetAssignmentIds: nextAssignmentIds,
      assetSettingsByType: nextSettingsByType,
      supplyContributionEntriesByAssetId: nextSupplyEntries
    }, undefined, normalizedExpectedManagerUserId));
  }

  async markResourceTypeRead(
    request: AppDTOs.ActivitySubEventResourceReadRequestDTO
  ): Promise<AppDTOs.ActivitySubEventResourceReadReceiptDTO | null> {
    await this.waitForRouteDelay(LocalActivityResourcesService.ROUTE);
    const scope = this.groupRuntimeScope(request.ownerId, request.subEventId);
    const userId = request.userId.trim();
    if (!scope || !userId || !AppConstants.ASSET_TYPES.includes(request.resourceType)) {
      return null;
    }
    const readAtIso = this.stageRuntimeRepository.markResourceTypeRead(
      { ownerId: scope.runtimeOwnerId, subEventId: scope.subEventId },
      scope.groupId,
      userId,
      request.resourceType
    );
    if (!readAtIso) {
      return null;
    }
    await this.stageRuntimeRepository.flushToIndexedDb();
    return {
      ownerId: request.ownerId.trim(),
      subEventId: scope.subEventId,
      groupId: scope.groupId,
      resourceType: request.resourceType,
      userId,
      readAtIso
    };
  }

  async querySupplyContributionPage(
    ref: AppDTOs.ActivitySubEventResourceStateRefDTO,
    assetId: string,
    page: number,
    pageSize: number
  ): Promise<AppDTOs.SubEventSupplyContributionPageDTO> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalActivityResourcesService.ROUTE),
      (async (): Promise<AppDTOs.SubEventSupplyContributionPageDTO> => {
        const result = await this.repository.querySupplyContributionPage(ref, assetId, page, pageSize);
        return {
          ...result,
          items: result.items.map(entry => {
            const contributor = this.usersRepository.queryUserById(entry.userId);
            return {
              ...entry,
              name: contributor?.name,
              initials: contributor?.initials,
              gender: contributor?.gender,
              age: contributor?.age,
              city: contributor?.city
            };
          })
        };
      })()
    ]);
    return response;
  }

  async replaceSubEventResourceState(
    state: AppDTOs.ActivitySubEventResourceStateDTO,
    signal?: AbortSignal,
    actorUserId?: string | null
  ): Promise<AppDTOs.ActivitySubEventResourceStateDTO | null> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalActivityResourcesService.ROUTE, signal, 'Activity resources request aborted.'),
      this.writeSubEventResourceState(state, signal, actorUserId)
    ]);
    return response;
  }

  /** Undelayed owner operation for an aggregate local request. */
  async writeSubEventResourceState(
    state: AppDTOs.ActivitySubEventResourceStateDTO,
    signal?: AbortSignal,
    actorUserId?: string | null
  ): Promise<AppDTOs.ActivitySubEventResourceStateDTO | null> {

    signal?.throwIfAborted();
    const normalizedState = LocalActivityResourcesMapper.normalizeState(state);
    if (!normalizedState) {
      return null;
    }
    const assets = Object.values(normalizedState.assetAssignmentIds).flat()
      .map(id => this.assetsRepository.peekOwnedAssetById(normalizedState.assetOwnerUserId, id))
      .filter((asset): asset is AppDTOs.AssetDTO => asset !== null);
    normalizedState.resourceMetricsByType = ActivityResourceBuilder.buildPersistedResourceMetrics(
      normalizedState,
      assets
    );
    const existing = this.repository.peekSubEventResourceRecord(normalizedState);
    const addedSupplyAssetIds = this.addedSupplyAssignmentIds(existing, normalizedState);
    const previous = existing?.supplyContributionEntriesByAssetId ?? {};
    const current = normalizedState.supplyContributionEntriesByAssetId;
    const added = this.contributionDifference(current, previous);
    const removed = this.contributionDifference(previous, current);
    const removedAssetIds = this.removedAssignmentIds(existing, normalizedState);
    const resourceBecameEmpty = Boolean(existing) && !ActivityResourceBuilder.hasResourceData(normalizedState);
    const savedRecord = await this.repository.replaceSubEventResourceRecord(
      LocalActivityResourcesMapper.toRecord(normalizedState, existing, resourceBecameEmpty ? 'D' : 'A')
    );
    if (!savedRecord) return null;
    const groupScope = this.groupRuntimeScope(normalizedState.ownerId, normalizedState.subEventId);
    const commonMetricsByType = groupScope
      ? this.persistGroupRuntimeMetrics(normalizedState, groupScope, actorUserId)
      : this.buildCommonResourceMetrics(
          this.repository.activeResources(normalizedState.ownerId, normalizedState.subEventId)
        );
    if (!groupScope) {
      this.eventsRepository.updateSubEventResourceMetrics(
        normalizedState.ownerId,
        normalizedState.subEventId,
        commonMetricsByType
      );
    }
    if (addedSupplyAssetIds.length || added.length || removed.length || removedAssetIds.length) {
      const actorId = (actorUserId ?? normalizedState.assetOwnerUserId).trim();
      const eventId = ActivityResourceBuilder.authorizationEventId(normalizedState.ownerId, normalizedState.subEventId);
      const recipients = [...new Set(this.resourceNotificationMembers(normalizedState, groupScope, eventId)
        .map(member => member.userId.trim())
        .filter(userId => userId && userId !== actorId))];
      const context = { actorId, eventId, recipients };
      if (recipients.length) {
        this.appendSupplyContributionOpenNotifications(normalizedState, context, addedSupplyAssetIds);
        this.appendContributionNotifications(normalizedState, context, added, 'added');
        this.appendContributionNotifications(normalizedState, context, removed, 'removed');
      }
      if (removedAssetIds.length) {
        this.appendAssetAssignmentRemovedNotifications(normalizedState, context, removedAssetIds);
        this.assetsRepository.statusDeleteAssignmentScopeRequests(
          normalizedState.assetOwnerUserId,
          removedAssetIds,
          normalizedState.ownerId,
          eventId,
          normalizedState.subEventId
        );
      }
    }
    await this.repository.flushToIndexedDb();
    const savedState = LocalActivityResourcesMapper.toState(savedRecord);
    return {
      ...(savedState ?? normalizedState),
      resourceMetricsByType: commonMetricsByType
    };
  }

  async removeSubEventResourceAssignment(
    request: AppDTOs.ActivitySubEventAssetRemovalRequestDTO,
    signal?: AbortSignal
  ): Promise<AppDTOs.ActivitySubEventResourceStateDTO | null> {
    const actorUserId = request.userId.trim();
    const assetId = request.assetId.trim();
    if (!actorUserId) return null;
    const assignment = this.assignedAsset(request.ownerId, request.subEventId, assetId);
    if (!assignment) return null;
    const state = this.toVisibleState(assignment.record)!;
    const managedType = AppConstants.ASSET_TYPES.find(type =>
      (state.assetAssignmentIds[type] ?? []).includes(assetId)
      && `${state.assetSettingsByType[type]?.[assetId]?.addedByUserId ?? ''}`.trim() === actorUserId
    );
    if (!managedType) {
      return null;
    }
    state.assetAssignmentIds[managedType] = state.assetAssignmentIds[managedType]!
      .filter(id => id !== assetId);
    delete state.assetSettingsByType[managedType]?.[assetId];
    delete state.supplyContributionEntriesByAssetId[assetId];
    return this.replaceSubEventResourceState(state, signal, actorUserId);
  }

  async removeManagedResourcesForRemovedEventMember(
    eventId: string,
    removedUserId: string,
    actorUserId: string
  ): Promise<void> {
    const normalizedEventId = eventId.trim();
    const normalizedRemovedUserId = removedUserId.trim();
    if (!normalizedEventId || !normalizedRemovedUserId) {
      return;
    }
    const records = this.repository.peekActiveRecordsByEventScope(normalizedEventId);
    for (const record of records) {
      const state = LocalActivityResourcesMapper.toState(record);
      if (!state) {
        continue;
      }
      let changed = false;
      for (const type of AppConstants.ASSET_TYPES) {
        const assignments = new Set(state.assetAssignmentIds[type]);
        const settings = state.assetSettingsByType[type] ?? {};
        const supplies = state.supplyContributionEntriesByAssetId;
        const candidates = new Set([...assignments, ...Object.keys(settings)]);
        if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
          for (const id of Object.keys(supplies)) candidates.add(id);
        }
        for (const id of candidates) {
          const manager = settings[id]?.addedByUserId || state.assetOwnerUserId;
          if (manager !== normalizedRemovedUserId) continue;
          changed = true;
          if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
            const remaining = supplies[id]?.filter(entry => entry.userId !== normalizedRemovedUserId);
            if (remaining?.length) {
              assignments.add(id);
              supplies[id] = remaining;
              settings[id] = this.successorSettings(remaining, settings[id]);
              continue;
            }
            delete supplies[id];
          }
          assignments.delete(id);
          delete settings[id];
        }
        state.assetAssignmentIds[type] = [...assignments];
        state.assetSettingsByType[type] = settings;
      }
      if (changed) {
        await this.writeSubEventResourceState(state, undefined, actorUserId);
      }
    }
  }

  private successorSettings(
    entries: readonly AppDTOs.SubEventSupplyContributionEntryDTO[],
    settings?: AppDTOs.SubEventAssignedAssetSettingsDTO
  ): AppDTOs.SubEventAssignedAssetSettingsDTO {
    let oldest = Infinity;
    let addedByUserId = '';
    let quantity = 0;
    for (const entry of entries) {
      quantity += entry.quantity;
      const timestamp = Date.parse(entry.addedAtIso);
      const time = Number.isFinite(timestamp) ? timestamp : Infinity;
      if (time < oldest || (time === oldest && (!addedByUserId || entry.userId < addedByUserId))) {
        oldest = time;
        addedByUserId = entry.userId;
      }
    }
    return settings ? { ...settings, addedByUserId }
      : { addedByUserId, quantity, capacityMin: 0, capacityMax: quantity, routeEnabled: false, routes: [] };
  }

  private removedAssignmentIds(
    previous: ActivitySubEventResourceRecord | null,
    next: AppDTOs.ActivitySubEventResourceStateDTO
  ): string[] {
    const removed = new Set<string>();
    for (const type of AppConstants.ASSET_TYPES) {
      const nextIds = new Set(next.assetAssignmentIds[type] ?? []);
      for (const assetId of previous?.assetAssignmentIds[type] ?? []) {
        if (!nextIds.has(assetId)) {
          removed.add(assetId);
        }
      }
    }
    return [...removed];
  }

  private addedSupplyAssignmentIds(
    previous: ActivitySubEventResourceRecord | null,
    next: AppDTOs.ActivitySubEventResourceStateDTO
  ): string[] {
    const previousIds = new Set(previous?.assetAssignmentIds?.[AppConstants.ASSET_TYPE_SUPPLIES] ?? []);
    return [...new Set(next.assetAssignmentIds[AppConstants.ASSET_TYPE_SUPPLIES] ?? [])]
      .map(assetId => assetId.trim())
      .filter(assetId => assetId.length > 0 && !previousIds.has(assetId));
  }

  // The mapper has already normalized asset ids, entry ids, contributors and positive quantities.
  private contributionDifference(
    source: AppDTOs.ActivitySubEventSupplyContributionsByAssetIdDTO,
    other: AppDTOs.ActivitySubEventSupplyContributionsByAssetIdDTO
  ): SupplyContributionChange[] {
    const changes: SupplyContributionChange[] = [];
    for (const [assetId, entries] of Object.entries(source)) {
      const known = new Set(other[assetId]?.map(entry => entry.id));
      for (const entry of entries) {
        if (!known.has(entry.id)) changes.push({ assetId, entry });
      }
    }
    return changes;
  }

  private appendSupplyContributionOpenNotifications(
    state: AppDTOs.ActivitySubEventResourceStateDTO,
    { actorId, eventId, recipients }: ResourceNotificationContext,
    assetIds: readonly string[]
  ): void {
    if (!assetIds.length) return;
    const createdAtIso = new Date().toISOString();
    const notificationRevision = Date.parse(createdAtIso);
    const notifications: NotificationRecord[] = assetIds.flatMap(assetId => {
      const asset = this.assetsRepository.peekAssetDetailForMembershipById(assetId);
      const assetTitle = `${asset?.title ?? 'Supplies'}`.trim() || 'Supplies';
      return recipients.map(recipientUserId => ({
        id: `event-supplies-open:${state.ownerId}:${state.subEventId}:${assetId}:${recipientUserId}:${notificationRevision}`,
        recipientUserId,
        kind: 'event-supplies-open',
        category: 'event' as const,
        title: 'Supplies requested',
        message: `Contributions open · ${assetTitle}`,
        createdAtIso,
        readAtIso: null,
        senderUserId: actorId || null,
        actionPath: '/game',
        sourceType: 'event',
        sourceId: eventId,
        payload: {
          eventId,
          ownerId: state.ownerId,
          subEventId: state.subEventId,
          assetId,
          assetTitle,
          resourceType: AppConstants.ASSET_TYPE_SUPPLIES,
          notification_tone: 'info'
        },
        revision: 1
      }));
    });
    this.notificationsRepository.append(notifications);
  }

  private appendContributionNotifications(
    state: AppDTOs.ActivitySubEventResourceStateDTO,
    { actorId, eventId, recipients }: ResourceNotificationContext,
    changes: readonly SupplyContributionChange[],
    action: 'added' | 'removed'
  ): void {
    if (!changes.length) return;
    const kind = `event-supplies-contribution-${action}`;
    const createdAtIso = new Date().toISOString();
    const notifications: NotificationRecord[] = changes.flatMap(({ assetId, entry }) => {
      const asset = this.assetsRepository.peekAssetDetailForMembershipById(assetId);
      const assetTitle = `${asset?.title ?? 'Supplies'}`.trim() || 'Supplies';
      return recipients.map(recipientUserId => ({
        id: `${kind}:${state.ownerId}:${state.subEventId}:${assetId}:${entry.id}:${recipientUserId}`,
        recipientUserId,
        kind,
        category: 'event' as const,
        title: `Supplies contribution ${action}`,
        message: `${entry.quantity} ${action} · ${assetTitle}`,
        createdAtIso,
        readAtIso: null,
        senderUserId: actorId || null,
        actionPath: '/game',
        sourceType: 'event',
        sourceId: eventId,
        payload: {
          eventId,
          ownerId: state.ownerId,
          subEventId: state.subEventId,
          assetId,
          assetTitle,
          contributionEntryId: entry.id,
          contributorUserId: entry.userId,
          quantity: `${entry.quantity}`,
          resourceType: AppConstants.ASSET_TYPE_SUPPLIES,
          notification_tone: 'info'
        },
        revision: 1
      }));
    });
    this.notificationsRepository.append(notifications);
  }

  private appendAssetAssignmentRemovedNotifications(
    state: AppDTOs.ActivitySubEventResourceStateDTO,
    { actorId, eventId, recipients: participantUserIds }: ResourceNotificationContext,
    assetIds: readonly string[]
  ): void {
    const createdAtIso = new Date().toISOString();
    const occurrenceId = secureRandomUuid();
    const notifications: NotificationRecord[] = assetIds.flatMap(assetId => {
      const asset = this.assetsRepository.peekAssetDetailForMembershipById(assetId);
      const assetTitle = `${asset?.title ?? 'Asset'}`.trim() || 'Asset';
      const scopedAssetMemberUserIds = (asset?.requests ?? [])
        .filter(request => ['accepted', 'pending'].includes(`${request.status ?? ''}`.trim()))
        .filter(request => {
          const bookingEventId = `${request.booking?.eventId ?? ''}`.trim();
          return `${request.booking?.subEventId ?? ''}`.trim() === state.subEventId
            && (bookingEventId === state.ownerId || bookingEventId === eventId);
        })
        .map(request => `${request.userId ?? ''}`.trim());
      const recipients = [...new Set([
        ...participantUserIds,
        state.assetOwnerUserId.trim(),
        ...scopedAssetMemberUserIds
      ].filter(userId => userId.length > 0 && userId !== actorId))];
      return recipients.map(recipientUserId => ({
        id: `event-asset-assignment-removed:${state.ownerId}:${state.subEventId}:${assetId}:${occurrenceId}:${recipientUserId}`,
        recipientUserId,
        kind: 'event-asset-assignment-removed',
        category: 'event' as const,
        title: 'Asset assignment removed',
        message: `Assignment ended · ${assetTitle}`,
        createdAtIso,
        readAtIso: null,
        senderUserId: actorId || null,
        actionPath: '/game',
        sourceType: 'event',
        sourceId: eventId,
        payload: {
          eventId,
          ownerId: state.ownerId,
          subEventId: state.subEventId,
          assetId,
          assetTitle,
          notification_tone: 'info'
        },
        revision: 1
      }));
    });
    this.notificationsRepository.append(notifications);
  }

  private resourceNotificationMembers(
    state: AppDTOs.ActivitySubEventResourceStateDTO,
    scope: GroupResourceScope | null,
    eventId: string
  ): ActivityMemberRecord[] {
    if (!scope) {
      return this.activityMembersRepository.peekRecordsByOwner({
        ownerType: 'event',
        ownerId: eventId
      }).filter(member => member.status === 'accepted');
    }
    const candidates = [
      {
        ownerType: 'event' as const,
        ownerId: `random-room:${scope.runtimeOwnerId}:${scope.subEventId}:${scope.groupId}`
      },
      { ownerType: 'group' as const, ownerId: state.ownerId },
      { ownerType: 'group' as const, ownerId: scope.groupId }
    ];
    for (const owner of candidates) {
      // An existing room owns its roster even if it has no accepted members left.
      const members = this.activityMembersRepository.peekRecordsByOwner(owner, true);
      if (members.length > 0) return members.filter(member => member.status === 'accepted');
    }
    return [];
  }

  private buildCommonResourceMetrics(
    records: Iterable<Readonly<ActivitySubEventResourceRecord>>
  ): Partial<Record<AppConstants.AssetType, AppDTOs.SubEventResourceMetricDTO>> {
    const totals = new Map<AppConstants.AssetType, AppDTOs.SubEventResourceMetricDTO>();
    const capacities = new Map<AppConstants.AssetType, Map<string, { min: number; max: number }>>();
    const supplyQuantityByEntry = new Map<string, number>();
    for (const record of records) {
      const state = LocalActivityResourcesMapper.toState(record);
      if (!state) continue;
      for (const [assetId, entries] of Object.entries(state.supplyContributionEntriesByAssetId)) {
        for (const entry of entries) supplyQuantityByEntry.set(`${assetId}:${entry.id}`, entry.quantity);
      }
      for (const type of AppConstants.ASSET_TYPES) {
        const metric = state.resourceMetricsByType?.[type];
        const total = totals.get(type) ?? { accepted: 0, pending: 0, capacityMin: 0, capacityMax: 0 };
        total.accepted += metric?.accepted ?? 0;
        total.pending += metric?.pending ?? 0;
        total.capacityMin += metric?.capacityMin ?? 0;
        total.capacityMax += metric?.capacityMax ?? 0;
        totals.set(type, total);

        const byId = capacities.get(type) ?? new Map<string, { min: number; max: number }>();
        capacities.set(type, byId);
        const settings = state.assetSettingsByType[type] ?? {};
        const assetIds = new Set([...(state.assetAssignmentIds[type] ?? []), ...Object.keys(settings)]);
        let fallback: Map<string, number> | undefined;
        for (const id of assetIds) {
          const value = settings[id];
          let max = value?.capacityMax;
          if (!value) {
            const card = this.assetsRepository.peekAssetForMembershipById(id);
            if (card?.type === type) {
              max = card.capacityTotal;
            } else {
              fallback ??= new Map(state.fallbackAssetCardsByType?.[type]?.map(item => [item.id, item.capacityTotal]));
              max = fallback.get(id) ?? 0;
            }
          }
          const current = byId.get(id) ?? { min: 0, max: 0 };
          current.min = Math.max(current.min, value?.capacityMin ?? 0);
          current.max = Math.max(current.max, Math.trunc(Number(max) || 0) * (value?.quantity || 1));
          byId.set(id, current);
        }
      }
    }
    for (const type of AppConstants.ASSET_TYPES) {
      const total = totals.get(type) ?? { accepted: 0, pending: 0, capacityMin: 0, capacityMax: 0 };
      const byId = capacities.get(type);
      if (byId?.size) {
        total.capacityMin = total.capacityMax = 0;
        for (const { min, max } of byId.values()) {
          total.capacityMin += min;
          total.capacityMax += max;
        }
      }
      if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
        total.accepted = [...supplyQuantityByEntry.values()].reduce((sum, quantity) => sum + quantity, 0);
        total.pending = 0;
      }
      total.capacityMax = Math.max(total.capacityMin, total.capacityMax);
      totals.set(type, total);
    }
    return Object.fromEntries(totals);
  }

  private persistGroupRuntimeMetrics(
    state: AppDTOs.ActivitySubEventResourceStateDTO,
    scope: GroupResourceScope,
    actorUserId?: string | null
  ): Partial<Record<AppConstants.AssetType, AppDTOs.SubEventResourceMetricDTO>> {
    const ref: AppDTOs.ActivitySubEventStageRuntimeStateRefDTO = {
      ownerId: scope.runtimeOwnerId,
      subEventId: scope.subEventId
    };
    const runtime = this.stageRuntimeRepository.peekRecord(ref) ?? LocalActivitySubEventStageRuntimeMapper.toRecord({
      ...ref,
      stageStatus: null,
      stageStatusReason: null,
      stageStatusUpdatedAt: null,
      stageFinalizedAt: null,
      stageFinalizedByUserId: null,
      groupsCount: null
    });
    const existingMetricsByType = runtime.groupResourceMetricsByAssetOwnerId?.[scope.groupId]?.[state.assetOwnerUserId] ?? {};
    const nextMetricsByType = ActivityResourceBuilder.cloneResourceMetricsByType(
      state.resourceMetricsByType
    );
    const changedTypes = AppConstants.ASSET_TYPES.filter(type => !this.sameResourceMetric(
      existingMetricsByType[type],
      nextMetricsByType[type]
    ));
    const byGroup = runtime.groupResourceMetricsByAssetOwnerId;
    const byAssetOwner = { ...(byGroup[scope.groupId] ?? {}) };
    if (ActivityResourceBuilder.hasResourceData(state)) {
      byAssetOwner[state.assetOwnerUserId] = nextMetricsByType;
    } else {
      delete byAssetOwner[state.assetOwnerUserId];
    }
    if (Object.keys(byAssetOwner).length > 0) {
      byGroup[scope.groupId] = byAssetOwner;
    } else {
      delete byGroup[scope.groupId];
    }
    this.stageRuntimeRepository.replaceGroupResources(runtime, scope.groupId, changedTypes, actorUserId);
    this.eventsRepository.syncTournamentStagePending(scope.runtimeOwnerId, scope.subEventId);
    return this.aggregateGroupRuntimeMetrics(byAssetOwner);
  }

  private aggregateGroupRuntimeMetrics(
    byAssetOwner: Record<string, Partial<Record<AppConstants.AssetType, AppDTOs.SubEventResourceMetricDTO>>>
  ): Partial<Record<AppConstants.AssetType, AppDTOs.SubEventResourceMetricDTO>> {
    const result: Partial<Record<AppConstants.AssetType, AppDTOs.SubEventResourceMetricDTO>> = {};
    for (const type of AppConstants.ASSET_TYPES) {
      let accepted = 0;
      let pending = 0;
      let capacityMin = 0;
      let capacityMax = 0;
      for (const metricsByType of Object.values(byAssetOwner)) {
        const metric = metricsByType?.[type];
        accepted += Math.max(0, Math.trunc(Number(metric?.accepted) || 0));
        pending += Math.max(0, Math.trunc(Number(metric?.pending) || 0));
        capacityMin += Math.max(0, Math.trunc(Number(metric?.capacityMin) || 0));
        capacityMax += Math.max(0, Math.trunc(Number(metric?.capacityMax) || 0));
      }
      result[type] = {
        accepted,
        pending,
        capacityMin,
        capacityMax: Math.max(capacityMin, capacityMax)
      };
    }
    return result;
  }

  private groupRuntimeScope(
    ownerId: string,
    subEventId: string
  ): GroupResourceScope | null {
    const normalizedOwnerId = ownerId.trim();
    const normalizedSubEventId = subEventId.trim();
    const marker = `:${normalizedSubEventId}:`;
    const markerIndex = normalizedOwnerId.indexOf(marker);
    if (!normalizedOwnerId || !normalizedSubEventId || markerIndex <= 0) {
      return null;
    }
    const runtimeOwnerId = normalizedOwnerId.slice(0, markerIndex).trim();
    const groupId = normalizedOwnerId.slice(markerIndex + marker.length).trim();
    return runtimeOwnerId && groupId
      ? { runtimeOwnerId, subEventId: normalizedSubEventId, groupId }
      : null;
  }

  private sameResourceMetric(
    left: AppDTOs.SubEventResourceMetricDTO | null | undefined,
    right: AppDTOs.SubEventResourceMetricDTO | null | undefined
  ): boolean {
    return Math.max(0, Math.trunc(Number(left?.accepted) || 0)) === Math.max(0, Math.trunc(Number(right?.accepted) || 0))
      && Math.max(0, Math.trunc(Number(left?.pending) || 0)) === Math.max(0, Math.trunc(Number(right?.pending) || 0))
      && Math.max(0, Math.trunc(Number(left?.capacityMin) || 0)) === Math.max(0, Math.trunc(Number(right?.capacityMin) || 0))
      && Math.max(0, Math.trunc(Number(left?.capacityMax) || 0)) === Math.max(0, Math.trunc(Number(right?.capacityMax) || 0));
  }

  private toVisibleState(record: ActivitySubEventResourceRecord): AppDTOs.ActivitySubEventResourceStateDTO | null {
    const state = LocalActivityResourcesMapper.toState(record);
    if (!state) {
      return null;
    }
    const fallbackAssetCardsByType = state.fallbackAssetCardsByType!;
    for (const type of AppConstants.ASSET_TYPES) {
      const cardsById = new Map((fallbackAssetCardsByType[type] ?? []).map(card => [card.id, card] as const));
      for (const assetId of state.assetAssignmentIds[type] ?? []) {
        const detail = this.assetsRepository.peekAssetDetailForMembershipById(assetId);
        if (detail?.type === type) {
          cardsById.set(detail.id, detail);
        }
      }
      if (cardsById.size > 0) {
        fallbackAssetCardsByType[type] = [...cardsById.values()];
      }
    }
    return {
      ...state,
      fallbackAssetCardsByType
    };
  }
}
