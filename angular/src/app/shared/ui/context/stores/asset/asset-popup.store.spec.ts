import { TestBed } from '@angular/core/testing';
import { AssetPopupStore } from './asset-popup.store';

import type * as AssetContracts from '../../../../core/contracts/assets/asset.interface';

describe('AssetPopupStore ticket validation state', () => {
  it('only keeps attendee details for a valid server response without changing the organizer ticket list', () => {
    const store = TestBed.runInInjectionContext(() => new AssetPopupStore());
    const original = ticketRow();
    store.openTicketCode(original, original.scanCode);
    store.updateTicketList(1);
    store.openTicketScanner();
    store.applyTicketScannerValidating();

    store.applyTicketScannerValid(scanPayload());

    expect(store.ticketScannerState()).toBe('valid');
    expect(store.ticketScannerResult()?.holderUserId).toBe('holder-1');
    expect(store.selectedTicketRow()).toBe(original);
    expect(original.usedAtIso).toBeNull();
  });

  it('clears attendee details for invalid and transport-error states', () => {
    const store = TestBed.runInInjectionContext(() => new AssetPopupStore());
    store.openTicketScanner();
    store.applyTicketScannerValid(scanPayload());

    store.applyTicketScannerInvalid('already_used');
    expect(store.ticketScannerState()).toBe('invalid');
    expect(store.ticketScannerReason()).toBe('already_used');
    expect(store.ticketScannerResult()).toBeNull();

    store.applyTicketScannerError();
    expect(store.ticketScannerState()).toBe('error');
    expect(store.ticketScannerReason()).toBeNull();
    expect(store.ticketScannerResult()).toBeNull();
  });

  it('retains the order on reopening and tracks visibility of all popup layers', () => {
    const store = TestBed.inject(AssetPopupStore);
    expect(store.visible()).toBe(false);
    store.prepareTicketPopupOpen(NaN);
    expect(store.ticketTotalCountRef()).toBe(0);
    expect(store.ticketDateOrderIcon()).toBe('schedule');
    expect(store.selectTicketDateOrder('upcoming', 5)).toBe(false);
    expect(store.ticketTotalCountRef()).toBe(0);
    store.selectTicketDateOrder('past', 2);
    store.resetTicketState();
    expect(store.ticketDateOrderIcon()).toBe('history');
    for (const layer of [store.primaryVisibleRef, store.stackedVisibleRef, store.basketVisibleRef]) {
      layer.set(true);
      expect(store.visible()).toBe(true);
      layer.set(false);
    }
    store.openTicketScanner();
    expect(store.visible()).toBe(true);
    store.applyTicketScannerValidating();
    store.pauseTicketScanner();
    expect(store.ticketScannerState()).toBe('validating');
    store.closeTicketScan();
    expect(store.visible()).toBe(false);
  });

  it('loads the asset popup once and reuses the loaded component', async () => {
    const store = TestBed.inject(AssetPopupStore);
    const load = vi.spyOn(store['popupAdapters'], 'load');
    await store.ensureAssetPopupLoaded();
    await store.ensureAssetPopupLoaded();
    expect(load).toHaveBeenCalledOnce();
    expect(store.assetPopupComponent()).toBeTruthy();
  });

  it('pauses only an active scanner and keeps camera restart explicit', () => {
    const store = TestBed.runInInjectionContext(() => new AssetPopupStore());
    store.openTicketScanner();

    store.pauseTicketScanner();
    expect(store.ticketScannerState()).toBe('idle');

    store.retryTicketScanner();
    expect(store.ticketScannerState()).toBe('reading');
    expect(store.ticketScannerResult()).toBeNull();
    expect(store.ticketScannerReason()).toBeNull();
  });

  it('keeps an open ticket popup in sync with the polled ticket row', () => {
    const store = TestBed.runInInjectionContext(() => new AssetPopupStore());
    const original = ticketRow();
    const refreshed = {
      ...original,
      usedAtIso: '2030-04-18T18:45:00.000Z'
    };
    store.openTicketCode(original, original.scanCode);

    store.updateTicketList(1, refreshed);

    expect(store.selectedTicketRow()).toBe(refreshed);
    expect(store.selectedTicketRow()?.usedAtIso).toBe('2030-04-18T18:45:00.000Z');
    expect(store.selectedTicketCodeValueRef()).toBe(original.scanCode);
    expect(store.ticketScanMode()).toBe('ticketCode');
  });
});

function ticketRow(): AssetContracts.AssetTicketDTO {
  return {
    id: 'event-1',
    scanCode: 'TKT-code',
    holderUserId: 'holder-1',
    usedAtIso: null,
    type: 'events',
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
