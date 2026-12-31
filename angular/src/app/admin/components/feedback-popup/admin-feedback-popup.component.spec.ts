import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AdminFeedbackPopupComponent } from './admin-feedback-popup.component';
import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { APP_STATIC_DATA } from '../../../shared/core/common/app-static-data';
import { ActivityUtils } from '../../../shared/core/base/activity-utils';

describe('Admin feedback queue', () => {
  const entry = {
    id: 'f', userId: 'u', userName: 'Jo', subject: 'Map', category: 'Bug report',
    details: 'Missing pin', createdDate: '2026-03-26T12:05:00Z', userImageUrl: ' pic '
  };
  function setup() {
    const dashboard = { feedback: [entry] };
    const menu = TestBed.inject(AdminMenuStore);
    const view = TestBed.runInInjectionContext(() => new AdminFeedbackPopupComponent()) as any;
    const dialog = { open: vi.fn() };
    const list = { removeVisibleItemByIdentity: vi.fn() };
    const api = { loadFeedbackDashboard: vi.fn().mockResolvedValue(dashboard), setFeedbackResolved: vi.fn().mockResolvedValue(dashboard) };
    const workspace = { reviewCounts: () => ({ feedbackUnresolved: 7 }), currentAdminUserId: () => 'mod', applyDashboard: vi.fn(d => d) };
    const i18n = { revision: signal(0), translate: () => 'Member', translateParams: vi.fn((_key, values) => 'Notify ' + values.user) };
    Object.assign(view, { dialogStore: dialog, workspace, workspaceData: api, feedbackSmartList: list, i18n });
    return { view, menu, api, workspace, dialog, list, i18n };
  }

  it('leaves the list unmounted when the queue is closed', () => {
    const component = TestBed.createComponent(AdminFeedbackPopupComponent);
    component.detectChanges();
    expect(component.nativeElement.querySelector('app-smart-list')).toBeNull();
  });

  it('uses the feedback date for grouping and displays the same label and tone on the row and detail', async () => {
    const { view, menu, api } = setup();
    menu.openFeedback();
    expect(view.detailView()).toBeNull();
    expect(view.feedbackSmartListQuery()).toEqual({ filters: { status: 'unresolved' } });
    const template = {};
    view.feedbackItemTemplate = template;
    expect(view.feedbackItemTemplateRef).toBe(template);
    const page: any = await firstValueFrom(view.feedbackSmartListLoadPage({ pageSize: 10 }));
    expect(api.loadFeedbackDashboard).toHaveBeenCalledExactlyOnceWith('mod', 'unresolved');
    const item = page.items[0];
    const config = view.feedbackSmartListConfig;
    expect(config.showGroupMarker({ groupIndex: 0 })).toBe(false);
    expect(config.showGroupMarker({ groupIndex: 1 })).toBe(true);
    expect(config.trackBy(0, item)).toBe('f');
    expect(config.groupBy(item)).toBe(ActivityUtils.activityGroupLabel({ dateIso: entry.createdDate }, 'day', APP_STATIC_DATA.activityGroupLabels));
    expect(config.groupBy({ display: () => ({}) })).toBe('');
    expect(item.display()).toMatchObject({
      title: 'Jo', subtitle: 'Map', detail: 'Missing pin', avatarInitials: 'J', avatarUrl: 'pic', menuActions: ['markSolved'],
      surfaceTone: 'danger', badges: [{ label: 'bug.report', tone: 'danger' }]
    });
    view.selectFeedback(item);
    const detail = view.detailView();
    expect(detail).toMatchObject({
      feedbackCategoryToneClass: 'admin-feedback-tone-bug-report', feedbackCategoryLabel: 'bug.report',
      feedbackInitial: 'J', feedbackAvatarUrl: 'pic'
    });
    expect(detail.popup.subtitle).toContain('Jo · Bug report');
    detail.popup.onClose();
    expect(view.detailView()).toBeNull();
    view.selectFeedback(item);
    const model = view.feedbackPopupModel();
    model.onMenuSelect({ itemSelect: {} });
    model.onMenuSelect({ itemSelect: { context: { status: 'unresolved' } } });
    expect(view.detailView()).not.toBeNull();
    model.onMenuSelect({ itemSelect: { context: { status: 'resolved' }, sourceEvent: new Event('click') } });
    expect(view.detailView()).toBeNull();
    expect(view.feedbackSmartListQuery().filters.status).toBe('resolved');
    model.onClose();
    expect(menu.activePopup()).toBeNull();
  });

  it('retains historic categories and renders incomplete records', () => {
    const { view } = setup();
    for (const [category, label, tone] of [
      ['Safety', 'ux.improvement', 'accent'], ['Events', 'feature.request', 'success'],
      ['Performance', 'performance', 'warning'], ['General', 'general', 'info'],
      ['legacy', 'general', 'info'], ['Feature request', 'feature.request', 'success'],
      ['UX improvement', 'ux.improvement', 'accent'], [null, 'general', 'info']
    ]) {
      const row = view.feedbackSingleRow({ id: 'f', feedback: { category, resolvedAtIso: 'done' } }, null);
      expect(row).toMatchObject({
        title: 'Feedback', subtitle: label, avatarInitials: 'F', avatarUrl: null, avatarAriaLabel: 'Feedback author',
        menuActions: ['markUnresolved'], surfaceTone: tone, badges: [{ label, tone }]
      });
    }
    expect(view.feedbackInitial({ userName: '  ' })).toBe('F');
    expect(view.shortDate('bad-date')).toBe('bad-date');
    expect(view.shortDate(null)).toBe('');
  });

  it('changes status on confirmation only and removes exactly one SmartList item', async () => {
    const { view, dialog, list, api, workspace } = setup();
    const item = { id: 'f', feedback: entry };
    const context = { feedbackItem: item };
    view.onFeedbackRowMenuSelect({});
    view.onFeedbackRowMenuSelect({ context, id: 'invalid' });
    expect(dialog.open).not.toHaveBeenCalled();
    for (const id of ['markSolved', 'markUnresolved']) {
      const sourceEvent = new Event('click', { cancelable: true });
      view.selectFeedback(item);
      view.onFeedbackRowMenuSelect({ id, context, sourceEvent });
      expect(sourceEvent.defaultPrevented).toBe(true);
      const request = dialog.open.mock.calls.at(-1)![0];
      expect(request.message).toBe(id === 'markSolved' ? 'Notify Jo' : 'admin.feedback.confirm.mark.unresolved.message');
      expect(list.removeVisibleItemByIdentity).not.toHaveBeenCalled();
      await request.onConfirm();
      expect(api.setFeedbackResolved).toHaveBeenLastCalledWith('f', id === 'markSolved', 'mod');
      expect(workspace.applyDashboard).toHaveBeenLastCalledWith({ feedback: [entry] });
      expect(list.removeVisibleItemByIdentity).toHaveBeenCalledExactlyOnceWith('f', { totalDelta: -1 });
      expect(view.detailView()).toBeNull();
      list.removeVisibleItemByIdentity.mockClear();
    }
    view.confirmFeedbackResolved({ feedback: {} }, true);
    expect(dialog.open.mock.calls.at(-1)![0].message).toBe('Notify Member');
  });
});
