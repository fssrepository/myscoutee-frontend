import type { ListQuery, PageResult } from '@fssrepository/myscoutee-components';
import type { PricingConfig } from '../payments/pricing.interface';
import type { EventSlotTemplateDTO } from '../events/event.interface';
export const SERVICE_CATEGORIES = ['maintenance','plumbing','electrical','cleaning','renovation','fitness','education','other'] as const;
export type ServiceCategory = typeof SERVICE_CATEGORIES[number];
export type ServiceStatus = 'draft' | 'published' | 'trash';
export type ServiceAction = 'publish' | 'unpublish' | 'trash' | 'restore';
export const SERVICE_FREQUENCIES = ['One-time','Daily','Weekly','Bi-weekly','Monthly','Yearly'] as const;
export interface ServiceOfferingFields {
  title: string; description: string; sourceLink?: string; category: ServiceCategory; imageUrls: string[];
  maxDistanceKm: number | null; languages: string[]; staffAccountIds: string[];
  slotsEnabled: boolean; startAtIso: string | null; endAtIso: string | null; frequency: string;
  durationMinutes: number; slotTemplates: EventSlotTemplateDTO[]; pricing: PricingConfig | null;
}
export interface ServiceOffering extends ServiceOfferingFields {
  id: string; baseGroupId: string; ownerAccountId: string; status: ServiceStatus;
  createdAtIso: string; updatedAtIso: string; version: number;
}
export type ServiceSort = 'distance' | 'recent' | 'relevant';
export interface ServiceReview {
  providerName: string; average: number; criteria: Record<string,number>; submittedAtIso: string;
}
export interface ServiceSummary extends Pick<ServiceReview, 'average' | 'criteria'> { count: number; latestAtIso: string; }
export type ServiceReviewsPage = Pick<PageResult<ServiceReview>, 'items' | 'nextCursor'>;
export interface ServiceOfferingItem {
  service: ServiceOffering; ownerUserId: string; ownerName: string; ownerAvatarUrl: string | null;
  distanceKm: number | null; feedback?: ServiceSummary; canManage: boolean;
}
export interface SaveServiceOffering extends ServiceOfferingFields { userId: string; id?: string; version?: number; }
export interface ServiceOfferingFilters { serviceIds?: string[]; scope?: 'own' | 'discover' | 'all'; status?: ServiceStatus; category?: ServiceCategory | null; search?: string; maxDistanceKm?: number | null; }
export interface IServiceOfferingsService {
  page(userId: string, query: ListQuery<ServiceOfferingFilters>, signal?: AbortSignal): Promise<PageResult<ServiceOfferingItem>>;
  reviews(userId:string,id:string,query:ListQuery,signal?:AbortSignal):Promise<ServiceReviewsPage>;
  detail(userId: string, id: string, signal?: AbortSignal): Promise<ServiceOfferingItem>;
  save(request: SaveServiceOffering): Promise<ServiceOfferingItem>;
  action(userId: string, id: string, action: ServiceAction, version: number): Promise<ServiceOfferingItem>;
}
