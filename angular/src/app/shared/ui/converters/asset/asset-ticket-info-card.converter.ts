import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { AssetTicketBuilder } from '../../../core/base/builders/assets/asset-ticket.builder';
import type * as AssetContracts from '../../../core/contracts/assets/asset.interface';
import type * as AppConstants from '../../../core/common/workspace-constants';
import { type InfoCardData, type UiListConverter } from '@fssrepository/myscoutee-components';

export type AssetTicketInfoCardModel = InfoCardData;

export interface AssetTicketInfoCardConverterOptions {
  groupLabel?: string | null;
}

export class AssetTicketInfoCardConverter {
  static convert(
    row: AssetContracts.AssetTicketDTO,
    options: AssetTicketInfoCardConverterOptions = {}
  ): AssetTicketInfoCardModel {
    return {
      id: AssetTicketBuilder.identity(row),
      dateIso: row.dateIso,
      distanceMetersExact: row.distanceMetersExact,
      status: row.usedAtIso ? 'used' : 'active',
      groupLabel: options.groupLabel ?? null,
      title: row.title,
      imageUrl: this.ticketImageUrl(row),
      metaRows: [this.ticketMetaLine(row)],
      description: row.subtitle,
      surfaceTone: row.usedAtIso ? 'published' : 'default',
      leadingIcon: {
        icon: this.ticketLeadingIcon(row),
        tone: this.ticketLeadingIconTone(row)
      },
      mediaStart: {
        variant: 'badge',
        layout: 'avatar-metric',
        tone: 'cool',
        leadingAccessory: {
          label: this.ticketSourceAvatarLabel(row),
          tone: this.ticketSourceAvatarTone(row)
        },
        interactive: false,
        ariaLabel: null
      },
      mediaEnd: {
        variant: 'badge',
        tone: row.usedAtIso ? 'stage-finalized' : 'default',
        icon: row.usedAtIso ? 'check_circle' : 'qr_code_2',
        label: row.usedAtIso ? 'asset.ticket.checked.in' : null,
        interactive: true,
        ariaLabel: row.usedAtIso
          ? 'asset.ticket.checkin.details.aria'
          : 'asset.ticket.qr.open.aria'
      },
      clickable: false
    };
  }

  static convertList(
    rows: readonly AssetContracts.AssetTicketDTO[],
    options: AssetTicketInfoCardConverterOptions = {}
  ): AssetTicketInfoCardModel[] {
    return rows.map(row => this.convert(row, options));
  }

  static groupLabel(dateIso: string): string {
    return AssetTicketBuilder.groupLabel(dateIso);
  }

  private static ticketImageUrl(row: AssetContracts.AssetTicketDTO): string {
    return `${row.imageUrl ?? ''}`.trim() || 'https://picsum.photos/seed/event-default/1200/700';
  }

  private static ticketMetaLine(row: AssetContracts.AssetTicketDTO): string {
    const source = [row.type === 'hosting' ? 'Hosting' : 'Event', row.workspaceGroupName?.trim()].filter(Boolean).join(' · ');
    return `${source} · ${AssetTicketBuilder.dateLabel(row)} · ${this.ticketDistanceLabel(row.distanceMetersExact)}`;
  }

  private static ticketDistanceLabel(distanceMeters: number | null | undefined): string {
    const meters = Number.isFinite(distanceMeters) ? Math.max(0, Math.trunc(Number(distanceMeters))) : 0;
    const rounded = Math.round((meters / 1000) * 10) / 10;
    return Number.isInteger(rounded) ? `${rounded} km` : `${rounded.toFixed(1)} km`;
  }

  private static ticketLeadingIcon(row: AssetContracts.AssetTicketDTO): string {
    const visibility = this.ticketVisibility(row);
    if (visibility === 'Friends only') {
      return 'groups';
    }
    if (visibility === 'Invitation only') {
      return 'mail_lock';
    }
    return 'public';
  }

  private static ticketLeadingIconTone(
    row: AssetContracts.AssetTicketDTO
  ): NonNullable<InfoCardData['leadingIcon']>['tone'] {
    const visibility = this.ticketVisibility(row);
    if (visibility === 'Friends only') {
      return 'friends';
    }
    if (visibility === 'Invitation only') {
      return 'invitation';
    }
    return 'public';
  }

  private static ticketVisibility(row: AssetContracts.AssetTicketDTO): AppConstants.EventVisibility {
    const visibility = row.visibility;
    if (visibility === 'Friends only' || visibility === 'Invitation only') {
      return visibility;
    }
    return 'Public';
  }

  private static ticketSourceAvatarTone(
    row: AssetContracts.AssetTicketDTO
  ): NonNullable<NonNullable<InfoCardData['mediaStart']>['leadingAccessory']>['tone'] {
    const toneIndex = (AppUtils.hashText(`${row.type}:${row.id}:${row.title}`) % 8) + 1;
    return `tone-${toneIndex}` as NonNullable<NonNullable<InfoCardData['mediaStart']>['leadingAccessory']>['tone'];
  }

  private static ticketSourceAvatarLabel(row: AssetContracts.AssetTicketDTO): string {
    const explicit = `${row.avatarInitials ?? row.creatorInitials ?? ''}`.trim();
    if (explicit) {
      return explicit.slice(0, 2).toUpperCase();
    }
    return AppUtils.initialsFromText(row.creatorName?.trim() || row.title);
  }
}

export const assetTicketInfoCardConverter =
  AssetTicketInfoCardConverter satisfies UiListConverter<
    AssetContracts.AssetTicketDTO,
    AssetTicketInfoCardModel,
    AssetTicketInfoCardConverterOptions
  >;
