import { TestBed } from '@angular/core/testing';
import { EventChatPopupComponent } from '../../../activity/components/event-chat-popup/event-chat-popup.component';
import { ContactsService } from '../../../shared/core';
import { UserDto } from '../../../shared/core/contracts/accounts/workspace-user.interface';
import { WorkspaceUsersService } from '../../../shared/core/base/services/accounts/workspace-users.service';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { ProfileViewPopupComponent } from '../profile-view-popup/profile-view-popup.component';
import { ProfileReportUserPopupComponent } from './report-user-popup.component';

describe('Report sources', () => {
  const subject = Object.assign(new UserDto(), { id: 'target', name: 'Jo' });
  const submitReportUser = vi.fn();
  let profiles: WorkspaceProfileStore;
  beforeEach(() => {
    submitReportUser.mockReset().mockResolvedValue({ submitted: true });
    TestBed.configureTestingModule({ providers: [
      { provide: ContactsService, useValue: { loadContactProfile: async (id: string) => ({
        user: { ...subject, id }, experiences: []
      }) } },
      { provide: WorkspaceUsersService, useValue: { submitReportUser } }
    ] });
    TestBed.inject(WorkspaceUserProfileStore).setActiveUserId('actor');
    profiles = TestBed.inject(WorkspaceProfileStore);
  });
  afterEach(() => TestBed.resetTestingModule());

  it('opens the same report form from another profile and submits without an event', async () => {
    profiles.openProfileView({ userId: subject.id });
    const fixture = TestBed.createComponent(ProfileViewPopupComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const model = (fixture.componentInstance as any).profileViewPopupModel();
    expect(model.headerControls[0].items).toMatchObject([{ id: 'report-user', icon: 'shield' }]);
    model.onMenuSelect({ itemSelect: { id: 'report-user' } });
    expect(profiles.settingsPopup()).toBe('report-user');
    expect(profiles.reportUserContext()).toMatchObject({ targetUserId: 'target', targetName: 'Jo', sourceType: 'profile' });
    const report = TestBed.createComponent(ProfileReportUserPopupComponent);
    const form = report.componentInstance as any;
    report.detectChanges();
    expect(form.reportUserForm().handle).toBe('Jo');
    expect(form.reportUserForm().contextSummary).toBe('');
    expect(form.canSubmitReportUser()).toBe(false);
    form.reportUserForm.update((value: object) => ({ ...value, details: 'Details of a profile report' }));
    await form.submitReportUser();
    expect(submitReportUser).toHaveBeenCalledOnce();
    expect(submitReportUser.mock.calls[0][0]).toMatchObject({
      targetUserId: subject.id, userId: 'actor', sourceType: 'profile', eventId: undefined
    });
  });

  it('never offers reporting on your own profile', async () => {
    profiles.openProfileView({ userId: 'actor' });
    const fixture = TestBed.createComponent(ProfileViewPopupComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    expect((fixture.componentInstance as any).profileViewPopupModel().headerControls).toEqual([]);
  });

  it('passes a contact message and its author without inventing an event', () => {
    const popup = Object.assign(Object.create(EventChatPopupComponent.prototype), {
      session: () => ({ item: { id: 'direct', channelType: 'contact', title: 'Private' } }),
      activeUserId: () => 'actor', isAdminRoleActive: () => false, profileStore: profiles,
      resolveViewableMessageAttachment: () => null
    });
    const message = { id: 'm', sender: 'Jo', senderAvatar: { id: subject.id }, text: 'Message' };
    popup.reportMessage({ ...message, mine: true });
    expect(profiles.reportUserContext()).toBeNull();
    popup.reportMessage(message);
    expect(profiles.reportUserContext()).toMatchObject({
      chatId: 'direct', messageId: 'm', targetUserId: 'target', sourceType: 'chat', eventId: undefined, eventTitle: null
    });
  });

  it('requires a valid source before the popup opens', () => {
    const target = { targetUserId: 'target', targetName: 'Jo' };
    profiles.openReportUserPopup(target);
    profiles.openReportUserPopup({ ...target, sourceType: 'chat', chatId: 'direct' });
    expect(profiles.reportUserContext()).toBeNull();
    profiles.openReportUserPopup({ ...target, eventId: 'event' });
    expect(profiles.reportUserContext()?.eventId).toBe('event');
  });
});
