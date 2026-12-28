import { Injectable, signal } from '@angular/core';

import type { EventCheckoutBasket, EventCheckoutSelection, EventInvitationContextDTO } from '../../../../core/contracts/common/activity.interface';
import type { ActivityEventRecord } from '../../../../core/contracts/common/activity.interface';
import type { ActivityPendingReason } from '../../../../core/common/workspace-constants';
import type { SavedPaymentMethodDto } from '../../../../core/contracts/payments/payment-method.interface';
import type { EventPaymentStatusTone } from './event-editor-popup.store';

export interface EventCheckoutDialogConfig {
  mode: 'join' | 'invitation';
  userId: string;
  record: ActivityEventRecord;
  loading?: boolean;
  requiresApprovalBeforePayment?: boolean;
  approvalGranted?: boolean;
  pendingReason?: ActivityPendingReason;
  title?: string | null;
  subtitle?: string | null;
  confirmLabel?: string | null;
  busyConfirmLabel?: string | null;
  allowBackdropClose?: boolean;
  allowEscapeClose?: boolean;
  readOnlySummary?: boolean;
  invitationContext?: EventInvitationContextDTO;
  preloadedCheckoutBasket?: EventCheckoutBasket | null;
  paymentMethod?: SavedPaymentMethodDto | null;
  paymentProvider?: string | null;
  paymentStatusLabel?: string | null;
  paymentStatusTone?: EventPaymentStatusTone | null;
  paymentNote?: string | null;
  failureMessage?: string | null;
  onSubmit: (selection: EventCheckoutSelection) => void | Promise<void>;
}

export interface EventCheckoutDialogState {
  id: number;
  mode: 'join' | 'invitation';
  userId: string;
  record: ActivityEventRecord;
  loading: boolean;
  requiresApprovalBeforePayment: boolean;
  approvalGranted: boolean;
  pendingReason: ActivityPendingReason;
  title: string;
  subtitle: string;
  confirmLabel: string;
  busyConfirmLabel: string;
  allowBackdropClose: boolean;
  allowEscapeClose: boolean;
  readOnlySummary: boolean;
  invitationContext?: EventInvitationContextDTO;
  hasPreloadedCheckoutBasket: boolean;
  preloadedCheckoutBasket: EventCheckoutBasket | null;
  paymentMethod: SavedPaymentMethodDto | null;
  paymentProvider: string;
  paymentStatusLabel: string;
  paymentStatusTone: EventPaymentStatusTone;
  paymentNote: string;
  failureMessage: string;
  onSubmit: (selection: EventCheckoutSelection) => void | Promise<void>;
}

@Injectable({
  providedIn: 'root'
})
export class EventCheckoutDialogStore {
  private readonly stateRef = signal<EventCheckoutDialogState | null>(null);
  private nextId = 0;

  readonly dialog = this.stateRef.asReadonly();

  open(config: EventCheckoutDialogConfig): EventCheckoutDialogState | null {
    const trimmedUserId = config.userId.trim();
    if (!trimmedUserId) {
      return null;
    }

    const state = this.buildState(++this.nextId, config, trimmedUserId);
    this.stateRef.set(state);
    return state;
  }

  update(id: number | null | undefined, config: EventCheckoutDialogConfig): EventCheckoutDialogState | null {
    const current = this.stateRef();
    const trimmedUserId = config.userId.trim();
    if (id == null || current?.id !== id || !trimmedUserId) {
      return null;
    }

    const state = this.buildState(current.id, config, trimmedUserId);
    this.stateRef.set(state);
    return state;
  }

  private buildState(
    id: number,
    config: EventCheckoutDialogConfig,
    trimmedUserId: string
  ): EventCheckoutDialogState {
    return {
      id,
      mode: config.mode,
      userId: trimmedUserId,
      record: config.record,
      loading: config.loading === true,
      requiresApprovalBeforePayment: config.requiresApprovalBeforePayment === true,
      approvalGranted: config.approvalGranted === true,
      pendingReason: config.pendingReason === 'waitlist'
        ? 'waitlist'
        : config.pendingReason === 'approval'
          ? 'approval'
          : null,
      title: config.title?.trim() || (config.mode === 'invitation' ? 'accept.invitation' : 'join.event'),
      subtitle: config.subtitle?.trim() || config.record.title,
      confirmLabel: config.confirmLabel?.trim() || 'confirm',
      busyConfirmLabel: config.busyConfirmLabel?.trim() || 'working',
      allowBackdropClose: config.allowBackdropClose !== false,
      allowEscapeClose: config.allowEscapeClose !== false,
      readOnlySummary: config.readOnlySummary === true,
      invitationContext: config.invitationContext,
      hasPreloadedCheckoutBasket: Object.prototype.hasOwnProperty.call(config, 'preloadedCheckoutBasket'),
      preloadedCheckoutBasket: config.preloadedCheckoutBasket ?? null,
      paymentMethod: config.paymentMethod ? { ...config.paymentMethod } : null,
      paymentProvider: config.paymentProvider?.trim().toLowerCase() || '',
      paymentStatusLabel: config.paymentStatusLabel?.trim() || '',
      paymentStatusTone: config.paymentStatusTone === 'success'
        || config.paymentStatusTone === 'danger'
        || config.paymentStatusTone === 'refund'
        ? config.paymentStatusTone
        : 'neutral',
      paymentNote: config.paymentNote?.trim() || '',
      failureMessage: config.failureMessage?.trim() || 'Unable to complete checkout.',
      onSubmit: config.onSubmit
    };
  }

  isCurrent(id: number | null | undefined): boolean {
    return id != null && this.stateRef()?.id === id;
  }

  close(): void {
    this.stateRef.set(null);
  }
}
