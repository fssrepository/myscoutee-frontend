import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../../../../environments/environment';

import { AssetCardBuilder } from '../../../../base/builders/assets/asset-card.builder';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import {
  ASSET_REQUESTS_TABLE_NAME,
  ASSETS_TABLE_NAME,
  assetRequestOwnerKey,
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
    const normalizedOwnerIds = Array.from(new Set(
      (ownerUserIds ?? seedUsers.map(user => user.id))
        .map(userId => `${userId ?? ''}`.trim())
        .filter(Boolean)
    ));
    if (normalizedOwnerIds.length === 0) {
      return new Map();
    }

    const currentState = this.memoryDb.read();
    const currentTable = currentState[ASSETS_TABLE_NAME];
    const owners = normalizedOwnerIds.join('|');
    const seedToken = `${seedUsers.length}:${owners}`;
    if (this.lastSeedToken !== `${currentTable.ids.length}:${seedToken}`) {
      const next = this.mergeSeededRecords(currentTable, currentState[ASSET_REQUESTS_TABLE_NAME], normalizedOwnerIds, seedUsers);
      if (next.changed) {
        this.memoryDb.write(state => ({
          ...state,
          [ASSETS_TABLE_NAME]: next.assetsTable,
          [ASSET_REQUESTS_TABLE_NAME]: next.requestsTable
        }));
      }
      this.lastSeedToken = next.complete ? `${next.assetsTable.ids.length}:${seedToken}` : '';
    }

    const table = this.memoryDb.read()[ASSETS_TABLE_NAME];
    return new Map(normalizedOwnerIds.map(id => [
      id, SeedAssetBuilder.ownedAssets(table, id).sort((left, right) => right.updatedMs - left.updatedMs)
    ]));
  }

  private mergeSeededRecords(
    currentTable: AssetsRecordCollection,
    currentRequestsTable: AssetRequestsRecordCollection,
    ownerUserIds: readonly string[],
    allUsers: readonly WorkspaceUserRecord[]
  ): { assetsTable: AssetsRecordCollection; requestsTable: AssetRequestsRecordCollection; changed: boolean; complete: boolean } {
    const sampleCards = SeedAssetBuilder.buildSampleAssetCards(allUsers);
    const sampleCardById = new Map(sampleCards.map(card => [card.id, card]));
    const usersById = new Map(allUsers.map(user => [user.id, user]));
    const nextById = { ...currentTable.byId };
    const nextIdsByOwnerUserId = { ...currentTable.idsByOwnerUserId };
    const requestsById = { ...currentRequestsTable.byId };
    const idsByOwnerKey = { ...currentRequestsTable.idsByOwnerKey };
    const removed = new Set<string>();
    const replacedRequests = new Set<string>();
    const added: string[] = [];
    const addedRequests: string[] = [];
    let complete = true;
    let changed = false;
    const createdAt = UiDateUtils.shiftDate(
      new Date('2026-02-01T12:00:00.000Z'),
      SEED_SCHEDULE_REFERENCE_DATE,
      environment.bootstrapOffsetInDays
    );
    for (const ownerUserId of ownerUserIds) {
      const owner = usersById.get(ownerUserId);
      if (!owner) {
        complete = false;
        continue;
      }
      const templates = demoAssetTemplateIds(ownerUserId);
      const prefix = ownerUserId + ':';
      const ownerBucket = (currentTable.idsByOwnerUserId[ownerUserId] ?? []).filter(id => {
        if (!id.startsWith(prefix)) return true;
        const template = id.slice(prefix.length);
        if (!sampleCardById.has(template)) return true;
        // Only the fixtures in this owner's bucket are replaced on a seed upgrade.
        const key = assetRequestOwnerKey(id);
        const requests = idsByOwnerKey[key];
        if (requests) {
          for (const requestId of requests) {
            replacedRequests.add(requestId);
            delete requestsById[requestId];
          }
          idsByOwnerKey[key] = [];
        }
        if (templates.includes(template)) return true;
        removed.add(id);
        delete nextById[id];
        return false;
      });
      // Only the first five other people can be referenced by fixture requests.
      const members = allUsers.slice(0, 6).filter(user => user.id !== ownerUserId);
      const ownerCards = templates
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
        const requests = this.seedAssetRequests(id, seededCard, owner, members, createdAt);
        for (const request of requests) {
          requestsById[request.id] = request;
          addedRequests.push(request.id);
          (idsByOwnerKey[request.ownerKey] ??= []).unshift(request.id);
        }
        const existing = nextById[id];
        if (existing) {
          if (
            existing.title !== presentation.title
            || existing.subtitle !== presentation.subtitle
            || existing.category !== presentation.category
            || existing.details !== presentation.details
            || existing.imageUrl !== presentation.imageUrl
            || existing.visibility !== presentation.visibility
            || existing.status !== presentation.status
            || existing.statusBeforeSuppression !== null
          ) {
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
          routes: [...card.routes],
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
        added.push(id);
        ownerBucket.unshift(id);
      }
      nextIdsByOwnerUserId[ownerUserId] = ownerBucket;
    }

    return {
      assetsTable: {
        byId: nextById,
        ids: added.reverse().concat(currentTable.ids.filter(id => !removed.has(id))),
        idsByOwnerUserId: nextIdsByOwnerUserId
      },
      requestsTable: {
        byId: requestsById,
        ids: addedRequests.reverse().concat(currentRequestsTable.ids.filter(id => !replacedRequests.has(id))),
        idsByOwnerKey
      },
      changed: changed || added.length > 0 || removed.size > 0 || addedRequests.length > 0 || replacedRequests.size > 0,
      complete
    };
  }

  private seedAssetRequests(
    assetId: string,
    card: SeedAssetTemplate,
    owner: WorkspaceUserRecord,
    members: readonly WorkspaceUserRecord[],
    anchorDate: Date
  ): AssetRequestRecord[] {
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
      ].filter(request => request !== null);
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
      ].filter(request => request !== null);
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
      ].filter(request => request !== null);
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
      ].filter(request => request !== null);
    }
    return [];
  }

  private seedAssetRequest(
    assetId: string,
    ownerUserId: string,
    card: SeedAssetTemplate,
    requestKey: string,
    user: WorkspaceUserRecord | undefined,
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
  ): AssetRequestRecord | null {
    if (!user) return null;
    const start = this.seedRequestDate(anchorDate, offsetDays, hour);
    const end = new Date(start.getTime() + Math.max(1, durationHours) * 60 * 60 * 1000);
    const requestedAtIso = UiDateUtils.addDays(start, -1).toISOString();
    const createdMs = start.getTime() - 24 * 60 * 60 * 1000;
    return {
      id: `${assetId}:${requestKey}`,
      assetId,
      ownerUserId,
      ownerKey: assetRequestOwnerKey(assetId),
      assetCapacity: card.type === AppConstants.ASSET_TYPE_SUPPLIES
        ? AssetCardBuilder.storedQuantityValue(card)
        : AssetCardBuilder.capacityValue(card),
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
        timeframe: `${UiDateUtils.shortMonthDayLabel(start)} ${UiDateUtils.clockTimeLabel(start)}`,
        startAtIso: start.toISOString(),
        endAtIso: end.toISOString(),
        quantity: options.quantity,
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
}
