import type { ActivityMemberOwnerType } from '../../../core/common/workspace-constants';
import type { ActivityMemberDTO } from '../../../core/contracts/common/activity.interface';
import { type AppMenuPalette, type ImageCardData, type UiListConverter } from '@fssrepository/myscoutee-components';

export interface ActivityMemberImageCardConverterOptions {
  ownerType?: ActivityMemberOwnerType | null;
  translate?: (key: string) => string;
  menuOpen?: boolean;
  checkedInLabel?: string;
  voterLabel?: string;
  paymentPendingLabel?: string;
  formatCheckedInAt?: (value: string) => string;
}

export class ActivityMemberImageCardConverter {
  static convert(
    dto: ActivityMemberDTO,
    options: ActivityMemberImageCardConverterOptions = {}
  ): ImageCardData {
    const voterLabel = options.voterLabel || 'Voter';
    const voter = options.ownerType === 'community' && dto.status === 'accepted' && dto.votingEligible === true;
    const age = Math.max(0, Math.trunc(Number(dto.profile?.age) || 0));
    const statusLabel = this.statusLabel(dto, options);
    const checkedIn = this.isCheckedIn(dto);
    const checkedInLabel = options.checkedInLabel?.trim() || 'Checked in';
    const checkedInAt = `${dto.checkedInAtIso ?? ''}`.trim();
    const checkedInDetail = checkedIn
      ? [checkedInLabel, checkedInAt && options.formatCheckedInAt
          ? options.formatCheckedInAt(checkedInAt)
          : checkedInAt]
          .filter(Boolean)
          .join(' · ')
      : null;
    const paymentPending = dto.status === 'pending' && dto.requestKind === 'payment';
    const paymentPendingLabel = options.paymentPendingLabel || 'Waiting for payment';
    const pendingDetail = dto.organizerOnly === true
      ? 'Organizer only'
      : paymentPending ? null
      : dto.status === 'pending' || dto.status === 'disqualified'
      ? statusLabel
      : null;
    const statusChipLabel = paymentPending ? paymentPendingLabel : checkedIn
      ? checkedInDetail || checkedInLabel
      : (dto.status === 'deleted' ? this.roleLabel(dto, options) : statusLabel);

    return {
      id: dto.id,
      title: age > 0 ? `${dto.name}, ${age}` : dto.name,
      subtitle: `${this.roleLabel(dto, options)} · ${dto.city}`,
      detail: checkedInDetail || pendingDetail,
      imageUrl: dto.avatarUrl,
      aspectRatio: '3 / 4',
      mediaFit: 'contain',
      placeholderIcon: 'highlight_off',
      placeholderLabel: dto.initials,
      layout: 'overlay',
      toneClass: [
        'subevent-member-image-card',
        'activity-member-image-card',
        this.toneClass(dto),
        dto.status === 'deleted' ? 'ui-image-card--deleted' : '',
        options.menuOpen === true ? 'menu-open' : ''
      ].filter(Boolean).join(' '),
      statusChip: {
        icon: voter ? 'how_to_vote' : this.statusIcon(dto),
        label: voter ? voterLabel : checkedIn ? checkedInLabel : null,
        title: voter ? voterLabel : statusChipLabel,
        ariaLabel: voter ? voterLabel : statusChipLabel,
        palette: voter ? 'violet' : this.statusPalette(dto),
        className: voter ? '' : this.statusClass(dto)
      },
      badge: paymentPending
        ? { label: paymentPendingLabel, ariaLabel: paymentPendingLabel, pending: true,
            className: 'ui-image-card__badge--payment-pending' }
        : dto.status === 'deleted'
        ? {
          label: statusLabel,
          ariaLabel: statusLabel,
          className: 'ui-image-card__badge--danger'
        }
        : null
    };
  }

  static convertList(
    dtos: readonly ActivityMemberDTO[],
    options: ActivityMemberImageCardConverterOptions = {}
  ): ImageCardData[] {
    return dtos.map(dto => this.convert(dto, options));
  }

  private static toneClass(dto: ActivityMemberDTO): string {
    if (this.isCheckedIn(dto)) {
      return 'member-card-tone-checked-in';
    }
    if (dto.status === 'disqualified') {
      return 'member-card-tone-disqualified';
    }
    if (dto.status === 'deleted') {
      return 'member-card-tone-deleted';
    }
    if (dto.status === 'accepted') {
      if (dto.role === 'Admin') {
        return 'member-card-tone-admin';
      }
      if (dto.role === 'Manager') {
        return 'member-card-tone-manager';
      }
      return 'member-card-tone-accepted';
    }
    return 'member-card-tone-invite-pending';
  }

  private static statusClass(dto: ActivityMemberDTO): string {
    if (this.isCheckedIn(dto)) {
      return 'member-status-checked-in';
    }
    if (dto.status === 'disqualified') {
      return 'member-status-disqualified';
    }
    if (dto.status === 'accepted' || dto.status === 'deleted') {
      if (dto.role === 'Admin') {
        return 'member-status-admin';
      }
      if (dto.role === 'Manager') {
        return 'member-status-manager';
      }
      return 'member-status-member';
    }
    return 'member-status-invite-pending';
  }

  private static statusIcon(dto: ActivityMemberDTO): string {
    if (this.isCheckedIn(dto)) {
      return 'how_to_reg';
    }
    if (dto.status === 'disqualified') {
      return 'gavel';
    }
    if (dto.status === 'accepted' || dto.status === 'deleted') {
      if (dto.role === 'Admin') {
        return 'admin_panel_settings';
      }
      if (dto.role === 'Manager') {
        return 'badge';
      }
      return 'person';
    }
    if (this.isJoinRequest(dto) || dto.requestKind === 'payment') {
      return 'pending_actions';
    }
    return 'outgoing_mail';
  }

  private static statusLabel(dto: ActivityMemberDTO, options: ActivityMemberImageCardConverterOptions): string {
    if (dto.status === 'disqualified') {
      return options.translate?.('members.status.disqualified') ?? 'Disqualified';
    }
    if (dto.status === 'deleted') {
      return options.translate?.('deleted') ?? 'Deleted';
    }
    if (dto.status === 'accepted') {
      return this.roleLabel(dto, options);
    }
    if (dto.requestKind === 'payment') {
      return options.translate?.('event.member.payment.pending') ?? 'Waiting for payment';
    }
    if (this.isJoinRequest(dto)) {
      if (dto.requestKind === 'waitlist') {
        return 'waiting.list';
      }
      if (options.ownerType === 'asset') {
        return options.translate?.('asset.member.approval.pending') ?? 'Waiting For Owner Approval';
      }
      return options.translate?.('event.member.approval.pending') ?? 'Waiting For Admin Approval';
    }
    if (dto.pendingSource === 'admin') {
      return options.translate?.('invitation.pending') ?? 'Invitation Pending';
    }
    return options.translate?.('event.member.approval.pending') ?? 'Waiting For Admin Approval';
  }

  private static statusPalette(dto: ActivityMemberDTO): AppMenuPalette {
    if (this.isCheckedIn(dto)) {
      return 'green';
    }
    if (dto.status === 'disqualified') {
      return 'muted';
    }
    if (dto.status === 'accepted' || dto.status === 'deleted') {
      if (dto.role === 'Admin') {
        return 'blue';
      }
      if (dto.role === 'Manager') {
        return 'gold';
      }
      return 'green';
    }
    return 'orange';
  }

  private static roleLabel(dto: ActivityMemberDTO, options: ActivityMemberImageCardConverterOptions): string {
    if (dto.role === 'Admin') {
      return options.translate?.('admin.role.label') ?? 'Admin';
    }
    if (dto.role === 'Manager') {
      return options.translate?.('members.role.manager') ?? 'Manager';
    }
    return options.translate?.('member') ?? 'Member';
  }

  private static isJoinRequest(dto: ActivityMemberDTO): boolean {
    if (dto.status === 'pending'
        && dto.requestKind !== 'approval'
        && (
          dto.requestKind === 'invite'
          || dto.requestKind === 'waitlist-invite'
          || dto.pendingSource === 'admin'
          || dto.statusText.toLowerCase().includes('admin approval')
        )) {
      return false;
    }
    return dto.requestKind === 'join'
      || dto.requestKind === 'approval'
      || dto.requestKind === 'waitlist'
      || (dto.requestKind == null && dto.pendingSource === 'member');
  }

  private static isCheckedIn(dto: ActivityMemberDTO): boolean {
    return dto.status === 'accepted'
      && dto.attendanceStatus === 'checked-in'
      && `${dto.checkedInAtIso ?? ''}`.trim().length > 0;
  }
}

export const activityMemberImageCardConverter =
  ActivityMemberImageCardConverter satisfies UiListConverter<
    ActivityMemberDTO,
    ImageCardData,
    ActivityMemberImageCardConverterOptions
  >;
