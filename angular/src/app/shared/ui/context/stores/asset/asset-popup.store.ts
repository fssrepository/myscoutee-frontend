import { POPUP_ADAPTERS, POPUP_ADAPTER } from '../../popup-adapter-loaders';
import { Injectable, Type, computed, signal, inject } from '@angular/core';

import type * as AssetContracts from '../../../../core/contracts/assets/asset.interface';

export type AssetTicketScanMode = 'ticketCode' | 'ticketScanner';
export type AssetTicketScannerState = 'idle' | 'reading' | 'validating' | 'valid' | 'invalid' | 'error';

@Injectable({
  providedIn: 'root'
})
export class AssetPopupStore {
  private readonly popupAdapters = inject(POPUP_ADAPTERS);
  readonly primaryVisibleRef = signal(false);
  readonly stackedVisibleRef = signal(false);
  readonly basketVisibleRef = signal(false);
  readonly ticketScanModeRef = signal<AssetTicketScanMode | null>(null);
  readonly ticketRowsRef = signal<AssetContracts.AssetTicketDTO[]>([]);
  readonly ticketTotalCountRef = signal(0);
  readonly ticketDateOrderRef = signal<'upcoming' | 'past'>('upcoming');
  readonly selectedTicketRowRef = signal<AssetContracts.AssetTicketDTO | null>(null);
  readonly selectedTicketCodeValueRef = signal('');
  readonly ticketScannerStateRef = signal<AssetTicketScannerState>('idle');
  readonly ticketScannerResultRef = signal<AssetContracts.TicketScanPayloadDTO | null>(null);
  readonly ticketScannerReasonRef = signal<AssetContracts.AssetTicketValidationReason | null>(null);
  private readonly assetPopupComponentRef = signal<Type<unknown> | null>(null);
  private readonly assetMemberPickerPopupComponentRef = signal<Type<unknown> | null>(null);

  readonly visible = computed(() =>
    this.primaryVisibleRef()
    || this.stackedVisibleRef()
    || this.basketVisibleRef()
    || this.ticketScanModeRef() !== null
  );
  readonly ticketScanMode = this.ticketScanModeRef.asReadonly();
  readonly selectedTicketRow = this.selectedTicketRowRef.asReadonly();
  readonly ticketScannerState = this.ticketScannerStateRef.asReadonly();
  readonly ticketScannerResult = this.ticketScannerResultRef.asReadonly();
  readonly ticketScannerReason = this.ticketScannerReasonRef.asReadonly();
  readonly ticketDateOrder = this.ticketDateOrderRef.asReadonly();
  readonly assetPopupComponent = this.assetPopupComponentRef.asReadonly();
  readonly assetMemberPickerPopupComponent = this.assetMemberPickerPopupComponentRef.asReadonly();
  readonly ticketHeaderSummary = computed(() => {
    const count = this.ticketTotalCountRef();
    return count === 1 ? '1 ticketed event' : `${count} ticketed events`;
  });
  readonly ticketDateOrderLabel = computed(() => this.ticketDateOrderRef() === 'upcoming' ? 'Upcoming' : 'Past');
  readonly ticketDateOrderIcon = computed(() => this.ticketDateOrderRef() === 'upcoming' ? 'schedule' : 'history');

  prepareTicketPopupOpen(totalCount: number): void {
    this.ticketRowsRef.set([]);
    this.ticketTotalCountRef.set(this.normalizedCount(totalCount));
    this.clearTicketSelection();
  }

  resetTicketState(): void {
    this.ticketRowsRef.set([]);
    this.ticketTotalCountRef.set(0);
    this.clearTicketSelection();
  }

  selectTicketDateOrder(order: 'upcoming' | 'past', totalCount: number): boolean {
    if (this.ticketDateOrderRef() === order) {
      return false;
    }
    this.ticketDateOrderRef.set(order);
    this.ticketRowsRef.set([]);
    this.ticketTotalCountRef.set(this.normalizedCount(totalCount));
    return true;
  }

  updateTicketList(items: readonly AssetContracts.AssetTicketDTO[], total: number): void {
    const nextItems = [...items];
    this.ticketRowsRef.set(nextItems);
    this.ticketTotalCountRef.set(this.normalizedCount(total));
    const selectedTicket = this.selectedTicketRowRef();
    if (!selectedTicket) {
      return;
    }
    const selectedTicketKey = this.ticketIdentity(selectedTicket);
    const nextSelectedTicket = nextItems.find(item => this.ticketIdentity(item) === selectedTicketKey);
    if (nextSelectedTicket) {
      this.selectedTicketRowRef.set(nextSelectedTicket);
      this.selectedTicketCodeValueRef.set(nextSelectedTicket.scanCode.trim());
    }
  }

  openTicketCode(row: AssetContracts.AssetTicketDTO, scanCode: string): void {
    this.selectedTicketRowRef.set(row);
    this.selectedTicketCodeValueRef.set(scanCode.trim());
    this.ticketScannerResultRef.set(null);
    this.ticketScannerReasonRef.set(null);
    this.ticketScannerStateRef.set('idle');
    this.ticketScanModeRef.set('ticketCode');
  }

  openTicketScanner(): void {
    this.ticketScannerStateRef.set('reading');
    this.ticketScannerResultRef.set(null);
    this.ticketScannerReasonRef.set(null);
    this.ticketScanModeRef.set('ticketScanner');
  }

  closeTicketScan(): void {
    this.clearTicketSelection();
  }

  retryTicketScanner(): void {
    this.ticketScannerStateRef.set('reading');
    this.ticketScannerResultRef.set(null);
    this.ticketScannerReasonRef.set(null);
  }

  pauseTicketScanner(): void {
    if (this.ticketScannerStateRef() === 'reading') {
      this.ticketScannerStateRef.set('idle');
    }
  }

  applyTicketScannerValidating(): void {
    this.ticketScannerResultRef.set(null);
    this.ticketScannerReasonRef.set(null);
    this.ticketScannerStateRef.set('validating');
  }

  applyTicketScannerValid(ticket: AssetContracts.TicketScanPayloadDTO): void {
    this.ticketScannerResultRef.set(ticket);
    this.ticketScannerReasonRef.set('valid');
    this.ticketScannerStateRef.set('valid');
  }

  applyTicketScannerInvalid(reason: Exclude<AssetContracts.AssetTicketValidationReason, 'valid'>): void {
    this.ticketScannerResultRef.set(null);
    this.ticketScannerReasonRef.set(reason);
    this.ticketScannerStateRef.set('invalid');
  }

  applyTicketScannerError(): void {
    this.ticketScannerResultRef.set(null);
    this.ticketScannerReasonRef.set(null);
    this.ticketScannerStateRef.set('error');
  }

  async ensureAssetPopupLoaded(): Promise<void> {
    if (this.assetPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.ASSET_POPUP);
    this.assetPopupComponentRef.set(module.AssetPopupComponent);
  }

  async ensureAssetMemberPickerPopupLoaded(): Promise<void> {
    if (this.assetMemberPickerPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.ASSET_MEMBER_PICKER_POPUP);
    this.assetMemberPickerPopupComponentRef.set(module.AssetMemberPickerPopupComponent);
  }

  private clearTicketSelection(): void {
    this.selectedTicketRowRef.set(null);
    this.selectedTicketCodeValueRef.set('');
    this.ticketScannerStateRef.set('idle');
    this.ticketScannerResultRef.set(null);
    this.ticketScannerReasonRef.set(null);
    this.ticketScanModeRef.set(null);
  }

  private normalizedCount(value: number): number {
    return Math.max(0, Math.trunc(Number(value) || 0));
  }

  private ticketIdentity(ticket: AssetContracts.AssetTicketDTO): string {
    return `${ticket.type}:${ticket.id}:${ticket.holderUserId}`;
  }
}
