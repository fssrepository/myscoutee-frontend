import { LocalAdminSupportSessionService } from '../../../shared/core/local/source/services/accounts/admin-support-session.service';
import { signal } from '@angular/core';
import { reviewStatusControl } from '../review-status';
import { AdminReportsPopupComponent } from './admin-reports-popup.component';
import { AdminFeedbackPopupComponent } from '../feedback-popup/admin-feedback-popup.component';
import { AdminHelpSessionPageComponent } from '../admin-help-session-page/admin-help-session-page.component';
import { LocalAdminWorkspaceService } from '../../../shared/core/local/source/services/administration/admin-workspace.service';

describe('admin review', () => {
  it('uses the selected queue and the counts belonging to each review area', () => {
    const counts = { reportsResolved: 4, reportsUnresolved: 7, feedbackResolved: 2, feedbackUnresolved: 3 };
    expect(reviewStatusControl('reports', 'resolved', counts)).toMatchObject({
      model: { groups: [{ items: [{ counter: 4, items: [{ checked: false, counter: 7 }, { checked: true, counter: 4 }] }] }] }
    });
    expect(reviewStatusControl('feedback', 'unresolved', counts)).toMatchObject({
      model: { groups: [{ items: [{ counter: 3, items: [{ checked: true, counter: 3 }, { checked: false, counter: 2 }] }] }] }
    });
  });

  it('opens the exact reported message and drops unrelated URL parameters', async () => {
    const page = Object.create(AdminHelpSessionPageComponent.prototype);
    const target = await page.queueSharedSupportTarget('viewer', '/game?supportTarget=chat-message&chatId=a%26b&messageId=x%2By&other=1');
    expect(target).toBe('/game?chatId=a%26b&messageId=x%2By');
  });

  it('only shows the selected local message when the target is a member and the author', () => {
    const workspace = Object.create(LocalAdminWorkspaceService.prototype);
    const findChatMessage = vi.fn(() => ({ messageId: 'old', senderAvatar: { userId: 'b' } }));
    workspace.supportSession = Object.assign(Object.create(LocalAdminSupportSessionService.prototype), { findChatById: () => ({ memberIds: ['a', 'b', 'c'] }), findChatMessage });
    const report = { reporterUserId: 'a', targetUserId: 'b', chatId: 'chat', messageId: 'old' };
    expect(workspace.demoChatMessages(report)).toMatchObject([{ id: 'old', senderUserId: 'b' }]);
    expect(workspace.demoChatMessages({ ...report, targetUserId: 'c' })).toEqual([]);
    expect(workspace.demoChatMessages({ ...report, targetUserId: 'outsider' })).toEqual([]);
    expect(findChatMessage).toHaveBeenCalledTimes(2);
  });

  it('reads one dashboard per list, continues after row 20 and refreshes on restart', async () => {
    const data = Array.from({ length: 34 }, (_, id) => ({ id, createdDate: new Date(2026, 0, id + 1).toISOString() }));
    const reports = Object.create(AdminReportsPopupComponent.prototype);
    reports.reportStatusFilter = signal('unresolved');
    reports.admin = { selectedReportedUser: () => null };
    reports.loadReportedUsers = vi.fn(async () => [{ reports: data }]);
    reports.buildReportListItem = vi.fn((_: unknown, report: unknown) => report);
    reports.loadBlockedUsers = vi.fn(async () => data);
    reports.blockedDate = (user: typeof data[number]) => user.createdDate;
    reports.buildBlockedUserListItem = vi.fn((user: unknown) => user);
    const feedback = Object.create(AdminFeedbackPopupComponent.prototype);
    feedback.feedbackStatusFilter = signal('unresolved');
    feedback.loadFeedback = vi.fn(async () => data);
    feedback.buildFeedbackActivityRow = vi.fn();
    for (const [component, method, load, build] of [
      [reports, 'loadReportsPage', 'loadReportedUsers', 'buildReportListItem'],
      [reports, 'loadBlockedUsersPage', 'loadBlockedUsers', 'buildBlockedUserListItem'],
      [feedback, 'loadFeedbackPage', 'loadFeedback', 'buildFeedbackActivityRow']
    ]) {
      const first = await component[method]({ page: 0, pageSize: 20 });
      expect(component[build]).toHaveBeenCalledTimes(20);
      const next = await component[method]({ page: 1, pageSize: 10, cursor: first.nextCursor });
      const end = await component[method]({ page: 2, pageSize: 10, cursor: next.nextCursor });
      expect([...first.items, ...next.items, ...end.items].map(r => r.id)).toEqual(data.map(r => r.id).reverse());
      expect(end.nextCursor).toBeNull();
      expect(component[load]).toHaveBeenCalledTimes(1);
      await component[method]({ page: 0, pageSize: 20, filters: { status: 'resolved' } });
      expect(component[load]).toHaveBeenCalledTimes(2);
    }
  });
});
