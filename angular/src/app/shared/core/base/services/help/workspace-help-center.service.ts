import { Injectable, computed, inject, signal } from '@angular/core';
import type { HelpCenterDocumentKind, HelpCenterStateDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import { HelpCenterDocuments } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/help-center.service';
import { TRANSPORT_ADAPTERS, type AdapterInstance } from '../../product-adapters';
import { GroupWorkspaceContextService } from '../groups/group-workspace-context.service';
import { baseGroupId } from '../../../contracts/groups/group-type';
import type { HelpCenterRevisionSaveRequestDto } from '../../../contracts';

type HelpEditor = AdapterInstance<'LocalHelpCenterService' | 'HttpHelpCenterService'>;

@Injectable({ providedIn: 'root' })
export class WorkspaceHelpCenterService extends HelpCenterDocuments<HelpEditor> {
  protected readonly adapters = inject(TRANSPORT_ADAPTERS);
  protected override readonly defaultGroup = 'dating';
  private readonly workspace = inject(GroupWorkspaceContextService);
  readonly landingGroupId = signal<string | null>(null);
  protected override readonly contentGroupId = computed(() => this.workspace.accountUserId()
    ? baseGroupId(this.workspace.groupType()) : this.landingGroupId());

  constructor() {
    super();
    this.watchContentGroup();
  }

  async loadAdminState(adminUserId: string, kind: HelpCenterDocumentKind = 'help', lang = 'en',
                       contextKey?: string | null, includeExplanation = false): Promise<HelpCenterStateDto> {
    if (!includeExplanation) {
      return this.edit(kind, (service, document) => service.loadAdminState(adminUserId, document, lang, contextKey));
    }
    if (this.isLocalRouteEnabled(`/${kind}/active`) || this.isLocalRouteEnabled('/explanation/active')) {
      const [state] = await Promise.all([
        this.loadAdminState(adminUserId, kind, lang), this.loadAdminState(adminUserId, 'explanation', lang)
      ]);
      return state;
    }
    const snapshot = this.adapters.reference('HttpHelpCenterService')
      .loadAdminState(adminUserId, kind, lang, contextKey, true);
    // Both documents share one response but may be superseded independently.
    const [state] = await Promise.all([
      this.edit(kind, async () => {
        const { explanation, ...document } = await snapshot;
        return document;
      }),
      this.edit('explanation', async () => (await snapshot).explanation!)
    ]);
    return state;
  }

  saveRevision(request: HelpCenterRevisionSaveRequestDto, kind: HelpCenterDocumentKind = 'help') {
    return this.edit(kind, (service, document) => service.saveRevision(request, document));
  }

  activateRevision(revisionId: string, actorUserId: string, kind: HelpCenterDocumentKind = 'help') {
    return this.edit(kind, (service, document) => service.activateRevision(revisionId, actorUserId, document));
  }

  deleteRevision(revisionId: string, actorUserId: string, kind: HelpCenterDocumentKind = 'help') {
    return this.edit(kind, (service, document) => service.deleteRevision(revisionId, actorUserId, document));
  }

  // Document and explanation loads run together. Only supersede requests for the same document.
  private readonly latestEdit = new Map<HelpCenterDocumentKind, symbol>();

  private async edit(
    kind: HelpCenterDocumentKind,
    request: (service: HelpEditor, document: HelpCenterDocumentKind) => Promise<HelpCenterStateDto>
  ): Promise<HelpCenterStateDto> {
    const groupId = this.contentGroupId();
    const document = this.normalizeKind(kind);
    const token = Symbol();
    this.latestEdit.set(document, token);
    const state = await request(this.helpService(document), document);
    if (this.latestEdit.get(document) === token && groupId === this.contentGroupId()) this.setState(document, state);
    return this.cloneState(state);
  }
}
