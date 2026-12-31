import { ServiceProviderCalendarComponent } from './service-provider-calendar.component';
import { CommunityCasesStore } from '../../context/stores/community/community-cases.store';
import { TestBed } from '@angular/core/testing';
import { getDebugNode, signal } from '@angular/core';
import {
  DialogStore,
  FormFlowComponent,
  InfoCardComponent,
  SmartListComponent,
  SingleCardComponent
} from '@fssrepository/myscoutee-components';
import { CaseAppointmentsService } from '../../../core/base/services/community/case-appointments.service';
import { ServiceOfferingsService } from '../../../core/base/services/community/service-offerings.service';
import { GroupWorkspaceContextService } from '../../../core/base/services/groups/group-workspace-context.service';
import { ActivityMembersService } from '../../../core/base/services/events/activity-members.service';
import { COMMUNITY_BASE_GROUP_ID } from '../../../core/contracts/groups/group-type';
import type { GroupWorkspace } from '../../../core/contracts/groups/community-group.interface';
import type { ServiceOfferingItem } from '../../../core/contracts/community/service-offering.interface';
import { ActivityInvitePopupStore } from '../../context/stores/activity/activity-invite-popup.store';
import { GroupWorkspaceStore } from '../../context/stores/community/group-workspace.store';
import { WorkspaceProfileStore } from '../../context/stores/profile/workspace-profile.store';
import { WorkspaceUserProfileStore } from '../../context/stores/profile/workspace-user-profile.store';
import { ServiceOfferingsStore } from '../../context/stores/services/service-offerings.store';

import { afterEach, describe, expect, it, vi } from 'vitest';
import { By } from '@angular/platform-browser';
import { POPUP_ADAPTERS } from '../../context/popup-adapter-loaders';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { FeedbackService } from '../../../core/base/services/feedback/feedback.service';
import { ServiceOfferingsPopupComponent } from './service-offerings-popup.component';
import { ServiceOfferingConverter } from '../../converters/services/service-offering.converter';
import { ServiceOfferingEditorComponent } from './service-offering-editor.component';

const item: ServiceOfferingItem = {
  ownerUserId: 'owner',
  ownerName: 'Alice',
  ownerAvatarUrl: null,

  canManage: true,
  distanceKm: 2,
  service: {
    id: 'repair',
    baseGroupId: COMMUNITY_BASE_GROUP_ID,
    ownerAccountId: 'account',
    version: 2,
    createdAtIso: '2026-03-01',
    updatedAtIso: '2026-03-02',
    status: 'published',
    title: 'Repair',
    description: 'Maintenance',
    category: 'maintenance',
    imageUrls: [],
    maxDistanceKm: null,
    languages: ['English'],
    staffAccountIds: ['a'],
    slotsEnabled: false,
    startAtIso: null,
    endAtIso: null,
    frequency: 'One-time',
    durationMinutes: 60,
    slotTemplates: [],
    pricing: null
  }
};
const review={providerName:'Alex',submittedAtIso:'2026-03-03',average:8,criteria:{quality:10,reliability:8,communication:8,value:6}};
const rated={...item,feedback:{...review,count:15,latestAtIso:review.submittedAtIso}};
const staff = [
  { userId: 'a', name: 'Alex Turner', status: 'accepted' },
  { userId: 'pending', status: 'pending' },
  { userId: 'b', name: 'Bo', status: 'accepted', initials: 'BO' }
];
function setup() {
  const active = signal<GroupWorkspace | null>({
    groupId: COMMUNITY_BASE_GROUP_ID,
    profileId: 'profile'
  } as GroupWorkspace);
  const community = signal(true);
  const account = signal('account');
  const service = {
    reviews:vi.fn().mockResolvedValue({items:[review],nextCursor:null}),
    page: vi.fn().mockResolvedValue({ items: [item], total: 1 }),
    detail: vi.fn().mockResolvedValue(item),
    action: vi.fn().mockResolvedValue(item),
    save: vi.fn().mockResolvedValue(item)
  };
  const appointments = { calendar: vi.fn(), cancel: vi.fn() };
  const load = vi.fn().mockResolvedValue({ ServiceOfferingsPopupComponent });
  const members = vi.fn().mockResolvedValue(staff);
  const openProfileView = vi.fn();
  const picker = { ensureAssetMemberPickerPopupLoaded: vi.fn(), openActivityInvitePopup: vi.fn() };
  const dialog = vi.fn();
  const stats = vi.fn().mockResolvedValue(null);
  const unregister = vi.fn();
  const registerContext = vi.fn(() => unregister);
  TestBed.configureTestingModule({
    providers: [
      {
        provide: GroupWorkspaceContextService,
        useValue: { accountId: account, active, isCommunity: community }
      },
      { provide: GroupWorkspaceStore, useValue: { workspaceIndex: signal(new Map()) } },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserId: account } },
      { provide: ServiceOfferingsService, useValue: service },
      { provide: POPUP_ADAPTERS, useValue: { load } },
      { provide: ActivityMembersService, useValue: { queryMembersByOwner: members } },
      { provide: ActivityInvitePopupStore, useValue: picker },
      { provide: WorkspaceProfileStore, useValue: { openProfileView } },
      { provide: CommunityCasesStore, useValue: { openReference: vi.fn() } },
      { provide: CaseAppointmentsService, useValue: appointments },
      { provide: FeedbackService, useValue: { stats } },
      { provide: ExplanationGuideService, useValue: { registerContext, popupOpen: signal(false) } },
      { provide: DialogStore, useValue: { open: dialog } },
    ]
  });
  const store = TestBed.inject(ServiceOfferingsStore);
  TestBed.tick();
  const confirm = () => dialog.mock.lastCall![0].onConfirm();
  return {
    store,
    active,
    community,
    account,
    service,
    appointments,
    load,
    members,
    openProfileView,
    picker,
    dialog,
    stats,
    unregister,
    registerContext,
    confirm
  };
}
afterEach(() => TestBed.resetTestingModule());

describe('Service session ownership', () => {
  it('keeps the active picker when a previous provider list finishes loading', async () => {
    const { store, load } = setup();
    let finish!: () => void;
    load.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = () => resolve({ ServiceOfferingsPopupComponent });
        })
    );
    const first = store.openProviders('Older case', ['a']);
    const pick = vi.fn();
    await store.open(pick);
    finish();
    await first;
    expect(store.session()?.pick).toBe(pick);
    expect(store.session()?.providers).toBeUndefined();
  });

  it('skips detail requests outside Community or after closing during the import', async () => {
    const { store, community, service } = setup();
    community.set(false);
    await store.openReference('old');
    expect(service.detail).not.toHaveBeenCalled();
    community.set(true);
    const opening = store.openReference('new');
    store.close();
    await opening;
    expect(service.detail).not.toHaveBeenCalled();
  });

  it('discards the previous page when another case uses the same profile', async () => {
    const { store, service } = setup();
    await store.openProviders('First', ['a', 'a', 'b']);
    const query = { page: 0, pageSize: 20 };
    const request = store.page(query);
    await store.openProviders('Next', []);
    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    expect(service.page).toHaveBeenCalledWith(
      'profile',
      { ...query, filters: { scope: 'all', serviceIds: ['a', 'b'] } },
      undefined
    );
    expect((await store.page(query)).items).toEqual([]);
    expect(service.page).toHaveBeenCalledOnce();
  });

  it('does not replace another editor when a save finishes', async () => {
    const { store } = setup();
    await store.open();
    store.edit(item);
    const saving = store.save({ ...item.service, userId: 'profile' });
    store.edit(null);
    await saving;
    expect(store.editor()).toEqual({ value: null, readOnly: false });
    expect(store.changed()).toBeNull();
  });

  it('shares a staff request between the editor and picker and ignores a late apply', async () => {
    const { store, members, picker, openProfileView } = setup();
    store.edit(item);
    const apply = vi.fn();
    await store.chooseStaff(['b', 'pending', 'missing'], apply);
    const request = picker.openActivityInvitePopup.mock.calls[0][0];
    expect(members).toHaveBeenCalledOnce();
    expect(request.initialCandidates).toEqual([staff[0], staff[2]]);
    expect(request.initialSelection).toEqual([staff[2]]);
    store.openMemberProfile('missing');
    store.openMemberProfile('a');
    expect(openProfileView).toHaveBeenCalledExactlyOnceWith({ userId: 'a', label: 'Alex Turner' });
    request.onApply([staff[0]]);
    expect(apply).toHaveBeenCalledWith(['a']);
    store.closeEditor();
    request.onApply([staff[2]]);
    expect(apply).toHaveBeenCalledOnce();
    expect(store.selectedStaff(['a'])).toEqual([]);
  });

  it('does not open a staff picker when the editor closes during either pending operation', async () => {
    const { store, picker } = setup();
    store.edit(item);
    const pending = store.chooseStaff([], vi.fn());
    store.closeEditor();
    await pending;
    expect(picker.ensureAssetMemberPickerPopupLoaded).not.toHaveBeenCalled();
    picker.ensureAssetMemberPickerPopupLoaded.mockImplementation(async () => store.closeEditor());
    store.edit(item);
    await store.chooseStaff([], vi.fn());
    expect(picker.openActivityInvitePopup).not.toHaveBeenCalled();
  });

  it('retries failed staff requests and ignores an error from a previous editor', async () => {
    const { store, members } = setup();
    members.mockRejectedValueOnce(new Error('offline'));
    store.edit(item);
    await vi.waitFor(() => expect(store.error()).toBe('service.failed'));
    await store.chooseStaff([], vi.fn());
    expect(members).toHaveBeenCalledTimes(2);
    members.mockRejectedValueOnce(new Error('late'));
    store.edit(item);
    store.edit();
    await vi.waitFor(() => expect(store.selectedStaff(['a'])).toHaveLength(1));
    expect(store.error()).toBe('');
  });

  it('loads one reference, handles details errors and clears workspace state on an account change', async () => {
    const { store, account, community, service, active } = setup();
    await store.openReference('repair');
    expect(store.editor()).toEqual({ value: item, readOnly: true });
    service.detail.mockRejectedValueOnce(new Error('gone'));
    await store.openReference('missing');
    expect(store.error()).toBe('service.failed');
    store.changed.set(item);
    account.set('other');
    TestBed.tick();
    expect(store.session()).toBeNull();
    expect(store.changed()).toBeNull();
    await store.open();
    community.set(false);
    TestBed.tick();
    expect(store.session()).toBeNull();
    active.set(null);
    expect(store.profileId()).toBe('');
  });

  it('retains the batched breakdown when saving or publishing without refreshing the list', async () => {
    const {store,service,confirm}=setup();
    await store.open();
    store.edit(rated);
    await store.save({...item.service,userId:'profile'});
    expect(store.changed()?.feedback).toBe(rated.feedback);
    await store.action(rated,'publish',{id:'publish',label:'Publish'});
    await confirm();
    expect(store.changed()?.feedback).toBe(rated.feedback);
    expect(service.page).not.toHaveBeenCalled();
    expect(service.reviews).not.toHaveBeenCalled();
  });

  it('confirms mutations only while the same Community session owns the dialog', async () => {
    const { store, dialog, service, confirm, community, active } = setup();
    const publish = () => store.action(item, 'publish', { id: 'publish', label: () => 'Publish' });
    await store.open();
    await publish();
    expect(dialog.mock.calls[0][0].title).toBe('Publish');
    service.action.mockRejectedValueOnce(new Error('offline'));
    await expect(confirm()).rejects.toThrow('service.failed');
    expect(store.busy()).toBe(false);
    await confirm();
    expect(store.changed()).toBe(item);
    expect(service.action).toHaveBeenCalledWith('profile', 'repair', 'publish', 2);
    await publish();
    store.busy.set(true);
    await publish();
    expect(dialog).toHaveBeenCalledTimes(2);
    await expect(confirm()).rejects.toThrow('service.changed');
    store.busy.set(false);
    community.set(false);
    await expect(confirm()).rejects.toThrow('service.changed');
    community.set(true);
    store.closeEditor();
    await expect(confirm()).rejects.toThrow('service.changed');
    await publish();
    await store.open();
    await expect(confirm()).rejects.toThrow('service.changed');
    await publish();
    active.set(null);
    await expect(confirm()).rejects.toThrow('service.changed');
  });

  it('loads a calendar and cancels only a confirmed appointment', async () => {
    const { store, dialog, appointments, confirm } = setup();
    await store.calendar('from', 'until');
    expect(appointments.calendar).toHaveBeenCalledWith('profile', 'from', 'until');
    await store.cancelAppointment({} as any, { id: 'cancel' });
    expect(dialog).not.toHaveBeenCalled();
    const appointment = { id: 'a', caseId: 'case', providerAccountId: 'provider', startAtIso: '2026-03-01' };
    await store.cancelAppointment({ appointment, caseTitle: 'Repair' } as any, { id: 'cancel' });
    expect(dialog.mock.calls[0][0]).toMatchObject({
      title: 'confirm',
      message: expect.stringContaining('Repair')
    });
    await confirm();
    expect(appointments.cancel).toHaveBeenCalledWith('profile', 'case', 'provider', 'a');
    expect(store.calendarCancelled()).toBe('a');
  });
});

async function renderPopup(mode: 'own' | 'pick' | 'providers' = 'own') {
  const state = setup();
  const pick = vi.fn();
  const { store } = state;
  if (mode === 'providers') await store.openProviders('Repair', ['repair']);
  else await store.open(mode === 'pick' ? pick : null);
  const fixture = TestBed.createComponent(ServiceOfferingsPopupComponent);
  const popup = fixture.componentInstance as any;
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };
  await render();
  const listNode = fixture.debugElement.query(By.directive(SmartListComponent));
  const list = listNode.componentInstance;
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(list.visibleItemByKey('repair')).toBeTruthy();
  });
  const menu = (control: string, id: string, action?: string) =>
    popup.model().onMenuSelect({ control: { id: control }, itemSelect: { id, action } });
  return { ...state, popup, listNode, list, fixture, render, pick, menu };
}

describe('Service list and picker', () => {
  it('switches own-service tabs and calendar views using the shared controls', async () => {
    const {
      popup,
      store,
      menu,
      listNode,
      fixture,
      registerContext,
      unregister,
      openProfileView,
      dialog,
      render
    } = await renderPopup();
    expect(registerContext).toHaveBeenCalledWith('community.services');
    expect(popup.query()).toMatchObject({
      filters: { scope: 'own', status: 'published', category: null },
      userId: 'profile'
    });
    expect(popup.model().toolbarControls.map((c: any) => c.id)).toEqual(['status', 'create']);
    const { sortable, groupBy, menuItems, cacheable, trackBy } = popup.config;
    const card = popup.card(item);
    expect(cacheable.identity(card)).toBe('repair');
    expect(trackBy(0, card)).toBe('repair');
    expect(sortable.sortKey(card, 0, popup.query())).toEqual([
      -Date.parse(item.service.updatedAtIso),
      'repair'
    ]);
    expect(sortable.sortKey({ id: 'missing' }, 0, popup.query())).toEqual([NaN, 'missing']);
    expect(groupBy(card, popup.query())).toBeTruthy();
    expect(menuItems({})).toEqual([]);
    const commandIds = (status: string) =>
      menuItems({ item: popup.card({ ...item, service: { ...item.service, status } }) }).map(
        (cmd: any) => cmd.id
      );
    expect(commandIds('draft')).toEqual(['view', 'author', 'edit', 'publish', 'trash']);
    expect(commandIds('published')).toContain('unpublish');
    expect(commandIds('trash')).toEqual(['view', 'author', 'restore']);
    const cardNode = fixture.debugElement.query(By.directive(InfoCardComponent));
    cardNode.triggerEventHandler('menuRequest', { card, sourceEvent: new MouseEvent('click') });
    listNode.triggerEventHandler('menuItemSelect', { id: 'author', context: item });
    expect(openProfileView).toHaveBeenCalledWith({ userId: 'owner' });
    popup.action({ id: 'unpublish', item: { id: 'unpublish', label: 'Unpublish' }, context: item });
    expect(dialog).toHaveBeenCalledOnce();
    menu('status', 'draft');
    expect(popup.query().filters.status).toBe('draft');
    menu('view', 'week');
    expect(popup.model().headerControls[0].trigger.icon).toBe('view_week');
    expect(popup.model().toolbarControls.map((c: any) => c.id)).toEqual(['create']);
    menu('view', 'month');
    expect(popup.model().headerControls[0].trigger.icon).toBe('calendar_month');
    menu('view', 'list');
    popup.model().onClose();
    await render();
    expect(store.session()).toBeNull();
    expect(unregister).toHaveBeenCalledOnce();
  });

  it('binds a case provider list directly and opens the owner profile', async () => {
    const { popup, store, fixture, openProfileView, service } = await renderPopup('providers');
    expect(service.page).toHaveBeenCalledOnce();
    expect(popup.model().subtitle).toBe('Repair');
    expect(popup.providerConfig.trackBy(0, { id: 'repair' })).toBe('repair');
    expect(popup.providerConfig.showGroupMarker()).toBe(false);
    fixture.debugElement
      .query(By.directive(SingleCardComponent))
      .triggerEventHandler('detailClick', { userId: 'owner' });
    expect(openProfileView).toHaveBeenCalledWith({ userId: 'owner' });
    popup.model().onClose();
    expect(store.session()).toBeNull();
  });

  it('selects one offering, patches its key and confirms only a nonempty basket', async () => {
    const { popup, store, fixture, list, menu, render, pick } = await renderPopup('pick');
    const card = popup.card(item);
    expect(popup.query().filters.scope).toBe('all');
    expect(popup.config).toMatchObject({snapMode:'mandatory',initialScrollAnchor:'first-item',showStickyHeader:true});
    expect(popup.config.showFirstGroupMarker).toBeUndefined();
    expect(popup.config.sortable.sortKey(card, 0, popup.query())).toEqual([2, 'repair']);
    expect(popup.config.sortable.sortKey({ id: 'none' }, 0, {})).toEqual([Infinity, 'none']);
    expect(popup.config.groupBy(card, {})).toBe('');
    expect(popup.model().headerControls[1].items[0].disabled).toBe(true);
    menu('selection', 'confirm');
    expect(pick).not.toHaveBeenCalled();
    const patch = vi.spyOn(list, 'patchVisibleItemByKey');
    fixture.debugElement.query(By.directive(InfoCardComponent)).triggerEventHandler('mediaEndClick', {});
    await render();
    expect(patch).toHaveBeenCalledWith('repair', expect.any(Function));
    expect(list.visibleItemByKey('repair').mediaEnd.selected).toBe(true);
    expect(popup.model().headerControls[1].items[0].items[0].label).toBe('Repair');
    menu('selection', 'selected-service', 'open');
    expect(store.selected()).toBe(item);
    menu('selection', 'selected-service', 'remove');
    await render();
    expect(store.selected()).toBeNull();
    menu('category', 'cleaning');
    expect(popup.model().toolbarControls[0].trigger.label).toBe('service.category.cleaning');
    const remove = vi.spyOn(list, 'removeVisibleItemByIdentity');
    store.changed.set(item);
    await render();
    expect(remove).toHaveBeenCalledWith('repair');
    menu('category', '');
    expect(popup.query().filters.category).toBeNull();
    store.toggleSelection(item);
    store.toggleSelection(item);
    expect(store.selected()).toBeNull();
    store.toggleSelection(item);
    menu('selection', 'confirm');
    expect(pick).toHaveBeenCalledExactlyOnceWith(item);
    expect(store.session()).toBeNull();
    store.toggleSelection(item);
    store.select(item);
    expect(store.selected()).toBeNull();
  });

  it('patches updated rows and inserts or removes them only for the matching status', async () => {
    const { store, list, render } = await renderPopup();
    const insert = vi.spyOn(list, 'reinsertVisibleItem');
    const remove = vi.spyOn(list, 'removeVisibleItemByIdentity');
    store.changed.set({ ...item, service: { ...item.service, title: 'Updated', imageUrls: ['pic'] } });
    await render();
    expect(list.visibleItemByKey('repair').mediaTitle).toBe('Updated');
    expect(insert).not.toHaveBeenCalled();
    store.changed.set({ ...item, service: { ...item.service, id: 'new' } });
    await render();
    expect(insert).toHaveBeenCalledOnce();
    store.changed.set({ ...item, service: { ...item.service, status: 'trash' } });
    await render();
    expect(remove).toHaveBeenCalledWith('repair');
  });

  it('keeps discovery independent of case filters and pending provider pages', async () => {
    const { store, service } = setup();
    const query = { page: 0, pageSize: 10, filters: { scope: 'discover' as const } };
    await store.openProviders('Case', ['repair']);
    const pending = store.page(query);
    store.close();
    await expect(pending).resolves.toMatchObject({ items: [item] });
    expect(service.page).toHaveBeenCalledWith('profile', query, undefined);
  });
  it('renders a new service, chooses staff and saves the form once', async () => {
    const { popup, store, fixture, render, picker, service, members } = await renderPopup();
    popup.model().onAction();
    await render();
    const editor = fixture.debugElement.query(By.directive(ServiceOfferingEditorComponent)).componentInstance;
    expect(popup.model().errorMessage).toBeNull();
    expect(editor.popup().headerControls[0].disabled).toBe(true);
    expect(editor.staffFlow().steps[0].controls[0].summary.value()).toBeTruthy();
    expect(editor.flow().steps[1].controls[0].config.uploadEntityId).toBe('service-draft');
    const flow = fixture.debugElement.query(By.directive(FormFlowComponent));
    flow.triggerEventHandler('action', { control: { id: 'category' } });
    editor.staffAction({ control: { id: 'choose-staff' } });
    await vi.waitFor(() => expect(picker.openActivityInvitePopup).toHaveBeenCalledOnce());
    expect(members).toHaveBeenCalledOnce();
    const { onApply } = picker.openActivityInvitePopup.mock.calls[0][0];
    onApply([]);
    expect(editor.staffFlow().steps[0].controls[0].summary.value()).toBeTruthy();
    flow.triggerEventHandler('ngModelChange', { ...editor.form(), title: 'Repair' });
    expect(editor.popup().headerControls[0].disabled).toBe(true);
    onApply([staff[2], staff[0]]);
    expect(editor.staffFlow().steps[0].controls[0].config.items.map((row: any) => row.imageFallback)).toEqual(
      ['BO', 'AT']
    );
    expect(editor.popup().headerControls[0].disabled).toBe(false);
    editor.popup().onAction();
    expect(editor.popup().headerControls[0].disabled).toBe(true);
    editor.popup().onAction();
    await render();
    expect(service.save).toHaveBeenCalledOnce();
    expect(service.save).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'profile', staffAccountIds: ['b', 'a'], title: 'Repair' })
    );
    expect(store.changed()).toBe(item);
    expect(store.editor()).toBeNull();
  });
  it('renders statistics, opens member profiles and keeps view mode read only', async () => {
    const { popup, store, fixture, render, stats, openProfileView, picker } = await renderPopup();

    popup.action({
      id: 'view',
      context: { ...rated, service: { ...item.service, sourceLink: 'https://example.org' } }
    });
    await render();
    await render();
    const editor = fixture.debugElement.query(By.directive(ServiceOfferingEditorComponent)).componentInstance;
    expect(stats).not.toHaveBeenCalled();
    expect(editor.popup().headerControls).toEqual([]);
    expect(editor.flow().steps[2].controls[0].config.rows[0].value).toBe('15');
    expect(editor.flow().steps[1].controls[0]).toMatchObject({
      disabled: true,
      config: { uploadEntityId: 'repair' }
    });
    expect(editor.staffFlow().steps[0].headerControl).toBeNull();
    editor.staffAction({ control: { id: 'choose-staff' } });
    editor.staffAction({ control: { id: 'staff-list' }, sourceEvent: { id: 'a' } });
    expect(openProfileView).toHaveBeenCalledWith({ userId: 'a', label: 'Alex Turner' });
    expect(picker.openActivityInvitePopup).not.toHaveBeenCalled();
    editor.popup().onClose();
    expect(store.editor()).toBeNull();
  });
  it('loads only one page when opening the review breakdown and reuses the saved evaluation', async () => {
    const {popup,store,fixture,render,service,menu}=await renderPopup('pick');
    const card=popup.card(rated);
    expect(service.page).toHaveBeenCalledTimes(1);
    expect(card.metaRows[0]).toContain('8.0');
    expect(popup.config.menuItems({item:card}).map((x:any)=>x.id)).toContain('feedback');
    expect(popup.model().headerControls.map((c:any)=>c.id)).toEqual(['sort','selection']);
    store.toggleSelection(rated);
    await render();
    expect(service.page).toHaveBeenCalledTimes(1);
    for(const sort of ['relevant','recent','distance']){
      menu('sort',sort);
      const q=popup.query();
      expect(q.sort).toBe(sort);
      expect(popup.config.groupBy(card,q)).toBeTruthy();
      expect(popup.config.groupBy(popup.card({...item,distanceKm:null}),q)).toBeTruthy();
      expect(popup.config.sortable.sortKey(card,0,q)[0]).toBe(sort==='recent'?-Date.parse(review.submittedAtIso):sort==='relevant'?-8:2);
      expect(popup.config.sortable.sortKey(popup.card(item),0,q)[1]).toBe('repair');
    }
    expect(store.selected()).toBe(rated);
    expect(service.reviews).not.toHaveBeenCalled();
    popup.action({id:'feedback',context:rated});
    await render();
    const node=fixture.debugElement.query(By.css('app-service-reviews'));
    const reviews=node.componentInstance;
    expect(reviews.summary().items.map((c:any)=>c.count)).toEqual([10,8,8,6]);
    await vi.waitFor(()=>{fixture.detectChanges();expect(node.nativeElement.querySelector('button.service-review')).toBeTruthy();});
    expect(service.reviews).toHaveBeenCalledTimes(1);
    node.nativeElement.querySelector('button.service-review').click();
    await render();
    expect(reviews.flow().steps[0].controls.every((c:any)=>c.disabled)).toBe(true);
    reviews.detail().onClose();
    expect(reviews.flow()).toBeNull();
    reviews.popup().onClose();
    expect(store.reviewing()).toBeNull();
    expect(store.selected()).toBe(rated);
  });
  it('keeps stale save errors out of the next editor', async () => {
    const { popup, store, fixture, render, service } = await renderPopup();
    popup.action({ id: 'edit', context: rated });
    await render();
    const editor = fixture.debugElement.query(By.directive(ServiceOfferingEditorComponent)).componentInstance;
    editor.staffAction({control:{id:'reviews'},sourceEvent:{id:'reviews'}});
    expect(store.reviewing()).toBe(rated);
    service.save.mockRejectedValueOnce(Error('old'));
    const save = store.save(editor.form());
    store.closeEditor();
    await save;
    expect(store.error()).toBe('');
  });
  it('shows provider thumbnails, limits visitor menus and loads the calendar view', async () => {
    const { popup, menu, render, appointments, fixture } = await renderPopup();
    const visitor = { ...item, canManage: false, service: { ...item.service, imageUrls: ['cover'] } };
    expect(popup.config.menuItems({ item: popup.card(visitor) }).map((cmd: any) => cmd.id)).toEqual([
      'view',
      'author'
    ]);
    expect(ServiceOfferingConverter.imageCard(visitor, key => key).slides[0].imageUrl).toBe('cover');
    appointments.calendar.mockResolvedValue([]);
    menu('view', 'week');
    await render();
    expect(fixture.nativeElement.querySelector('app-service-provider-calendar')).toBeTruthy();
  });

  it('uses the SmartList calendar range, opens tasks and cancels bookings by id', async () => {
    const { fixture, menu, render, store, appointments } = await renderPopup();
    const startAtIso = new Date().toISOString();
    const endAtIso = new Date(Date.now() + 3600000).toISOString();
    const entry = {
      caseId: 'case',
      caseTitle: 'Repair',
      caseStatus: 'open',
      caseType: 'fault',
      serviceTitle: 'Inspection',
      customerName: 'Alex'
    };
    const booking = { ...entry, appointment: { id: 'booking', startAtIso, endAtIso } };
    const task = { ...entry, task: { id: 'task', startAtIso } };
    appointments.calendar.mockResolvedValue([booking, task]);
    menu('view', 'week');
    await render();
    const node = fixture.debugElement.query(By.directive(ServiceProviderCalendarComponent));
    const calendar = node.componentInstance;
    const listNode = node.query(By.directive(SmartListComponent));
    const list = listNode.componentInstance;
    const config = calendar.config;
    const page = (query: object) =>
      new Promise<any>((resolve, reject) =>
        calendar.load(query).subscribe({ next: resolve, error: reject })
      );
    const {
      items: [book, work]
    } = await page({ rangeStart: 'from', rangeEnd: 'until' });
    expect(appointments.calendar).toHaveBeenCalledWith('profile', 'from', 'until');
    expect(book).toMatchObject({ id: 'booking', subtitle: 'Inspection · Alex', eagerDetail: booking });
    expect(work.id).toBe('case:task');
    expect(config.trackBy(0, work)).toBe('case:task');
    expect(config.cacheable.identity(book)).toBe('booking');
    expect(config.calendar.resolveDateRange(book)).toEqual({
      start: new Date(startAtIso),
      end: new Date(endAtIso)
    });
    expect(config.calendar.resolveDateRange(work).end).toEqual(new Date(startAtIso));
    expect(
      config.calendar.resolveDateRange({
        ...work,
        eagerDetail: { ...task, task: { ...task.task, endAtIso } }
      }).end
    ).toEqual(new Date(endAtIso));
    expect(config.calendar.badgeLabel(work)).toBe('Repair');
    expect(config.calendar.badgeColors.resolveKey(book)).toBe('status:open');
    expect(config.calendar.badgeToneClass(book)).toMatch(/^calendar-badge-tone-/);
    expect(config.sortable.sortKey(work)).toEqual([startAtIso, 'case:task']);
    expect(config.sortable.sortKey(book)).toEqual([startAtIso, 'booking']);
    expect(config.groupBy(work)).toEqual(config.groupBy(book));
    expect(config.menuItems({})).toEqual([]);
    expect(config.menuItems({ item: work }).map((i: { id: string }) => i.id)).toEqual(['case']);
    const [, cancel] = config.menuItems({ item: book });
    const cancelAppointment = vi.spyOn(store, 'cancelAppointment').mockResolvedValue(undefined);
    const openMenu = vi.fn();
    const row = list.itemTemplate.createEmbeddedView({ $implicit: book, openMenu });
    row.detectChanges();
    const request = { row: book, sourceEvent: new MouseEvent('click') };
    getDebugNode(row.rootNodes[0])!.componentInstance.menuRequest.emit(request);
    expect(openMenu).toHaveBeenCalledWith(request);
    row.destroy();
    listNode.triggerEventHandler('menuItemSelect', { id: 'cancel', item: cancel, context: booking });
    expect(cancelAppointment).toHaveBeenCalledWith(booking, cancel);
    const remove = vi.spyOn(list, 'removeVisibleItemByIdentity');
    store.calendarCancelled.set('booking');
    await render();
    expect(remove).toHaveBeenCalledExactlyOnceWith('booking');
    await page({ anchorDate: 'anchor' });
    expect(appointments.calendar).toHaveBeenCalledWith('profile', 'anchor', 'anchor');
    await page({});
    const today = startAtIso.slice(0, 10);
    expect(appointments.calendar).toHaveBeenCalledWith('profile', today, today);
    const cases = TestBed.inject(CommunityCasesStore);
    vi.spyOn(store, 'close').mockImplementation(() => {});
    calendar.select({ currentViewMode: 'day', item: book });
    expect(cases.openReference).not.toHaveBeenCalled();
    calendar.select({ currentViewMode: 'month', item: work });
    listNode.triggerEventHandler('itemSelect', { currentViewMode: 'week', item: book });
    calendar.action({ id: 'case', context: task });
    expect(cases.openReference).toHaveBeenCalledTimes(3);
    expect(cases.openReference).toHaveBeenCalledWith('case');
  });
});
