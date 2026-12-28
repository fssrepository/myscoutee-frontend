import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { ChangeDetectorRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { DialogStore } from '@fssrepository/myscoutee-components';
import { ActivityResourcesService, AssetTicketsService, AssetsService, I18nService, ShareTokensService } from '../../../shared/core';
import * as AppConstants from '../../../shared/core/common/workspace-constants';
import type * as AssetContracts from '../../../shared/core/contracts/assets/asset.interface';
import type { UserDto } from '../../../shared/core/contracts/accounts/workspace-user.interface';

import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { AssetAvailabilityPopupStore } from '../../../shared/ui/context/stores/asset/asset-availability-popup.store';
import { AssetPopupStore } from '../../../shared/ui/context/stores/asset/asset-popup.store';
import { AssetStore } from '../../../shared/ui/context/stores/asset/asset.store';

import { SubEventResourcePopupStore } from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AssetPopupComponent } from './asset-popup.component';

describe('AssetPopupComponent ticket cache reactivity', () => {
  const activeUserId = signal('owner-1');
  const activeUserProfile = signal<UserDto | null>(null);
  const dbRevision = signal(0);
  const peekTicketCountByUser = vi.fn(() => {
    dbRevision();
    return 1;
  });
  const signalUserTicketBucketCount = vi.fn();
  const emitActivityResourceMemberDeltaSync = vi.fn();
  const patchUserCounterDeltas = vi.fn();
  const syncTickets = vi.fn();

  beforeEach(() => {
    activeUserId.set('owner-1');
    activeUserProfile.set(null);
    dbRevision.set(0);
    peekTicketCountByUser.mockClear();
    signalUserTicketBucketCount.mockClear();
    emitActivityResourceMemberDeltaSync.mockClear();
    patchUserCounterDeltas.mockClear();
    syncTickets.mockReset().mockResolvedValue({ upserts: [], removedIds: [], total: 0 });
    TestBed.configureTestingModule({
      providers: [
        AssetAvailabilityPopupStore,
        AssetPopupStore,
        AssetStore,
        SubEventResourcePopupStore,
        {
          provide: WorkspaceUserProfileStore,
          useValue: {
            activityMenuCounts: () => ({ rates: 2, chats: 3, events: 4, assets: 6 }),
            activeUserId: activeUserId.asReadonly(),
            activeUserProfile: () => activeUserProfile(),
            getActiveUserId: () => activeUserId(),
            getUserProfile: () => activeUserProfile()
          }
        },
        {
          provide: AppRuntimeStore,
          useValue: { isOnline: () => true }
        },
        {
          provide: ActivityStore,
          useValue: {
            getUserCounterOverrides: () => ({}),
            signalUserTicketBucketCount,
            emitActivityResourceMemberDeltaSync,
            patchUserCounterDeltas
          }
        },
        {
          provide: AssetsService,
          useValue: {
            peekOwnedAssetsByUser: () => [],
            queryOwnedAssetsByUser: async () => []
          }
        },
        {
          provide: AssetTicketsService,
          useValue: {
            peekTicketCountByUser,
            queryTicketPage: async () => ({ items: [], total: 0 }),
            syncTickets
          }
        },
        {
          provide: ShareTokensService,
          useValue: {}
        },
        {
          provide: DialogStore,
          useValue: {}
        },
        {
          provide: I18nService,
          useValue: {
            revision: () => 0,
            translateParams: (key: string, params: { count: number }) => key + ':' + params.count,
            translate: (value: string | null | undefined) => value ?? ''
          }
        },
        {
          provide: ActivityResourcesService,
          useValue: {}
        },
        {
          provide: ExplanationGuideService,
          useValue: {
            registerContext: () => vi.fn()
          }
        },
        {
          provide: ChangeDetectorRef,
          useValue: { markForCheck: vi.fn() }
        }
      ]
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('opens tickets independently with date order and scanning only', () => {
    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent());
    TestBed.inject(AssetStore).openAssetPopup(AppConstants.ASSET_FILTER_TICKET);
    const popup = (component as any).assetPopupModel();
    expect(popup.title).toBe('ticket');
    expect(popup.subtitle).toBe('asset.ticket.events.many:0');
    expect(popup.headerControls).toMatchObject([
      { id: 'ticket-order', trigger: { palette: 'blue' } },
      { id: 'ticket-scan', palette: 'red', compactOnMobile: true }
    ]);
    expect(popup.toolbarControls).toEqual([]);
  });

  it('does not reset a scanner result when the local ticket cache changes', () => {
    const assetStore = TestBed.inject(AssetStore);
    const popupStore = TestBed.inject(AssetPopupStore);
    assetStore.activeOwnerUserIdRef.set(activeUserId());
    TestBed.runInInjectionContext(() => new AssetPopupComponent());
    TestBed.tick();

    assetStore.openAssetPopup(AppConstants.ASSET_FILTER_TICKET);
    TestBed.tick();
    expect(peekTicketCountByUser).toHaveBeenCalledOnce();

    popupStore.openTicketScanner();
    popupStore.applyTicketScannerValid(scanPayload());
    dbRevision.update(value => value + 1);
    TestBed.tick();

    expect(peekTicketCountByUser).toHaveBeenCalledOnce();
    expect(popupStore.ticketScanMode()).toBe('ticketScanner');
    expect(popupStore.ticketScannerState()).toBe('valid');
    expect(popupStore.ticketScannerResult()?.holderUserId).toBe('holder-1');
  });

  it('uses the shared activity signal for the completed 30-second Ticket poll result', () => {
    activeUserProfile.set({ id: 'owner-1', activities: { tickets: 1 } } as UserDto);
    const popupStore = TestBed.inject(AssetPopupStore);
    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent());

    expect((component as any).ticketSmartListConfig.pollIntervalMs).toBe(30_000);

    (component as any).onTicketSmartListStateChange({
      items: [],
      total: 2,
      initialLoading: false,
      loading: false,
      query: {
        filters: {
          userId: 'owner-1',
          order: 'upcoming'
        }
      }
    });

    expect(popupStore.ticketTotalCountRef()).toBe(2);
    expect(signalUserTicketBucketCount).toHaveBeenCalledWith(
      'owner-1',
      2,
      activeUserProfile()!.activities
    );
  });

  it('does not expose manager role actions for an accepted Borrow request', () => {
    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent());
    const request: AssetContracts.AssetMemberRequestDTO = {
      id: 'borrow-request-1',
      userId: 'borrower-1',
      name: 'Borrower',
      initials: 'BO',
      gender: 'woman',
      status: 'accepted',
      note: 'Borrow request approved by the owner.',
      requestKind: 'borrow',
      requestedAtIso: '2026-09-07T06:00:00.000Z',
      booking: {
        eventId: 'event-1',
        subEventId: 'sub-event-1',
        quantity: 1
      },
      menuActions: ['makeManager', 'revokeManager']
    };

    expect((component as any).supplyRequestMenuActions(request)).toEqual([]);
  });

  it('retains the generic manager action outside a scoped Borrow request', () => {
    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent());
    const request: AssetContracts.AssetMemberRequestDTO = {
      id: 'generic-request-1',
      userId: 'member-1',
      name: 'Member',
      initials: 'ME',
      gender: 'woman',
      status: 'accepted',
      note: '',
      requestKind: 'manual',
      requestedAtIso: '2026-09-07T06:00:00.000Z',
      booking: null,
      menuActions: ['makeManager']
    };

    expect((component as any).supplyRequestMenuActions(request)).toEqual(['makeManager']);
  });

  it('uses the existing SmartList delta contract for Ticket polling without changing SmartList core paging', async () => {
    const row = ticketRow();
    syncTickets.mockResolvedValue({
      upserts: [row],
      removedIds: ['events:removed-event'],
      total: 1
    });
    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent());
    const config = (component as any).ticketSmartListConfig;

    const result = await firstValueFrom(config.pollDelta.load({
      page: 0,
      pageSize: 6,
      filters: { userId: 'owner-1', order: 'upcoming' }
    }, {
      knownItems: [
        { id: 'events:removed-event', revision: 'old-revision' },
        { id: 'events:event-1', revision: 'same-revision' }
      ],
      loadedTail: {
        id: 'events:event-1',
        position: '2030-04-18T19:00:00.000Z'
      }
    }));

    expect(syncTickets).toHaveBeenCalledWith({
      userId: 'owner-1',
      order: 'upcoming',
      limit: 6,
      knownItems: [
        { id: 'events:removed-event', revision: 'old-revision' },
        { id: 'events:event-1', revision: 'same-revision' }
      ],
      loadedTail: {
        id: 'events:event-1',
        dateIso: '2030-04-18T19:00:00.000Z'
      }
    }, undefined);
    expect(result).toEqual({
      upserts: [row],
      removedIds: ['events:removed-event'],
      total: 1
    });
    expect(config.cacheable.identity(row, 0, {})).toBe('events:event-1');
  });

  it('shows a category-wide compact mobile Pending toggle before Add and filters assets with pending requests', async () => {
    activeUserProfile.set({
      id: 'owner-1',
      activities: {
        asset: {
          all: 6, cars: 1, accommodation: 2, supplies: 3, tickets: 4,
          carsPending: 2,
          accommodationPending: 2,
          suppliesPending: 2
        }
      }
    } as UserDto);
    const assetStore = TestBed.inject(AssetStore);
    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent());
    TestBed.tick();
    await Promise.resolve();
    const types = [
      AppConstants.ASSET_TYPE_TRANSPORT,
      AppConstants.ASSET_TYPE_ACCOMMODATION,
      AppConstants.ASSET_TYPE_SUPPLIES
    ];
    assetStore.applyAssetCards(types.flatMap((type, index) => [
      ownedAsset(`pending-${index}`, type, [
        ownedAssetRequest(`request-${index}-1`, 'pending'),
        ownedAssetRequest(`request-${index}-2`, 'pending')
      ]),
      ownedAsset(`clear-${index}`, type, [ownedAssetRequest(`accepted-${index}`, 'accepted')])
    ]), { reloadList: false });
    assetStore.openAssetPopup(AppConstants.ASSET_TYPE_TRANSPORT);

    const controls = (component as any).assetPopupToolbarControls();

    expect(controls.map((control: { id: string }) => control.id)).toEqual([
      'primary', 'asset-filter', 'asset-pending-only', 'asset-add'
    ]);
    expect(controls[0].trigger).toMatchObject({ label: 'assets', palette: 'teal', counter: { value: 6 } });
    expect(controls[0].items.at(-2)).toMatchObject({ label: 'events', palette: 'orange' });
    expect(controls[0].items.at(-1)).toMatchObject({ label: 'assets', palette: 'teal', counter: { value: 6 } });
    expect(controls[1].items).toMatchObject([
      { label: 'transport', counter: 1, palette: 'blue' },
      { label: 'accommodation', counter: 2, palette: 'green' },
      { label: 'supplies', counter: 3, counterTone: 'alert', icon: 'shopping_basket', palette: 'purple' }
    ]);
    expect((component as any).assetPopupHeaderControls()).toEqual([]);
    expect(controls[2]).toMatchObject({ id: 'asset-pending-only', kind: 'menu', menuKind: 'inline', items: [
      { kind: 'toggle', compactOnMobile: true, palette: 'rose', counter: 2, checked: false, showToggleIndicator: true }
    ] });
    for (const type of types) {
      expect((component as any).assetPendingRequestCount(type)).toBe(2);
    }

    (component as any).toggleAssetPendingOnly(new Event('click'));
    const page = await (component as any).loadOwnedAssetSmartListPage({
      page: 0,
      pageSize: 18,
      filters: {
        userId: 'owner-1',
        type: AppConstants.ASSET_TYPE_TRANSPORT,
        pendingOnly: true
      }
    });

    expect(page.total).toBe(1);
    expect(page.items.map((card: { id: string }) => card.id)).toEqual(['pending-0']);
  });

  it('publishes the exact outward pending delta when an Asset request is resolved', () => {
    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent());
    const request = ownedAssetRequest('request-1', 'pending');
    const previousCard = ownedAsset('transport-1', AppConstants.ASSET_TYPE_TRANSPORT, [request]);
    const savedCard = ownedAsset('transport-1', AppConstants.ASSET_TYPE_TRANSPORT, [
      { ...request, status: 'accepted' }
    ]);

    (component as any).emitResolvedAssetPendingDelta(previousCard, request, savedCard);

    expect(emitActivityResourceMemberDeltaSync).toHaveBeenCalledWith({
      ownerId: 'event-1',
      subEventId: 'subevent-1',
      assetId: 'transport-1',
      resourceType: AppConstants.ASSET_TYPE_TRANSPORT,
      pendingMemberDelta: -1
    });
    expect(patchUserCounterDeltas).toHaveBeenCalledWith(
      'owner-1',
      { asset: { carsPending: -1 } },
      {
        asset: {
          cars: 0,
          accommodation: 0,
          supplies: 0,
          tickets: 0,
          carsPending: 0,
          accommodationPending: 0,
          suppliesPending: 0
        }
      }
    );
  });

  it('publishes the saved main-event assignment metrics before closing the basket', () => {
    const user = {
      id: 'owner-1',
      name: 'Owner One',
      initials: 'OO',
      gender: 'man'
    } as UserDto;
    activeUserProfile.set(user);

    const assetStore = TestBed.inject(AssetStore);
    const resourceStore = TestBed.inject(SubEventResourcePopupStore);
    assetStore.setActiveOwnerUserId(user.id);
    assetStore.applyAssetCards([{
      id: 'transport-1',
      type: AppConstants.ASSET_TYPE_TRANSPORT,
      title: 'Main Event Transport',
      subtitle: '',
      city: 'Austin',
      capacityTotal: 4,
      quantity: 1,
      description: '',
      imageUrl: '',
      ownerUserId: user.id,
      requests: []
    }], { reloadList: false });
    resourceStore.popupContextRef.set({
      origin: 'subEventResource',
      ownerId: 'event-1',
      assetOwnerUserId: user.id,
      parentTitle: 'Main Event',
      subEvent: {
        id: 'main-event:event-1',
        name: 'Main Event',
        runtimeKind: 'MAIN_EVENT',
        carsAccepted: 0,
        carsPending: 0,
        carsCapacityMin: 0,
        carsCapacityMax: 0
      },
      fallbackCardsByType: {}
    } as any);

    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent());
    const savedState = {
      ownerId: 'event-1',
      subEventId: 'main-event:event-1',
      assetOwnerUserId: user.id,
      assetAssignmentIds: { Transport: ['transport-1'] },
      assetSettingsByType: {
        Transport: {
          'transport-1': {
            capacityMin: 0,
            capacityMax: 4,
            quantity: 1,
            addedByUserId: user.id,
            routeEnabled: false,
            routes: []
          }
        }
      },
      supplyContributionEntriesByAssetId: {},
      fallbackAssetCardsByType: {},
      resourceMetricsByType: {
        Transport: {
          accepted: 1,
          pending: 1,
          capacityMin: 0,
          capacityMax: 4
        }
      }
    };
    (component as any).applyPersistedPopupState(savedState);
    (component as any).syncPopupSubEventMetrics(false, savedState);

    expect(resourceStore.subEventResourceMetricsUpdate()).toMatchObject({
      ownerId: 'event-1',
      subEventId: 'main-event:event-1',
      subEvent: {
        runtimeKind: 'MAIN_EVENT',
        carsAccepted: 1,
        carsPending: 1,
        carsCapacityMin: 0,
        carsCapacityMax: 4
      }
    });
  });
});

function ticketRow(): AssetContracts.AssetTicketDTO {
  return {
    id: 'event-1',
    revision: 'new-revision',
    scanCode: 'TKT-code',
    holderUserId: 'owner-1',
    usedAtIso: null,
    type: 'events',
    status: 'A',
    title: 'Evening event',
    subtitle: 'Main hall',
    detail: 'Tonight',
    dateIso: '2030-04-18T19:00:00.000Z'
  };
}

function scanPayload(): AssetContracts.TicketScanPayloadDTO {
  return {
    code: 'TKT-code',
    holderUserId: 'holder-1',
    holderName: 'Ticket Holder',
    holderAge: 30,
    holderCity: 'Budapest',
    holderRole: 'Member',
    eventId: 'event-1',
    eventTitle: 'Evening event',
    eventSubtitle: 'Main hall',
    eventTimeframe: 'Tonight',
    eventDateLabel: 'Tonight',
    issuedAtIso: '2030-04-18T19:00:00.000Z',
    usedAtIso: '2030-04-18T18:45:00.000Z'
  };
}

function ownedAssetRequest(id: string, status: 'pending' | 'accepted'): any {
  return {
    id,
    userId: 'borrower-1',
    name: 'Borrower One',
    initials: 'BO',
    gender: 'man',
    status,
    note: '',
    requestKind: 'borrow',
    requestedAtIso: '2030-04-18T18:00:00.000Z',
    booking: {
      eventId: 'event-1',
      subEventId: 'subevent-1',
      quantity: 1,
      acceptedPolicyIds: []
    },
    menuActions: []
  };
}

function ownedAsset(id: string, type: AppConstants.AssetType, requests: any[]): any {
  return {
    id,
    type,
    title: id,
    subtitle: '',
    city: 'Austin',
    capacityTotal: 3,
    quantity: 3,
    description: '',
    imageUrl: '',
    ownerUserId: 'owner-1',
    requests
  };
}
