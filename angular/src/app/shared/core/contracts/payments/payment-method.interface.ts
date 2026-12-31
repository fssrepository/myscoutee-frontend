import type { ListQuery, PageResult, PaymentCardData } from '@fssrepository/myscoutee-components';

// The installed card component owns the display type for saved and pending cards.
export type PaymentProvider = PaymentCardData['provider'];
export type PaymentHistoryDirection = 'all' | 'expenses' | 'income';
export type PaymentMethodRegistrationStatus = 'pending' | 'completed' | 'failed' | 'cancelled' | 'expired';

export interface SavedPaymentMethodDto {
  id: string;
  provider: PaymentProvider;
  brand: string;
  last4: string;
  expiryMonth: number;
  expiryYear: number;
  cardholderName: string;
  artworkKey: string;
  artworkUrl: string;
  status: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface SavedPaymentMethodsPageDto extends PageResult<SavedPaymentMethodDto> {
  canAdd: boolean;
  pendingRegistration: PaymentMethodRegistrationDto | null;
  currentProvider: string | null;
}

export interface PaymentMethodRegistrationRequestDto {
  provider?: string | null;
  replacesPaymentMethodId?: string | null;
}

export interface PaymentMethodRegistrationDto {
  verificationHold?: { amount: number; currency: string; simulated?: boolean };
  id: string;
  provider: PaymentProvider;
  status: PaymentMethodRegistrationStatus;
  paymentUrl: string | null;
  expiresAtIso: string;
  replacesPaymentMethodId: string | null;
  paymentMethod: SavedPaymentMethodDto | null;
}

export interface CashReceiptRequestDto {
  method?: 'cash' | 'bank-transfer';
  requestId: string;
  payerUserId: string;
  amount: number;
  currency: string;
  note: string;
}

export function isValidCashReceipt(recipientId: string, request: CashReceiptRequestDto): boolean {
  const { amount, payerUserId, method = 'cash' } = request;
  return !!recipientId.trim() && !!payerUserId.trim() && payerUserId.trim() !== recipientId.trim()
    && /^[a-f0-9-]{36}$/i.test(request.requestId)
    && Number.isFinite(amount) && amount > 0 && amount <= 1_000_000_000
    && Math.abs(amount * 100 - Math.round(amount * 100)) <= 0.000001
    && /^[A-Z]{3}$/.test(request.currency) && request.note.length <= 1000
    && (method === 'cash' || method === 'bank-transfer');
}

export interface PaymentHistoryItemDto {
  counterpartyUserId?: string | null;
  note?: string | null;
  counterpartyName?: string | null;
  id: string;
  sourceId: string;
  direction: 'expense' | 'income';
  paymentMethodId?: string | null;
  provider: string;
  status: string;
  failureReason?: string | null;
  amount: number;
  currency: string;
  bookingStatus: string;
  auditKind: string;
  fulfillmentKind?: string | null;
  checkoutSessionId?: string | null;
  createdAtIso: string;
  recipientUserId?: string | null;
  serviceContext?: 'asset' | 'event' | null;
  contextEventId?: string | null;
  contextSubEventId?: string | null;
  contextAssetId?: string | null;
  refundRequestStatus?: 'none' | 'pending' | 'approved' | 'rejected' | string | null;
  refundRequestedAtIso?: string | null;
  canRequestRefund?: boolean;
  canApproveRefund?: boolean;
  refundPreview?: PaymentRefundPreviewDto | null;
  paymentMethod?: SavedPaymentMethodDto | null;
}

export interface PaymentRefundPreviewDto {
  paidAmount: number;
  refundableAmount: number;
  retainedAmount: number;
  currency: string;
  status: 'none' | 'not_eligible' | 'partial' | 'full' | string;
  ruleId?: string | null;
  ruleOffsetUnit?: 'hours' | 'days' | 'weeks' | 'months' | string | null;
  ruleOffsetValue?: number | null;
  refundKind?: 'full' | 'percent' | 'fixed_amount' | 'none' | string | null;
  refundValue?: number | null;
  ruleDescription?: string | null;
}

export interface PaymentHistoryPageDto extends PageResult<PaymentHistoryItemDto> {
  euroSummary?: PaymentEuroSummaryDto | null;
  spendingTotals: Record<string, number>;
  incomeTotals: Record<string, number>;
  pendingRefundCount: number;
}

export interface PaymentHistoryMutationDto {
  items?: PaymentHistoryItemDto[];
  euroSummary?: PaymentEuroSummaryDto | null;
  item: PaymentHistoryItemDto;
  spendingTotals: Record<string, number>;
  incomeTotals: Record<string, number>;
  pendingRefundCount: number;
}

export interface PaymentMethodDataService {
  deleteCashReceipt(userId: string, paymentId: string): Promise<PaymentHistoryMutationDto>;
  recordCashReceipt(userId: string, request: CashReceiptRequestDto): Promise<PaymentHistoryMutationDto>;
  queryPage(userId: string, query: ListQuery, signal?: AbortSignal): Promise<SavedPaymentMethodsPageDto>;
  beginRegistration(
    userId: string,
    request: PaymentMethodRegistrationRequestDto,
    signal?: AbortSignal
  ): Promise<PaymentMethodRegistrationDto>;
  refreshRegistration(userId: string, registrationId: string, signal?: AbortSignal): Promise<PaymentMethodRegistrationDto>;
  deletePaymentMethod(userId: string, paymentMethodId: string, signal?: AbortSignal): Promise<void>;
  queryHistory(
    userId: string,
    paymentMethodId: string,
    query: ListQuery,
    signal?: AbortSignal
  ): Promise<PaymentHistoryPageDto>;
  queryAllHistory(userId: string, query: ListQuery, signal?: AbortSignal): Promise<PaymentHistoryPageDto>;
  requestRefund(userId: string, paymentId: string, signal?: AbortSignal): Promise<PaymentHistoryMutationDto>;
  approveRefund(userId: string, paymentId: string, signal?: AbortSignal): Promise<PaymentHistoryMutationDto>;
}

export interface PaymentEuroSummaryDto {
  currency: string;
  currencies: readonly string[];
  outgoing: number;
  incoming: number;
  gross: number;
  refunded: number;
  net: number;
  missingRates: number;
}
