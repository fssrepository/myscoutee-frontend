import { GroupWorkspaceContextService } from '../../../base/services/groups/group-workspace-context.service';
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../../../environments/environment';
import type { ICommunityGroupsService, GroupSyncRequest, GroupSyncResponse, CommunityGroup, CommunityGroupSummary, SaveCommunityGroup, GroupFilters, GroupWorkspaceSnapshot } from '../../../contracts/groups/community-group.interface';
import type { ListQuery, PageResult } from '@fssrepository/myscoutee-components';
@Injectable({ providedIn: 'root' })
export class HttpCommunityGroupsService implements ICommunityGroupsService {
  private readonly http = inject(HttpClient);
  private readonly workspace = inject(GroupWorkspaceContextService);
  private readonly url = `${environment.apiBaseUrl ?? '/api'}/groups`;
  async sync(userId: string, request: GroupSyncRequest, signal?: AbortSignal): Promise<GroupSyncResponse> {
    signal?.throwIfAborted();
    const result = await firstValueFrom(this.http.post<GroupSyncResponse>(`${this.url}/sync`, { ...request, userId, groupType: this.workspace.groupType() }));
    signal?.throwIfAborted(); return result;
  }
  workspaces(userId: string): Promise<GroupWorkspaceSnapshot> {
    return firstValueFrom(this.http.get<GroupWorkspaceSnapshot>(`${this.url}/workspaces`, { params: { userId, groupType: this.workspace.groupType() } }));
  }
  async page(userId: string, query: ListQuery<GroupFilters>, signal?: AbortSignal): Promise<PageResult<CommunityGroupSummary, GroupWorkspaceSnapshot>> {
    signal?.throwIfAborted();
    const page = await firstValueFrom(this.http.get<PageResult<CommunityGroupSummary, GroupWorkspaceSnapshot>>(this.url, { params: {
      userId, groupType: this.workspace.groupType(), bucket: query.filters?.bucket ?? 'explore', category: query.filters?.category ?? '',
      ...(query.sort ? { sort: query.sort } : {}),
      pageSize: query.pageSize, ...(query.cursor ? { cursor: query.cursor } : {})
    } }));
    signal?.throwIfAborted(); return page;
  }
  async detail(userId: string, id: string, signal?: AbortSignal): Promise<CommunityGroup> {
    signal?.throwIfAborted();
    const group = await firstValueFrom(this.http.get<CommunityGroup>(`${this.url}/${encodeURIComponent(id)}`, { params: { userId } }));
    signal?.throwIfAborted(); return group;
  }
  save(request: SaveCommunityGroup): Promise<CommunityGroup> { return firstValueFrom(this.http.post<CommunityGroup>(this.url, request)); }
  join(userId: string, groupId: string): Promise<CommunityGroup> {
    return firstValueFrom(this.http.post<CommunityGroup>(`${this.url}/join`, { userId, groupId }));
  }
  report(userId: string, groupId: string, details: string): Promise<void> {
    return firstValueFrom(this.http.post<void>(`${this.url}/report`, { userId, groupId, details }));
  }
}
