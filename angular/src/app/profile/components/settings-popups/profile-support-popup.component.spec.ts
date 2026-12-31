import { TestBed } from '@angular/core/testing';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import {
  USER_FEEDBACK_SUBMIT_CONTEXT_KEY as feedbackKey, USER_REPORT_USER_SUBMIT_CONTEXT_KEY as reportKey, WorkspaceUsersService
} from '../../../shared/core/base/services/accounts/workspace-users.service';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { ProfileFeedbackPopupComponent } from '../feedback-popup/feedback-popup.component';
import { ProfileReportUserPopupComponent } from '../report-user-popup/report-user-popup.component';
import { ProfileSupportPopupComponent } from './profile-support-popup.component';

describe('Profile support', () => {
  const submitUserFeedback = vi.fn();
  const submitReportUser = vi.fn();
  const target = { targetUserId: 'target', targetName: 'Jo', eventId: 'event' };
  const draft = { subject: ' Help ', details: '  A detailed description  ', category: 'Performance' };
  let profiles: WorkspaceProfileStore;
  let runtime: AppRuntimeStore;
  let viewer: WorkspaceUserProfileStore;

  beforeEach(() => {
    submitUserFeedback.mockReset().mockResolvedValue({ submitted: true });
    submitReportUser.mockReset().mockResolvedValue({ submitted: true });
    TestBed.configureTestingModule({ providers: [
      { provide: WorkspaceUsersService, useValue: { submitUserFeedback, submitReportUser } }
    ] });
    viewer = TestBed.inject(WorkspaceUserProfileStore);
    viewer.setActiveUserId('actor');
    profiles = TestBed.inject(WorkspaceProfileStore);
    runtime = TestBed.inject(AppRuntimeStore);
  });

  function feedback() {
    profiles.openSettingsPopup('feedback');
    return TestBed.createComponent(ProfileFeedbackPopupComponent).componentInstance as any;
  }

  function report() {
    const fixture = TestBed.createComponent(ProfileReportUserPopupComponent);
    fixture.detectChanges();
    return fixture.componentInstance as any;
  }

  it.each(['feedback', 'report-user'] as const)('opens and closes the %s form through its popup', popup => {
    if (popup === 'feedback') profiles.openSettingsPopup(popup);
    else profiles.openReportUserPopup(target);
    const fixture = TestBed.createComponent(ProfileSupportPopupComponent);
    fixture.componentRef.setInput('popup', popup);
    fixture.detectChanges();
    const model = fixture.componentInstance['model'];
    expect(model.title).toBe(popup === 'feedback' ? 'feedback.send.action' : 'report.user');
    expect(fixture.nativeElement.querySelector('app-profile-' + popup + '-popup')).toBeTruthy();
    model.onClose!(new Event('click'));
    expect(profiles.settingsPopup()).toBeNull();
  });

  it('requires both a subject and eight non-padding characters and submits once for the owning account', async () => {
    vi.spyOn(TestBed.inject(GroupWorkspaceContextService), 'accountId').mockReturnValue('owner');
    const form = feedback();
    for (const invalid of [null, [], 0, {}, { ...draft, subject: ' ' }, { ...draft, details: ' 1234567 ' }]) {
      form.onFeedbackFlowValueChange(invalid);
      expect(form.feedbackActionMenuItems()[1].disabled).toBe(true);
      await form.submitFeedback();
    }
    form.onFeedbackFlowValueChange(draft);
    const controls = form.feedbackFlowModel().steps[0].controls;
    expect(controls[0].config.trigger).toMatchObject({ label: 'performance', palette: 'green' });
    expect(controls[0].config.items.map((item: any) => item.icon))
      .toEqual(['category', 'bug_report', 'lightbulb', 'touch_app', 'speed']);
    expect(controls[0].config.items.map((item: any) => item.label))
      .toEqual(['general', 'bug.report', 'feature.request', 'ux.improvement', 'performance']);
    expect(controls[2].minLength).toBe(8);
    expect(form.feedbackActionMenuItems()[1].disabled).toBe(false);
    form.onFeedbackActionMenuSelect({ id: 'unknown' });
    submitUserFeedback.mockResolvedValueOnce({ submitted: true, message: '  sent  ' });
    form.onFeedbackActionMenuSelect({ id: 'feedback-submit' });
    await Promise.resolve();
    expect(submitUserFeedback).toHaveBeenCalledExactlyOnceWith(
      { userId: 'owner', subject: 'Help', details: draft.details.trim(), category: 'Performance' },
      undefined, expect.any(AbortSignal)
    );
    expect(form.feedbackSubmitMessage).toBe(TestBed.inject(I18nService).translate('sent'));
    expect(form.feedbackSubmitted).toBe(true);
    form.clearSubmitStatus();
  });

  it('keeps the feedback draft on failure and translates the fallback message on retry', async () => {
    const form = feedback();
    form.onFeedbackFlowValueChange({ ...draft, category: 'unknown' });
    expect(form.feedbackForm().category).toBe('General');
    submitUserFeedback.mockResolvedValueOnce({ submitted: false });
    await form.submitFeedback();
    expect(form.feedbackSubmitted).toBe(false);
    await form.submitFeedback();
    expect(form.feedbackSubmitMessage).toBe(TestBed.inject(I18nService).translateParams(
      'feedback.submitted.category.success', { category: 'General' }));
  });

  it('does not send a draft entered by a previous account', async () => {
    const form = feedback();
    form.onFeedbackFlowValueChange(draft);
    viewer.setActiveUserId('other');
    await form.submitFeedback();
    expect(submitUserFeedback).not.toHaveBeenCalled();
  });

  it('ignores a success received after the account changed', async () => {
    const form = feedback();
    form.onFeedbackFlowValueChange(draft);
    const pending = form.submitFeedback();
    viewer.setActiveUserId('other');
    await pending;
    expect(form.feedbackSubmitted).toBe(false);
  });

  it('does not forward old details to a new target before the next render', async () => {
    profiles.openReportUserPopup(target);
    const form = report();
    form.onReportUserFlowValueChange(draft);
    profiles.openReportUserPopup({ ...target, targetUserId: 'other' });
    await form.submitReportUser();
    expect(submitReportUser).not.toHaveBeenCalled();
    TestBed.tick();
    form.onReportUserFlowValueChange(draft);
    viewer.setActiveUserId('other-actor');
    await form.submitReportUser();
    expect(submitReportUser).not.toHaveBeenCalled();
  });

  it('keeps reports tied to their original asset, including while a request is pending', async () => {
    profiles.openReportUserPopup({ ...target, ownerType: 'asset', assetId: 'one' });
    const form = report();
    form.onReportUserFlowValueChange(draft);
    const pending = form.submitReportUser();
    profiles.openReportUserPopup({ ...target, ownerType: 'asset', assetId: 'two' });
    TestBed.tick();
    await pending;
    expect(submitReportUser.mock.calls[0][2].aborted).toBe(true);
    expect(form.reportUserForm().details).toBe('');
    expect(form.reportUserSubmitted).toBe(false);
  });

  it.each(['loading', 'error', 'success'] as const)('shows %s on both submit actions', state => {
    const first = feedback();
    first.onFeedbackFlowValueChange(draft);
    profiles.openReportUserPopup(target);
    const second = report();
    second.onReportUserFlowValueChange({ reason: 'Spam', details: draft.details });
    runtime.setStatus(feedbackKey, state);
    runtime.setStatus(reportKey, state);
    for (const action of [first.feedbackActionMenuItems()[1], second.reportUserActionMenuItems()[1]]) {
      expect(action).toMatchObject({
        disabled: state !== 'error', progress: { state },
        palette: state === 'error' ? 'danger' : state === 'success' ? 'success' : 'blue'
      });
    }
    first.clearSubmitStatus();
    second.clearSubmitStatus();
    expect(runtime.getLoadingState(feedbackKey).status).toBe(state === 'error' ? 'idle' : state);
    expect(runtime.getLoadingState(reportKey).status).toBe(state === 'error' ? 'idle' : state);
  });

  it('cancels a feedback request and ignores its late success', async () => {
    const form = feedback();
    form.onFeedbackFlowValueChange(draft);
    const pending = form.submitFeedback();
    form.onFeedbackActionMenuSelect({ id: 'feedback-cancel' });
    await pending;
    expect(submitUserFeedback.mock.calls[0][2].aborted).toBe(true);
    expect(profiles.settingsPopup()).toBeNull();
    expect(form.feedbackSubmitted).toBe(false);
  });

  it('needs a report target and a twelve character description', async () => {
    const form = report();
    for (const value of [null, 1, [], {}, { handle: 'typed', details: draft.details }]) {
      form.onReportUserFlowValueChange(value);
      expect(form.reportUserActionMenuItems()[1].disabled).toBe(true);
      await form.submitReportUser();
    }
    profiles.openReportUserPopup({ ...target, ownerType: 'group', eventTimeframe: 'Evening' });
    TestBed.tick();
    form.onReportUserFlowValueChange({ handle: 'forged', reason: 'invalid', details: ' 12345678901 ' });
    expect(form.reportUserForm()).toMatchObject({ reason: 'Harassment', handle: 'Jo' });
    expect(form.reportUserForm().contextSummary).toContain('Date: Evening');
    await form.submitReportUser();
    expect(submitReportUser).not.toHaveBeenCalled();
  });

  it('submits the selected context, retries after rejection and confirms the reported name', async () => {
    profiles.openReportUserPopup({ ...target, ownerType: 'subEvent', eventTitle: 'Sport', eventStartAtIso: '2026-03-04T10:00:00Z',
      sourceType: 'chat', sourceId: 'message', chatId: 'chat', messageId: 'm', sourceText: 'text',
      memberEntryId: 'entry', assetId: 'one', assetType: 'car' });
    const form = report();
    expect(form.reportUserForm().contextSummary).toContain('Sub-event: Sport\nDate: ');
    expect(form.reportUserFlowModel().steps[0].controls[2].config.items.map((item: any) => item.icon))
      .toEqual(['report', 'mark_email_unread', 'person_search', 'gpp_bad', 'warning_amber', 'flag']);
    form.onReportUserFlowValueChange({ handle: 'forged', reason: 'Spam', details: draft.details });
    form.onReportUserActionMenuSelect({ id: 'unknown' });
    submitReportUser.mockResolvedValueOnce({ submitted: false });
    await form.submitReportUser();
    expect(form.reportUserSubmitted).toBe(false);
    expect(submitReportUser).toHaveBeenCalledExactlyOnceWith({
      userId: 'actor', handle: 'Jo', targetUserId: 'target', reason: 'Spam', details: draft.details.trim(),
      eventId: 'event', eventTitle: 'Sport', eventStartAtIso: '2026-03-04T10:00:00Z', sourceType: 'chat',
      sourceId: 'message', sourceText: 'text', chatId: 'chat', messageId: 'm', memberEntryId: 'entry',
      assetId: 'one', assetType: 'car'
    }, undefined, expect.any(AbortSignal));
    submitReportUser.mockResolvedValueOnce({ submitted: true, message: 'Confirmed' });
    form.onReportUserActionMenuSelect({ id: 'report-user-submit' });
    await Promise.resolve();
    expect(form.reportUserSubmitMessage).toBe('Confirmed');
    form.clearSubmitStatus();
  });

  it('cancels a pending user report and ignores a late acknowledgement', async () => {
    profiles.openReportUserPopup({ ...target, eventStartAtIso: 'invalid' });
    const form = report();
    form.onReportUserFlowValueChange(draft);
    const pending = form.submitReportUser();
    form.onReportUserActionMenuSelect({ id: 'report-user-cancel' });
    await pending;
    expect(submitReportUser.mock.calls[0][2].aborted).toBe(true);
    expect(profiles.settingsPopup()).toBeNull();
    expect(form.reportUserSubmitted).toBe(false);
  });
});
