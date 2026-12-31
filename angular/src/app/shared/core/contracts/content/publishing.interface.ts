import type { HelpCenterStateDto, HelpCenterHeaderColor, HelpCenterPresentation, HelpCenterSectionDto, SupportedCountryDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import type { ImageDetailsMap } from '../media/image-gallery.interface';
import type * as UserContracts from '../accounts/workspace-user.interface';

export interface IdeaPostDto {
  workspaceGroupId?: string | null;
  id: string;
  contentKey: string;
  lang: string;
  languageLabel: string;
  title: string;
  excerpt: string;
  contentHtml: string;
  imageUrl: string;
  imageUrls: string[];
  imageDetails?: ImageDetailsMap;
  featured: boolean;
  published: boolean;
  trashed: boolean;
  trashedAtIso: string;
  trashedByUserId: string;
  submittedAtIso: string;
  createdAtIso: string;
  createdByUserId: string;
  updatedAtIso: string;
  updatedByUserId: string;
}

export function ideaPostContentKey(id: string | null | undefined, explicit?: string | null): string {
  return explicit?.trim() || (id ?? '').trim().replace(/-(?:hu|de|es)$/, '');
}

export interface IdeaPostPublicPageQueryDto {
  contentKey?: string;
  groupId?: string | null;
  page?: number | null;
  pageSize?: number | null;
  cursor?: string | null;
}

export interface IdeaPostPublicPageResultDto {
  records: IdeaPostDto[];
  total: number;
  nextCursor: string | null;
}

export type IdeaPostAdminFilter = 'all' | 'featured' | 'published' | 'drafts' | 'trashed';

export function ideaPostAdminFilter(value: string | null | undefined): IdeaPostAdminFilter {
  const status = value?.trim().toLowerCase();
  switch (status) {
    case 'featured':
    case 'published':
    case 'drafts':
    case 'trashed':
      return status;
    case 'draft':
      return 'drafts';
    case 'trash':
      return 'trashed';
    default:
      return 'all';
  }
}

export interface IdeaPostAdminCountsDto {
  all: number;
  featured: number;
  published: number;
  drafts: number;
  trashed: number;
}

export interface IdeaPostAdminPageQueryDto {
  status?: IdeaPostAdminFilter | string | null;
  page?: number | null;
  pageSize?: number | null;
  cursor?: string | null;
}

export interface IdeaPostAdminPageResultDto {
  records: IdeaPostDto[];
  total: number;
  nextCursor: string | null;
  counts: IdeaPostAdminCountsDto;
}

export interface IdeaPostSaveRequestDto {
  actorUserId: string;
  id?: string | null;
  contentKey?: string | null;
  lang?: string | null;
  title: string;
  excerpt: string;
  contentHtml: string;
  imageUrl: string;
  imageUrls: string[];
  imageDetails?: ImageDetailsMap;
  removedImageUrls?: string[];
  featured: boolean;
  published: boolean;
  submittedAtIso: string;
}

export interface IdeaArticleDetailDto {
  lang?: string;
  id: string;
  contentKey?: string;
  title: string;
  excerpt: string;
  contentHtml: string;
  imageUrl: string;
  dateLabel: string;
  sortAtIso: string;
  featured: boolean;
}

export interface HelpCenterRevisionSaveRequestDto {
  actorUserId: string;
  baseRevisionId?: string | null;
  contextKey?: string | null;
  lang?: string | null;
  title: string;
  summary: string;
  description: string;
  headerColor?: HelpCenterHeaderColor;
  presentation?: HelpCenterPresentation;
  sections: HelpCenterSectionDto[];
}

export interface LandingSlideDto {
  id: string;
  index: string;
  titleKey: string;
  title: string;
  messageKey: string;
  message: string;
  imageUrl: string;
  tone?: 'blue' | 'purple' | 'pink' | 'orange' | null;
  sliceX?: string | null;
  sliceY?: string | null;
}

export interface LandingContentStateDto {
  groupId?: string | null;
  slides?: LandingSlideDto[];
  privacy: HelpCenterStateDto;
  terms: HelpCenterStateDto;
  ideas: IdeaPostDto[];
  ideasTotal: number;
  supportedCountries?: SupportedCountryDto[];
  loginAvailability: UserContracts.UserLocationEligibilityResponseDto | null;
}
