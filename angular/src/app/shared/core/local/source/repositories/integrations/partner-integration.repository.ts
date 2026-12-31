import { IntegrationRepository } from '@fssrepository/myscoutee-base/app/shared/core/local/source/repositories/integrations/integration.repository';
import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { IntegrationSettingsDto } from '../../../../contracts/integrations/affiliate.interface';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { type WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { cancellationRefund, type PricingCancellationPolicy } from '../../../../contracts/payments/pricing.interface';
import { isValidCashReceipt, type CashReceiptRequestDto, type PaymentHistoryItemDto, type PaymentRefundPreviewDto } from '../../../../contracts/payments/payment-method.interface';

interface PaymentEntry {
  payerId: string;
  id: string;
  payment: NonNullable<WorkspaceUserRecord['affiliatePayments']>[string];
}

export interface LocalPaymentRow {
  entry: PaymentEntry;
  id: string;
  direction: 'expense' | 'income';
  status: string;
  amount: number;
  createdAtIso: string;
  refundRequestStatus?: 'approved' | 'pending';
}

@Injectable({ providedIn: 'root' })
export class PartnerIntegrationRepository extends IntegrationRepository<WorkspaceUserRecord, WorkspaceMemorySchema> {
  protected readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  override settings(userId: string, baseUrl: string, admin = false): IntegrationSettingsDto {
    const settings = super.settings(userId, baseUrl, admin);
    let user = this.requireUser(userId);
    if (!admin && !user.affiliateCode) {
      const code = secureRandomUuid();
      this.memoryDb.write(state => ({ ...state, [USERS_TABLE_NAME]: {
        ...state[USERS_TABLE_NAME], byId: { ...state[USERS_TABLE_NAME].byId,
          [userId]: { ...state[USERS_TABLE_NAME].byId[userId], affiliateCode: code }
        }
      }}));
      user = this.requireUser(userId);
    }
    return {
      ...settings,
      affiliate: { url: `/entry?affiliate=${user.affiliateCode}`, registered: user.affiliateRegistrations?.length ?? 0, revenue: user.affiliateRevenue ?? { currencies: {}, purchases: 0, eventBookings: 0 } },
      participants: { registered: 0, imported: 0 }
    };
  }

  externalInvite(ownerUserId: string, ownerType: 'event' | 'community', entityId: string): {url: string} {
    const settings = this.settings(ownerUserId, '/api/integrations/v1');
    const owner = this.requireUser(ownerUserId);
    let invite = owner.externalInvites?.find(item => item.ownerType === ownerType && item.entityId === entityId);
    if (!invite) {
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      invite = {ownerType, entityId, token: btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''), createdAtIso: new Date().toISOString()};
      const next = invite;
      this.memoryDb.write(state => ({...state, [USERS_TABLE_NAME]: {...state[USERS_TABLE_NAME], byId: {
        ...state[USERS_TABLE_NAME].byId, [ownerUserId]: {...state[USERS_TABLE_NAME].byId[ownerUserId],
          externalInvites: [...(state[USERS_TABLE_NAME].byId[ownerUserId].externalInvites ?? []), next]}
      }}}));
    }
    return {url: `/game?${settings.affiliate.url.split('?')[1]}&partnerInvite=${invite.token}`};
  }

  findExternalInvite(token: string) {
    const users = this.memoryDb.read()[USERS_TABLE_NAME];
    for (const id of users.ids) {
      const owner = users.byId[id];
      if (owner.deletedAtIso) continue;
      const invite = owner.externalInvites?.find(item => item.token === token);
      if (invite) return {...invite, ownerUserId: id};
    }
    return null;
  }

  recordRegistration(userId: string, code: string | undefined): void {
    if (!code || !/^[a-f0-9-]{36}$/.test(code)) return;
    this.memoryDb.write(state => {
      const table = state[USERS_TABLE_NAME];
      const user = table.byId[userId];
      const ownerId = table.ids.find(id => table.byId[id].affiliateCode === code && !table.byId[id].deletedAtIso);
      const owner = ownerId && table.byId[ownerId];
      if (!user || !owner || owner.id === userId || user.affiliateReferrerUserId) return state;
      const registrations = owner.affiliateRegistrations ?? [];
      return { ...state, [USERS_TABLE_NAME]: { ...table, byId: { ...table.byId,
        [userId]: { ...user, affiliateReferrerUserId: owner.id },
        [owner.id]: { ...owner, affiliateRegistrations: registrations.some(item => item.userId === userId)
          ? registrations : [...registrations, { userId, registeredAtIso: new Date().toISOString() }] }
      }}};
    });
  }

  recordPayment(userId: string, paymentId: string, currency: string, amount: number, refunded = 0, eventBooking = true, sourceId?: string, recipientUserId?: string, bookingStartAtIso?: string, cancellationPolicy?: PricingCancellationPolicy, provider?: string): void {
    currency = currency.trim().toUpperCase();
    if (!paymentId || !/^[A-Z]{3}$/.test(currency) || !Number.isFinite(amount) || !Number.isFinite(refunded)) return;
    const grossMinor = Math.max(0, Math.round(amount * 100));
    const requestedRefundMinor = Math.max(0, Math.min(grossMinor, Math.round(refunded * 100)));
    this.memoryDb.write(state => {
      const table = { ...state[USERS_TABLE_NAME], byId: { ...state[USERS_TABLE_NAME].byId } };
      const payer = table.byId[userId];
      const previous = payer?.affiliatePayments?.[paymentId];
      const paymentProvider = previous?.provider ?? provider?.trim().toLowerCase() ?? 'dummy';
      const ownerId = ['cash','bank-transfer'].includes(paymentProvider) ? null : previous?.ownerId ?? payer?.affiliateReferrerUserId;
      const owner = ownerId ? table.byId[ownerId] : null;
      if (!payer || (previous && (previous.currency !== currency || previous.gross !== grossMinor / 100))) return state;
      const refundMinor = Math.max(requestedRefundMinor, Math.round((previous?.refunded ?? 0) * 100));
      const refundDelta = refundMinor / 100 - (previous?.refunded ?? 0);
      const nextPayment = {
        ...previous, provider: paymentProvider, ownerId: owner?.id ?? '', currency, gross: grossMinor / 100,
        refunded: refundMinor / 100, eventBooking, sourceId: sourceId ?? previous?.sourceId,
        recipientUserId: recipientUserId ?? previous?.recipientUserId,
        createdAtIso: previous?.createdAtIso ?? new Date().toISOString(),
        bookingStartAtIso: previous ? previous.bookingStartAtIso : bookingStartAtIso,
        cancellationPolicy: previous ? previous.cancellationPolicy : cancellationPolicy ? structuredClone(cancellationPolicy) : undefined,
        eventRefundEligible: refundMinor >= grossMinor ? false : previous?.eventRefundEligible,
        refundRequest: previous?.refundRequest && refundMinor >= Math.round(previous.refundRequest.target * 100)
          ? { ...previous.refundRequest, status: 'approved' as const } : previous?.refundRequest,
        refundOperations: refundDelta > 0 ? [...(previous?.refundOperations ?? []), {
          id: `refund:${paymentId}:${refundMinor}`, amount: Math.round(refundDelta * 100) / 100,
          createdAtIso: new Date().toISOString()
        }] : previous?.refundOperations
      };
      const nextPayer = { ...payer, affiliatePayments: { ...payer.affiliatePayments, [paymentId]: nextPayment } };
      if (previous?.refundRequest?.status === 'pending' && nextPayment.refundRequest?.status === 'approved') {
        const recipient = table.byId[nextPayment.recipientUserId ?? ''];
        if (recipient) {
          // Include this update in the same local transaction as the financial projection.
          table.byId = { ...table.byId, [recipient.id]: { ...recipient, activities: { ...recipient.activities,
            paymentRefundsPending: Math.max(0, (recipient.activities.paymentRefundsPending ?? 0) - 1) } } };
        }
      }
      if (!owner || owner.id === userId) return { ...state, [USERS_TABLE_NAME]: {
        ...table, byId: { ...table.byId, [userId]: nextPayer }
      } };
      const revenue = owner.affiliateRevenue ?? { currencies: {}, purchases: 0, eventBookings: 0 };
      const totals = revenue.currencies[currency] ?? { gross: 0, refunded: 0, net: 0 };
      const gross = (Math.round(totals.gross * 100) + grossMinor - Math.round((previous?.gross ?? 0) * 100)) / 100;
      const refunds = (Math.round(totals.refunded * 100) + refundMinor - Math.round((previous?.refunded ?? 0) * 100)) / 100;
      return { ...state, [USERS_TABLE_NAME]: { ...table, byId: { ...table.byId,
        [userId]: nextPayer,
        [owner.id]: { ...table.byId[owner.id], affiliateRevenue: {
          currencies: { ...revenue.currencies, [currency]: { gross, refunded: refunds, net: Math.round((gross - refunds) * 100) / 100 } },
          purchases: revenue.purchases + Number(grossMinor > 0) - Number((previous?.gross ?? 0) > 0),
          eventBookings: revenue.eventBookings + Number(grossMinor > 0 && eventBooking) - Number((previous?.gross ?? 0) > 0 && previous?.eventBooking)
        } }
      } } };
    });
  }

  recordCashReceipt(recipientId: string, request: CashReceiptRequestDto): PaymentHistoryItemDto {
    if (!isValidCashReceipt(recipientId, request)) throw new Error('Invalid cash receipt');
    const method = request.method ?? 'cash';
    const users = this.memoryDb.read()[USERS_TABLE_NAME];
    const payer = users.byId[request.payerUserId];
    const recipient = users.byId[recipientId];
    if (!payer || !recipient || payer.deletedAtIso || recipient.deletedAtIso
      || (payer.workspaceGroupId ?? null) !== (recipient.workspaceGroupId ?? null)) throw new Error('Member unavailable');
    const id = `cash:${recipientId}:${request.requestId}`;
    const note = request.note.trim();
    const previousPayer = this.ledger(users).byId.get(id)?.payerId;
    if (previousPayer && previousPayer !== payer.id) throw new Error('Receipt request already used');
    const previous = payer.affiliatePayments?.[id];
    if (previous?.manualCashDeleted) throw new Error('Receipt was deleted');
    if (previous && (previous.recipientUserId !== recipientId || previous.gross !== request.amount
      || previous.currency !== request.currency || previous.receiptNote !== note || previous.provider !== method)) throw new Error('Receipt request already used');
    if (!previous) {
      this.recordPayment(payer.id, id, request.currency, request.amount, 0, false, id, recipientId, undefined, undefined, method);
      this.memoryDb.write(state => {
        const table = state[USERS_TABLE_NAME];
        const currentPayer = table.byId[payer.id];
        const payment = currentPayer.affiliatePayments![id];
        return { ...state, [USERS_TABLE_NAME]: { ...table, byId: { ...table.byId, [payer.id]: {
          ...currentPayer, affiliatePayments: { ...currentPayer.affiliatePayments, [id]: {
            ...payment, manualCash: true, receiptNote: note, receiptPayerName: payer.name, receiptRecipientName: recipient.name
          } }
        } } } };
      });
    }
    return this.receipt(recipientId, id);
  }

  private receipt(recipientId: string, id: string): PaymentHistoryItemDto {
    const history = this.historyFor(recipientId);
    return history.project(history.byId.get(id)!);
  }

  deleteCashReceipt(recipientId: string, paymentId: string): PaymentHistoryItemDto {
    const entry = this.ledger().byId.get(paymentId);
    if (!entry?.payment.manualCash || entry.payment.recipientUserId !== recipientId) throw new Error('Receipt unavailable');
    const { payerId } = entry;
    this.memoryDb.write(state => {
      const table = state[USERS_TABLE_NAME];
      const payer = table.byId[payerId];
      return { ...state, [USERS_TABLE_NAME]: { ...table, byId: { ...table.byId, [payerId]: {
        ...payer, affiliatePayments: { ...payer.affiliatePayments, [paymentId]: { ...payer.affiliatePayments![paymentId], manualCashDeleted: true } }
      } } } };
    });
    return this.receipt(recipientId, paymentId);
  }

  // User table snapshots are replaced on writes. Keep one set of payment keys per snapshot.
  private readonly ledgers = new WeakMap<WorkspaceMemorySchema[typeof USERS_TABLE_NAME], ReturnType<PartnerIntegrationRepository['indexPayments']>>();

  private ledger(users = this.memoryDb.read()[USERS_TABLE_NAME]) {
    let ledger = this.ledgers.get(users);
    if (!ledger) {
      ledger = this.indexPayments(users);
      this.ledgers.set(users, ledger);
    }
    return ledger;
  }

  private indexPayments(users: WorkspaceMemorySchema[typeof USERS_TABLE_NAME]) {
    const byId = new Map<string, PaymentEntry>();
    const byRefund = new Map<string, PaymentEntry>();
    const bySource = new Map<string, PaymentEntry[]>();
    const byParticipant = new Map<string, PaymentEntry[]>();
    const histories = new Map<string, ReturnType<PartnerIntegrationRepository['buildHistory']>>();
    const append = (index: Map<string, PaymentEntry[]>, key: string, entry: PaymentEntry) => {
      const bucket = index.get(key);
      if (bucket) bucket.push(entry);
      else index.set(key, [entry]);
    };
    users.ids.forEach(payerId => {
      const payments = users.byId[payerId].affiliatePayments;
      if (!payments) return;
      Object.entries(payments).forEach(([id, payment]) => {
        const entry = { payerId, id, payment };
        if (!byId.has(id)) byId.set(id, entry);
        const refund = payment.refundRequest;
        if (refund && !byRefund.has(refund.id)) byRefund.set(refund.id, entry);
        if (!payment.sourceId) return;
        append(bySource, payment.sourceId, entry);
        append(byParticipant, payerId, entry);
        if (payment.recipientUserId && payment.recipientUserId !== payerId) {
          append(byParticipant, payment.recipientUserId, entry);
        }
      });
    });
    return { byId, byRefund, bySource, byParticipant, histories };
  }

  paymentHistory(userId: string): PaymentHistoryItemDto[] {
    const history = this.historyFor(userId);
    return history.items.map(history.project);
  }

  historyFor(userId: string) {
    const { histories, byParticipant } = this.ledger();
    let history = histories.get(userId);
    if (!history) {
      history = this.buildHistory(userId, byParticipant.get(userId) ?? []);
      histories.set(userId, history);
    }
    return history;
  }

  private buildHistory(userId: string, entries: readonly PaymentEntry[]) {
    const byId = new Map<string, LocalPaymentRow>();
    const bySession = new Map<string, LocalPaymentRow | LocalPaymentRow[]>();
    const items: LocalPaymentRow[] = [];
    const sessionId = ({ entry }: LocalPaymentRow) => entry.payment.checkoutSessionId ?? entry.id;
    const append = (row: LocalPaymentRow) => {
      items.push(row);
      if (!byId.has(row.id)) byId.set(row.id, row);
      const session = sessionId(row);
      const bucket = bySession.get(session);
      if (Array.isArray(bucket)) bucket.push(row);
      else bySession.set(session, bucket ? [bucket, row] : row);
    };
    const sessionRows = (row: LocalPaymentRow) => {
      const bucket = bySession.get(sessionId(row));
      return Array.isArray(bucket) ? bucket : [row];
    };
    entries.forEach(entry => {
      const { id, payerId, payment } = entry;
      const expense = payerId === userId;
      append({
        entry, id, direction: expense ? 'expense' : 'income', amount: payment.gross,
        status: payment.manualCashDeleted ? 'deleted' : payment.paymentStatus ?? 'approved',
        createdAtIso: payment.createdAtIso ?? ''
      });
      const direction = expense ? 'income' : 'expense';
      payment.refundOperations?.forEach(refund => append({
        entry, id: refund.id, direction, amount: refund.amount, status: 'refunded',
        refundRequestStatus: 'approved', createdAtIso: refund.createdAtIso
      }));
      const pending = payment.refundRequest;
      if (pending?.status === 'pending') append({
        entry, id: pending.id, direction, amount: pending.amount, status: 'refund_requested',
        refundRequestStatus: 'pending', createdAtIso: pending.requestedAtIso
      });
    });
    // Eligibility depends on the clock, so evaluate it only when a row leaves the repository.
    const project = (row: LocalPaymentRow): PaymentHistoryItemDto => {
      const { entry, ...fields } = row;
      const { payment, payerId } = entry;
      const expense = payerId === userId;
      const item: PaymentHistoryItemDto = {
        ...fields, auditKind: row.refundRequestStatus ? 'refund' : 'payment',
        counterpartyUserId: expense ? payment.recipientUserId : payerId,
        note: payment.receiptNote,
        counterpartyName: expense ? payment.receiptRecipientName : payment.receiptPayerName,
        serviceContext: payment.manualCash ? null : payment.fulfillmentKind === 'client' ? 'asset' : 'event',
        contextEventId: payment.manualCash || payment.fulfillmentKind === 'client' ? null : payment.sourceId,
        contextAssetId: payment.fulfillmentKind === 'client' ? payment.sourceId : null,
        fulfillmentKind: payment.manualCash ? 'cash-receipt' : payment.fulfillmentKind ?? null,
        sourceId: payment.sourceId!, paymentMethodId: payment.paymentMethodId,
        checkoutSessionId: sessionId(row), provider: payment.provider ?? 'dummy', currency: payment.currency,
        recipientUserId: payment.recipientUserId,
        bookingStatus: payment.refunded >= payment.gross ? 'cancelled' : payment.bookingStatus ?? 'joined',
        canRequestRefund: false,
        canApproveRefund: row.refundRequestStatus === 'pending' && payment.recipientUserId === userId
      };
      if (!row.refundRequestStatus) {
        item.refundPreview = this.refundPreview(payment);
        item.canRequestRefund = expense && !payment.refundRequest
          && payment.refunded === 0 && item.refundPreview.refundableAmount > 0;
      }
      return item;
    };
    return { items, byId, sessionRows, project };
  }

  requestPolicyRefund(userId: string, paymentId: string): boolean {
    const payment = this.memoryDb.read()[USERS_TABLE_NAME].byId[userId]?.affiliatePayments?.[paymentId];
    if (!payment) return false;
    if (payment.manualCashDeleted) throw new Error('Receipt was deleted');
    if (payment.refundRequest) return true;
    const preview = this.refundPreview(payment);
    if (payment.refunded > 0 || preview.refundableAmount <= 0) {
      throw new Error('This payment can no longer be refunded.');
    }
    this.requestPaymentRefunds(userId, [{ id: paymentId, target: preview.refundableAmount }]);
    return true;
  }

  private refundPreview(payment: NonNullable<WorkspaceUserRecord['affiliatePayments']>[string]): PaymentRefundPreviewDto {
    const paid = payment.gross;
    if(payment.paymentStatus&&!['approved','captured','authorized','partially_refunded'].includes(payment.paymentStatus))return {paidAmount:paid,refundableAmount:0,retainedAmount:paid,currency:payment.currency,status:'not_eligible'};
    if (payment.manualCash) {
      const remaining = payment.manualCashDeleted ? 0 : Math.max(0, paid - payment.refunded);
      return { paidAmount: paid, refundableAmount: remaining, retainedAmount: paid - remaining,
        currency: payment.currency, status: remaining > 0 ? 'full' : 'not_eligible', ruleId: 'cash-receipt', refundKind: 'full', refundValue: 100 };
    }
    const { rule: eligible, amount: refundableAmount } = cancellationRefund(
      payment.cancellationPolicy?.enabled ? payment.cancellationPolicy.rules : [],
      payment.bookingStartAtIso ?? '', paid
    );
    return { paidAmount: paid, refundableAmount, retainedAmount: Math.round((paid - refundableAmount) * 100) / 100,
      currency: payment.currency, status: refundableAmount <= 0 ? 'not_eligible' : refundableAmount >= paid ? 'full' : 'partial',
      ruleId: eligible?.id, ruleOffsetUnit: eligible?.offsetUnit, ruleOffsetValue: eligible?.offsetValue,
      refundKind: eligible?.refundKind, refundValue: eligible?.refundValue };
  }

  markEventTermsChanged(sourceId: string): string[] {
    const affected: string[] = [];
    this.memoryDb.write(state => {
      const table = state[USERS_TABLE_NAME];
      const entries = this.ledger(table).bySource.get(sourceId);
      if (!entries) return state;
      const byId = { ...table.byId };
      entries.forEach(({ payerId, id, payment }) => {
        if (payment.refunded >= payment.gross) return;
        const user = table.byId[payerId];
        if (byId[payerId] === user) {
          affected.push(payerId);
          byId[payerId] = { ...user, affiliatePayments: { ...user.affiliatePayments } };
        }
        byId[payerId].affiliatePayments![id] = { ...payment, eventRefundEligible: true };
      });
      return { ...state, [USERS_TABLE_NAME]: { ...table, byId } };
    });
    return affected;
  }

  cancelEventPayments(sourceId: string, userId?: string, adminRemoval = false) {
    const entries = this.ledger().bySource.get(sourceId);
    if (userId && !adminRemoval) {
      const requests: { id: string; target: number }[] = [];
      entries?.forEach(({ id, payerId, payment }) => {
        if (payerId === userId && payment.eventRefundEligible) requests.push({ id, target: payment.gross });
      });
      if (!requests.length) throw new Error('No changed-terms cancellation is available.');
      return this.requestPaymentRefunds(userId, requests);
    }
    entries?.forEach(({ id, payerId, payment }) => {
      if (!userId || userId === payerId) {
        this.recordPayment(payerId, id, payment.currency, payment.gross, payment.gross, payment.eventBooking);
      }
    });
    return [];
  }

  private requestPaymentRefunds(userId: string, requests: readonly { id: string; target: number }[]) {
    const created: { id: string; recipientUserId: string; createdAtIso: string }[] = [];
    this.memoryDb.write(state => {
      const table = state[USERS_TABLE_NAME];
      const payer = table.byId[userId];
      const payments = { ...payer.affiliatePayments };
      const byId = { ...table.byId };
      requests.forEach(({ id, target }) => {
        const payment = payments[id];
        if (payment.refunded >= target) throw new Error('This payment can no longer be refunded.');
        if (payment.refundRequest?.status === 'pending' && payment.refundRequest.target === target) return;
        const recipient = byId[payment.recipientUserId ?? ''];
        if (!recipient || recipient.id === userId) throw new Error('This payment has no separate recipient.');
        const refundRequest = {
          id: `refund:${id}:${Math.round(target * 100)}`, amount: Math.round((target - payment.refunded) * 100) / 100,
          target, status: 'pending' as const, requestedAtIso: new Date().toISOString()
        };
        payments[id] = { ...payment, refundRequest };
        byId[recipient.id] = { ...recipient, activities: { ...recipient.activities,
          paymentRefundsPending: (recipient.activities.paymentRefundsPending ?? 0)
            + Number(payment.refundRequest?.status !== 'pending') } };
        created.push({ id: refundRequest.id, recipientUserId: recipient.id, createdAtIso: refundRequest.requestedAtIso });
      });
      if (!created.length) return state;
      byId[userId] = { ...payer, affiliatePayments: payments };
      return { ...state, [USERS_TABLE_NAME]: { ...table, byId } };
    });
    return created;
  }

  approveChangedTermsRefund(userId: string, refundId: string): string | null {
    const entry = this.ledger().byRefund.get(refundId);
    if (!entry) return null;
    const { payerId, id, payment } = entry;
    if (payment.recipientUserId !== userId) throw new Error('Only the recipient can approve this refund.');
    if (payment.refundRequest?.status === 'pending') {
      this.recordPayment(payerId, id, payment.currency, payment.gross, payment.refundRequest.target, payment.eventBooking);
    }
    return payerId;
  }

  refundPayment(paymentId: string): void {
    const entry = this.ledger().byId.get(paymentId);
    if (entry) {
      const { payerId, payment } = entry;
      this.recordPayment(payerId, paymentId, payment.currency, payment.gross, payment.gross, payment.eventBooking);
    }
  }
}
