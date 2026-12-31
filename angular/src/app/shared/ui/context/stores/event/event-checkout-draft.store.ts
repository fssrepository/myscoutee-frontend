import { ActivityEventDetailDTO } from '../../../../core/contracts/common/activity.interface';
import { computed, Injectable, signal } from '@angular/core';

import type {
  ActivityEventRecord,
  EventCheckoutBasketItem,
  EventCheckoutLineItem,
  EventCheckoutPricingSummaryRow,
  EventCheckoutState
} from '../../../../core/contracts/common/activity.interface';
import type { ActivityPendingReason } from '../../../../core/common/workspace-constants';
import { APP_STORAGE_KEYS } from '../../../../core/common/product-storage';

export interface EventCheckoutDraft {
  userId: string;
  sourceId: string;
  eventTitle: string;
  eventTimeframe: string;
  slotSourceId: string | null;
  selectedDateKey: string | null;
  optionalSubEventIds: string[];
  acceptedPolicyIds: string[];
  appliedPromoCodes: string[];
  basketItems: EventCheckoutBasketItem[];
  pricingSummaryRows: EventCheckoutPricingSummaryRow[];
  checkoutState: EventCheckoutState;
  lineItems: EventCheckoutLineItem[];
  totalAmount: number;
  currency: string;
  checkoutSessionId: string | null;
  expiresAtIso: string | null;
  pendingReason: ActivityPendingReason;
  basketChanged?: boolean;
  updatedAtMs: number;
}

@Injectable({
  providedIn: 'root'
})
export class EventCheckoutDraftStore {
  private static readonly STORAGE_KEY = APP_STORAGE_KEYS.eventCheckoutDrafts;
  private readonly draftsRef = signal<Record<string, EventCheckoutDraft>>(this.readInitialDrafts());

  readonly drafts = this.draftsRef.asReadonly();

  read(userId: string, sourceId: string): EventCheckoutDraft | null {
    return this.draftsRef()[this.buildKey(userId, sourceId)] ?? null;
  }

  private readonly draftsByUser = computed(() => {
    const users = new Map<string, EventCheckoutDraft[]>();
    Object.values(this.draftsRef()).forEach(draft => {
      const group = users.get(draft.userId);
      if (group) group.push(draft);
      else users.set(draft.userId, [draft]);
    });
    users.forEach(group => group.sort((a, b) => b.updatedAtMs - a.updatedAtMs));
    return users;
  });

  listByUser(userId: string): readonly EventCheckoutDraft[] {
    return this.draftsByUser().get(userId.trim()) ?? [];
  }

  reconcileExpiredEventDrafts(
    userId: string,
    records: readonly Pick<ActivityEventRecord, 'id' | 'checkoutResultState'>[]
  ): void {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId || records.length === 0) {
      return;
    }
    const current = this.draftsRef();
    let next: Record<string, EventCheckoutDraft> | undefined;
    // The last occurrence in a page carries the current server state.
    const states = new Map<string, ActivityEventRecord['checkoutResultState']>();
    records.forEach(record => states.set(record.id, record.checkoutResultState));
    states.forEach((state, sourceId) => {
      if (state !== null && state !== 'succeeded' && state !== 'deleted') return;
      const key = this.buildKey(normalizedUserId, sourceId);
      if (!current[key]) return;
      next ??= { ...current };
      delete next[key];
    });
    if (next) this.persist(next);
  }

  save(draft: EventCheckoutDraft): void {
    const normalized = this.normalizeDraft(draft);
    if (!normalized) {
      return;
    }
    const key = this.buildKey(normalized.userId, normalized.sourceId);
    const next = {
      ...this.draftsRef(),
      [key]: normalized
    };
    this.persist(next);
  }

  clear(userId: string, sourceId: string): void {
    const key = this.buildKey(userId, sourceId);
    const current = this.draftsRef();
    if (!current[key]) {
      return;
    }
    const next = { ...current };
    delete next[key];
    this.persist(next);
  }

  private buildKey(userId: string, sourceId: string): string {
    return `${userId.trim()}::${sourceId.trim()}`;
  }

  private normalizeDraft(draft: EventCheckoutDraft | null | undefined): EventCheckoutDraft | null {
    const userId = draft?.userId?.trim() ?? '';
    const sourceId = draft?.sourceId?.trim() ?? '';
    if (!draft || !userId || !sourceId) {
      return null;
    }
    const { items, status, ...basket } = ActivityEventDetailDTO.cloneCheckoutBasket({
      ...draft, status: draft.checkoutState, items: draft.basketItems
    })!;
    const uniqueIds = (ids: readonly string[] | null | undefined) =>
      [...new Set((ids ?? []).map(id => id.trim()).filter(Boolean))];
    return {
      ...basket,
      eventTitle: draft.eventTitle?.trim() || 'Checkout draft',
      eventTimeframe: draft.eventTimeframe?.trim() || '',
      optionalSubEventIds: uniqueIds(draft.optionalSubEventIds),
      acceptedPolicyIds: uniqueIds(draft.acceptedPolicyIds),
      basketItems: items,
      checkoutState: status,
      pendingReason: draft.pendingReason === 'waitlist' || draft.pendingReason === 'approval' ? draft.pendingReason : null,
      basketChanged: draft.basketChanged === true,
      updatedAtMs: Math.max(0, Math.trunc(Number(draft.updatedAtMs) || Date.now()))
    };
  }

  private readInitialDrafts(): Record<string, EventCheckoutDraft> {
    const next: Record<string, EventCheckoutDraft> = {};
    if (typeof window === 'undefined') return next;
    try {
      const raw = window.localStorage.getItem(EventCheckoutDraftStore.STORAGE_KEY);
      if (!raw) return next;
      const parsed = JSON.parse(raw) as Record<string, EventCheckoutDraft>;
      Object.values(parsed).forEach(value => {
        try {
          const draft = this.normalizeDraft(value);
          if (draft) next[this.buildKey(draft.userId, draft.sourceId)] = draft;
        } catch {
          // A malformed legacy entry must not hide other bookings.
        }
      });
    } catch {
      // Continue with the in-memory store if the browser blocks storage or the JSON is invalid.
    }
    return next;
  }

  private persist(drafts: Record<string, EventCheckoutDraft>): void {
    this.draftsRef.set(drafts);
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(EventCheckoutDraftStore.STORAGE_KEY, JSON.stringify(drafts));
    } catch {
      // The current session can still use the in-memory drafts.
    }
  }
}
