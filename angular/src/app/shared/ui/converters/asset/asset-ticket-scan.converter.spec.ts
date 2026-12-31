import { AssetTicketScanConverter } from './asset-ticket-scan.converter';

import type * as AssetContracts from '../../../core/contracts/assets/asset.interface';

describe('AssetTicketScanConverter', () => {
  it('falls back to profile details and keeps ticket details when supplied', () => {
    expect(AssetTicketScanConverter.convert(null, null)).toEqual(AssetTicketScanConverter.empty());
    const user = {initials: ' AB ', images: [' profile ']};
    expect(AssetTicketScanConverter.convert(payload({eventTimeframe: '', eventDateLabel: 'Today'}), user))
      .toMatchObject({initials: 'AB', avatarUrl: 'profile', dateLine: 'Today'});
    expect(AssetTicketScanConverter.convert(payload({holderAvatarUrl: ' ticket ', holderInitials: ' TH '}), user))
      .toMatchObject({initials: 'TH', avatarUrl: 'ticket'});
  });

  it('renders the ticket code and skips blank input', async () => {
    expect(await AssetTicketScanConverter.qrImageDataUrl(' ')).toBe('');
    expect(await AssetTicketScanConverter.qrImageDataUrl(' ticket ')).toMatch(/^data:image\/png;base64,/);
  });

  it('keeps the ordinary Member role in a separate contextual badge', () => {
    const view = AssetTicketScanConverter.convert(payload({ holderRole: 'Member' }), null);

    expect(view.eventLine).toBe('Manual QA event');
    expect(view.roleBadgeLabel).toBe('Member');
    expect(view.eventLine).not.toContain('Member');
  });

  it('keeps a contextual Manager role separate from the event line', () => {
    const view = AssetTicketScanConverter.convert(payload({ holderRole: 'Manager' }), null);

    expect(view.eventLine).toBe('Manual QA event');
    expect(view.roleBadgeLabel).toBe('Manager');
    expect(view.eventLine).not.toContain('Manager');
  });
});

function payload(
  overrides: Partial<AssetContracts.TicketScanPayloadDTO> = {}
): AssetContracts.TicketScanPayloadDTO {
  return {
    code: 'TKT-test',
    holderUserId: 'holder-1',
    holderName: 'Nova Social',
    holderAge: 27,
    holderCity: 'Austin',
    holderRole: 'Member',
    eventId: 'event-1',
    eventTitle: 'Manual QA event',
    eventSubtitle: '',
    eventTimeframe: 'Today',
    eventDateLabel: '',
    issuedAtIso: '2030-04-18T18:00:00.000Z',
    usedAtIso: '',
    ...overrides
  };
}
