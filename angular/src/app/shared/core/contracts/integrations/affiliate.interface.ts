export type { IntegrationSettingsDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/integrations/integration.interface';

export interface AffiliateRevenueDto {
  euroSummary?: import('../payments/payment-method.interface').PaymentEuroSummaryDto | null;
  currencies: Record<string, { gross: number; refunded: number; net: number }>;
  purchases: number;
  eventBookings: number;
}

declare module '@fssrepository/myscoutee-base/app/shared/core/contracts/integrations/integration.interface' {
  interface IntegrationSettingsDto {
    affiliate: { url: string; registered: number; revenue?: AffiliateRevenueDto };
    participants: { registered: number; imported: number };
  }
}

export interface ExternalInviteLinkRequest {
  ownerType: 'event' | 'community' | 'asset'; entityId: string; userId: string;
  assetType?: import('../../common/workspace-constants').AssetType;
}
