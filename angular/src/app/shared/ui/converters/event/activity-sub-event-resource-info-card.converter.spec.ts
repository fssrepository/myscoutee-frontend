import { describe, expect, it, vi } from 'vitest';

import * as AppConstants from '../../../core/common/workspace-constants';
import type * as AppDTOs from '../../../core/contracts';
import { ActivitySubEventResourceInfoCardConverter } from './activity-sub-event-resource-info-card.converter';

describe('ActivitySubEventResourceInfoCardConverter member status changes', () => {
  it('keeps pending demand out of accepted occupancy until approval', () => {
    const pending = ActivitySubEventResourceInfoCardConverter.convert({
      ...resourceCard(),
      accepted: 0,
      pending: 1
    }, options([memberRequest()]));
    const accepted = ActivitySubEventResourceInfoCardConverter.convert({
      ...resourceCard(),
      accepted: 1,
      pending: 0
    }, options([{ ...memberRequest(), status: 'accepted' }]));

    expect(pending.mediaEnd).toMatchObject({ label: '0 / 4', pendingCount: 1 });
    expect(accepted.mediaEnd).toMatchObject({ label: '1 / 4', pendingCount: 0 });
  });

  it('shows the booking date range on a request-backed resource card', () => {
    const converted = ActivitySubEventResourceInfoCardConverter.convert({
      ...resourceCard(),
      sourceRequestId: 'request-1',
      bookingStartAtIso: '2026-09-08T08:00:00Z',
      bookingEndAtIso: '2026-09-15T08:00:00Z'
    }, options([memberRequest()]));

    expect(converted.metaRows).toHaveLength(2);
    expect(converted.metaRows?.[1]).toContain('Sep 8');
    expect(converted.metaRows?.[1]).toContain('Sep 15');
  });

  it('keeps a foreign Group resource card read-only', () => {
    const converted = ActivitySubEventResourceInfoCardConverter.convert(resourceCard(), {
      ...options([]),
      viewOnly: true
    });

    expect(converted.menuActions).toEqual(['viewAsset']);
  });

  it('keeps Leave off the resource card after a pending status transition', () => {
    const converted = ActivitySubEventResourceInfoCardConverter.convert(resourceCard(), {
      ...options([]),
      memberSyncByOwnerId: {
        'asset-1': {
          memberStatusChange: statusChange(null, 'pending', 1)
        }
      }
    });

    expect(converted.menuActions).not.toContain('leaveResource');
    expect(converted.menuActions).toContain('paymentSummary');
    expect(converted.menuActions).toContain('askAssetOwner');
    expect(converted.menuActions).not.toContain('askOrganizer');
    expect(converted.menuActions).not.toContain('joinResource');
  });

  it('offers only the resource-level Remove to the sole accepted borrowed-asset manager', () => {
    const converted = ActivitySubEventResourceInfoCardConverter.convert({
      ...resourceCard(),
      accepted: 1,
      pending: 0
    }, {
      ...options([{ ...memberRequest(), status: 'accepted' }]),
      activeUserId: 'viewer',
      assetSettingsByKey: {
        'subevent-1:Transport': {
          'asset-1': assignmentSettings('viewer')
        }
      }
    });

    expect(converted.menuActions).not.toContain('leaveResource');
    expect(converted.menuActions).toContain('removeAssignment');
  });

  it('keeps the resource-level Remove for the borrowed-asset manager when another member can take over', () => {
    const converted = ActivitySubEventResourceInfoCardConverter.convert({
      ...resourceCard(),
      accepted: 2,
      pending: 0
    }, {
      ...options([{ ...memberRequest(), status: 'accepted' }]),
      activeUserId: 'viewer',
      assetSettingsByKey: {
        'subevent-1:Transport': {
          'asset-1': assignmentSettings('viewer')
        }
      }
    });

    expect(converted.menuActions).not.toContain('leaveResource');
    expect(converted.menuActions).toContain('removeAssignment');
  });

  it('uses the card assignment manager when the viewer state still contains the previous manager', () => {
    const converted = ActivitySubEventResourceInfoCardConverter.convert({
      ...resourceCard(),
      assetManagerUserId: 'viewer'
    }, {
      ...options([{ ...memberRequest(), status: 'accepted' }]),
      activeUserId: 'viewer',
      assetSettingsByKey: {
        'subevent-1:Transport': {
          'asset-1': assignmentSettings('previous-manager')
        }
      }
    });

    expect(converted.menuActions).toContain('removeAssignment');
  });

  it('keeps Remove assignment for an owned manually assigned asset', () => {
    const converted = ActivitySubEventResourceInfoCardConverter.convert(resourceCard(), {
      ...options([]),
      activeUserId: 'viewer',
      context: {
        ...options([]).context,
        fallbackCardsByType: {
          [AppConstants.ASSET_TYPE_TRANSPORT]: [{
            id: 'asset-1',
            type: AppConstants.ASSET_TYPE_TRANSPORT,
            ownerUserId: 'viewer',
            requests: []
          }]
        }
      },
      assetSettingsByKey: {
        'subevent-1:Transport': {
          'asset-1': assignmentSettings('viewer')
        }
      }
    });

    expect(converted.menuActions).toContain('removeAssignment');
    expect(converted.menuActions).not.toContain('leaveResource');
  });

  it('derives the available menus from a deleted status transition over stale source data', () => {
    const staleRequest = memberRequest();
    const converted = ActivitySubEventResourceInfoCardConverter.convert(resourceCard(), {
      ...options([staleRequest]),
      memberSyncByOwnerId: {
        'asset-1': {
          memberStatusChange: statusChange('pending', 'deleted', -1)
        }
      }
    });

    expect(converted.menuActions).toContain('joinResource');
    expect(converted.menuActions).not.toContain('leaveResource');
    expect(converted.menuActions).not.toContain('paymentSummary');
  });

  it('does not apply a status transition from another sub-event', () => {
    const converted = ActivitySubEventResourceInfoCardConverter.convert(resourceCard(), {
      ...options([memberRequest()]),
      memberSyncByOwnerId: {
        'asset-1': {
          memberStatusChange: {
            ...statusChange('pending', 'deleted', -1),
            subEventId: 'subevent-2'
          }
        }
      }
    });

    expect(converted.menuActions).not.toContain('leaveResource');
    expect(converted.menuActions).not.toContain('joinResource');
  });

  it('treats a released former owner as a fresh user who can join the Group asset', () => {
    const converted = ActivitySubEventResourceInfoCardConverter.convert(resourceCard(), {
      ...options([]),
      activeUserId: 'manager',
      context: {
        ...options([]).context,
        fallbackCardsByType: {
          [AppConstants.ASSET_TYPE_TRANSPORT]: [{
            id: 'asset-1',
            type: AppConstants.ASSET_TYPE_TRANSPORT,
            ownerUserId: 'manager',
            ownerReleasedAtIso: '2026-09-03T09:00:00Z',
            requests: []
          }]
        }
      }
    });

    expect(converted.menuActions).toContain('joinResource');
    expect(converted.menuActions).not.toContain('removeAssignment');
  });

  it('converts an entire fallback list with one index and preserves the first matching owner and type', () => {
    const source = options([]).context.fallbackCardsByType.Transport[0];
    const cards = Array.from({ length: 300 }, (_, id) => ({ ...resourceCard(), sourceAssetId: String(id) }));
    const assets = cards.map(card => ({ ...source, id: card.sourceAssetId }));
    const each = vi.spyOn(assets, 'forEach');
    assets.push({ ...source, id: '299', ownerUserId: 'viewer' });
    const batch = ActivitySubEventResourceInfoCardConverter.convertList(cards, {
      ...options([]), context: { ...options([]).context, fallbackCardsByType: { Transport: assets } }
    });
    expect(each).toHaveBeenCalledOnce();
    expect(batch[299].menuActions).toContain('joinResource');
    expect(batch[299].menuActions).not.toContain('removeAssignment');
  });

  it('converts member and supply cards without map links or borrowed-asset actions', () => {
    const members = { ...resourceCard(), type: 'Members' as const, sourceAssetId: null, isMembers: true };
    const supplies = { ...resourceCard(), type: 'Supplies' as const };
    const [people, kits] = ActivitySubEventResourceInfoCardConverter.convertList([members, supplies], {
      groupLabel: 'Trip', ...options([]), eventCreatorUserId: 'organizer'
    });
    expect(people).toMatchObject({
      groupLabel: 'Trip', leadingIcon: { icon: 'groups' }, mediaStart: null,
      mediaEnd: { interactive: false, ariaLabel: 'event.resource.details.open.aria' }
    });
    expect(people.menuActions).toEqual(['viewAsset', 'askOrganizer', 'shareAsset', 'reportOrganizer']);
    expect(kits.mediaStart).toBeNull();
    expect(kits.menuActions).toEqual(['viewAsset', 'askAssetOwner', 'shareAsset', 'reportManager']);
    const empty = ActivitySubEventResourceInfoCardConverter.convert(members, {});
    expect(empty.menuActions).not.toContain('reportOrganizer');
  });

  it('keeps event and stage ownership separate from the manager action on indexed accommodation', () => {
    const room = { ...resourceCard(), type: 'Accommodation' as const, routes: [' ', 'Paris'] };
    const assetsByIdentity = new Map([['Accommodation:asset-1', { id: 'asset-1', type: room.type }]]);
    const [result] = ActivitySubEventResourceInfoCardConverter.convertList([room], {
      assetsByIdentity, activeUserId: 'viewer',
      context: { subEvent: { id: 'stage', createdByUserId: 'host' } as AppDTOs.SubEventDTO }
    });
    expect(result.mediaStart).toMatchObject({ ariaLabel: 'event.resource.accommodation.open.aria' });
    expect(result.menuActions).toContain('joinResource');
    expect(result.menuActions).toContain('reportManager');
    const legacy = { ...resourceCard(), ...JSON.parse('{"routes":null}') };
    expect(ActivitySubEventResourceInfoCardConverter.convert(legacy, {}).mediaStart).toBeNull();
    const transport = ActivitySubEventResourceInfoCardConverter.convert({ ...resourceCard(), routes: [null as any, 'Depot'] }, {
      assetsByIdentity: new Map(), ...options([])
    });
    expect(transport.mediaStart).toMatchObject({ ariaLabel: 'event.resource.route.open.aria' });
    expect(transport.menuActions).not.toContain('joinResource');
  });

  it('honors invite, borrow and manual requests independently and ignores status updates from another event', () => {
    const invite = { ...memberRequest(), requestKind: 'invite' as const };
    const ignored = [{ ...memberRequest(), requestKind: 'manual' as const }, { ...memberRequest(), userId: 'other' },
      { ...memberRequest(), booking: { subEventId: 'other' } }];
    const response = ActivitySubEventResourceInfoCardConverter.convert(resourceCard(), {
      ...options([...ignored, invite]),
      memberSyncByOwnerId: { 'asset-1': { memberStatusChange: { ...statusChange(null, 'accepted', 1), eventId: 'another' } } }
    });
    expect(response.menuActions).not.toContain('joinResource');
    expect(response.menuActions).not.toContain('paymentSummary');
    const borrowed = ActivitySubEventResourceInfoCardConverter.convert(resourceCard(), options([invite, memberRequest()]));
    expect(borrowed.menuActions).toContain('paymentSummary');
    expect(borrowed.menuActions).not.toContain('joinResource');
    const noViewer = ActivitySubEventResourceInfoCardConverter.convert(resourceCard(), {
      ...options([memberRequest()]), activeUserId: ''
    });
    expect(noViewer.menuActions).not.toContain('paymentSummary');
  });
});

function resourceCard(): AppDTOs.SubEventResourceCardDTO {
  return {
    id: 'subevent-asset-1',
    sourceAssetId: 'asset-1',
    type: AppConstants.ASSET_TYPE_TRANSPORT,
    title: 'Airport Shuttle',
    subtitle: 'Car',
    city: 'Seattle',
    details: '',
    imageUrl: '',
    sourceLink: '',
    routes: [],
    capacityTotal: 4,
    accepted: 1,
    pending: 0,
    isMembers: false
  };
}

function options(requests: AppDTOs.AssetMemberRequestDTO[]) {
  return {
    activeUserId: 'viewer',
    context: {
      ownerId: 'event-1',
      subEvent: {
        id: 'subevent-1'
      } as AppDTOs.SubEventDTO,
      fallbackCardsByType: {
        [AppConstants.ASSET_TYPE_TRANSPORT]: [{
          id: 'asset-1',
          type: AppConstants.ASSET_TYPE_TRANSPORT,
          ownerUserId: 'manager',
          requests
        }]
      }
    }
  };
}

function memberRequest(): AppDTOs.AssetMemberRequestDTO {
  return {
    id: 'request-1',
    userId: 'viewer',
    name: 'Viewer',
    initials: 'VW',
    gender: 'man',
    status: 'pending',
    note: '',
    requestKind: 'borrow',
    booking: {
      eventId: 'event-1',
      subEventId: 'subevent-1'
    }
  };
}

function statusChange(
  previousStatus: AppConstants.ActivityMemberStatus | null,
  status: AppConstants.ActivityMemberStatus,
  pendingMemberDelta: number
): AppDTOs.AssetMemberStatusChangeDTO {
  return {
    assetId: 'asset-1',
    eventId: 'event-1',
    subEventId: 'subevent-1',
    userId: 'viewer',
    previousStatus,
    status,
    acceptedMemberDelta: 0,
    pendingMemberDelta
  };
}

function assignmentSettings(addedByUserId: string): AppDTOs.SubEventAssignedAssetSettingsDTO {
  return {
    capacityMin: 0,
    capacityMax: 4,
    quantity: 1,
    addedByUserId,
    routeEnabled: false,
    routes: []
  };
}
