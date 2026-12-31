import { By } from '@angular/platform-browser';
import { AdminChatReviewPopupComponent } from '../chat-review-popup/admin-chat-review-popup.component';
import { AdminItemPreviewPopupComponent } from '../item-preview-popup/admin-item-preview-popup.component';
import { TestBed } from '@angular/core/testing';
import { AdminWorkspaceStore } from '../../../shared/ui/context/stores/admin/admin-workspace.store';
import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import type { AdminDashboardDto, AdminReportDto, AdminReportedUserDto } from '../../../shared/core/contracts/administration/admin.interface';
import { firstValueFrom, of, throwError } from 'rxjs';
import { ShareTokensService } from '../../../shared/core/base/services/content/share-tokens.service';
import { HttpShareTokensService } from '../../../shared/core/http/services/content/share-tokens.service';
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
    feedback.i18n = { revision: signal(0) };
    feedback.feedbackSingleRow = vi.fn();
    for (const [component, method, load, build] of [
      [reports, 'loadReportsPage', 'loadReportedUsers', 'buildReportListItem'],
      [reports, 'loadBlockedUsersPage', 'loadBlockedUsers', 'buildBlockedUserListItem'],
      [feedback, 'loadFeedbackPage', 'loadFeedback', 'feedbackSingleRow']
    ]) {
      const first = await component[method]({ page: 0, pageSize: 20 });
      if (component === feedback) {
        expect(feedback.feedbackSingleRow).not.toHaveBeenCalled();
        first.items.forEach((item: any) => item.display());
      }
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

  it('prepares both links in one POST and discards results for another report', async () => {
    const post = vi.fn();
    const remote = Object.assign(Object.create(HttpShareTokensService.prototype), { http: { post }, apiBaseUrl: '/api' });
    const tokens = Object.assign(Object.create(ShareTokensService.prototype), {
      httpShareTokensService: remote, isLocalRouteEnabled: () => false, resolveRouteService: () => remote
    });
    const item = { id: 'r', user: { userId: 'target' }, report: { reporterUserId: ' u ', sourceType: 'chat', chatId: 'c' } };
    const view = Object.assign(Object.create(AdminReportsPopupComponent.prototype), {
      reportDetail: signal(item), reportShareLinksVersion: 0, shareTokensService: tokens, location: { prepareExternalUrl: (url: string) => url }
    });
    post.mockReturnValueOnce(of({ token: ' a/b ', sourceToken: ' source ' }));
    await view.prepareReportShareLinks(item);
    expect(post).toHaveBeenCalledExactlyOnceWith('/api/share-tokens', {
      ownerUserId: 'u', kind: 'adminHelp', entityId: '/game?supportTarget=member&memberUserId=target',
      sourceEntityId: '/game?supportTarget=chat-message&chatId=c'
    });
    expect(view.reportMemberShareUrl).toBe('/admin/help/a%2Fb');
    expect(view.reportSourceShareUrl).toBe('/admin/help/source');
    post.mockReturnValueOnce(of({ sourceToken: 'source' }));
    await view.prepareReportShareLinks(item);
    expect(view.reportMemberShareUrl).toBe('');
    expect(view.reportSourceShareUrl).toBe('/admin/help/source');
    post.mockReturnValueOnce(of(null));
    await view.prepareReportShareLinks(item);
    expect(view.reportSourceShareUrl).toBe('');
    post.mockReturnValueOnce(throwError(() => new Error('offline')));
    await view.prepareReportShareLinks(item);
    expect(view.reportMemberShareUrl).toBe('');
    post.mockReturnValue(of({ token: 'only' }));
    for (const sourceType of ['profile', 'community']) {
      item.report.sourceType = sourceType;
      await view.prepareReportShareLinks(item);
      expect(view.reportMemberShareUrl).toBe('/admin/help/only');
      expect(view.reportSourceShareUrl).toBe('');
      expect(post.mock.lastCall?.[1]).not.toHaveProperty('sourceEntityId');
    }
    const late = view.prepareReportShareLinks(item);
    view.reportDetail.set({ id: 'other' });
    await late;
    expect(view.reportMemberShareUrl).toBe('');
    view.reportDetail.set(item);
    const old = view.prepareReportShareLinks(item);
    view.reportShareLinksVersion++;
    await old;
    expect(view.reportMemberShareUrl).toBe('');
  });

  it('preserves independent offline token failures', async () => {
    const tokens = Object.assign(Object.create(ShareTokensService.prototype), {
      isLocalRouteEnabled: () => true, createToken: vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce('source')
        .mockResolvedValueOnce('member').mockRejectedValueOnce(new Error())
    });
    expect(await tokens.createAdminHelpTokens('u', '/member', '/chat')).toEqual(['', 'source']);
    expect(await tokens.createAdminHelpTokens('u', '/member', '/chat')).toEqual(['member', '']);
  });
});

describe('Admin report list and details', () => {
  const report: AdminReportDto = {
    id: 'r', targetUserId: 'target', reporterUserId: 'sender', reporterName: 'Alex', createdDate: '2026-03-01T10:00:00Z',
    reason: 'Safety', details: 'details', eventId: 'trip', eventTitle: 'Trip', eventStartAtIso: '2026-04-04'
  };
  const user: AdminReportedUserDto = {
    userId: 'target', name: 'Jo', initials: 'J', gender: 'woman', city: 'Rome', profileStatus: 'public',
    reportCount: 1, reports: [report]
  };
  const blocked = { ...user, userId: 'blocked', profileStatus: 'blocked', blockedAtIso: '2026-03-01',
    reports: [], hasSupportChat: true, supportChatId: 'chat', supportChatUnread: 2 };
  const data: AdminDashboardDto = {
    activeAdmin: { id: 'mod', name: 'M', initials: 'M', email: '' }, reportedUsers: [user], blockedUsers: [blocked], feedback: []
  };

  function fixture() {
    TestBed.configureTestingModule({ providers: [
      { provide: WorkspaceUserProfileStore, useValue: { setActiveUserId: vi.fn(), getUserProfile: vi.fn(), getProfileExt: vi.fn(),
        setProfileExt: vi.fn(), activeUserId: () => '', activeAdminUser: () => data.activeAdmin } },
      { provide: ActivityStore, useValue: { patchUserCounterOverrides: vi.fn() } }
    ] });
    const workspace = TestBed.inject(AdminWorkspaceStore);
    const admin = TestBed.inject(AdminMenuStore);
    const view = TestBed.runInInjectionContext(() => new AdminReportsPopupComponent()) as any;
    const dialog = { open: vi.fn(), openInfo: vi.fn() };
    const tokens = vi.fn().mockResolvedValue(['member', 'source']);
    const api = { loadReportedUsersDashboard: vi.fn().mockResolvedValue(data), loadBlockedUsers: vi.fn().mockResolvedValue([blocked]),
      setReportResolved: vi.fn().mockResolvedValue(data), blockUser: vi.fn(), unblockUser: vi.fn(), queryChatById: vi.fn(), detail: vi.fn() };
    const list = { removeVisibleItemByIdentity: vi.fn(), patchVisibleItemByKey: vi.fn() };
    Object.assign(view, {
      dialogStore: dialog, workspaceData: api, shareTokensService: { createAdminHelpTokens: tokens },
      i18n: { revision: signal(0), translate: (key: string) => key, translateParams: (key: string) => key }, runtimeStore: { isDataSourceAvailable: signal(true) },
      reportsSmartList: list, blockedUsersSmartList: list, moderationData: api, chatsService: api, contentModeration: api,
      activitiesStore: { openEventChat: vi.fn() }, groups: { editor: signal(null) }
    });
    return { view, workspace, admin, api, list, tokens, dialog };
  }

  it('binds the queues, header actions, templates and connectivity signals', async () => {
    const { view, workspace, admin, api } = fixture();
    admin.openReports();
    expect(view.detailView()).toBeNull();
    expect(view.reportsPopupModel().headerActions[0]).toMatchObject({ disabled: true, counter: null });
    view.reportItemTemplate = 'row';
    view.blockedUserItemTemplate = 'card';
    expect(view.reportItemTemplateRef).toBe('row');
    expect(view.blockedUserItemTemplateRef).toBe('card');
    const page: any = await firstValueFrom(view.reportsSmartListLoadPage({ pageSize: 20 }));
    expect(api.loadReportedUsersDashboard).toHaveBeenCalledOnce();
    expect(page.total).toBe(1);
    expect(page.items[0].display()).toMatchObject({ title: 'Alex', surfaceTone: 'danger', menuActions: ['markSolved'] });
    const model = view.reportsPopupModel();
    expect(model.headerActions[0].counter.value).toBe(1);
    model.onAction({ action: { id: 'other' } });
    expect(view.blockedUsersOpen).toBe(false);
    model.onAction({ action: { id: 'blocked-users' }, sourceEvent: new Event('click') });
    const cards: any = await firstValueFrom(view.blockedUsersSmartListLoadPage({ pageSize: 12 }));
    expect(cards.items[0].card().menu.trigger.counter).toBe(2);
    expect(api.loadBlockedUsers).toHaveBeenCalledExactlyOnceWith('mod');
    for (const [config, item] of [[view.reportsSmartListConfig, page.items[0]], [view.blockedUsersSmartListConfig, cards.items[0]]]) {
      expect(config.trackBy(0, item)).toBe(item.id);
      expect(config).toMatchObject({snapMode:'mandatory',initialScrollAnchor:'first-item',showStickyHeader:true});
      expect(config.groupBy(item)).toBeDefined();
      view.runtimeStore.isDataSourceAvailable.set(true);
      expect(config.headerProgress.state()).toBe('active');
      view.runtimeStore.isDataSourceAvailable.set(false);
      expect(config.headerProgress.state()).toBe('inactive');
    }
    view.blockedUsersPopupModel.onClose();
    expect(view.blockedUsersOpen).toBe(false);
    view.openReportDetails(page.items[0]);
    model.onMenuSelect({ itemSelect: {} });
    model.onMenuSelect({ itemSelect: { context: { status: 'unresolved' } } });
    expect(view.detailView().popup.subtitle).toContain('Alex');
    model.onMenuSelect({ itemSelect: { context: { status: 'resolved' }, sourceEvent: new Event('click') } });
    expect(view.reportsSmartListQuery().filters.status).toBe('resolved');
    expect(view.detailView()).toBeNull();
    expect(workspace.dashboard()?.activeAdmin.id).toBe('mod');
    model.onClose();
    expect(admin.activePopup()).toBeNull();
  });

  it('filters selected user history locally, preserving the queue and evidence links', async () => {
    const { view, admin, api, tokens } = fixture();
    admin.openReports({ ...user, reports: [report, { ...report, id: 's', resolvedAtIso: 'yesterday', reporterName: '',
      reporterImageUrl: ' photo ', sourceType: 'profile', details: '', handle: '@jo' }] });
    expect(view.reportsPopupModel()).toMatchObject({ title: 'history', subtitle: 'Jo' });
    const page = await view.loadReportsPage({ pageSize: 10, filters: { status: 'resolved' } });
    expect(page.items).toHaveLength(1);
    const item = page.items[0];
    expect(item.display()).toMatchObject({ menuActions: ['markUnresolved'], avatarUrl: 'photo', avatarInitials: 'R' });
    expect(api.loadReportedUsersDashboard).not.toHaveBeenCalled();
    view.openReportDetails(item);
    const detail = view.detailView();
    expect(detail.showSourceCard).toBe(false);
    expect(tokens).toHaveBeenCalledWith('sender', '/game?supportTarget=member&memberUserId=target&ownerId=trip&ownerType=event', '');
    detail.popup.onClose();
    expect(view.reportDetail()).toBeNull();
    await view.prepareReportShareLinks({ user, report: { reporterUserId: null } });
    expect(tokens).toHaveBeenCalledOnce();
  });

  it('removes just the resolved row after confirmation and supports reopening the report', async () => {
    const { view, workspace, dialog, api, list } = fixture();
    workspace.applyDashboard(data);
    view.onReportRowMenuSelect({});
    const sourceEvent = new Event('click', { cancelable: true });
    const item = view.buildReportListItem(user, report);
    const context = { reportItem: item };
    view.onReportRowMenuSelect({ context, id: 'unknown', sourceEvent });
    expect(dialog.open).not.toHaveBeenCalled();
    for (const id of ['markSolved', 'markUnresolved']) {
      view.onReportRowMenuSelect({ context, id, sourceEvent });
      expect(sourceEvent.defaultPrevented).toBe(true);
      await dialog.open.mock.calls.at(-1)?.[0].onConfirm();
      expect(api.setReportResolved).toHaveBeenLastCalledWith('r', id === 'markSolved', 'mod');
      expect(list.removeVisibleItemByIdentity).toHaveBeenLastCalledWith('target:r', { totalDelta: -1 });
    }
  });

  it('refreshes only the addressed blocked card and preserves warning and support counters', async () => {
    const { view, workspace, admin, api, dialog, list } = fixture();
    workspace.applyDashboard(data);
    admin.openReports(user);
    view.openBlockedUsers();
    const card = (who = user) => view.reportedUserImageCard(who, 'report-detail', { user, report });
    const actions = (model: any) => model.menu.items.map((item: any) => item.context.action);
    const select = (model: any, action: string) => view.onReportActionsMenuSelect({
      ...model.menu.items.find((item: any) => item.context.action === action), sourceEvent: new Event('click')
    });
    view.onReportActionsMenuSelect({});
    expect(actions(card())).toEqual(['warn', 'block']);
    select(card(), 'warn');
    expect(admin.selectedReport()?.id).toBe('r');
    api.blockUser.mockResolvedValue({ userPatch: { userId: 'target', profileStatus: 'blocked',
      hasSupportChat: true, supportChatId: 'chat', supportChatUnread: 3 } });
    select(card(), 'block');
    await dialog.open.mock.calls.at(-1)?.[0].onConfirm();
    expect(admin.selectedReportedUser()?.profileStatus).toBe('blocked');
    expect(actions(card())).toEqual(['unblock', 'view-chat']);
    expect(list.patchVisibleItemByKey).toHaveBeenCalledExactlyOnceWith('target', expect.any(Function));
    const updated = list.patchVisibleItemByKey.mock.calls[0][1]();
    expect(updated.card().menu.trigger.counter).toBe(3);
    expect(list.removeVisibleItemByIdentity).not.toHaveBeenCalled();
    api.unblockUser.mockResolvedValue({ dashboard: data });
    select(card(), 'unblock');
    await dialog.open.mock.calls.at(-1)?.[0].onConfirm();
    expect(list.removeVisibleItemByIdentity).toHaveBeenCalledExactlyOnceWith('target', { totalDelta: -1 });
    expect(actions(card())).toEqual(['warn', 'block']);
    workspace.applyDashboard({ ...data, reportedUsers: [{ ...user, hasSupportChat: true, supportChatId: 'chat',
      reports: [{ ...report, warnedAtIso: 'today' }] }] });
    expect(actions(card())).toEqual(['view-chat', 'block']);
    expect(card().menu.items[0].counter).toBeNull();
    expect(actions(view.reportedUserImageCard(user, 'blocked-user'))).toEqual(['block', 'view-chat']);
  });

  it('opens the actual support chat only after it loads, with distinct missing and failure messages', async () => {
    const { view, api, dialog, admin, workspace } = fixture();
    admin.openReports();
    view.openBlockedUsers();
    await view.openBlockedUserChat(user);
    await view.openBlockedUserChat({ ...blocked, supportChatId: '' });
    expect(api.queryChatById).not.toHaveBeenCalled();
    api.queryChatById.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(null);
    await view.openBlockedUserChat(blocked);
    await view.openBlockedUserChat(blocked);
    expect(dialog.openInfo.mock.calls.map(args => args[0])).toEqual([
      'The support chat is not available yet.', 'The support chat is not available yet.',
      'The support chat could not be loaded. Please try again.', 'The support chat could not be found.'
    ]);
    workspace.applyDashboard(data);
    api.queryChatById.mockResolvedValue({ id: 'chat', title: 'Help' });
    view.onReportActionsMenuSelect({ context: { action: 'view-chat', user: blocked }, sourceEvent: new Event('click') });
    await Promise.resolve();
    expect(view.activitiesStore.openEventChat).toHaveBeenCalledWith(expect.objectContaining({ chatId: 'chat' }),
      expect.objectContaining({ title: 'Help' }));
    expect(view.blockedUsersOpen).toBe(false);
    expect(admin.activePopup()).toBeNull();
  });

  it('starts a new warning with a fresh form after a successful send and close', async () => {
    const parent = TestBed.createComponent(AdminReportsPopupComponent);
    const menu = TestBed.inject(AdminMenuStore);
    const warning = () => parent.debugElement.query(By.directive(AdminChatReviewPopupComponent)).componentInstance;
    menu.openWarnChat(user, report);
    parent.detectChanges();
    const first = warning();
    first.moderationData = { warnUser: vi.fn().mockResolvedValue({ userPatch: { userId: 'target' } }) };
    first.onWarningFlowValueChange({ message: 'first warning' });
    await first.sendWarning();
    expect(first.sendState()).toBe('success');
    first.chatReviewPopupModel().onClose();
    parent.detectChanges();
    menu.openWarnChat(blocked);
    parent.detectChanges();
    expect(warning().sendState()).toBe('idle');
    expect(warning().warningFormValue().message).not.toBe('first warning');
    expect(menu.selectedReport()).toBeNull();
  });

  it('does not send an earlier report id for a warning opened from another user', async () => {
    const { admin } = fixture();
    const review = TestBed.runInInjectionContext(() => new AdminChatReviewPopupComponent()) as any;
    const warnUser = vi.fn().mockResolvedValue({});
    review.moderationData = { warnUser };
    admin.openReportDetail(user, report);
    admin.openWarnChat(blocked);
    review.onWarningFlowValueChange({ message: ' note ' });
    await review.sendWarning();
    expect(warnUser).toHaveBeenCalledExactlyOnceWith('blocked', data.activeAdmin, 'note', null);
  });

  it('displays the selected evidence and uses the source type for the item preview', () => {
    const { admin } = fixture();
    const chat = TestBed.runInInjectionContext(() => new AdminChatReviewPopupComponent()) as any;
    const preview = TestBed.runInInjectionContext(() => new AdminItemPreviewPopupComponent()) as any;
    expect(preview.reportIcon()).toBe('event');
    expect(chat.chatReviewPopupModel().subtitle).toBe('reported.conversation');
    expect(chat.reportedMessageId()).toBeUndefined();
    expect(chat.warningFlowModel().subtitle).toBe('moderation.user.block.message.required');
    admin.openChatReview({ ...report, chatTitle: 'Trip', messageId: 'msg' });
    expect(chat.chatReviewPopupModel()).toMatchObject({ title: 'reported.chat.message', subtitle: 'Trip' });
    expect(chat.reportedMessageId()).toBe('msg');
    chat.chatReviewPopupModel().onClose();
    expect(admin.activePopup()).toBeNull();
    admin.openItemPreview({ ...report, sourceType: ' asset ' });
    expect(preview.reportIcon()).toBe('inventory_2');
    admin.openItemPreview({ ...report, sourceType: 'chat' });
    expect(preview.reportIcon()).toBe('forum');
    preview.itemPreviewPopupModel().onClose();
    expect(admin.activePopup()).toBeNull();
  });

  it('sends one warning, refreshes the selected report and keeps the draft on error', async () => {
    const { workspace, admin } = fixture();
    const chat = TestBed.runInInjectionContext(() => new AdminChatReviewPopupComponent()) as any;
    const warnUser = vi.fn();
    chat.moderationData = { warnUser };
    const action = () => chat.warningActionMenuItems()[0];
    expect(action().disabled).toBe(true);
    await chat.sendWarning();
    admin.openWarnChat(user, report);
    expect(chat.chatReviewPopupModel().title).toBe('warn.user');
    expect(chat.warningFlowModel().subtitle).toBe('Jo · 1 reports');
    for (const empty of [null, [], 1, {}, { message: '  ' }]) {
      chat.onWarningFlowValueChange(empty);
      expect(action().disabled).toBe(true);
      await chat.sendWarning();
    }
    chat.onWarningFlowValueChange({ message: ' safety ' });
    expect(action().disabled).toBe(false);
    chat.onWarningActionMenuSelect({ id: 'other' });
    expect(warnUser).not.toHaveBeenCalled();
    warnUser.mockRejectedValueOnce(new Error('offline'));
    await chat.sendWarning();
    expect(chat.sendStatus()).toContain('could not');
    expect(action().progress.state).toBe('error');
    expect(chat.warningFormValue().message).toBe(' safety ');
    const updated = { ...report, warnedAtIso: '2026-03-03' };
    warnUser.mockResolvedValueOnce({ dashboard: { ...data, reportedUsers: [{ ...user, reports: [updated] }] } });
    chat.onWarningActionMenuSelect({ id: 'send-warning' });
    expect(chat.sending()).toBe(true);
    expect(chat.sendStatus()).toBe('');
    expect(action()).toMatchObject({ disabled: true, icon: 'hourglass_empty', progress: { state: 'loading' } });
    await chat.sendWarning();
    await vi.waitFor(() => expect(chat.sendStatus()).toContain('was sent'));
    expect(warnUser).toHaveBeenCalledTimes(2);
    expect(warnUser).toHaveBeenLastCalledWith('target', data.activeAdmin, 'safety', 'r');
    expect(admin.selectedReport()).toBe(workspace.report('r'));
    expect(admin.selectedReport()?.warnedAtIso).toBe('2026-03-03');
    expect(chat.warningFormValue().message).toBe('');
  });

  it('creates the production component with the queue initially closed', () => {
    const component = TestBed.createComponent(AdminReportsPopupComponent);
    component.detectChanges();
    expect(component.nativeElement.querySelector('app-smart-list')).toBeNull();
  });

  it('opens a group read-only, reports lookup errors and preserves alternate previews without a group ID', async () => {
    const { view, api, dialog, admin, workspace } = fixture();
    workspace.applyDashboard(data);
    const group = { id: 'group' };
    api.detail.mockResolvedValueOnce(group).mockRejectedValueOnce(new Error('missing'));
    view.reviewReport({ sourceType: 'community', sourceId: 'group' });
    await Promise.resolve();
    expect(api.detail).toHaveBeenCalledExactlyOnceWith('mod', 'group:group');
    expect(view.groups.editor()).toEqual({ group, readOnly: true });
    view.reviewReport({ sourceType: 'community', sourceId: 'missing' });
    await Promise.resolve();
    await Promise.resolve();
    expect(dialog.openInfo).toHaveBeenCalledWith('moderation.failed', { title: 'groups.report' });
    view.reviewReport({ sourceType: 'community' });
    expect(admin.activePopup()).toBe('item-preview');
    view.reviewReport({ sourceType: 'community', chatId: 'c' });
    expect(admin.activePopup()).toBe('chat-review');
  });

  it('keeps source titles, card icons, badges and row warnings aligned', () => {
    const { view } = fixture();
    for (const [sourceType, extra, icon, title, sourceLabel, tone] of [
      ['community', {}, 'groups', 'groups.title', 'groups.title', 'accent'],
      ['community', { sourceText: 'Park' }, 'groups', 'Park', 'Park', 'accent'],
      ['chat', {}, 'forum', 'reported.chat.message', 'Reported chat', 'info'],
      ['chat', { chatTitle: 'Room', sourceText: 'hello' }, 'forum', 'Room', 'Room', 'info'],
      ['asset', {}, 'inventory_2', 'reported.asset', 'reported.asset', 'warning'],
      ['asset', { assetType: 'Supplies', sourceText: 'tent' }, 'inventory_2', 'Supplies resource', 'Supplies · tent', 'warning'],
      ['event', {}, 'event', 'reported.event', 'reported.event', 'accent'],
      ['subEvent', { eventTitle: 'Stage', reason: 'Abuse' }, 'event', 'Stage', 'Stage', 'danger'],
      ['group', { reason: 'Harassment' }, 'event', 'reported.event', 'reported.event', 'danger']
    ] as const) {
      const current = { ...report, eventTitle: null, reason: null, sourceType, eventStartAtIso: null, ...extra };
      view.reportDetail.set({ id: 'item', user, report: current });
      const detail = view.detailView();
      expect(detail).toMatchObject({ reportSourceIcon: icon, sourceCardTitle: title, reportSourceLabel: sourceLabel, eventDateLabel: '' });
      expect(detail.sourceCardMeta).toContain(sourceType === 'subEvent' ? 'Sub-event' : sourceType === 'community' ? 'groups.title' : sourceType);
      expect(view.reportSingleRow({ user, report: current }, null).badges[0].tone).toBe(tone);
    }
    expect(view.sourceTypeLabel({ chatId: 'room' })).toBe('chat');
    expect(view.sourceTypeLabel({ assetId: 'car' })).toBe('asset');
    expect(view.reporterInitial({ reporterName: '  ' })).toBe('R');
    expect(view.shortDate(null)).toBe('');
    expect(view.shortDate('legacy')).toBe('legacy');
    expect(view.reportsSmartListConfig.groupBy({ display: () => ({}) })).toBe('');
  });

  it('builds encoded targets for chats, events and assets without leaking the previous selection', () => {
    const { view } = fixture();
    const target = (value: Partial<AdminReportDto>) =>
      new URL(view.reportSourceTargetUrl(value), 'https://localhost').searchParams;
    expect(target({ sourceType: 'chat' }).toString()).toBe('supportTarget=chat-message');
    expect(target({ chatId: 'c?&', messageId: 'm+x' }).get('messageId')).toBe('m+x');
    expect(target({ sourceId: 'trip' }).get('eventId')).toBe('trip');
    expect(target({}).has('eventId')).toBe(false);
    const full = target({ assetId: 'a', assetType: ' Supplies ', sourceText: 'tent', eventTitle: 'Event · Rome', details: 'details' });
    expect(Object.fromEntries(full)).toMatchObject({ assetFilter: 'Supplies', assetId: 'a', assetTitle: 'tent',
      assetCity: 'Rome', assetSubtitle: 'Event · Rome', assetDetails: 'details', assetCategory: 'Camping' });
    for (const [sourceText, category] of [
      ['game', 'Games'], ['box', 'Games'], ['cards', 'Games'], ['speaker', 'Audio'], ['audio', 'Audio'],
      ['first aid', 'Safety'], ['safety', 'Safety'], ['camp', 'Camping'], ['misc', 'Games']
    ]) {
      const params = target({ sourceType: 'asset', sourceText });
      expect(params.get('assetCategory')).toBe(category);
      expect(params.has('assetCity')).toBe(false);
    }
    expect(target({ sourceType: 'asset', eventTitle: 'Workshop' }).get('assetPreview')).toContain('Workshop');
    expect(target({ sourceType: 'asset', sourceId: 'id' }).get('assetId')).toBe('id');
    expect(target({ sourceType: 'asset' }).get('assetPreview')).toContain('reported-asset');
    expect(target({ assetId: 'id' }).get('assetPreview')).toContain('asset-id');
  });

  it('opens a nonempty shared link in a separate tab and skips blank links', () => {
    const { view } = fixture();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const event = new Event('click');
    const stop = vi.spyOn(event, 'stopPropagation');
    try {
      view.openSharedUrl(null);
      view.openSharedUrl(' /admin/help/key ', event);
      expect(stop).toHaveBeenCalledOnce();
      expect(open).toHaveBeenCalledExactlyOnceWith('/admin/help/key', '_blank', 'noopener,noreferrer');
    } finally {
      open.mockRestore();
    }
  });

  it('ignores empty action targets, copes with missing patches and leaves unrelated selections in place', async () => {
    const { view, workspace, admin, api, list, dialog } = fixture();
    workspace.applyDashboard(data);
    await view.blockModerationUser(' ', '');
    await view.unblockModerationUser('');
    expect(api.blockUser).not.toHaveBeenCalled();
    expect(api.unblockUser).not.toHaveBeenCalled();
    await view.blockModerationUser('target', 'message');
    expect(list.patchVisibleItemByKey).not.toHaveBeenCalled();
    api.unblockUser.mockResolvedValue({ userPatch: { userId: 'target', profileStatus: 'public' } });
    await view.unblockModerationUser('target');
    admin.openReports(blocked);
    await view.unblockModerationUser('target');
    expect(admin.selectedReportedUser()).toBe(blocked);
    view.warnReportedUser(user);
    view.confirmReportResolved({ report: { reporterName: '' } }, true);
    expect(dialog.open.mock.calls.at(-1)?.[0].message).toContain('confirm.mark.solved');
    api.unblockUser.mockResolvedValue({ dashboard: { ...data, reportedUsers: [] } });
    await view.unblockModerationUser('target');
    expect(admin.selectedReportedUser()).toBe(user);
    const unknown = view.reportedUserImageCard({ ...user, userId: '', profileStatus: null, name: null, reportCount: 2 }, 'blocked-user');
    expect(unknown.id).toBe('blocked-user-member');
    expect(unknown.subtitle).toContain('2 reports');
    expect(view.reportedUserImageCard({ ...user, userId: '' }, 'blocked-user').id).toBe('blocked-user-Jo');
  });

  it('paginates blocks with invalid or missing timestamps after dated blocks', async () => {
    const { view, api } = fixture();
    api.loadBlockedUsers.mockResolvedValue([
      { ...blocked, userId: 'old', blockedAtIso: '2025-01-01' }, { ...blocked, userId: 'empty', blockedAtIso: null },
      { ...blocked, userId: 'bad', blockedAtIso: 'bad' }, blocked
    ]);
    const result = await view.loadBlockedUsersPage({ pageSize: 4 });
    expect(result.items.map((row: { id: string }) => row.id)).toEqual(['blocked', 'old', 'empty', 'bad']);
  });

  it('keeps malformed legacy sender IDs separate from the subject', () => {
    const { view } = fixture();
    const item = view.buildReportListItem(user, { ...report, reporterUserId: ' old ' });
    expect(item.display().title).toBe('Alex');
    const card = view.buildBlockedUserListItem({ ...blocked, userId: ' old ' });
    expect(card.id).toBe(' old ');
  });
});
