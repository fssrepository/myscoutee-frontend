import { POPUP_ADAPTERS, POPUP_ADAPTER } from '../../popup-adapter-loaders';
import { Injectable, Type, signal, inject } from '@angular/core';

import type {
  ActivityEventRecord,
  EventCheckoutBasket,
  EventCheckoutSlotsQuery, EventCheckoutSlotsResult,
  EventCheckoutBasketItem
} from '../../../../core/contracts/common/activity.interface';

let slotDayFormatter: Intl.DateTimeFormat;

export function formatCheckoutSlotDate(date: Date): string {
  slotDayFormatter ??= new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return slotDayFormatter.format(date);
}

export type SlotPickerRecord = Pick<ActivityEventRecord, 'id' | 'title' | 'timeframe' | 'startAtIso' | 'endAtIso' | 'pricing' | 'upcomingSlots'>;
export interface EventCheckoutSlotPickerRequest {
  zIndex?: number;
  selectionAdapter?: {
    loadSlots(query: EventCheckoutSlotsQuery): Promise<EventCheckoutSlotsResult | null>;
    saveSlots(slotIds: string[]): Promise<void>;
  };
  userId: string;
  record: SlotPickerRecord;
  checkoutBasket?: EventCheckoutBasket | null;
  selectedDateKey?: string | null;
  checkoutSessionId?: string | null;
  onSave?: (basket: EventCheckoutBasket | null, items: readonly EventCheckoutBasketItem[]) => void | Promise<void>;
}

export interface EventCheckoutSlotPickerState extends EventCheckoutSlotPickerRequest {
  id: number;
  userId: string;
}

@Injectable({
  providedIn: 'root'
})
export class EventCheckoutSlotPickerStore {
  private readonly popupAdapters = inject(POPUP_ADAPTERS);
  private readonly stateRef = signal<EventCheckoutSlotPickerState | null>(null);
  private readonly slotPickerPopupComponentRef = signal<Type<unknown> | null>(null);
  private nextId = 0;

  readonly popup = this.stateRef.asReadonly();
  readonly slotPickerPopupComponent = this.slotPickerPopupComponentRef.asReadonly();

  open(request: EventCheckoutSlotPickerRequest): EventCheckoutSlotPickerState | null {
    const userId = request.userId?.trim();
    if (!userId || !request.record?.id?.trim()) {
      return null;
    }
    const state: EventCheckoutSlotPickerState = {
      ...request,
      id: ++this.nextId,
      userId
    };
    this.stateRef.set(state);
    void this.ensureSlotPickerPopupLoaded();
    return state;
  }

  close(): void {
    this.stateRef.set(null);
  }

  async ensureSlotPickerPopupLoaded(): Promise<void> {
    if (this.slotPickerPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.EVENT_CHECKOUT_SLOT_PICKER_POPUP);
    this.slotPickerPopupComponentRef.set(module.EventCheckoutSlotPickerPopupComponent);
  }
}
