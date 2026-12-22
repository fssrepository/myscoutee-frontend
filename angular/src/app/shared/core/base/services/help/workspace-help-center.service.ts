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

  loadAdminState(adminUserId: string, kind: HelpCenterDocumentKind = 'help', lang = 'en', contextKey?: string | null) {
    return this.edit(kind, (service, document) => service.loadAdminState(adminUserId, document, lang, contextKey));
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

  private async edit(
    kind: HelpCenterDocumentKind,
    request: (service: HelpEditor, document: HelpCenterDocumentKind) => Promise<HelpCenterStateDto>
  ): Promise<HelpCenterStateDto> {
    const groupId = this.contentGroupId();
    const document = this.normalizeKind(kind);
    const state = await request(this.helpService(document), document);
    if (groupId === this.contentGroupId()) this.setState(document, state);
    return this.cloneState(state);
  }
}
