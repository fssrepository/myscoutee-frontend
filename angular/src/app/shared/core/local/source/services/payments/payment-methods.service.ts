import { WorkspaceNotificationsRepository } from '../../repositories/notifications/workspace-notifications.repository';
import { PartnerIntegrationRepository, type LocalPaymentRow } from '../../repositories/integrations/partner-integration.repository';
import { Injectable, inject } from '@angular/core';

import type { ListQuery } from '@fssrepository/myscoutee-components';
import type {
  PaymentHistoryMutationDto,
  CashReceiptRequestDto,
  PaymentHistoryPageDto,
  PaymentMethodDataService,
  PaymentMethodRegistrationDto,
  PaymentMethodRegistrationRequestDto,
  SavedPaymentMethodDto,
  SavedPaymentMethodsPageDto
} from '../../../../contracts/payments/payment-method.interface';
import { LocalPaymentCardArtworkRepository } from '../../repositories/payments/payment-card-artwork.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';
import { LocalPaymentSummaryMapper } from '../../mappers/payments/payment-summary.mapper';
import { SEED_PAYMENT_EXCHANGE_RATES } from '../../../seed/payment-exchange-rates';

@Injectable({ providedIn: 'root' })
export class LocalPaymentMethodsService extends LocalRouteDelayService implements PaymentMethodDataService {
  private static readonly ROUTE = '/payment-methods';
  private readonly notificationsRepository = inject(WorkspaceNotificationsRepository);
  private readonly artworkRepository = inject(LocalPaymentCardArtworkRepository);
  private readonly usersRepository = inject(WorkspaceUsersRepository);
  private readonly affiliateRepository = inject(PartnerIntegrationRepository);

  async selectSummaryCurrency(userId: string, currency: string): Promise<void> {
    await this.waitForRouteDelay(LocalPaymentMethodsService.ROUTE);
    if (!Object.hasOwn(SEED_PAYMENT_EXCHANGE_RATES, currency)) throw new Error('payment.currency.save.error');
    globalThis.localStorage?.setItem(`myscoutee.summary-currency.${userId}`, currency);
  }

  async deleteCashReceipt(userId: string, paymentId: string): Promise<PaymentHistoryMutationDto> {
    return this.withRouteDelay(LocalPaymentMethodsService.ROUTE, async (): Promise<PaymentHistoryMutationDto> => {
      const item = this.affiliateRepository.deleteCashReceipt(userId, paymentId);
      await this.affiliateRepository.flushToIndexedDb();
      return { ...this.localMutation(userId, item.id), items: [item] };
    });
  }

  async recordCashReceipt(userId: string, request: CashReceiptRequestDto): Promise<PaymentHistoryMutationDto> {
    await this.waitForRouteDelay(LocalPaymentMethodsService.ROUTE);
    const item = this.affiliateRepository.recordCashReceipt(userId, request);
    const kind=request.method==='bank-transfer'?'payment-transfer-received':'payment-cash-received';
    const groupId=this.usersRepository.queryUserById(userId)?.workspaceGroupId;
    this.notificationsRepository.append([{
      id:`${kind}:${item.id}`,recipientUserId:request.payerUserId,kind,category:'event',title:'Receipt recorded',message:'A member recorded receiving your payment.',
      createdAtIso:item.createdAtIso,readAtIso:null,senderUserId:userId,sourceType:'payment',sourceId:item.id,actionPath:'/game?payments=1',
      payload:{paymentId:item.id,...(groupId?{workspaceGroupId:groupId}:{}),notification_title_key:`notification.kind.${kind}.title`,notification_message_key:`notification.kind.${kind}.message`}
    }]);
    await this.affiliateRepository.flushToIndexedDb();
    return this.localMutation(userId, item.id);
  }

  async queryPage(userId: string, query: ListQuery, signal?: AbortSignal): Promise<SavedPaymentMethodsPageDto> {
    signal?.throwIfAborted();
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalPaymentMethodsService.ROUTE, signal),
      (async (): Promise<SavedPaymentMethodsPageDto> => {
        const methods = this.seedMethods(userId);
        const { start, end, nextCursor } = this.page(methods, query, 6);
        const items = await Promise.all(methods.slice(start, end).map(async method => ({
          ...method, artworkUrl: await this.artworkRepository.resolveUrl(method.artworkKey)
        })));
        return {
          items, total: methods.length, nextCursor,
          canAdd: false,
          pendingRegistration: null,
          currentProvider: null
        };
      })()
    ]);
    signal?.throwIfAborted();
    return response;
  }

  async beginRegistration(
    _userId: string,
    _request: PaymentMethodRegistrationRequestDto,
    signal?: AbortSignal
  ): Promise<PaymentMethodRegistrationDto> {
    await this.waitForRouteDelay(LocalPaymentMethodsService.ROUTE, signal);
    throw new Error('Card registration is disabled in frontend-local mode.');
  }

  async refreshRegistration(_userId: string, _registrationId: string, signal?: AbortSignal): Promise<PaymentMethodRegistrationDto> {
    await this.waitForRouteDelay(LocalPaymentMethodsService.ROUTE, signal);
    throw new Error('Card registration is disabled in frontend-local mode.');
  }

  async deletePaymentMethod(userId: string, paymentMethodId: string, signal?: AbortSignal): Promise<void> {
    return this.withRouteDelay(LocalPaymentMethodsService.ROUTE, async (): Promise<void> => {
      const ownerId = userId.trim();
      const methodId = paymentMethodId.trim();
      const owned = this.hasMethod(ownerId, methodId);
      if (!owned) {
        throw new Error('Payment card was not found.');
      }
      const owner=this.usersRepository.queryUserById(ownerId)!;
      this.usersRepository.upsertUser({...owner,savedPaymentMethods:this.seedMethods(ownerId).filter(m=>m.id!==methodId)});
      await this.usersRepository.flushToIndexedDb();
    }, signal);
  }

  async queryHistory(
    userId: string, paymentMethodId: string, query: ListQuery, signal?: AbortSignal
  ): Promise<PaymentHistoryPageDto> {
    return this.historyPage(userId, query, signal, paymentMethodId);
  }

  async queryAllHistory(userId: string, query: ListQuery, signal?: AbortSignal): Promise<PaymentHistoryPageDto> {
    return this.historyPage(userId, query, signal);
  }

  private page(items: readonly unknown[], query: ListQuery, limit: number) {
    const size = Math.max(1, Math.min(limit, Math.trunc(Number(query.pageSize) || limit)));
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const start = Math.min(items.length, page * size);
    const end = start + size;
    return { start, end, nextCursor: end < items.length ? String(page + 1) : null };
  }

  private readonly historyViews = new WeakMap<LocalPaymentRow[], ReturnType<LocalPaymentMethodsService['prepareHistory']>>();

  private prepareHistory(userId: string, rows: LocalPaymentRow[]) {
    const byMethod = new Map<string, LocalPaymentRow[]>();
    type Directions = { all: LocalPaymentRow[]; expense: LocalPaymentRow[]; income: LocalPaymentRow[] };
    let byMember: Map<string, Directions> | undefined;
    const amounts: { currency: string; outgoing: number; incoming: number }[] = [];
    const spendingTotals: Record<string, number> = {};
    const incomeTotals: Record<string, number> = {};
    const byDate = (a: LocalPaymentRow, b: LocalPaymentRow) => b.createdAtIso.localeCompare(a.createdAtIso);
    rows.forEach(row => {
      const payment = row.entry.payment;
      if (payment.paymentMethodId) {
        const bucket = byMethod.get(payment.paymentMethodId);
        if (bucket) bucket.push(row);
        else byMethod.set(payment.paymentMethodId, [row]);
      }
      if (row.status !== 'captured' && row.status !== 'approved' && row.status !== 'refunded') return;
      const totals = row.direction === 'expense' ? spendingTotals : incomeTotals;
      amounts.push({ currency: payment.currency, outgoing: row.direction === 'expense' ? row.amount : 0,
        incoming: row.direction === 'income' ? row.amount : 0 });
      const currency = payment.currency.trim().toUpperCase() || 'USD';
      totals[currency] = Math.round(((totals[currency] ?? 0) + (Number(row.amount) || 0)) * 100) / 100;
    });
    byMethod.forEach(bucket => bucket.sort(byDate));
    // The combined list historically places expenses first for equal timestamps.
    const all = rows.slice().sort((a, b) => byDate(a, b) || Number(a.direction === 'income') - Number(b.direction === 'income'));
    const directions: Directions = { all, expense: [], income: [] };
    all.forEach(row => directions[row.direction].push(row));
    const forMember = (member: string) => {
      if (!member) return directions;
      if (!byMember) {
        const index = new Map<string, Directions>();
        all.forEach(row => {
          const id = row.entry.payerId === userId ? row.entry.payment.recipientUserId : row.entry.payerId;
          if (!id) return;
          let group = index.get(id);
          if (!group) {
            group = { all: [], expense: [], income: [] };
            index.set(id, group);
          }
          group.all.push(row);
          group[row.direction].push(row);
        });
        byMember = index;
      }
      return byMember.get(member);
    };
    return { forMember, byMethod, spendingTotals, incomeTotals, amounts, euroSummary: LocalPaymentSummaryMapper.build(userId, amounts) };
  }

  private historyView(userId: string) {
    const history = this.affiliateRepository.historyFor(userId);
    let view = this.historyViews.get(history.items);
    if (!view) {
      view = this.prepareHistory(userId, history.items);
      this.historyViews.set(history.items, view);
    } else if (view.euroSummary.currency !== LocalPaymentSummaryMapper.currency(userId)) {
      view.euroSummary = LocalPaymentSummaryMapper.build(userId, view.amounts);
    }
    const totals = {
      euroSummary: { ...view.euroSummary, currencies: [...view.euroSummary.currencies] },
      spendingTotals: { ...view.spendingTotals },
      incomeTotals: { ...view.incomeTotals },
      pendingRefundCount: this.pendingRefundCount(userId)
    };
    return { history, view, totals };
  }

  private async historyPage(userId: string, query: ListQuery, signal?: AbortSignal, methodId?: string): Promise<PaymentHistoryPageDto> {
    signal?.throwIfAborted();
    await this.waitForRouteDelay(LocalPaymentMethodsService.ROUTE, signal);
    signal?.throwIfAborted();
    const { history, view, totals } = this.historyView(userId);
    let rows: LocalPaymentRow[];
    if (methodId !== undefined) {
      rows = this.hasMethod(userId, methodId) ? view.byMethod.get(methodId) ?? [] : [];
    } else {
      const filters = query.filters as { direction?: string; counterpartyUserId?: string } | undefined;
      const member = filters?.counterpartyUserId?.trim() ?? '';
      const direction = filters?.direction?.trim();
      const key = direction === 'expenses' ? 'expense' : direction === 'income' ? 'income' : 'all';
      rows = view.forMember(member)?.[key] ?? [];
    }
    const { start, end, nextCursor } = this.page(rows, query, 20);
    return { items: rows.slice(start, end).map(history.project), total: rows.length, nextCursor, ...totals };
  }

  async requestRefund(userId: string, paymentId: string, signal?: AbortSignal): Promise<PaymentHistoryMutationDto> {
    return this.withRouteDelay(LocalPaymentMethodsService.ROUTE, async (): Promise<PaymentHistoryMutationDto> => {
      if (this.affiliateRepository.requestPolicyRefund(userId, paymentId)) {
        await this.affiliateRepository.flushToIndexedDb();
        const history = this.affiliateRepository.historyFor(userId);
        const recorded = this.requireHistoryRow(history.byId, paymentId);
        const { refundRequest, recipientUserId } = recorded.entry.payment;
        const refundId = refundRequest?.status === 'pending' && refundRequest.id;
        const pending = refundId && history.byId.get(refundId);
        if (pending && recipientUserId && recipientUserId !== userId) {
          const group = this.usersRepository.queryUserById(recipientUserId)?.workspaceGroupId;
          this.notificationsRepository.append([{
            id: `payment-refund-requested:${pending.id}`, recipientUserId, kind: 'payment-refund-requested',
            category: 'event', title: 'Refund requested', message: 'A member requested a refund.',
            createdAtIso: pending.createdAtIso, readAtIso: null, senderUserId: userId,
            sourceType: 'payment', sourceId: pending.id, actionPath: '/game?payments=1',
            payload: { paymentId: pending.id, ...(group ? { workspaceGroupId: group } : {}),
              notification_title_key: 'notification.kind.payment-refund-requested.title',
              notification_message_key: 'notification.kind.payment-refund-requested.message' }
          }]);
          await this.affiliateRepository.flushToIndexedDb();
        }
        return this.localMutation(userId, recorded.id);
      }
      throw new Error('This payment can no longer be refunded.');
    }, signal);
  }

  async approveRefund(userId: string, paymentId: string, signal?: AbortSignal): Promise<PaymentHistoryMutationDto> {
    return this.withRouteDelay(LocalPaymentMethodsService.ROUTE, async (): Promise<PaymentHistoryMutationDto> => {
      const wasPending = this.affiliateRepository.historyFor(userId).byId.get(paymentId)?.refundRequestStatus === 'pending';
      const payerId = this.affiliateRepository.approveChangedTermsRefund(userId, paymentId);
      if (payerId) {
        if (wasPending && payerId !== userId) {
          const group = this.usersRepository.queryUserById(payerId)?.workspaceGroupId;
          this.notificationsRepository.append([{
            id: `payment-refund-approved:${paymentId}`, recipientUserId: payerId, kind: 'payment-refund-approved',
            category: 'event', title: 'Refund approved', message: 'Your refund request was approved.',
            createdAtIso: new Date().toISOString(), readAtIso: null, senderUserId: userId,
            sourceType: 'payment', sourceId: paymentId, actionPath: '/game?payments=1',
            payload: { paymentId, ...(group ? { workspaceGroupId: group } : {}),
              notification_title_key: 'notification.kind.payment-refund-approved.title',
              notification_message_key: 'notification.kind.payment-refund-approved.message' }
          }]);
        }
        await this.affiliateRepository.flushToIndexedDb();
        return this.localMutation(userId, paymentId);
      }
      throw new Error('There is no pending refund request for this payment.');
    }, signal);
  }

  private seedMethods(userId:string):SavedPaymentMethodDto[]{return this.usersRepository.queryUserById(userId)?.savedPaymentMethods??[];}

  private readonly methodIds = new WeakMap<SavedPaymentMethodDto[], Set<string>>();

  private hasMethod(userId: string, methodId: string): boolean {
    const methods = this.seedMethods(userId);
    let ids = this.methodIds.get(methods);
    if (!ids) {
      ids = new Set(methods.map(method => method.id));
      this.methodIds.set(methods, ids);
    }
    return ids.has(methodId);
  }

  private requireHistoryRow(rows: ReadonlyMap<string, LocalPaymentRow>, id: string): LocalPaymentRow {
    const row = rows.get(id);
    if (!row) throw new Error('Refund history was not recorded.');
    return row;
  }

  private localMutation(userId: string, id: string): PaymentHistoryMutationDto {
    const { history, totals } = this.historyView(userId);
    const row = this.requireHistoryRow(history.byId, id);
    return { item: history.project(row), items: history.sessionRows(row).map(history.project), ...totals };
  }

  private pendingRefundCount(userId: string): number {
    return Math.max(0, Math.trunc(Number(
      this.usersRepository.queryUserById(userId.trim())?.activities?.paymentRefundsPending
    ) || 0));
  }

}
