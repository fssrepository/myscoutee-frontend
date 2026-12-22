import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../../../../environments/environment';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import {
  ASSET_REQUESTS_TABLE_NAME,
  ASSETS_TABLE_NAME,
  type AssetRequestRecord,
  type AssetRequestsRecordCollection,
  type AssetRecord,
  type AssetsRecordCollection
} from '../../../source/entity/assets/asset.entity';
import type { WorkspaceUserRecord } from '../../../source/entity/accounts/workspace-user.entity';
import { SeedAssetBuilder, type SeedAssetTemplate } from '../../builders';
import { demoAssetPlaceholder, demoAssetTemplateIds } from '../../builders/media/demo-image-pool';
import { SEED_SCHEDULE_REFERENCE_DATE } from '../../seed-constants';

import * as AppConstants from '../../../../common/workspace-constants';

@Injectable({
  providedIn: 'root'
})
export class SeedAssetsRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private lastSeedToken = '';

  seedDefaults(ownerUserIds?: readonly string[], seedUsers: readonly WorkspaceUserRecord[] = []): Map<string, AssetRecord[]> {
    const allUsers = [...seedUsers];
    const normalizedOwnerIds = Array.from(new Set(
      (ownerUserIds ?? allUsers.map(user => user.id))
        .map(userId => `${userId ?? ''}`.trim())
        .filter(Boolean)
    ));
    if (normalizedOwnerIds.length === 0) {
      return new Map();
    }

    const currentState = this.memoryDb.read();
    const currentTable = this.normalizeCollection(currentState[ASSETS_TABLE_NAME]);
    const currentRequestsTable = this.normalizeRequestsCollection(currentState[ASSET_REQUESTS_TABLE_NAME]);
    const seedToken = `${currentTable.ids.length}:${normalizedOwnerIds.join('|')}`;
    if (this.lastSeedToken !== seedToken) {
      const nextTable = this.mergeSeededRecords(currentTable, currentRequestsTable, normalizedOwnerIds, allUsers);
      if (nextTable.changed) {
        this.memoryDb.write(state => ({
          ...state,
          [ASSETS_TABLE_NAME]: nextTable.assetsTable,
          [ASSET_REQUESTS_TABLE_NAME]: nextTable.requestsTable
        }));
      }
      this.lastSeedToken = seedToken;
    }

    return this.peekOwnedAssetsByUsers(normalizedOwnerIds);
  }

  peekOwnedAssetsByUsers(userIds: readonly string[]): Map<string, AssetRecord[]> {
    const table = this.normalizeCollection(this.memoryDb.read()[ASSETS_TABLE_NAME]);
    const assetsByUserId = new Map<string, AssetRecord[]>();
    for (const userId of userIds) {
      const normalizedUserId = `${userId ?? ''}`.trim();
      if (!normalizedUserId) {
        continue;
      }
      const assets = (table.idsByOwnerUserId[normalizedUserId] ?? [])
        .map(id => table.byId[id])
        .filter((record): record is AssetRecord => Boolean(record))
        .filter(record => !this.isSuppressedAssetStatus(record.status))
        .sort((left, right) => right.updatedMs - left.updatedMs);
      assetsByUserId.set(normalizedUserId, assets);
    }
    return assetsByUserId;
  }

  private mergeSeededRecords(
    currentTable: AssetsRecordCollection,
    currentRequestsTable: AssetRequestsRecordCollection,
    ownerUserIds: readonly string[],
    allUsers: readonly WorkspaceUserRecord[]
  ): { assetsTable: AssetsRecordCollection; requestsTable: AssetRequestsRecordCollection; changed: boolean } {
    const sampleCards = SeedAssetBuilder.buildSampleAssetCards(allUsers);
    const sampleCardById = new Map(sampleCards.map(card => [card.id, card]));
    const managedOwnerIds = new Set(ownerUserIds);
    const managedTemplateIds = new Set(sampleCards.map(card => card.id));
    const desiredSeedAssetIds = new Set(
      ownerUserIds.flatMap(ownerUserId => (
        demoAssetTemplateIds(ownerUserId).map(templateId => `${ownerUserId}:${templateId}`)
      ))
    );
    const usersById = new Map(allUsers.map(user => [user.id, user]));
    const nextById = { ...currentTable.byId };
    let nextIds = [...currentTable.ids];
    const nextIdSet = new Set(nextIds);
    const nextIdsByOwnerUserId = this.cloneOwnerUserIdIndex(currentTable.idsByOwnerUserId);
    let nextRequestsTable = this.cloneRequestsCollection(currentRequestsTable);
    let changed = false;

    const isManagedSeedAssetId = (assetId: string): boolean => {
      const separatorIndex = assetId.indexOf(':');
      if (separatorIndex <= 0) return false;
      return managedOwnerIds.has(assetId.slice(0, separatorIndex))
        && managedTemplateIds.has(assetId.slice(separatorIndex + 1));
    };
    const staleSeedAssetIds = nextIds.filter(assetId => (
      isManagedSeedAssetId(assetId) && !desiredSeedAssetIds.has(assetId)
    ));
    if (staleSeedAssetIds.length > 0) {
      const staleSeedAssetIdSet = new Set(staleSeedAssetIds);
      for (const assetId of staleSeedAssetIds) {
        delete nextById[assetId];
        nextIdSet.delete(assetId);
      }
      nextIds = nextIds.filter(assetId => !staleSeedAssetIdSet.has(assetId));
      for (const [ownerUserId, assetIds] of Object.entries(nextIdsByOwnerUserId)) {
        nextIdsByOwnerUserId[ownerUserId] = assetIds.filter(assetId => !staleSeedAssetIdSet.has(assetId));
      }
      changed = true;
    }

    const managedRequestIds = new Set(
      nextRequestsTable.ids.filter(requestId => {
        const request = nextRequestsTable.byId[requestId];
        return Boolean(request && isManagedSeedAssetId(request.assetId));
      })
    );
    if (managedRequestIds.size > 0) {
      for (const requestId of managedRequestIds) delete nextRequestsTable.byId[requestId];
      nextRequestsTable.ids = nextRequestsTable.ids.filter(requestId => !managedRequestIds.has(requestId));
      for (const [ownerKey, requestIds] of Object.entries(nextRequestsTable.idsByOwnerKey)) {
        nextRequestsTable.idsByOwnerKey[ownerKey] = requestIds.filter(requestId => !managedRequestIds.has(requestId));
      }
      changed = true;
    }

    for (const ownerUserId of ownerUserIds) {
      const owner = usersById.get(ownerUserId);
      if (!owner) {
        continue;
      }
      const ownerBucket = nextIdsByOwnerUserId[ownerUserId] ?? [];
      const ownerIdSet = new Set(ownerBucket);
      const createdAt = UiDateUtils.shiftDate(
        new Date('2026-02-01T12:00:00.000Z'),
        SEED_SCHEDULE_REFERENCE_DATE,
        environment.bootstrapOffsetInDays
      );
      const ownerCards = demoAssetTemplateIds(ownerUserId)
        .map(templateId => sampleCardById.get(templateId))
        .filter((card): card is SeedAssetTemplate => Boolean(card));
      for (const [index, card] of ownerCards.entries()) {
        const id = `${ownerUserId}:${card.id}`;
        const presentation = demoAssetPlaceholder(`${ownerUserId}-${card.id}`);
        const seededCard: SeedAssetTemplate = {
          ...card,
          title: presentation.title,
          subtitle: presentation.subtitle,
          category: presentation.category,
          details: presentation.details,
          imageUrl: presentation.imageUrl
        };
        const seededRequests = this.seedAssetRequests(id, seededCard, owner, allUsers, createdAt);
        for (const request of seededRequests) {
          const upserted = this.upsertAssetRequest(nextRequestsTable, request);
          nextRequestsTable = upserted.table;
          changed = upserted.changed || changed;
        }
        if (ownerIdSet.has(id)) {
          const existing = nextById[id];
          if (existing && (
            existing.title !== presentation.title
            || existing.subtitle !== presentation.subtitle
            || existing.category !== presentation.category
            || existing.details !== presentation.details
            || existing.imageUrl !== presentation.imageUrl
            || existing.visibility !== presentation.visibility
            || existing.status !== presentation.status
            || existing.statusBeforeSuppression !== null
          )) {
            nextById[id] = {
              ...existing,
              title: presentation.title,
              subtitle: presentation.subtitle,
              category: presentation.category,
              details: presentation.details,
              imageUrl: presentation.imageUrl,
              visibility: presentation.visibility,
              status: presentation.status,
              statusBeforeSuppression: null
            };
            changed = true;
          }
          continue;
        }
        const createdMs = createdAt.getTime() + (index * 60_000);
        const createdAtIso = new Date(createdMs).toISOString();
        const record: AssetRecord = {
          ...seededCard,
          id,
          city: owner.city || card.city,
          sourceLink: '',
          ownerUserId,
          ownerName: owner.name,
          visibility: presentation.visibility,
          status: presentation.status,
          statusBeforeSuppression: null,
          pricing: SeedAssetBuilder.clonePricingConfig(card.pricing) ?? undefined,
          policies: (card.policies ?? []).map(policy => ({ ...policy })),
          requests: [],
          routes: [...(card.routes ?? [])],
          topics: [...(card.topics ?? [])],
          menuActions: [...(card.menuActions ?? [])],
          affinity: Math.max(0, Math.trunc(Number(owner.affinity) || 0)),
          boost: Math.max(0, 100 - index),
          createdAtIso,
          updatedAtIso: createdAtIso,
          createdMs,
          updatedMs: createdMs
        };
        nextById[id] = record;
        if (!nextIdSet.has(id)) {
          nextIds.unshift(id);
          nextIdSet.add(id);
        }
        ownerBucket.unshift(id);
        ownerIdSet.add(id);
        changed = true;
      }
      nextIdsByOwnerUserId[ownerUserId] = ownerBucket;
    }

    return {
      assetsTable: {
        byId: nextById,
        ids: nextIds,
        idsByOwnerUserId: nextIdsByOwnerUserId
      },
      requestsTable: nextRequestsTable,
      changed
    };
  }

  private seedAssetRequests(
    assetId: string,
    card: SeedAssetTemplate,
    owner: WorkspaceUserRecord,
    allUsers: readonly WorkspaceUserRecord[],
    anchorDate: Date
  ): AssetRequestRecord[] {
    const members = allUsers
      .filter(user => user.id !== owner.id)
      .slice(0, 6);
    if (members.length === 0) {
      return [];
    }
    if (card.id === 'asset-sup-1') {
      return [
        this.seedAssetRequest(assetId, owner.id, card, 'camp-assigned-1', members[0], 'manual', 'accepted', anchorDate, 1, 9, 1, {
          quantity: 1,
          note: 'Reserved and assigned by the owner.',
          eventTitle: 'Trail Weekend',
          subEventTitle: 'Base camp setup'
        }),
        this.seedAssetRequest(assetId, owner.id, card, 'camp-borrow-1', members[1], 'borrow', 'accepted', anchorDate, 1, 10, 2, {
          quantity: 2,
          note: 'Borrow request approved by the owner.',
          eventTitle: 'Trail Weekend',
          subEventTitle: 'Overnight gear'
        }),
        this.seedAssetRequest(assetId, owner.id, card, 'camp-pending-1', members[2], 'borrow', 'pending', anchorDate, 1, 12, 1, {
          quantity: 1,
          note: 'Awaiting owner confirmation.',
          eventTitle: 'Trail Weekend',
          subEventTitle: 'Extra lamp'
        }),
        this.seedAssetRequest(assetId, owner.id, card, 'camp-borrow-2', members[3], 'borrow', 'accepted', anchorDate, 3, 14, 1, {
          quantity: 1,
          note: 'Approved and synced with the plan.',
          eventTitle: 'Lake Picnic',
          subEventTitle: 'Shelter kit'
        }),
        this.seedAssetRequest(assetId, owner.id, card, 'camp-pending-2', members[4] ?? members[0], 'borrow', 'pending', anchorDate, 6, 11, 2, {
          quantity: 2,
          note: 'Awaiting owner confirmation.',
          eventTitle: 'Outdoor Skills',
          subEventTitle: 'Tent handoff'
        })
      ];
    }
    if (card.id === 'asset-sup-3') {
      return [
        this.seedAssetRequest(assetId, owner.id, card, 'kitchen-borrow-1', members[1], 'borrow', 'accepted', anchorDate, 2, 8, 2, {
          quantity: 2,
          note: 'Borrow request approved by the owner.',
          eventTitle: 'Field Breakfast',
          subEventTitle: 'Cooking block'
        }),
        this.seedAssetRequest(assetId, owner.id, card, 'kitchen-pending-1', members[2], 'borrow', 'pending', anchorDate, 2, 10, 1, {
          quantity: 1,
          note: 'Awaiting owner confirmation.',
          eventTitle: 'Field Breakfast',
          subEventTitle: 'Serving tools'
        })
      ];
    }
    if (card.id === 'asset-transport-3') {
      return [
        this.seedAssetRequest(assetId, owner.id, card, 'van-borrow-1', members[3] ?? members[0], 'borrow', 'accepted', anchorDate, 4, 7, 1, {
          quantity: 1,
          note: 'Borrow request approved by the owner.',
          eventTitle: 'Volunteer Run',
          subEventTitle: 'Morning transfer'
        }),
        this.seedAssetRequest(assetId, owner.id, card, 'van-pending-1', members[4] ?? members[1], 'borrow', 'pending', anchorDate, 4, 13, 1, {
          quantity: 1,
          note: 'Awaiting owner confirmation.',
          eventTitle: 'Volunteer Run',
          subEventTitle: 'Afternoon pickup'
        }),
        this.seedAssetRequest(assetId, owner.id, card, 'van-borrow-2', members[1], 'borrow', 'accepted', anchorDate, 6, 16, 2, {
          quantity: 1,
          note: 'Approved for the late volunteer transfer.',
          eventTitle: 'Crew Shuttle',
          subEventTitle: 'Evening return'
        })
      ];
    }
    if (card.id === 'asset-transport-4') {
      return [
        this.seedAssetRequest(assetId, owner.id, card, 'summit-assigned-1', members[0], 'manual', 'accepted', anchorDate, 7, 8, 1, {
          quantity: 1,
          note: 'Assigned by the owner for the speaker transfer.',
          eventTitle: 'Summit Logistics',
          subEventTitle: 'Speaker pickup'
        }),
        this.seedAssetRequest(assetId, owner.id, card, 'summit-pending-1', members[2], 'borrow', 'pending', anchorDate, 7, 10, 1, {
          quantity: 1,
          note: 'Awaiting owner confirmation for the hotel return.',
          eventTitle: 'Summit Logistics',
          subEventTitle: 'Hotel return'
        }),
        this.seedAssetRequest(assetId, owner.id, card, 'summit-borrow-1', members[4] ?? members[1], 'borrow', 'accepted', anchorDate, 9, 15, 2, {
          quantity: 1,
          note: 'Borrow request approved for the afternoon transfer.',
          eventTitle: 'Partner Meetup',
          subEventTitle: 'Station transfer'
        })
      ];
    }
    return [];
  }

  private seedAssetRequest(
    assetId: string,
    ownerUserId: string,
    card: SeedAssetTemplate,
    requestKey: string,
    user: WorkspaceUserRecord,
    requestKind: AppConstants.AssetRequestKind,
    status: AppConstants.AssetRequestStatus,
    anchorDate: Date,
    offsetDays: number,
    hour: number,
    durationHours: number,
    options: {
      quantity: number;
      note: string;
      eventTitle: string;
      subEventTitle: string;
    }
  ): AssetRequestRecord {
    const start = this.seedRequestDate(anchorDate, offsetDays, hour);
    const end = new Date(start.getTime() + Math.max(1, durationHours) * 60 * 60 * 1000);
    const requestedAtIso = UiDateUtils.addDays(start, -1).toISOString();
    const createdMs = start.getTime() - 24 * 60 * 60 * 1000;
    return {
      id: `${assetId}:${requestKey}`,
      assetId,
      ownerUserId,
      ownerKey: this.assetRequestOwnerKey(assetId),
      assetCapacity: this.assetRequestCapacity(card),
      userId: user.id,
      name: user.name,
      initials: user.initials,
      gender: user.gender,
      status,
      note: options.note,
      requestKind,
      requestedAtIso,
      booking: {
        eventId: `${requestKey}:event`,
        eventTitle: options.eventTitle,
        subEventId: `${requestKey}:sub-event`,
        subEventTitle: options.subEventTitle,
        slotKey: `${requestKey}:slot`,
        slotLabel: options.subEventTitle,
        timeframe: `${start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`,
        startAtIso: start.toISOString(),
        endAtIso: end.toISOString(),
        quantity: Math.max(1, Math.trunc(Number(options.quantity) || 1)),
        totalAmount: null,
        currency: null,
        acceptedPolicyIds: [],
        paymentSessionId: null,
        inventoryApplied: status === 'accepted' && requestKind !== 'manual'
      },
      menuActions: status === 'accepted' && requestKind !== 'manual' ? ['makeManager'] : [],
      createdMs,
      updatedMs: createdMs,
      createdAtIso: requestedAtIso,
      updatedAtIso: requestedAtIso
    };
  }

  private seedRequestDate(anchorDate: Date, offsetDays: number, hour: number): Date {
    const date = UiDateUtils.addDays(anchorDate, offsetDays);
    date.setHours(Math.max(0, Math.min(23, Math.trunc(hour))), 0, 0, 0);
    return date;
  }

  private cloneAssetRequest(request: AssetRequestRecord): AssetRequestRecord {
    return {
      ...request,
      booking: request.booking
        ? {
            ...request.booking,
            acceptedPolicyIds: [...(request.booking.acceptedPolicyIds ?? [])]
          }
        : null,
      menuActions: [...(request.menuActions ?? [])]
    };
  }

  private normalizeCollection(value: unknown): AssetsRecordCollection {
    const source = value as Partial<AssetsRecordCollection> | null | undefined;
    return {
      byId: source?.byId && typeof source.byId === 'object'
        ? { ...(source.byId as Record<string, AssetRecord>) }
        : {},
      ids: Array.isArray(source?.ids)
        ? source.ids.map(id => String(id)).filter(Boolean)
        : [],
      idsByOwnerUserId: this.cloneOwnerUserIdIndex(source?.idsByOwnerUserId)
    };
  }

  private normalizeRequestsCollection(value: unknown): AssetRequestsRecordCollection {
    const source = value as Partial<AssetRequestsRecordCollection> | null | undefined;
    return {
      byId: source?.byId && typeof source.byId === 'object'
        ? { ...(source.byId as Record<string, AssetRequestRecord>) }
        : {},
      ids: Array.isArray(source?.ids)
        ? source.ids.map(id => String(id)).filter(Boolean)
        : [],
      idsByOwnerKey: this.cloneOwnerUserIdIndex(source?.idsByOwnerKey)
    };
  }

  private cloneRequestsCollection(table: AssetRequestsRecordCollection): AssetRequestsRecordCollection {
    return {
      byId: Object.fromEntries(
        Object.entries(table.byId).map(([id, request]) => [id, this.cloneAssetRequest(request)])
      ),
      ids: [...table.ids],
      idsByOwnerKey: this.cloneOwnerUserIdIndex(table.idsByOwnerKey)
    };
  }

  private upsertAssetRequest(
    table: AssetRequestsRecordCollection,
    request: AssetRequestRecord
  ): { table: AssetRequestsRecordCollection; changed: boolean } {
    const existing = table.byId[request.id];
    if (existing && existing.updatedAtIso === request.updatedAtIso) {
      return { table, changed: false };
    }
    const nextById = {
      ...table.byId,
      [request.id]: this.cloneAssetRequest(request)
    };
    const nextIds = table.ids.includes(request.id) ? [...table.ids] : [request.id, ...table.ids];
    const nextIdsByOwnerKey = this.cloneOwnerUserIdIndex(table.idsByOwnerKey);
    const ownerBucket = nextIdsByOwnerKey[request.ownerKey] ?? [];
    nextIdsByOwnerKey[request.ownerKey] = ownerBucket.includes(request.id)
      ? [...ownerBucket]
      : [request.id, ...ownerBucket];
    return {
      table: {
        byId: nextById,
        ids: nextIds,
        idsByOwnerKey: nextIdsByOwnerKey
      },
      changed: true
    };
  }

  private assetRequestOwnerKey(assetId: string): string {
    return `asset:${assetId.trim()}`;
  }

  private storedQuantityValue(
    card: Pick<SeedAssetTemplate, 'type' | 'capacityTotal'> & { quantity: unknown }
  ): number {
    const parsed = Math.trunc(Number(card.quantity));
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
    return this.normalizeQuantity(card.type, card.quantity, card.capacityTotal);
  }

  private assetRequestCapacity(card: Pick<SeedAssetTemplate, 'type' | 'capacityTotal'> & { quantity: unknown }): number {
    if (card.type === AppConstants.ASSET_TYPE_SUPPLIES) {
      return this.storedQuantityValue(card);
    }
    const capacity = Math.trunc(Number(card.capacityTotal));
    return Number.isFinite(capacity) && capacity > 0 ? capacity : 1;
  }

  private normalizeQuantity(
    type: AppConstants.AssetType,
    value: unknown,
    capacityTotal: unknown
  ): number {
    const parsed = Math.trunc(Number(value));
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
    const capacity = Math.trunc(Number(capacityTotal));
    if (Number.isFinite(capacity) && capacity >= 0) {
      return capacity;
    }
    return type === AppConstants.ASSET_TYPE_SUPPLIES ? 6 : 1;
  }

  private cloneOwnerUserIdIndex(value: Record<string, readonly string[] | string[] | undefined> | undefined): Record<string, string[]> {
    const next: Record<string, string[]> = {};
    for (const [ownerUserId, ids] of Object.entries(value ?? {})) {
      const normalizedOwnerUserId = ownerUserId.trim();
      if (!normalizedOwnerUserId || !Array.isArray(ids)) {
        continue;
      }
      next[normalizedOwnerUserId] = ids.map(id => String(id)).filter(Boolean);
    }
    return next;
  }

  private isSuppressedAssetStatus(status: string | null | undefined): boolean {
    const normalized = `${status ?? ''}`.trim();
    return normalized === 'UR' || normalized === 'B' || normalized === 'D' || normalized === 'I' || normalized === 'T';
  }
}
