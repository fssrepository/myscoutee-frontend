import { AssetTicketBuilder } from './asset-ticket.builder';

import type * as AssetContracts from '../../../contracts/assets/asset.interface';

describe('AssetTicketBuilder', () => {
  it('keeps scan identity, explicit revisions, the display time and invalid-date fallbacks', () => {
    const row = ticketRow({revision: ' rev-1 '});
    expect(AssetTicketBuilder.identity(row)).toBe('events:event-1');
    expect(AssetTicketBuilder.pollPosition(row)).toBe(row.dateIso);
    expect(AssetTicketBuilder.revision(row)).toBe('rev-1');
    const time = new Date(row.dateIso);
    expect(AssetTicketBuilder.dateLabel(row)).toBe(time.toLocaleString('en-US', {
      month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
    }));
    expect(AssetTicketBuilder.groupLabel(row.dateIso)).toBe(time.toLocaleDateString('en-US', {
      weekday: 'short', month: 'short', day: 'numeric'
    }));
    expect(AssetTicketBuilder.dateLabel(ticketRow({dateIso: 'invalid'}))).toBe('Tonight');
    expect(AssetTicketBuilder.groupLabel('invalid')).toBe('Date unavailable');
    const original = AssetTicketBuilder.revision(ticketRow());
    expect(AssetTicketBuilder.revision(ticketRow({workspaceGroupName: 'New'}))).not.toBe(original);
    expect(AssetTicketBuilder.revision(ticketRow({distanceMetersExact: 1234}))).not.toBe(original);
  });

  it('keeps the original holder when present and falls back for missing demo metadata', () => {
    expect(AssetTicketBuilder.createDemoScanCode('', 'viewer')).toBe('');
    expect(AssetTicketBuilder.createDemoScanCode('event', ' ')).toBe('');
    expect(AssetTicketBuilder.createScanPayload(ticketRow({holderUserId: '', isAdmin: true, issuedAtIso: ' ',
      usedAtIso: ' used '}), {id: ' organizer ', initials: ' AB ', age: -1})).toMatchObject({
        holderUserId: 'organizer', holderInitials: 'AB', holderAge: 0, holderName: 'Ticket Holder', holderRole: 'Admin',
        issuedAtIso: ticketRow().dateIso, usedAtIso: 'used', holderCity: ''
      });
    expect(AssetTicketBuilder.createScanPayload(ticketRow({holderUserId: '', startAt: '2026-10-01'}), {}))
      .toMatchObject({holderUserId: '', issuedAtIso: '2026-10-01', holderRole: 'Member'});
  });

  it('selects by end time, paginates by start time and keeps supplied cards isolated', () => {
    const past = ticketRow({id: 'past', dateIso: '2020-01-01'});
    const early = ticketRow({id: 'early', dateIso: '2019-01-01'});
    const ongoing = ticketRow({id: 'ongoing', dateIso: '2020-01-01', endAt: '2040-01-01'});
    const index = AssetTicketBuilder.index([early, ongoing, past], 'past');
    const result = AssetTicketBuilder.page(index, {userId: 'v', order: 'past', page: 1, pageSize: 1});
    expect(result.items.map(item => item.id)).toEqual(['early']);
    expect(result.total).toBe(2);
    result.items[0].title = 'mutated';
    expect(early.title).toBe('Evening event');
    expect(AssetTicketBuilder.page(index, {userId: 'v', order: 'past', page: 100, pageSize: 1}).items).toEqual([]);
  });

  it('does not re-emit known cards and resolves repeated keys within the requested window', () => {
    const [a,b,c] = ['a','b','c'].map(id => ticketRow({id, revision: 'r'}));
    const index = AssetTicketBuilder.index([a,b,b,c], 'upcoming');
    const result = AssetTicketBuilder.sync(index, {userId: 'v', order: 'upcoming', limit: 0,
      loadedTail: {id: 'not-loaded', dateIso: ''}, knownItems: [
        {id: ' ', revision: ''}, {id: 'events:c', revision: 'r'}, {id: 'events:a', revision: 'r'}
      ]});
    expect(result.upserts.map(row => row.id)).toEqual(['b']);
    expect(result.removedIds).toEqual([]);
  });

  it('handles invalid timestamps, minimum page size and a hole before the known tail', () => {
    const invalid = ticketRow({dateIso: 'invalid'});
    const past = AssetTicketBuilder.index([invalid], 'past');
    expect(AssetTicketBuilder.page(past, {userId: 'v', order: 'past', page: 0, pageSize: 0}).items).toEqual([invalid]);
    const index = AssetTicketBuilder.index(['a','b','c'].map(id => ticketRow({id, revision: 'r'})), 'upcoming');
    const sync = AssetTicketBuilder.sync(index, {userId: 'v', order: 'upcoming', limit: 2, loadedTail: null,
      knownItems: [{id: 'events:b', revision: 'r'}]});
    expect(sync.upserts.map(row => row.id)).toEqual(['a', 'c']);
  });

  it('uses the server-issued scan code without serializing holder or event data into it', () => {
    const row = ticketRow({
      scanCode: 'TKT-opaque-server-value'
    });

    const payload = AssetTicketBuilder.createScanPayload(row, {
      id: 'holder-1',
      name: 'Sensitive Person',
      age: 31,
      city: 'Sensitive City'
    });

    expect(payload.code).toBe('TKT-opaque-server-value');
    expect(payload.code).not.toContain('Sensitive Person');
    expect(payload.code).not.toContain('Sensitive City');
  });

  it('creates deterministic opaque demo codes without embedding event or holder ids', () => {
    const code = AssetTicketBuilder.createDemoScanCode('event/with space', 'holder@example');

    expect(code).toMatch(/^DEMO-[0-9a-f]{32}$/);
    expect(code).toBe(AssetTicketBuilder.createDemoScanCode('event/with space', 'holder@example'));
    expect(code).not.toContain('event');
    expect(code).not.toContain('holder');
    expect(AssetTicketBuilder.isDemoScanCode(code)).toBe(true);
    expect(AssetTicketBuilder.isDemoScanCode(`${code}tampered`)).toBe(false);
    expect(code).not.toBe(AssetTicketBuilder.createDemoScanCode('event/with space', 'other-holder'));
  });
});

function ticketRow(overrides: Partial<AssetContracts.AssetTicketDTO> = {}): AssetContracts.AssetTicketDTO {
  return {
    id: 'event-1',
    scanCode: 'TKT-code',
    holderUserId: 'holder-1',
    usedAtIso: null,
    type: 'events',
    title: 'Evening event',
    subtitle: 'Main hall',
    detail: 'Tonight',
    dateIso: '2030-04-18T19:00:00.000Z',
    ...overrides
  };
}
