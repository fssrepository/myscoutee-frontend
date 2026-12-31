import { AssetTicketInfoCardConverter } from './asset-ticket-info-card.converter';

import type * as AssetContracts from '../../../core/contracts/assets/asset.interface';

describe('AssetTicketInfoCardConverter', () => {
  it('keeps privacy icons, distance, group and avatar fallbacks in list cards', () => {
    const groupLabel = AssetTicketInfoCardConverter.groupLabel('invalid');
    const [friends, invite] = AssetTicketInfoCardConverter.convertList([
      ticketRow({type: 'hosting', workspaceGroupName: ' Group ', visibility: 'Friends only', distanceMetersExact: 1234,
        avatarInitials: ' abc ', imageUrl: ' image ', dateIso: 'invalid'}),
      ticketRow({visibility: 'Invitation only', creatorInitials: 'ab'})
    ], {groupLabel});
    expect(friends).toMatchObject({id: 'hosting:event-1', imageUrl: 'image', groupLabel: 'Date unavailable',
      leadingIcon: {icon: 'groups', tone: 'friends'}, mediaStart: {leadingAccessory: {label: 'AB'}},
      metaRows: ['Hosting · Group · Tonight · 1.2 km']});
    expect(invite.leadingIcon).toEqual({icon: 'mail_lock', tone: 'invitation'});
    expect(AssetTicketInfoCardConverter.convertList([])).toEqual([]);
  });

  it('renders the light organizer monogram even when an image exists', () => {
    const card = AssetTicketInfoCardConverter.convert(ticketRow({
      creatorName: 'Casey Bridge',
      creatorAvatarUrl: ' /media/organizer.webp '
    }));

    expect(card.mediaStart).toMatchObject({
      variant: 'badge',
      layout: 'avatar-metric',
      tone: 'cool',
      leadingAccessory: { label: 'CB' }
    });
  });

  it('uses the organizer monogram when no organizer image exists', () => {
    const card = AssetTicketInfoCardConverter.convert(ticketRow({ creatorName: 'Casey Bridge' }));

    expect(card.mediaStart).toMatchObject({ leadingAccessory: { label: 'CB' } });
  });

  it('keeps the QR action on an unused ticket', () => {
    const card = AssetTicketInfoCardConverter.convert(ticketRow());

    expect(card.surfaceTone).toBe('default');
    expect(card.mediaEnd).toMatchObject({
      icon: 'qr_code_2',
      interactive: true,
      ariaLabel: 'asset.ticket.qr.open.aria'
    });
  });

  it('shows a checked-in action and contextual card tone for a used ticket', () => {
    const card = AssetTicketInfoCardConverter.convert(ticketRow({
      usedAtIso: '2030-04-18T18:45:00.000Z'
    }));

    expect(card.surfaceTone).toBe('published');
    expect(card.mediaEnd).toMatchObject({
      icon: 'check_circle',
      label: 'asset.ticket.checked.in',
      tone: 'stage-finalized',
      interactive: true,
      ariaLabel: 'asset.ticket.checkin.details.aria'
    });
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
