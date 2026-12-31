import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { DialogStore } from '@fssrepository/myscoutee-components';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { FeedbackService } from '../../../core/base/services/feedback/feedback.service';
import { GroupWorkspaceContextService } from '../../../core/base/services/groups/group-workspace-context.service';
import { WorkspaceUserProfileStore } from '../../context/stores/profile/workspace-user-profile.store';
import { MemberMenuStore } from '../../context/stores/app/member-menu.store';
import { ActivitiesPopupStore } from '../../context/stores/activity/activities-popup.store';
import { CampaignsStore } from '../../context/stores/activity/campaigns.store';
import { FeedbackStore } from '../../context/stores/feedback/feedback.store';
import { POPUP_ADAPTERS } from '../../context/popup-adapter-loaders';
import { FeedbackInfoCardConverter } from '../../converters/feedback/feedback-info-card.converter';
import type { FeedbackEvaluationItem } from '../../../core/contracts/feedback/feedback.interface';
import { FeedbackDetailDto, FeedbackPageResultDto, type FeedbackDto } from '../../../core/contracts/feedback/feedback.interface';
import { FeedbackPopupComponent } from './feedback-popup.component';

describe('Feedback list updates', () => {
  const item = (eventId: string, pendingCards = 1): FeedbackDto => ({
    eventId, title: eventId, subtitle: '', timeframe: '', imageUrl: '', startAtMs: 1,
    pendingCards, totalCards: 2, isRemoved: false, isFeedbacked: false, feedbackedAtMs: null
  });

  it('updates only matching slots across pages and shares the index across successive edits', () => {
    const rows = Array.from({ length: 300 }, (_, i) => item(String(i)));
    const page = new FeedbackPageResultDto({
      items: [item(' '), ...rows], allItems: [...rows, item('299', 2)], organizerItems: [item('host')]
    });
    const updated = page.patchItem(page.removeItem(item('299'), 42));
    expect(page.itemById(' 299 ')).toBe(page.items[299]);
    expect(page.itemById('299')?.isRemoved).toBe(false);
    expect(updated.items[0]).toBe(page.items[0]);
    expect(updated.allItems[298]).toBe(page.allItems[298]);
    expect(updated.organizerItems).toBe(page.organizerItems);
    expect(updated.itemById('299')?.removedAtMs).toBe(42);
    expect(updated.allItems.slice(299).map(row => row.removedAtMs)).toEqual([42, 42]);
    const next = updated.patchOrganizerNote('host', ' Good ').patchItem(item('299'));
    expect(next.itemById('299')?.isRemoved).toBe(false);
    expect(next.itemById('host')).toBe(page.organizerItems[0]);
    expect(next.itemById('')).toBeNull();
    expect(next.patchItem(item('missing'))).toBe(next);
    expect(next.state.organizerNotesByEventId['host']).toBe('Good');
    expect(updated.state.organizerNotesByEventId['host']).toBeUndefined();
  });

  function setup(pending: number) {
    const page = new FeedbackPageResultDto({ allItems: [item('event', pending)] });
    const list = { removeVisibleItemByIdentity: vi.fn(), patchVisibleItemByKey: vi.fn(), patchVisibleItem: vi.fn() };
    const store = { applyCounterDelta: vi.fn(), counters: () => ({ attention: 7 }) };
    const popup = Object.assign(Object.create(FeedbackPopupComponent.prototype), {
      feedbackPageResult: signal(page), feedbackSmartList: list, feedbackFilterCountDelta: signal({}),
      feedbackListFilter: signal('pending'), feedbackStore: store
    });
    const detail = new FeedbackDetailDto({ eventId: ' event ' });
    detail.cards.length = 1;
    popup.applyActivityFeedbackSubmitSync(detail);
    return { list, popup, store };
  }

  it('removes a completed event by ID and propagates the pending counter once', () => {
    const { list, popup, store } = setup(1);
    expect(list.removeVisibleItemByIdentity).toHaveBeenCalledExactlyOnceWith('event');
    expect(list.patchVisibleItemByKey).not.toHaveBeenCalled();
    expect(store.applyCounterDelta).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ pending: -1, feedbacked: 1 }));
    expect(popup.feedbackPendingCounter).toBe(7);
  });

  it('patches a still pending row by key and never scans on a miss', () => {
    const { list, popup } = setup(2);
    expect(list.patchVisibleItemByKey).toHaveBeenCalledExactlyOnceWith('event', expect.any(Function));
    expect(list.patchVisibleItemByKey.mock.calls[0][1]().id).toBe('event');
    expect(list.patchVisibleItem).not.toHaveBeenCalled();
    expect(list.removeVisibleItemByIdentity).not.toHaveBeenCalled();
    expect(popup.feedbackPageResult().itemById('event').pendingCards).toBe(1);
  });
});

describe('Feedback popup', () => {
  const event: FeedbackDto = {
    eventId: 'event', title: 'Tennis', subtitle: '', timeframe: '', imageUrl: '', startAtMs: 1,
    pendingCards: 1, totalCards: 1, isRemoved: false, isFeedbacked: false, feedbackedAtMs: null
  };
  const page = new FeedbackPageResultDto({
    items: [event], allItems: [event], total: 1, counts: { pending: 1, removed: 0, feedbacked: 0, ownEvents: 0 }
  });
  const detail = new FeedbackDetailDto({ eventId: 'event', cards: [{
    id: 'one', kind: 'event', eventId: 'event', eventTitle: 'Tennis', eventSubtitle: '', eventImageUrl: '',
    eventTimeframe: '', eventStartAtIso: '', eventLabel: '', targetName: 'Host'
  }] });
  const evaluation: FeedbackEvaluationItem = {
    providerName: 'Provider', reviewerName: 'Reviewer',
    feedback: { id: 'rating', baseGroupId: 'group', caseId: 'case', caseTitle: 'Repair',
      serviceId: 'service', providerAccountId: 'provider', viewerAccountId: 'reviewer', status: 'pending',
      criteria: {}, average: null, comment: '', createdAtIso: '2026-10-14T10:00:00Z', submittedAtIso: null }
  };
  const query = { page: 0, pageSize: 12, filters: { userId: 'u', filter: 'pending' } };
  const note = { eventId: 'event', text: ' Great event! ' };
  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => { resolve = done; });
    return { resolve, promise };
  }

  const modal = () => {
    const activeUserId = signal('u');
    const activeUserProfile = signal<{ id: string, activities?: object } | null>(null);
    const workspace = { active: signal('group'), isCommunity: signal(false), isWork: signal(false) };
    const campaigns = { feedbackCampaign: signal<{ id: string, title: string } | null>(null), open: vi.fn() };
    const menus = new MemberMenuStore();
    const dialogs = { open: vi.fn() };
    const activities = { ensureFeedbackRatedDetailPopupLoaded: vi.fn(), openFeedbackRatedDetail: vi.fn() };
    const api = {
      loadPage: vi.fn().mockResolvedValue(page), loadDetail: vi.fn().mockResolvedValue(detail),
      submit: vi.fn().mockResolvedValue(detail), saveNote: vi.fn(), remove: vi.fn(), restore: vi.fn(),
      action: vi.fn(), loadStatistics: vi.fn().mockResolvedValue({ eventId: 'event', sections: [] })
    };
    const adapters = { load: vi.fn().mockResolvedValue({ FeedbackEvaluationPopupComponent: class {} }) };
    const runtime = { isDataSourceAvailable: signal(true) };
    const unregister = vi.fn();
    const guide = { popupOpen: signal(false), registerContext: vi.fn(() => unregister) };
    TestBed.configureTestingModule({ providers: [
      { provide: WorkspaceUserProfileStore, useValue: { activeUserId, activeUserProfile } },
      { provide: GroupWorkspaceContextService, useValue: workspace },
      { provide: CampaignsStore, useValue: campaigns },
      { provide: ActivitiesPopupStore, useValue: activities },
      { provide: MemberMenuStore, useValue: menus },
      { provide: DialogStore, useValue: dialogs },
      { provide: I18nService, useValue: { translate: (key: string) => key, revision: signal(1) } },
      { provide: AppRuntimeStore, useValue: runtime },
      { provide: ExplanationGuideService, useValue: guide },
      { provide: FeedbackService, useValue: api },
      { provide: POPUP_ADAPTERS, useValue: adapters }
    ] });
    const store = TestBed.inject(FeedbackStore);
    const popup = TestBed.runInInjectionContext(() => new FeedbackPopupComponent()) as any;
    const list = { removeVisibleItemByIdentity: vi.fn(), refreshVisibleItems: vi.fn().mockResolvedValue(undefined) };
    popup.feedbackSmartList = list;
    TestBed.tick();
    store.open();
    TestBed.tick();
    popup.feedbackPageResult.set(page);
    store.applyPageCounters('u', page.counts, {});
    return { popup, store, list, api, dialogs, activeUserId, activeUserProfile, workspace, activities, campaigns,
      runtime, adapters, guide, unregister, menus };
  };

  it('keeps the pending bucket on failure and permits a retry without changing counters', async () => {
    const { popup, api, store } = modal();
    api.loadDetail.mockRejectedValueOnce(new Error('offline'));
    await popup.startFeedback(event);
    expect(popup.feedbackSubmitMessage()).toContain('could not be loaded');
    expect(popup.feedbackListFilter()).toBe('pending');
    expect(popup.feedbackDetailLoading()).toBe(false);
    expect(store.counters().pending).toBe(1);
    await popup.startFeedback(event);
    expect(popup.hasFeedbackCards()).toBe(true);
    expect(popup.feedbackSubmitMessage()).toBe('');
  });

  it('does not confirm a removal opened under another profile', async () => {
    const { popup, dialogs, activeUserId, api } = modal();
    popup.onFeedbackCardMenuAction({ id: 'event' }, { actionId: 'removeFeedback' });
    activeUserId.set('next');
    await dialogs.open.mock.calls[0][0].onConfirm();
    expect(api.remove).not.toHaveBeenCalled();
  });

  it('discards a page after switching campaigns and after SmartList cancellation', async () => {
    const { popup, campaigns, api } = modal();
    const other = new FeedbackPageResultDto();
    api.loadPage.mockResolvedValue(other);
    const load = popup.loadFeedbackPage(query);
    campaigns.feedbackCampaign.set({ id: 'new', title: 'New' });
    await load;
    expect(popup.feedbackPageResult()).toBe(page);
    campaigns.feedbackCampaign.set(null);
    const controller = new AbortController();
    const late = firstValueFrom(popup.feedbackSmartListLoadPage(query, { signal: controller.signal }));
    controller.abort();
    await late;
    expect(popup.feedbackPageResult()).toBe(page);
  });

  it('does not replace a reopened detail with an older response for the same event', async () => {
    const { api, popup } = modal();
    const first = deferred<FeedbackDetailDto>();
    api.loadDetail.mockReturnValueOnce(first.promise);
    const pending = popup.startFeedback(event);
    popup.closeStackedPopup();
    await popup.startFeedback(event);
    first.resolve(new FeedbackDetailDto({ eventId: 'event' }));
    await pending;
    expect(popup.hasFeedbackCards()).toBe(true);
    expect(popup.feedbackListFilter()).toBe('pending');
  });

  it('does not mark a new note as saved after closing and reopening the editor', async () => {
    const { popup } = modal();
    popup.openFeedbackNotePopup(event);
    popup.feedbackNoteForm.set(note);
    const pending = popup.submitFeedbackNote();
    popup.closeStackedPopup();
    popup.openFeedbackNotePopup(event);
    popup.feedbackNoteForm.set({ ...note, text: 'Other draft' });
    await pending;
    expect(popup.feedbackNoteSubmitted()).toBe(false);
    expect(popup.feedbackPageResult().state.organizerNotesByEventId.event).not.toBe('Other draft');
  });

  it('keeps the latest statistics after reopening the same organizer event', async () => {
    const { popup, api } = modal();
    const first = deferred<object>();
    api.loadStatistics.mockReturnValueOnce(first.promise);
    popup.openOrganizerFeedback('event');
    popup.closeStackedPopup();
    popup.openOrganizerFeedback('event');
    await Promise.resolve();
    first.resolve({ eventId: 'event', totalResponses: 11 });
    await first.promise;
    expect(popup.organizerFeedbackStatDto()?.totalResponses).not.toBe(11);
  });

  it('uses the existing menu request, guide and popup close callbacks', () => {
    const { popup, store, menus, guide, unregister } = modal();
    expect(menus.navigatorFeedbackRequest()).toBeNull();
    expect(store.listOpen()).toBe(true);
    expect(guide.registerContext).toHaveBeenCalledWith('feedback');
    const model = popup.feedbackPopupModel();
    expect(model.title).toBe('feedback.list.title');
    expect(model.headerControls).toHaveLength(1);
    expect(model.headerControls[0].trigger.counter.value).toBe(1);
    model.onMenuSelect({ itemSelect: {} });
    model.onMenuSelect({ itemSelect: { context: { menu: 'filter', filter: 'removed' }, sourceEvent: new Event('click') } });
    TestBed.tick();
    expect(popup.feedbackSmartListQuery.filters).toMatchObject({ filter: 'removed', userId: 'u' });
    model.onClose(new Event('click'));
    TestBed.tick();
    expect(store.listOpen()).toBe(false);
    expect(unregister).toHaveBeenCalledTimes(1);
    popup.openPopup();
    TestBed.tick();
    expect(popup.feedbackListFilter()).toBe('pending');
    popup.ngOnDestroy();
    expect(unregister).toHaveBeenCalledTimes(2);
  });

  it('passes the Work campaign to the existing list without changing global counters', async () => {
    const { popup, store, campaigns, api, workspace } = modal();
    workspace.isWork.set(true);
    const model = popup.feedbackPopupModel();
    expect(model.headerControls[0].counter).toBe(0);
    model.onAction({ action: { id: 'unknown' } });
    expect(campaigns.open).not.toHaveBeenCalled();
    model.onAction({ action: { id: 'campaign-filter' } });
    campaigns.open.mock.calls[0][0]({ id: 'work', title: 'Owners' });
    TestBed.tick();
    expect(popup.feedbackPopupModel()).toMatchObject({ subtitle: 'Owners' });
    expect(popup.feedbackPopupModel().headerControls[0].counter).toBe(1);
    api.loadPage.mockResolvedValue(new FeedbackPageResultDto());
    const filtered = await firstValueFrom(popup.feedbackSmartListLoadPage(popup.feedbackSmartListQuery));
    expect(filtered).toEqual({ items: [], total: 0 });
    expect(api.loadPage).toHaveBeenCalledExactlyOnceWith({ userId: 'u', campaignId: 'work', filter: 'pending', page: 0, pageSize: 1 });
    expect(popup.feedbackFilterMenu().trigger.counter).toBeNull();
    expect(store.counters().pending).toBe(1);
  });

  it('renders events and services from one page with stable identities, group headings and progress', async () => {
    const { popup, api, store, runtime } = modal();
    const result = new FeedbackPageResultDto({ items: [event], evaluations: [evaluation], total: 2,
      counts: page.counts, evaluationCounts: { pending: 1 } });
    api.loadPage.mockResolvedValue(result);
    const { items, total } = await popup.loadFeedbackPage(query);
    expect(total).toBe(2);
    expect(items).toHaveLength(2);
    expect(store.counters().attention).toBe(2);
    const config = popup.feedbackSmartListConfig;
    expect(config.headerProgress.state()).toBe('active');
    runtime.isDataSourceAvailable.set(false);
    expect(config.headerProgress.state()).toBe('inactive');
    expect(config.trackBy(0, items[0])).toBe('event');
    expect(config.groupBy(items[0], query)).toBeTruthy();
    expect(config.groupBy(items[0], {})).toBe(config.groupBy(items[0], query));
    expect(config.groupBy(items[1], query)).toBeTruthy();
    expect(config.emptyDescription({})).toBe(config.emptyDescription(query));
    expect(FeedbackInfoCardConverter.serviceItem(items[1])?.received).toBe(false);
  });

  it('discards late results after a filter or user change and avoids requests when signed out', async () => {
    const { popup, activeUserId, api } = modal();
    const first = popup.loadFeedbackPage(query);
    popup.selectFeedbackListFilter('removed');
    expect(await first).toEqual({ items: [], total: 0 });
    popup.selectFeedbackListFilter('pending');
    const second = popup.loadFeedbackPage(query);
    activeUserId.set('');
    expect(await second).toEqual({ items: [], total: 0 });
    expect(await popup.loadFeedbackPage({})).toEqual({ items: [], total: 0 });
    expect(popup.feedbackPageResult()).toBeNull();
    expect(api.loadPage).toHaveBeenCalledTimes(2);
  });

  it('only treats a successful empty detail as completed', async () => {
    const { popup, api } = modal();
    api.loadDetail.mockResolvedValue(new FeedbackDetailDto({ eventId: 'event' }));
    popup.onFeedbackCardPrimaryAction({ id: 'missing' });
    popup.onFeedbackCardPrimaryAction({ id: 'event' });
    await Promise.resolve();
    expect(popup.feedbackListSubmitMessage()).toContain('Tennis');
    expect(popup.feedbackListFilter()).toBe('feedbacked');
    expect(popup.isStackedPopupOpen()).toBe(false);
  });

  it('saves the form once, keeps failed answers for retry and forwards a single badge delta', async () => {
    const { popup, api, store, list } = modal();
    const save = { value: { cards: [{ id: 'one', answerPrimary: 'good' }] } };
    await popup.onFeedbackFlowSave(save);
    popup.onFeedbackCardMenuAction({ id: 'event' }, { actionId: 'startFeedback' });
    await popup.onFeedbackFlowSave(save);
    expect(api.submit).not.toHaveBeenCalled();
    expect(popup.feedbackFlowModel().steps[0].id).toBe('one');
    expect(popup.feedbackStackedPopupModel()).toMatchObject({ title: 'feedback.list.title', subtitle: 'Tennis', height: 'full' });
    api.submit.mockRejectedValueOnce(new Error('offline'));
    await popup.onFeedbackFlowSave(save);
    expect(popup.feedbackDetailValue().cards[0].answerPrimary).toBe('good');
    expect(popup.feedbackSubmitMessage()).toContain('could not be saved');
    expect(store.counters().pending).toBe(1);
    const retry = popup.onFeedbackFlowSave(save);
    await popup.onFeedbackFlowSave(save);
    await retry;
    await popup.onFeedbackFlowSave(save);
    expect(api.submit).toHaveBeenCalledTimes(2);
    expect(popup.feedbackSubmitted()).toBe(true);
    expect(store.counters()).toMatchObject({ pending: 0, feedbacked: 1, attention: 0 });
    expect(list.removeVisibleItemByIdentity).toHaveBeenCalledExactlyOnceWith('event');
    expect(popup.feedbackSubmitMessage()).toContain('Tennis');
  });

  it('leaves a newly opened form intact when a previous save succeeds or fails', async () => {
    const { popup, api, store } = modal();
    await popup.startFeedback(event);
    const first = popup.onFeedbackFlowSave({ value: detail });
    await popup.startFeedback(event);
    await first;
    expect(popup.feedbackSubmitted()).toBe(false);
    api.submit.mockRejectedValueOnce(new Error('offline'));
    const second = popup.onFeedbackFlowSave({ value: detail });
    await popup.startFeedback(event);
    await second;
    expect(popup.feedbackSubmitMessage()).toBe('');
    expect(store.counters().pending).toBe(1);
  });

  it('does not alter a row on failure and adjusts both buckets on remove and restore', async () => {
    const { popup, dialogs, store, api, list } = modal();
    popup.onFeedbackDispatchedMenuSelect({});
    popup.onFeedbackDispatchedMenuSelect({ context: { menu: 'info-card', card: { id: 'event' }, action: { id: 'removeFeedback' } } });
    const remove = dialogs.open.mock.calls[0][0];
    api.remove.mockRejectedValueOnce(new Error('offline'));
    await expect(remove.onConfirm()).rejects.toThrow('offline');
    expect(list.removeVisibleItemByIdentity).not.toHaveBeenCalled();
    expect(store.counters().pending).toBe(1);
    await remove.onConfirm();
    expect(store.counters()).toMatchObject({ pending: 0, removed: 1, attention: 0 });
    popup.onFeedbackCardMenuAction({ id: 'event' }, { actionId: 'restoreFeedback' });
    await dialogs.open.mock.calls[1][0].onConfirm();
    expect(store.counters()).toMatchObject({ pending: 1, removed: 0, attention: 1 });
    expect(list.removeVisibleItemByIdentity).toHaveBeenCalledTimes(2);
    expect(api.restore).toHaveBeenCalledWith('u', 'event');
  });

  it('edits the organizer note and displays only a confirmed value', async () => {
    const { popup, api } = modal();
    await popup.submitFeedbackNote();
    popup.onFeedbackCardMenuAction({ id: 'event' }, { actionId: 'note' });
    const model = popup.feedbackStackedPopupModel();
    expect(model).toMatchObject({ subtitle: null, title: 'organizer.feedback' });
    await popup.submitFeedbackNote();
    expect(api.saveNote).not.toHaveBeenCalled();
    popup.feedbackNoteForm.set(note);
    api.saveNote.mockRejectedValueOnce(new Error('offline'));
    await popup.submitFeedbackNote();
    expect(popup.feedbackNoteSubmitMessage()).toContain('could not be saved');
    expect(popup.feedbackNoteSubmitted()).toBe(false);
    await popup.submitFeedbackNote();
    expect(api.saveNote).toHaveBeenCalledWith({ userId: 'u', eventId: 'event', text: 'Great event!' });
    expect(popup.feedbackNoteSubmitted()).toBe(true);
    model.onClose(new Event('click'));
    popup.openFeedbackNotePopup(event);
    expect(popup.feedbackNoteForm().text).toBe('Great event!');
  });


  it('opens only saved event answers and ignores a late popup load', async () => {
    const { popup, activities, activeUserId } = modal();
    const saved = { ...event, isFeedbacked: true, pendingCards: 0 };
    await popup.openSubmittedFeedback(event);
    expect(activities.ensureFeedbackRatedDetailPopupLoaded).not.toHaveBeenCalled();
    popup.feedbackPageResult.set(new FeedbackPageResultDto({ items: [saved] }));
    popup.onFeedbackCardMenuAction({ id: 'event' }, { actionId: 'viewSubmittedFeedback' });
    await Promise.resolve();
    expect(activities.openFeedbackRatedDetail).toHaveBeenCalledExactlyOnceWith({ userId: 'u', eventId: 'event', eventTitle: 'Tennis' });
    const late = popup.openSubmittedFeedback(saved);
    activeUserId.set('next');
    await late;
    popup.closePopup();
    await popup.openSubmittedFeedback(saved);
    expect(activities.openFeedbackRatedDetail).toHaveBeenCalledTimes(1);
  });

  it('routes own events to statistics and keeps the selected section within the available range', async () => {
    const { popup, api, dialogs } = modal();
    const own = { ...event, isOwnEvent: true };
    const stats = { eventId: 'event', totalResponses: 2, sections: [
      { key: 'overall', responseCount: 2, options: [{ key: 'good', count: 2 }] },
      { key: 'improve', responseCount: 1, options: [{ key: 'timing', count: 1 }] }
    ] };
    expect(popup.selectedOrganizerFeedbackInfoCard()).toBeNull();
    expect(popup.organizerFeedbackMessageGroups()).toEqual([]);
    expect(popup.organizerFeedbackActiveCarouselSection()).toBeNull();
    await popup.openOrganizerFeedback(' ');
    popup.feedbackPageResult.set(new FeedbackPageResultDto({ items: [own], organizerItems: [own] }));
    popup.onFeedbackCardMenuAction({ id: 'unknown' }, { actionId: 'startFeedback' });
    popup.onFeedbackCardMenuAction({ id: 'event' }, { actionId: 'removeFeedback' });
    expect(dialogs.open).not.toHaveBeenCalled();
    api.loadStatistics.mockResolvedValue(stats);
    popup.onFeedbackCardPrimaryAction({ id: 'event' });
    await Promise.resolve();
    TestBed.tick();
    expect(popup.feedbackStackedPopupModel()).toMatchObject({ title: 'own.feedback', subtitle: 'Tennis' });
    expect(popup.selectedOrganizerFeedbackInfoCard().title).toBe('Tennis');
    expect(popup.organizerFeedbackMessageGroups()).toEqual([]);
    expect(popup.organizerFeedbackActiveCarouselSection().key).toBe('overall');
    popup.selectOrganizerFeedbackCarousel(-1);
    popup.selectOrganizerFeedbackCarousel(2);
    expect(popup.organizerFeedbackCarouselIndex()).toBe(0);
    popup.selectOrganizerFeedbackCarousel(1);
    expect(popup.organizerFeedbackActiveCarouselSection().key).toBe('improve');
    popup.organizerFeedbackStatDto.set({ ...stats, sections: stats.sections.slice(0, 1) });
    expect(popup.organizerFeedbackActiveCarouselSection().key).toBe('overall');
    TestBed.tick();
    expect(popup.organizerFeedbackCarouselIndex()).toBe(0);
    popup.organizerFeedbackStatDto.set(stats);
    popup.selectOrganizerFeedbackCarousel(1);
    popup.closeStackedPopup();
    TestBed.tick();
    expect(popup.organizerFeedbackCarouselIndex()).toBe(0);
  });

  it('opens a service review read-only for a recipient and edits a pending review for its author', async () => {
    const { popup, store, adapters } = modal();
    const received = FeedbackInfoCardConverter.convertService(evaluation, true);
    const sent = FeedbackInfoCardConverter.convertService(evaluation, false);
    popup.onFeedbackCardMenuAction(received, { actionId: 'viewSubmittedFeedback' });
    await Promise.resolve();
    expect(store.opened()).toBe(true);
    expect(store.readOnly()).toBe(true);
    popup.onFeedbackCardPrimaryAction(sent);
    await Promise.resolve();
    expect(store.readOnly()).toBe(false);
    expect(store.selected()).toEqual(evaluation);
    await store.openDetail({ ...evaluation, feedback: { ...evaluation.feedback, status: 'removed' } });
    expect(store.readOnly()).toBe(true);
    const loader = deferred<object>();
    adapters.load.mockReturnValueOnce(loader.promise);
    const pending = store.openDetail(evaluation);
    store.close();
    loader.resolve({});
    await pending;
    expect(store.selected()).toBeNull();
    expect(store.opened()).toBe(false);
  });

  it('combines overlapping service updates into a single follow-up refresh even on failure', async () => {
    const { popup, list, api, store, dialogs, activeUserId } = modal();
    const first = deferred<void>();
    list.refreshVisibleItems.mockReturnValueOnce(first.promise).mockRejectedValueOnce(new Error('offline'));
    const card = FeedbackInfoCardConverter.convertService(evaluation, false);
    for (const action of ['remove', 'restore', 'remove']) {
      popup.onFeedbackCardMenuAction(card, { actionId: action + 'Feedback' });
      await dialogs.open.mock.lastCall![0].onConfirm();
      expect(api.action).toHaveBeenLastCalledWith(evaluation.feedback, { userId: 'u', action });
      TestBed.tick();
    }
    expect(list.refreshVisibleItems).toHaveBeenCalledTimes(1);
    first.resolve();
    await vi.waitFor(() => expect(list.refreshVisibleItems).toHaveBeenCalledTimes(2));
    const last = store.changed();
    const pending = store.action(evaluation, { action: 'restore' });
    activeUserId.set('next');
    await pending;
    expect(store.changed()).toBe(last);
  });

  it('combines community and event badges and ignores stale or duplicate updates', () => {
    const { popup, store, workspace, activeUserProfile } = modal();
    popup.closePopup();
    const counts = { feedbackCounts: page.counts, menuCounters: { feedbackEvaluation_pending: 2, feedbackEvaluation_received: 4 } };
    workspace.isCommunity.set(true);
    activeUserProfile.set({ id: 'u', activities: counts });
    workspace.active.set('community');
    TestBed.tick();
    expect(store.counters()).toEqual({ pending: 3, feedbacked: 0, removed: 0, ownEvents: 4, attention: 3 });
    const revision = store.captureCounterRevision();
    const original = store.counters();
    store.applyPageCounters('unknown', page.counts, {});
    store.applyRealtimeCounters('u', counts as any, revision);
    expect(store.counters()).toBe(original);
    store.applyRealtimeCounters('u', {} as any, revision);
    expect(store.counters().pending).toBe(0);
    workspace.isCommunity.set(false);
    store.applyRealtimeCounters('u', counts as any, revision);
    expect(store.counters().pending).toBe(1);
    store.applyCounterDelta({ 'own-events': 2 });
    store.applyRealtimeCounters('u', counts as any, revision);
    store.applyRealtimeCounters('other', counts as any, store.captureCounterRevision());
    expect(store.counters().attention).toBe(3);
    popup.openPopup();
    store.applyRealtimeCounters('u', counts as any, store.captureCounterRevision());
    expect(store.counters().attention).toBe(3);
  });


  it('renders the list through the popup, then releases the list on close', async () => {
    const { popup, store, api } = modal();
    popup.closePopup();
    const fixture = TestBed.createComponent(FeedbackPopupComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-smart-list')).toBeNull();
    store.listOpen.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('app-smart-list')).toBeTruthy();
    expect(api.loadPage).toHaveBeenCalled();
    popup.closePopup();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-smart-list')).toBeNull();
    fixture.destroy();
  });

  it('only refreshes for external counters, stopping queued work after close', async () => {
    const { popup, store, list, campaigns } = modal();
    expect(popup.hasFeedbackCards()).toBe(false);
    expect(popup.feedbackCurrentEventTitle()).toBe('this event');
    await popup.loadFeedbackPage(query);
    TestBed.tick();
    expect(list.refreshVisibleItems).not.toHaveBeenCalled();
    const first = deferred<void>();
    list.refreshVisibleItems.mockReturnValueOnce(first.promise);
    store.applyCounterDelta({ pending: 2 });
    TestBed.tick();
    store.applyCounterDelta({ pending: 1 });
    TestBed.tick();
    expect(list.refreshVisibleItems).toHaveBeenCalledTimes(1);
    popup.closePopup();
    first.resolve();
    await vi.waitFor(() => expect(popup.feedbackRealtimeRefreshInFlight).toBe(false));
    expect(list.refreshVisibleItems).toHaveBeenCalledTimes(1);
    popup.openPopup();
    TestBed.tick();
    popup.feedbackSmartList = undefined;
    store.applyCounterDelta({ pending: 1 });
    TestBed.tick();
    campaigns.feedbackCampaign.set({ id: 'one', title: 'First' });
    TestBed.tick();
    const filters = popup.feedbackSmartListQuery;
    campaigns.feedbackCampaign.set({ id: 'one', title: 'Updated' });
    TestBed.tick();
    expect(popup.feedbackSmartListQuery).toBe(filters);
    expect(popup.feedbackCurrentEventTitle()).toBe('this event');
    expect(list.refreshVisibleItems).toHaveBeenCalledTimes(1);
  });

  it('ignores a failed request from a closed detail or note and prevents starting a removed event', async () => {
    const { popup, api } = modal();
    api.loadDetail.mockRejectedValueOnce(new Error('offline'));
    const detailLoad = popup.startFeedback(event);
    popup.closeStackedPopup();
    await detailLoad;
    expect(popup.feedbackSubmitMessage()).toBe('');
    await popup.startFeedback(page.removeItem(event));
    expect(api.loadDetail).toHaveBeenCalledTimes(1);
    popup.openFeedbackNotePopup(event);
    popup.feedbackNoteForm.set(note);
    api.saveNote.mockRejectedValueOnce(new Error('offline'));
    const save = popup.submitFeedbackNote();
    popup.closeStackedPopup();
    await save;
    expect(popup.feedbackNoteSubmitMessage()).toBe('');
    popup.openFeedbackNotePopup(event);
    popup.feedbackNoteForm.set(note);
    popup.feedbackPageResult.set(null);
    await popup.submitFeedbackNote();
    expect(popup.feedbackPageResult()).toBeNull();
  });

  it('does not apply an old removal after a profile change or after losing the original page', async () => {
    const { popup, list, dialogs, activeUserId } = modal();
    popup.onFeedbackCardMenuAction({ id: 'event' }, { actionId: 'removeFeedback' });
    const confirm = dialogs.open.mock.calls[0][0].onConfirm;
    const pending = confirm();
    activeUserId.set('next');
    await pending;
    activeUserId.set('u');
    popup.feedbackPageResult.set(null);
    await confirm();
    popup.feedbackPageResult.set(new FeedbackPageResultDto());
    await confirm();
    expect(list.removeVisibleItemByIdentity).not.toHaveBeenCalled();
    popup.feedbackPageResult.set(page);
    popup.feedbackSmartList = undefined;
    await confirm();
    expect(popup.feedbackPageResult().itemById('event').isRemoved).toBe(true);
  });

  it('skips missing or organizer rows but still updates counters before the list mounts', () => {
    const { popup, store } = modal();
    popup.feedbackPageResult.set(null);
    popup.applyActivityFeedbackSubmitSync(detail);
    popup.feedbackPageResult.set(new FeedbackPageResultDto({ items: [{ ...event, isOwnEvent: true }] }));
    popup.applyActivityFeedbackSubmitSync(detail);
    popup.applyActivityFeedbackSubmitSync(new FeedbackDetailDto({ eventId: 'other' }));
    expect(store.counters().pending).toBe(1);
    popup.feedbackSmartList = undefined;
    popup.feedbackPageResult.set(page);
    popup.applyActivityFeedbackSubmitSync(detail);
    expect(store.counters().pending).toBe(0);
  });
});
