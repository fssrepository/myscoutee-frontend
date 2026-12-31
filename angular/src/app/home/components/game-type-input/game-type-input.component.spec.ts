import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import type { ActivityMemberDTO } from '../../../shared/core/contracts/common/activity.interface';
import { MYSCOUTEE_FORM_FLOW_CONTROLS } from '../../../shared/ui/components/core/form/flow/form-flow-controls';
import { ActivityInvitePopupStore, type ActivityInvitePopupState } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { GameTypeInputComponent } from './game-type-input.component';

const alex = { userId: 'alex', name: 'Alex' } as ActivityMemberDTO;
const maya = { userId: 'maya', name: 'Maya' } as ActivityMemberDTO;

function setup() {
  const activeUserId = signal('viewer');
  const picker = { ensureAssetMemberPickerPopupLoaded: vi.fn(), openActivityInvitePopup: vi.fn() };
  TestBed.configureTestingModule({ providers: [
    { provide: WorkspaceProfileStore, useValue: {} },
    { provide: WorkspaceUserProfileStore, useValue: { activeUserId } },
    { provide: GroupWorkspaceContextService, useValue: { accountId: () => 'account' } },
    { provide: ActivityInvitePopupStore, useValue: picker }
  ] });
  const fixture = TestBed.createComponent(GameTypeInputComponent);
  const control = fixture.componentInstance;
  const changed = vi.fn();
  const touched = vi.fn();
  control.registerOnChange(changed);
  control.registerOnTouched(touched);
  control.writeValue({ pair: false, friends: true, people: [] });
  const request = () => picker.openActivityInvitePopup.mock.lastCall![0] as ActivityInvitePopupState;
  return { control, picker, changed, touched, request, activeUserId, fixture };
}

it('registers the actual control and opens the paged Met picker only on Choose', async () => {
  expect(await MYSCOUTEE_FORM_FLOW_CONTROLS.renderers['game-type'].load()).toBe(GameTypeInputComponent);
  const { control, picker, changed, touched, request } = setup();
  expect(picker.ensureAssetMemberPickerPopupLoaded).not.toHaveBeenCalled();
  expect(control['chooseItems']()[0].disabled).toBe(false);
  expect(control['people']()).toEqual([]);
  expect(changed).not.toHaveBeenCalled();
  await control['choose']();
  expect(request()).toMatchObject({ ownerType: 'chat', ownerId: 'account', selectionLimit: 1, initialSelection: [] });
  expect(request().initialCandidates).toBeUndefined();
  request().onApply!([alex]);
  expect(control['people']()[0]).toMatchObject({ id: 'alex', trailingIcon: 'chevron_right', disabled: false });
  control['update']({ pair: true });
  await control['choose']();
  expect(request()).toMatchObject({ selectionLimit: 2, initialSelection: [alex] });
  request().onApply!([maya, alex]);
  expect(changed).toHaveBeenLastCalledWith({ pair: true, friends: true, people: [maya, alex] });
  control['update']({ pair: false });
  expect(changed).toHaveBeenLastCalledWith({ pair: false, friends: true, people: [maya] });
  control['update']({ friends: false });
  expect(changed).toHaveBeenLastCalledWith({ pair: false, friends: false, people: [] });
  expect(touched).toHaveBeenCalledTimes(5);
});

it('ignores stale selections, repeated opens and disabled controls', async () => {
  const { control, picker, changed, request, activeUserId, fixture } = setup();
  control.setDisabledState(true);
  expect(control['chooseItems']()[0].disabled).toBe(true);
  await control['choose']();
  control.setDisabledState(false);
  const pending = control['choose']();
  expect(control['chooseItems']()[0].disabled).toBe(true);
  await control['choose']();
  await pending;
  expect(picker.ensureAssetMemberPickerPopupLoaded).toHaveBeenCalledTimes(1);
  activeUserId.set('another');
  request().onApply!([alex]);
  expect(changed).not.toHaveBeenCalled();
  const opening = control['choose']();
  fixture.destroy();
  await opening;
  expect(picker.openActivityInvitePopup).toHaveBeenCalledTimes(1);
});

it('leaves the draft intact and allows retry after a load error', async () => {
  const { control, picker, changed } = setup();
  picker.ensureAssetMemberPickerPopupLoaded.mockRejectedValueOnce(new Error());
  await control['choose']();
  expect(control['failed']()).toBe(true);
  await control['choose']();
  expect(control['failed']()).toBe(false);
  expect(changed).not.toHaveBeenCalled();
});

it('switches the actual slider, opens the selected profile and keeps the mode independent of Friends', () => {
  const { control, fixture, changed } = setup();
  const open = vi.fn();
  TestBed.inject(WorkspaceProfileStore).openProfileView = open;
  control.writeValue({ pair: false, friends: true, people: [alex] });
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  root.querySelector<HTMLButtonElement>('.followed__selection button')!.click();
  expect(open).toHaveBeenCalledWith({ userId: 'alex' });
  const slider = root.querySelector<HTMLInputElement>('input[type=range]')!;
  slider.value = '1';
  slider.dispatchEvent(new Event('change'));
  fixture.detectChanges();
  expect(changed).toHaveBeenLastCalledWith({ pair: true, friends: true, people: [alex] });
  root.querySelector<HTMLInputElement>('input[role=switch]')!.click();
  fixture.detectChanges();
  expect(changed).toHaveBeenLastCalledWith({ pair: true, friends: false, people: [] });
  expect(root.querySelector('.followed__heading')).toBeNull();
});
