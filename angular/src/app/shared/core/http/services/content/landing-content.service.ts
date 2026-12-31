import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

import { environment } from '../../../../../../environments/environment';
import type { HelpCenterStateDto, LandingContentStateDto } from '../../../contracts';
import type { UserLocationEligibilityResponseDto } from '../../../contracts/accounts/workspace-user.interface';
import type { SupportedCountryDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import { WorkspaceHttpHelpService } from '../help/workspace-help-center.service';
import { HttpIdeaPostsService, landingContentOptions } from './idea-posts.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';

@Injectable({
  providedIn: 'root'
})
export class HttpLandingContentService {
  private readonly http = inject(HttpClient);
  private readonly helpCenter = inject(WorkspaceHttpHelpService);
  private readonly ideaPosts = inject(HttpIdeaPostsService);
  private readonly i18n = inject(I18nService);
  private readonly apiBaseUrl = environment.apiBaseUrl ?? '/api';

  async loadExplanationState(contextKey: string, language: string, groupId: string | null = null): Promise<HelpCenterStateDto> {
    const response = await this.http.get<HelpCenterStateDto>(`${this.apiBaseUrl}/landing/explanation`, {
      params: { contextKey, lang: language, ...(groupId ? { groupId } : {}) }
    }).toPromise();
    return this.helpCenter.normalizeExternalState(response, 'explanation');
  }

  async loadContent(groupId?: string | null): Promise<LandingContentStateDto> {
    type LandingContentResponse = {
      groupId?: string | null;
      slides?: LandingContentStateDto['slides'];
      privacy?: Partial<HelpCenterStateDto> | null;
      terms?: Partial<HelpCenterStateDto> | null;
      ideas?: unknown;
      ideasTotal?: unknown;
      supportedCountries?: SupportedCountryDto[];
      loginAvailability?: Partial<UserLocationEligibilityResponseDto> | null;
    };
    const lang = this.i18n.currentLanguage();
    const response = await this.http
      .get<LandingContentResponse | null>(`${this.apiBaseUrl}/landing/content`, landingContentOptions(lang, groupId))
      .toPromise();
    const ideas = this.ideaPosts.normalizePosts(Array.isArray(response?.ideas) ? response.ideas : []);
    return {
      groupId: response?.groupId === undefined ? groupId ?? null : response.groupId,
      slides: (response?.slides ?? []).map(slide => ({ ...slide })),
      privacy: this.helpCenter.normalizeExternalState(response?.privacy, 'privacy'),
      terms: this.helpCenter.normalizeExternalState(response?.terms, 'terms'),
      ideas,
      ideasTotal: this.normalizeIdeasTotal(response?.ideasTotal, ideas.length),
      supportedCountries: (response?.supportedCountries ?? []).map(country => ({ ...country })),
      loginAvailability: this.normalizeLoginAvailability(response?.loginAvailability)
    };
  }

  private normalizeIdeasTotal(value: unknown, previewCount: number): number {
    const explicitTotal = Math.trunc(Number(value));
    return Number.isFinite(explicitTotal) && explicitTotal >= 0
      ? Math.max(explicitTotal, previewCount)
      : previewCount;
  }

  private normalizeLoginAvailability(
    response: Partial<UserLocationEligibilityResponseDto> | null | undefined
  ): UserLocationEligibilityResponseDto | null {
    if (!response) {
      return null;
    }
    const eligible = response?.eligible !== false;
    return {
      eligible,
      partitionKey: typeof response?.partitionKey === 'string' ? response.partitionKey : null,
      message: typeof response?.message === 'string' ? response.message : null,
      securityGateEnabled: response?.securityGateEnabled === true,
      locationRequired: false
    };
  }

}
