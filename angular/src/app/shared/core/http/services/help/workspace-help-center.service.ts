import { Injectable } from '@angular/core';
import type { HelpCenterDocumentKind, HelpCenterStateDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import { HttpHelpCenterService } from '@fssrepository/myscoutee-base/app/shared/core/http/services/help/help-center.service';
import { WorkspaceHelpContent } from '../../../base/builders/help/workspace-help-center-content.builder';
import type { HelpCenterRevisionSaveRequestDto } from '../../../contracts';
import {
  EXPLAINABLE_SURFACES, DEFAULT_HELP_CENTER_DESCRIPTION, DEFAULT_PRIVACY_CENTER_DESCRIPTION,
  DEFAULT_TERMS_CENTER_DESCRIPTION, DEFAULT_EXPLANATION_HOME_DESCRIPTION
} from '../../../common/help-center-options';

@Injectable({ providedIn: 'root' })
export class WorkspaceHttpHelpService extends HttpHelpCenterService {
  protected override readonly content = WorkspaceHelpContent;
  protected override readonly surfaces = EXPLAINABLE_SURFACES;
  protected override readonly descriptions = {
    help: DEFAULT_HELP_CENTER_DESCRIPTION,
    privacy: DEFAULT_PRIVACY_CENTER_DESCRIPTION,
    terms: DEFAULT_TERMS_CENTER_DESCRIPTION,
    explanation: DEFAULT_EXPLANATION_HOME_DESCRIPTION
  };

  async loadAdminState(
    adminUserId: string,
    kind: HelpCenterDocumentKind = 'help',
    lang = 'en',
    contextKey?: string | null,
    includeExplanation = false
  ): Promise<HelpCenterStateDto & { explanation?: HelpCenterStateDto }> {
    const documentKind = this.normalizeKind(kind);
    const params: Record<string, string> = { lang: this.content.normalizeLang(lang) };
    if (adminUserId.trim()) {
      params['adminUserId'] = adminUserId.trim();
    }
    const context = this.normalizeContextKey(documentKind, contextKey);
    if (context) {
      params['contextKey'] = context;
    }
    if (includeExplanation) params['view'] = 'editor';
    const route = `/admin/${documentKind}`;
    const response = await this.routeDelay.withRequestTimeout(route, this.http
      .get<(Partial<HelpCenterStateDto> & { explanation?: HelpCenterStateDto }) | null>(`${this.apiBaseUrl}/admin/${documentKind}`, {
        params
      })
      .toPromise(), 'Help center request timed out.');
    const state = this.normalizeState(response, documentKind);
    if (!includeExplanation) return state;
    if (!response?.explanation) throw new Error('Missing editor explanations.');
    return { ...state, explanation: this.normalizeState(response.explanation, 'explanation') };
  }

  async saveRevision(request: HelpCenterRevisionSaveRequestDto, kind: HelpCenterDocumentKind = 'help'): Promise<HelpCenterStateDto> {
    const documentKind = this.normalizeKind(kind);
    const route = `/admin/${documentKind}/revisions`;
    const response = await this.routeDelay.withRequestTimeout(route, this.http
      .post<Partial<HelpCenterStateDto> | null>(`${this.apiBaseUrl}/admin/${documentKind}/revisions`, request)
      .toPromise(), 'Help center request timed out.');
    return this.normalizeState(response, documentKind);
  }

  async activateRevision(revisionId: string, actorUserId: string, kind: HelpCenterDocumentKind = 'help'): Promise<HelpCenterStateDto> {
    const documentKind = this.normalizeKind(kind);
    const route = `/admin/${documentKind}/revisions/activate`;
    const response = await this.routeDelay.withRequestTimeout(route, this.http
      .post<Partial<HelpCenterStateDto> | null>(
        `${this.apiBaseUrl}/admin/${documentKind}/revisions/${encodeURIComponent(revisionId)}/activate`,
        { actorUserId }
      )
      .toPromise(), 'Help center request timed out.');
    return this.normalizeState(response, documentKind);
  }

  async deleteRevision(revisionId: string, actorUserId: string, kind: HelpCenterDocumentKind = 'help'): Promise<HelpCenterStateDto> {
    const documentKind = this.normalizeKind(kind);
    const route = `/admin/${documentKind}/revisions/delete`;
    const response = await this.routeDelay.withRequestTimeout(route, this.http
      .request<Partial<HelpCenterStateDto> | null>(
        'delete',
        `${this.apiBaseUrl}/admin/${documentKind}/revisions/${encodeURIComponent(revisionId)}`,
        { body: { actorUserId } }
      )
      .toPromise(), 'Help center request timed out.');
    return this.normalizeState(response, documentKind);
  }
}
