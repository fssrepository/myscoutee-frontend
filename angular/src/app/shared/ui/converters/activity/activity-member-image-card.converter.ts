import type { ActivityMemberOwnerType } from '../../../core/common/workspace-constants';
import type { ActivityMemberDTO } from '../../../core/contracts/common/activity.interface';
import type { ImageCardData } from '@fssrepository/myscoutee-components';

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
  private static readonly roles = {
    Admin: {
      key: 'admin.role.label',
      icon: 'admin_panel_settings',
      palette: 'blue',
      status: 'admin',
      tone: 'admin'
    },
    Manager: {
      key: 'members.role.manager',
      icon: 'badge',
      palette: 'gold',
      status: 'manager',
      tone: 'manager'
    },
    Member: { key: 'member', icon: 'person', palette: 'green', status: 'member', tone: 'accepted' }
  } as const;

  static convert(
    dto: ActivityMemberDTO,
    options: ActivityMemberImageCardConverterOptions = {}
  ): ImageCardData {
    const roleName = dto.role === 'Admin' || dto.role === 'Manager' ? dto.role : 'Member';
    const role = this.roles[roleName];
    const roleLabel = options.translate?.(role.key) ?? roleName;
    const age = Math.max(0, Math.trunc(Number(dto.profile?.age) || 0));
    const voter =
      options.ownerType === 'community' && dto.status === 'accepted' && dto.votingEligible === true;
    const voterLabel = options.voterLabel || 'Voter';
    const checkedInAt =
      dto.status === 'accepted' && dto.attendanceStatus === 'checked-in'
        ? dto.checkedInAtIso?.trim()
        : undefined;
    const checkedInLabel = options.checkedInLabel?.trim() || 'Checked in';
    const checkedInDetail = checkedInAt
      ? [checkedInLabel, options.formatCheckedInAt ? options.formatCheckedInAt(checkedInAt) : checkedInAt]
          .filter(Boolean)
          .join(' · ')
      : null;
    const paymentPending = dto.status === 'pending' && dto.requestKind === 'payment';
    const paymentPendingLabel = options.paymentPendingLabel || 'Waiting for payment';
    const join = this.isJoinRequest(dto);
    const statusLabel =
      dto.status === 'accepted'
        ? roleLabel
        : paymentPending
          ? paymentPendingLabel
          : this.statusLabel(dto, options, join);
    const pendingDetail =
      dto.organizerOnly === true
        ? 'Organizer only'
        : (dto.status === 'pending' && !paymentPending) || dto.status === 'disqualified'
          ? statusLabel
          : null;
    const statusChipLabel = checkedInDetail ?? (dto.status === 'deleted' ? roleLabel : statusLabel);
    const style = checkedInAt
      ? ({ icon: 'how_to_reg', palette: 'green', status: 'checked-in', tone: 'checked-in' } as const)
      : dto.status === 'disqualified'
        ? ({ icon: 'gavel', palette: 'muted', status: 'disqualified', tone: 'disqualified' } as const)
        : dto.status === 'accepted' || dto.status === 'deleted'
          ? role
          : ({
              icon: join || dto.requestKind === 'payment' ? 'pending_actions' : 'outgoing_mail',
              palette: 'orange',
              status: 'invite-pending',
              tone: 'invite-pending'
            } as const);

    return {
      id: dto.id,
      title: age > 0 ? `${dto.name}, ${age}` : dto.name,
      subtitle: `${roleLabel} · ${dto.city}`,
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
        `member-card-tone-${dto.status === 'deleted' ? 'deleted' : style.tone}`,
        dto.status === 'deleted' ? 'ui-image-card--deleted' : '',
        options.menuOpen === true ? 'menu-open' : ''
      ]
        .filter(Boolean)
        .join(' '),
      statusChip: {
        icon: voter ? 'how_to_vote' : style.icon,
        label: voter ? voterLabel : checkedInAt ? checkedInLabel : null,
        title: voter ? voterLabel : statusChipLabel,
        ariaLabel: voter ? voterLabel : statusChipLabel,
        palette: voter ? 'violet' : style.palette,
        className: voter ? '' : `member-status-${style.status}`
      },
      badge: paymentPending
        ? {
            label: paymentPendingLabel,
            ariaLabel: paymentPendingLabel,
            pending: true,
            className: 'ui-image-card__badge--payment-pending'
          }
        : dto.status === 'deleted'
          ? {
              label: statusLabel,
              ariaLabel: statusLabel,
              className: 'ui-image-card__badge--danger'
            }
          : null
    };
  }

  private static statusLabel(
    dto: ActivityMemberDTO,
    options: ActivityMemberImageCardConverterOptions,
    join: boolean
  ): string {
    if (dto.status === 'disqualified') {
      return options.translate?.('members.status.disqualified') ?? 'Disqualified';
    }
    if (dto.status === 'deleted') {
      return options.translate?.('deleted') ?? 'Deleted';
    }
    if (join) {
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

  private static isJoinRequest(dto: ActivityMemberDTO): boolean {
    if (
      dto.status === 'pending' &&
      dto.requestKind !== 'approval' &&
      (dto.requestKind === 'invite' ||
        dto.requestKind === 'waitlist-invite' ||
        dto.pendingSource === 'admin' ||
        dto.statusText.toLowerCase().includes('admin approval'))
    ) {
      return false;
    }
    return (
      dto.requestKind === 'join' ||
      dto.requestKind === 'approval' ||
      dto.requestKind === 'waitlist' ||
      (dto.requestKind == null && dto.pendingSource === 'member')
    );
  }
}
