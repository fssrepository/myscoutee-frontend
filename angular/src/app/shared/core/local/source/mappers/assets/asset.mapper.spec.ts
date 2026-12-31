import { describe, expect, it, vi } from 'vitest';
import type { AssetDetailDTO, AssetDTO } from '../../../../contracts/assets/asset.interface';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import type { WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
import type { EventTicketRecord } from '../../entity/events/event-ticket.entity';
import { LocalAssetTicketsMapper, LocalAssetsMapper as mapper } from './asset.mapper';

function card(): AssetDTO {
  return {
    id: ' van ', type: 'Transport', title: ' Van ', subtitle: ' Ride ', city: ' Budapest ',
    capacityTotal: 4, quantity: 1, imageUrl: ' van.jpg ', description: ' Fast ',
    sourceLink: ' https://example.org/van ',
    requests: [{ id: ' pass ', name: ' Guest ', gender: 'woman', status: 'pending', initials: 'G',
      note: ' Thank you ', booking: { acceptedPolicyIds: ['p'] } }]
  };
}

function room(): AssetDetailDTO {
  const {description, ...summary} = card();
  return {...summary, type: 'Accommodation', details: description, sourceLink: ' room ',
    routes: [' ', ' Lobby '], topics: ['Business'], ownerUserId: ' host ', policiesEnabled: true,
    policies: [{id: 'p', title: ' No pets ', description: '', required: true}]};
}

describe('local asset projections', () => {
  it('keeps source links through summary import and normalizes each request once', () => {
    const normalize = vi.spyOn(mapper, 'normalizeRequests');
    try {
      const record = mapper.toAssetRecord(card(), ' owner ')!;
      expect(record).toMatchObject({id: 'van', ownerUserId: 'owner', details: 'Fast', sourceLink: 'https://example.org/van'});
      expect(mapper.toAssetDto(record).sourceLink).toBe('https://example.org/van');
      expect(normalize).toHaveBeenCalledOnce();
      normalize.mockClear();
      expect(mapper.toAssetRecord(room(), 'owner')?.ownerUserId).toBe('host');
      expect(normalize).toHaveBeenCalledOnce();
    } finally {
      normalize.mockRestore();
    }
  });

  it('copies nested details and derives summary metadata without sharing mutable lists', () => {
    const source = room();
    const record = mapper.toAssetRecord(source, 'owner')!;
    const copy = mapper.cloneRecord(record);
    const detail = mapper.toAssetDetailDto(record);
    const [summary] = mapper.toAssetDtos([record]);
    expect(summary).toMatchObject({locationLabel: 'Lobby', policyCount: 1, description: 'Fast', sourceLink: 'room'});
    expect(detail).toMatchObject({details: 'Fast', routes: ['Lobby'], topics: ['Business'], policies: [{title: 'No pets'}]});
    expect(detail.pricing).not.toBe(record.pricing);
    expect(copy.pricing).not.toBe(record.pricing);
    copy.requests[0].booking!.acceptedPolicyIds!.push('q');
    detail.policies![0].title = 'Changed';
    detail.routes!.push('Side door');
    expect(record.requests[0].booking!.acceptedPolicyIds).toEqual(['p']);
    expect(record.policies![0].title).toBe('No pets');
    expect(record.routes).toEqual(['Lobby']);
    expect(source.policies![0].title).toBe(' No pets ');
    expect(mapper.toAssetDto({...record, routes: undefined, policies: undefined})).toMatchObject({
      locationLabel: 'Budapest', policyCount: 0
    });
  });

  it('keeps visibility and owner data in summaries and detail projections', () => {
    (['Friends only', 'Invitation only', 'Public'] as const).forEach(visibility => {
      const entry = {...room(), visibility};
      expect(mapper.normalizeCard(entry)?.visibility).toBe(visibility);
      expect(mapper.normalizeDetail(entry)?.visibility).toBe(visibility);
    });
    const asset = card();
    const [clone] = mapper.cloneCards([asset]);
    expect(mapper.normalizeCard({id: 'legacy', type: 'Transport', description: ''} as AssetDTO))
      .toMatchObject({imageUrl: '', sourceLink: ''});
    expect(mapper.normalizeRequests([{...asset.requests[0], booking: null}])[0].booking).toBeNull();
    expect(clone.requests[0]).not.toBe(asset.requests[0]);
    expect(mapper.normalizeCards([asset, {...asset, id: ''}])).toMatchObject([{id: 'van'}]);
    expect(mapper.normalizeDetail(null)).toBeNull();
    expect(mapper.toAssetRecord({...asset, id: ''}, 'owner')).toBeNull();
    expect(mapper.fallbackAssetDto(asset).id).toBe('van');
    expect(mapper.fallbackAssetDto({...asset, id: '', menuActions: ['view'], ownerName: ' Bob ',
      ownerAvatarUrl: ' img ', ownerReleasedAtIso: ' 2020-01-02 ', ownerUserId: ' joe '}))
      .toMatchObject({id: '', ownerName: 'Bob', ownerAvatarUrl: 'img', ownerReleasedAtIso: '2020-01-02',
        ownerUserId: 'joe', menuActions: ['view']});
    expect(mapper.fallbackAssetDto({description: ' legacy '} as AssetDTO))
      .toMatchObject({id: '', type: 'Transport', title: '', subtitle: '', city: '', requests: [], description: 'legacy'});
  });

  it('handles incomplete local records, ignores removed requests and isolates menu overrides', () => {
    const record = mapper.toAssetRecord(card(), 'owner')!;
    record.requests.push({...record.requests[0], id: 'removed', recordStatus: 'D'});
    const legacy = {...record, policies: undefined, routes: undefined, topics: undefined, menuActions: undefined};
    expect(mapper.cloneRecord(legacy)).toMatchObject({routes: [], topics: [], policies: [], menuActions: []});
    expect(mapper.toAssetDetailDto(legacy)).toMatchObject({routes: [], topics: [], policies: [], menuActions: []});
    const result = mapper.toAssetDto(record, {
      viewerUserId: ' guest ', resolveMenuActions: (_, viewer) => [viewer],
      resolveRequestMenuActions: (_, request, viewer) => [viewer, request.id]
    });
    expect(result.menuActions).toEqual(['guest']);
    expect(result.requests).toMatchObject([{id: 'pass', menuActions: ['guest', 'pass']}]);
    expect(mapper.normalizeRequests([{...card().requests[0], booking: {}}, {...card().requests[0], id: ''}]))
      .toMatchObject([{booking: {acceptedPolicyIds: []}}]);
    expect(mapper.assetRequestMetrics({allItems: 2.7, assignedItems: -1, activeItems: 2, pendingItems: NaN, borrowedItems: 1}))
      .toEqual({allItems: 2, assignedItems: 0, activeItems: 2, pendingItems: 0, borrowedItems: 1});
  });

  it('only emits active tickets and changes revisions with the workspace, holder use and creator', () => {
    const ticket: EventTicketRecord = {id: 't', status: 'A', code: 'code', eventId: 'trip', holderUserId: 'guest',
      issuedAtIso: '2035-01-02T10:00', usedAtIso: null, usedByUserId: null};
    const event = {id: 'trip', creatorUserId: 'host', creatorName: 'Saved', distanceKm: 1.75} as ActivityEventRecord;
    const [plain] = LocalAssetTicketsMapper.toTicketDTOs([{ticket, event}, {ticket: {...ticket, status: 'D'}, event}]);
    expect(plain).toMatchObject({creatorName: 'Saved', distanceMetersExact: 1750, usedAtIso: null});
    const creator = {name: ' Jan ', workspaceGroupId: 'org'} as WorkspaceUserRecord;
    const [updated] = LocalAssetTicketsMapper.toTicketDTOs([{ticket: {...ticket, usedAtIso: '2035-01-03T10:00'}, event}],
      {host: creator}, {org: {name: 'Club'}});
    expect(updated).toMatchObject({creatorName: 'Jan', workspaceGroupName: 'Club', usedAtIso: '2035-01-03T10:00'});
    expect(updated.revision).not.toBe(plain.revision);
    expect(LocalAssetTicketsMapper.toTicketDTO(ticket, event).revision).toBe(plain.revision);
    const legacy = {id: 'trip', creatorName: 'Unknown'} as ActivityEventRecord;
    expect(LocalAssetTicketsMapper.toTicketDTOs([{ticket, event: legacy}])[0].distanceMetersExact).toBe(0);
  });
});
