import { describe, expect, it, vi } from 'vitest';

import type { ActivityMemberDTO } from '../../../core/contracts/common/activity.interface';
import { ActivityMemberImageCardConverter } from './activity-member-image-card.converter';

describe('ActivityMemberImageCardConverter', () => {
  it('labels a pending asset invitation as invitation pending', () => {
    const card = ActivityMemberImageCardConverter.convert(pendingInvitation(), {
      ownerType: 'asset'
    });

    expect(card.detail).toBe('Invitation Pending');
    expect(card.statusChip?.title).toBe('Invitation Pending');
  });

  it('labels a scoped Asset Borrow request as waiting for owner approval', () => {
    const card = ActivityMemberImageCardConverter.convert(
      {
        ...pendingInvitation(),
        pendingSource: 'member',
        requestKind: 'join',
        statusText: 'Waiting for owner approval.'
      },
      {
        ownerType: 'asset'
      }
    );

    expect(card.detail).toBe('Waiting For Owner Approval');
    expect(card.statusChip?.title).toBe('Waiting For Owner Approval');
  });

  it('keeps pending styling and adds the localized payment badge above the profile action', () => {
    const card = ActivityMemberImageCardConverter.convert(
      { ...pendingInvitation(), pendingSource: 'member', requestKind: 'payment' },
      { ownerType: 'event', paymentPendingLabel: 'Fizetésre vár' }
    );
    expect(card.statusChip?.palette).toBe('orange');
    expect(card.statusChip?.icon).toBe('pending_actions');
    expect(card.badge).toMatchObject({
      label: 'Fizetésre vár',
      pending: true,
      className: 'ui-image-card__badge--payment-pending'
    });
    expect(card.detail).toBeNull();
  });

  it('shows checked-in attendance without replacing the accepted member role', () => {
    const member: ActivityMemberDTO = {
      ...pendingInvitation(),
      status: 'accepted',
      pendingSource: null,
      requestKind: null,
      attendanceStatus: 'checked-in',
      checkedInAtIso: '2026-08-13T12:34:56Z',
      checkedInByUserId: 'casey',
      checkedInTicketId: 'ticket-1'
    };

    const card = ActivityMemberImageCardConverter.convert(member, {
      ownerType: 'event',
      checkedInLabel: 'Beléptetve',
      formatCheckedInAt: value => `formatted:${value}`
    });

    expect(card.subtitle).toBe('Member · Seattle');
    expect(card.detail).toBe('Beléptetve · formatted:2026-08-13T12:34:56Z');
    expect(card.statusChip).toMatchObject({
      icon: 'how_to_reg',
      label: 'Beléptetve',
      palette: 'green',
      className: 'member-status-checked-in'
    });
  });
  it.each([
    ['Admin', 'admin', 'admin_panel_settings', 'blue', 'admin.role.label'],
    ['Manager', 'manager', 'badge', 'gold', 'members.role.manager'],
    ['Member', 'member', 'person', 'green', 'member']
  ] as const)(
    'uses the %s label once for the subtitle, chip and deleted badge',
    (role, suffix, icon, palette, key) => {
      const member = { ...pendingInvitation(), status: 'accepted' as const, role };
      const translate = vi.fn((key: string) => key);
      const card = ActivityMemberImageCardConverter.convert(member, { translate, menuOpen: true });
      expect(card.statusChip).toMatchObject({
        title: key,
        icon,
        palette,
        className: 'member-status-' + suffix
      });
      expect(card.subtitle).toBe(key + ' · Seattle');
      expect(card.toneClass).toContain(
        'member-card-tone-' + (role === 'Member' ? 'accepted' : suffix) + ' menu-open'
      );
      expect(translate).toHaveBeenCalledExactlyOnceWith(key);
      const deleted = ActivityMemberImageCardConverter.convert({ ...member, status: 'deleted' });
      expect(deleted.statusChip).toMatchObject({ title: role, icon, palette });
      expect(deleted.toneClass).toContain('member-card-tone-deleted ui-image-card--deleted');
      expect(deleted.badge).toMatchObject({ label: 'Deleted' });
    }
  );

  it('distinguishes organizer status, disqualification and attendance', () => {
    const dto = pendingInvitation();
    const card = ActivityMemberImageCardConverter.convert({
      ...dto,
      status: 'accepted',
      organizerOnly: true,
      profile: { age: 34.5 } as ActivityMemberDTO['profile']
    });
    expect(card.title).toBe('Lucas Lane, 34');
    expect(card.detail).toBe('Organizer only');
    const disqualified = ActivityMemberImageCardConverter.convert({ ...dto, status: 'disqualified' });
    expect(disqualified.detail).toBe('Disqualified');
    expect(disqualified.statusChip).toMatchObject({ icon: 'gavel', palette: 'muted' });
    expect(
      ActivityMemberImageCardConverter.convert({
        ...dto,
        status: 'accepted',
        attendanceStatus: 'checked-in',
        checkedInAtIso: ' noon '
      }).detail
    ).toBe('Checked in · noon');
    expect(
      ActivityMemberImageCardConverter.convert({ ...dto, status: 'accepted', attendanceStatus: 'checked-in' })
        .detail
    ).toBeNull();
  });
  it('keeps community voting separate from the event role', () => {
    const dto = { ...pendingInvitation(), status: 'accepted' as const, votingEligible: true };
    expect(
      ActivityMemberImageCardConverter.convert(dto, { ownerType: 'community' }).statusChip
    ).toMatchObject({
      icon: 'how_to_vote',
      label: 'Voter',
      title: 'Voter',
      palette: 'violet',
      className: ''
    });
    expect(
      ActivityMemberImageCardConverter.convert({ ...dto, votingEligible: false }, { ownerType: 'community' })
        .statusChip?.label
    ).toBeNull();
    expect(
      ActivityMemberImageCardConverter.convert(
        { ...dto, status: 'deleted' },
        { ownerType: 'community', translate: k => k }
      ).badge?.label
    ).toBe('deleted');
  });
  it.each([
    ['approval', 'member', 'Waiting For Admin Approval', 'pending_actions'],
    ['waitlist', 'member', 'waiting.list', 'pending_actions'],
    ['waitlist-invite', 'admin', 'Invitation Pending', 'outgoing_mail'],
    [null, 'member', 'Waiting For Admin Approval', 'pending_actions'],
    [null, null, 'Waiting For Admin Approval', 'outgoing_mail'],
    ['invite', 'admin', 'Invitation Pending', 'outgoing_mail']
  ] as const)('renders %s with source %s', (requestKind, pendingSource, title, icon) => {
    const card = ActivityMemberImageCardConverter.convert({
      ...pendingInvitation(),
      requestKind,
      pendingSource,
      statusText: ''
    });
    expect(card.statusChip).toMatchObject({ icon, title, palette: 'orange' });
    expect(card.detail).toBe(title);
  });
  it('uses the caller translations for requests, invitations and disqualifications', () => {
    const dto = pendingInvitation();
    const convert = (values: Partial<ActivityMemberDTO>, ownerType: 'event' | 'asset' = 'event') =>
      ActivityMemberImageCardConverter.convert({ ...dto, ...values }, { ownerType, translate: key => key })
        .statusChip?.title;
    expect(convert({})).toBe('invitation.pending');
    expect(convert({ status: 'disqualified' })).toBe('members.status.disqualified');
    expect(convert({ requestKind: 'approval' }, 'asset')).toBe('asset.member.approval.pending');
    expect(convert({ requestKind: 'approval' })).toBe('event.member.approval.pending');
    expect(convert({ requestKind: null, pendingSource: 'member' })).toBe('event.member.approval.pending');
  });
});

function pendingInvitation(): ActivityMemberDTO {
  return {
    id: 'asset-member-1',
    userId: 'user-1',
    name: 'Lucas Lane',
    initials: 'LL',
    gender: 'man',
    city: 'Seattle',
    statusText: 'Waiting for admin approval.',
    role: 'Member',
    status: 'pending',
    pendingSource: 'admin',
    requestKind: 'invite',
    invitedByActiveUser: true,
    metAtIso: '',
    actionAtIso: '2026-07-23T00:00:00Z',
    metWhere: 'City-to-Lake SUV',
    avatarUrl: ''
  };
}
