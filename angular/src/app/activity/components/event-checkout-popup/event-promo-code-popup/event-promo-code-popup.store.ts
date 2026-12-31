import { Injectable, Type, signal } from '@angular/core';

export interface EventPromoCodeAddPopupState {
  ownerId: string;
  title: string;
  subtitle: string;
  zIndex: number;
  appliedPromoCodes: readonly string[];
  busy: boolean;
  validationErrorKey: string;
  validationError: string;
}

type EventPromoCodeAddPopupActionRequest =
  | { ownerId: string; kind: 'close'; event?: Event }
  | { ownerId: string; kind: 'verify'; code: string };

@Injectable({
  providedIn: 'root'
})
export class EventPromoCodePopupStore {
  private readonly addPopupRef = signal<EventPromoCodeAddPopupState | null>(null);
  private readonly addPopupComponentRef = signal<Type<unknown> | null>(null);
  private readonly addPopupLoadingRef = signal(false);
  private readonly addPopupActionRequestRef = signal<EventPromoCodeAddPopupActionRequest | null>(null);
  private addPopupLoadPromise: Promise<void> | null = null;

  readonly addPopup = this.addPopupRef.asReadonly();
  readonly addPopupComponent = this.addPopupComponentRef.asReadonly();
  readonly addPopupLoading = this.addPopupLoadingRef.asReadonly();
  readonly addPopupActionRequest = this.addPopupActionRequestRef.asReadonly();

  openAddPopup(popup: EventPromoCodeAddPopupState): void {
    this.addPopupActionRequestRef.set(null);
    this.addPopupRef.set(this.clonePopup(popup));
  }

  updateAddPopup(popup: EventPromoCodeAddPopupState): void {
    const current = this.addPopupRef();
    if (current?.ownerId !== popup.ownerId) {
      return;
    }
    this.addPopupRef.set(this.clonePopup(popup));
  }

  closeAddPopup(ownerId?: string): void {
    const current = this.addPopupRef();
    if (ownerId && current?.ownerId !== ownerId) {
      return;
    }
    this.addPopupActionRequestRef.set(null);
    this.addPopupRef.set(null);
  }

  requestAddPopupClose(ownerId: string, event?: Event): void {
    this.addPopupActionRequestRef.set({ ownerId, kind: 'close', event });
  }

  requestAddPopupVerification(ownerId: string, code: string): void {
    this.addPopupActionRequestRef.set({ ownerId, kind: 'verify', code });
  }

  async ensureAddPopupLoaded(): Promise<void> {
    if (this.addPopupComponentRef()) {
      return;
    }
    if (this.addPopupLoadPromise) {
      return this.addPopupLoadPromise;
    }

    this.addPopupLoadingRef.set(true);
    const loadPromise = import('./event-promo-code-add-popup.component')
      .then(module => {
        this.addPopupComponentRef.set(module.EventPromoCodeAddPopupComponent);
      })
      .finally(() => {
        this.addPopupLoadingRef.set(false);
        this.addPopupLoadPromise = null;
      });
    this.addPopupLoadPromise = loadPromise;
    return loadPromise;
  }

  private clonePopup(popup: EventPromoCodeAddPopupState): EventPromoCodeAddPopupState {
    return {
      ...popup,
      appliedPromoCodes: [...popup.appliedPromoCodes]
    };
  }
}
