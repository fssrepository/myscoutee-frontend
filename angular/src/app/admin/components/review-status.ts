import type { PopupControl } from '@fssrepository/myscoutee-components';
import type { AdminReviewStatusFilter } from '../../shared/core/base/services/administration/admin-workspace-data.service';
import type { AdminReviewCountsDto } from '../../shared/core/contracts/administration/admin.interface';

export interface AdminReviewStatusMenuContext {
  status: AdminReviewStatusFilter;
}

export function reviewStatusControl(
  area: 'feedback' | 'reports',
  selected: AdminReviewStatusFilter,
  counts: AdminReviewCountsDto | null
): PopupControl<AdminReviewStatusMenuContext> {
  const statuses = ['unresolved', 'resolved'] as const;
  const options = statuses.map(status => {
    const resolved = status === 'resolved';
    return {
      label: `admin.review.status.${status}`,
      icon: resolved ? 'task_alt' : 'pending_actions',
      palette: resolved ? 'success' as const : 'warning' as const,
      counter: Math.max(0, Math.trunc(Number(counts?.[`${area}${resolved ? 'Resolved' : 'Unresolved'}`]) || 0)),
      counterTone: resolved ? 'success' as const : 'alert' as const
    };
  });
  return {
    kind: 'menu',
    id: `${area}-review-status-filter`,
    align: 'end',
    menuKind: 'inline',
    panelAlign: 'end',
    model: {
      groups: [{
        id: `${area}-review-status-root`,
        items: [{
          id: 'review-status-filter', kind: 'select-trigger',
          ...options[statuses.indexOf(selected)],
          ariaLabel: `admin.${area}.review.status.filter`,
          items: statuses.map((status, index) => ({
            ...options[index], id: `review-status:${status}`, kind: 'radio',
            surface: 'tinted', checked: selected === status, context: { status }
          }))
        }]
      }]
    }
  };
}
