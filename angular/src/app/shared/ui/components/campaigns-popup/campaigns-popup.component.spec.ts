import '@angular/compiler';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { SmartListComponent, type PopupMenuControl, type PopupModel } from '@fssrepository/myscoutee-components';
import { ContactsService } from '../../../core/base/services/accounts/contacts.service';
import { AttachmentService } from '../../../core/base/services/media/attachment.service';
import type { Campaign } from '../../../core/contracts/campaigns/campaign.interface';
import { CampaignsStore } from '../../context/stores/activity/campaigns.store';
import { WorkspaceProfileStore } from '../../context/stores/profile/workspace-profile.store';
import { CampaignsPopupComponent } from './campaigns-popup.component';
import { CampaignEditorComponent } from './campaign-editor.component';
import { CampaignHistoryPopupComponent } from '../../../../activity/components/campaign-history-popup/campaign-history-popup.component';
import { CampaignConverter } from '../../converters/activity/campaign.converter';
import { By } from '@angular/platform-browser';

describe('Work campaign dialogs', () => {
  const ad: Campaign = {
    id: 'a',
    title: 'Designer',
    description: 'Hiring',
    kind: 'work',
    category: 'creative',
    status: 'published',
    imageUrls: [],
    attachments: [],
    ownerUserId: 'me',
    workspaceGroupId: 'studio',
    ownerName: 'Anna',
    ownerAvatarUrl: null,
    ownerCity: 'Paris',
    distanceKm: null,
    version: 1,
    createdAtIso: '2026-03-01',
    updatedAtIso: '2026-03-02'
  };
  const rated = { ...ad, id: 'b', ownerUserId: 'other', viewerRating: 1, imageUrls: ['cover.jpg'] };
  const query = { page: 0, pageSize: 10 };
  const translate = (key: string) => key;
  function setup(picking = false) {
    const session = {
      userId: 'me',
      select: picking ? vi.fn() : undefined,
      scope: 'all',
      selectedId: null
    };
    const store = {
      session: signal<typeof session | null>(session),
      editor: signal<{ userId: string } | null>(null),
      historyTarget: signal<{ userId: string; targetUserId: string; label?: string } | null>(null),
      selectedId: signal<string | null>(null),
      selected: signal<Campaign | null>(null),
      changed: signal<Campaign | null>(null),
      error: signal(''),
      busy: signal(false),
      counters: signal({ published: 3, draft: 2, trash: 1 }),
      page: vi.fn().mockResolvedValue({ items: [ad], total: 1, nextCursor: null }),
      historyPage: vi.fn(),
      edit: vi.fn(),
      close: vi.fn(),
      ask: vi.fn(),
      action: vi.fn(),
      confirmSelection: vi.fn(),
      toggleSelection: vi.fn(),
      closeHistory: vi.fn(),
      closeEditor: vi.fn(),
      save: vi.fn()
    };
    const registerContext = vi.fn().mockReturnValue(vi.fn());
    const openProfileView = vi.fn();
    const uploadDocument = vi.fn().mockResolvedValue({ uploaded: true, url: 'doc.pdf' });
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ContactsService,
          useValue: { loadContactProfile: vi.fn().mockResolvedValue({ user: null, experiences: [] }) }
        },
        { provide: CampaignsStore, useValue: store },
        { provide: ExplanationGuideService, useValue: { registerContext, popupOpen: signal(false) } },
        { provide: WorkspaceProfileStore, useValue: { openProfileView } },
        { provide: AttachmentService, useValue: { uploadDocument } }
      ]
    });
    return { store, registerContext, openProfileView, uploadDocument };
  }
  function menu(model: PopupModel, id: string, control = 'actions', action?: string) {
    model.onMenuSelect!({ control: { id: control }, itemSelect: { id, action } } as Parameters<
      NonNullable<PopupModel['onMenuSelect']>
    >[0]);
  }
  function items(model: PopupModel) {
    return (model.headerControls!.at(-1) as PopupMenuControl).items!;
  }

  it('renders the own list and changes the status through the shared menu', async () => {
    const { store, registerContext, openProfileView } = setup();
    const fixture = TestBed.createComponent(CampaignsPopupComponent);
    const popup = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    const list = fixture.debugElement.query(By.directive(SmartListComponent)).componentInstance;
    expect(list).toBeTruthy();
    expect(store.page).toHaveBeenCalledTimes(1);
    expect(store.page.mock.calls[0][0].filters).toEqual({ scope: 'own', status: 'published' });
    expect(registerContext).toHaveBeenCalledWith('work.campaigns');
    expect(popup['model']().headerControls?.[0]).toMatchObject({ trigger: { counter: { value: 3 } } });
    menu(popup['model'](), 'draft', 'status');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(store.page.mock.lastCall![0].filters.status).toBe('draft');
    menu(popup['model'](), 'create');
    expect(store.edit).toHaveBeenCalledOnce();
    const sortable = popup['config'].sortable;
    if (typeof sortable !== 'object') throw new Error('Missing campaign sort');
    expect(sortable.sortKey!(popup['card'](ad), 0, query)).toEqual([-Date.parse(ad.updatedAtIso), ad.id]);
    expect(sortable.sortKey!({ ...popup['card'](ad), dateIso: undefined }, 0, query)).toEqual([
      expect.any(Number),
      ad.id
    ]);
    fixture.debugElement
      .query(By.directive(SmartListComponent))
      .triggerEventHandler('menuItemSelect', { id: 'author', context: rated });
    expect(openProfileView).toHaveBeenCalledWith({ userId: 'other' });
    popup['action']({ id: 'edit', context: ad } as never);
    expect(store.action).toHaveBeenCalledWith('edit', ad);
    store.error.set('offline');
    expect(popup['model']().errorMessage).toBe('offline');
    store.editor.set({ userId: 'me' });
    expect(popup['model']().errorMessage).toBeNull();
    popup['model']().onClose!(new Event('close'));
    expect(store.close).toHaveBeenCalledOnce();
    fixture.destroy();
  });

  it('patches just the selected keys and exposes the picker basket', async () => {
    const { store, registerContext } = setup(true);
    const fixture = TestBed.createComponent(CampaignsPopupComponent);
    const popup = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    expect(registerContext).toHaveBeenCalledWith('work.campaign.select');
    expect(popup['query']().filters.scope).toBe('all');
    expect(items(popup['model']())).toEqual([expect.objectContaining({ id: 'confirm', disabled: true })]);
    const list = fixture.debugElement.query(By.directive(SmartListComponent)).componentInstance;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(list.visibleItemByKey(ad.id)).toBeTruthy();
    });
    fixture.debugElement
      .query(By.css('app-image-card'))
      .triggerEventHandler('mediaAction', { id: 'select' });
    expect(store.toggleSelection).toHaveBeenCalledWith(ad);
    const patch = vi.spyOn(list, 'patchVisibleItemByKey');
    store.selectedId.set(ad.id);
    expect(items(popup['model']())[0].disabled).toBe(true);
    store.selected.set(ad);
    fixture.detectChanges();
    expect(patch).toHaveBeenCalledWith(ad.id, expect.any(Function));
    expect(list.visibleItemByKey(ad.id).mediaActions[0].selected).toBe(true);
    expect(items(popup['model']()).map(i => i.id)).toEqual(['basket', 'confirm']);
    menu(popup['model'](), 'selected-campaign');
    menu(popup['model'](), 'confirm');
    expect(store.confirmSelection).toHaveBeenCalledOnce();
    menu(popup['model'](), 'selected-campaign', 'actions', 'remove');
    expect(store.selectedId()).toBeNull();
    fixture.detectChanges();
    expect(list.visibleItemByKey(ad.id).mediaActions[0].selected).toBe(false);
    expect(store.page).toHaveBeenCalledOnce();
  });

  it('updates, removes and inserts the affected campaign without fetching another page', async () => {
    const { store } = setup();
    const fixture = TestBed.createComponent(CampaignsPopupComponent);
    const popup = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    const list = fixture.debugElement.query(By.directive(SmartListComponent)).componentInstance;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(list.visibleItemByKey(ad.id)).toBeTruthy();
    });
    store.changed.set({ ...ad, title: 'Revised' });
    fixture.detectChanges();
    expect(list.visibleItemByKey(ad.id).title).toBe('Revised');
    store.changed.set({ ...ad, status: 'trash' });
    fixture.detectChanges();
    expect(list.visibleItemByKey(ad.id)).toBeFalsy();
    const insert = vi.spyOn(list, 'reinsertVisibleItem');
    store.changed.set(rated);
    fixture.detectChanges();
    expect(insert).not.toHaveBeenCalled();
    store.changed.set(ad);
    fixture.detectChanges();
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ id: ad.id }), {
      loadedRange: 'before-or-within'
    });
    expect(store.page).toHaveBeenCalledOnce();
    store.session.set(null);
    fixture.detectChanges();
    expect(popup['card'](rated).menu).toBeTruthy();
  });

  it('keeps status actions and the Work deck consistent with campaign ownership', () => {
    const card = (campaign: Campaign) =>
      CampaignConverter.card(campaign, translate, { userId: 'me', selecting: false, selected: false });
    expect(card({ ...ad, status: 'draft' }).badge).toMatchObject({ pending: true });
    expect(card({ ...ad, status: 'trash' }).badge).toMatchObject({
      className: 'ui-image-card__badge--danger'
    });
    expect(CampaignConverter.menu({ ...ad, status: 'trash' }, 'me').map(i => i.id)).toEqual([
      'view',
      'ratings',
      'restore'
    ]);
    expect(CampaignConverter.menu({ ...ad, status: 'draft' }, 'me').map(i => i.id)).toContain('publish');
    expect(
      CampaignConverter.menu({ ...rated, viewerRating: undefined }, 'me').map(i => i.id)
    ).not.toContain('ask');
    expect(CampaignConverter.imageCard(rated, translate).slides[0].imageUrl).toBe('cover.jpg');
    expect(CampaignConverter.imageCard(ad, translate).slides[0].imageUrl).toBe('');
  });

  it('initializes a blank draft, uploads under the viewer and saves after upload', async () => {
    const { store, registerContext, uploadDocument } = setup();
    store.editor.set({ userId: 'me' });
    const fixture = TestBed.createComponent(CampaignEditorComponent);
    fixture.componentRef.setInput('campaign', null);
    const editor = fixture.componentInstance;
    fixture.detectChanges();
    expect(registerContext).toHaveBeenCalledWith('work.campaign.editor');
    expect(editor['popupModel']().title).toBe('campaign.create');
    expect(editor['form']()).toMatchObject({ userId: 'me', title: '', kind: 'work', category: 'other' });
    expect(items(editor['popupModel']())[0].disabled).toBe(true);
    const flow = fixture.debugElement.query(By.css('app-form-flow'));
    flow.triggerEventHandler('ngModelChange', { ...editor['form'](), title: 'New' });
    expect(editor['form']().title).toBe('New');
    const file = new File(['a'], 'ad.pdf', { type: 'application/pdf' });
    fixture.debugElement
      .query(By.css('input[type=file]'))
      .triggerEventHandler('change', { target: { files: [file] } });
    expect(items(editor['popupModel']())[0].disabled).toBe(true);
    menu(editor['popupModel'](), 'save');
    expect(store.save).not.toHaveBeenCalled();
    await fixture.whenStable();
    expect(uploadDocument).toHaveBeenCalledWith('me', 'campaign-draft', file);
    expect(editor['form']().attachments).toMatchObject([{ name: 'ad.pdf', url: 'doc.pdf' }]);
    expect(items(editor['popupModel']())[0].disabled).toBe(false);
    menu(editor['popupModel'](), 'save');
    expect(store.save).toHaveBeenCalledWith(editor['form']());
    editor['popupModel']().onClose!(new Event('close'));
    expect(store.closeEditor).toHaveBeenCalledOnce();
    fixture.destroy();
    expect(registerContext.mock.results[0].value).toHaveBeenCalledOnce();
  });

  it('uses the existing id, does not mutate the source and disables saves on loading or error', async () => {
    const { store, uploadDocument } = setup();
    store.editor.set({ userId: 'me' });
    const fixture = TestBed.createComponent(CampaignEditorComponent);
    fixture.componentRef.setInput('campaign', ad);
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();
    const editor = fixture.componentInstance;
    expect(editor['popupModel']().title).toBe('campaign.edit');
    expect(items(editor['popupModel']())[0].disabled).toBe(true);
    fixture.componentRef.setInput('loading', false);
    fixture.detectChanges();
    const file = new File(['a'], 'ad.pdf');
    await editor['documents'].upload({ target: { files: [file] } } as unknown as Event);
    expect(uploadDocument).toHaveBeenCalledWith('me', ad.id, file);
    expect(ad.attachments).toEqual([]);
    fixture.debugElement.query(By.css('app-form-flow'))
      .triggerEventHandler('action', { sourceEvent: { id: 'remove' }, context: 0 });
    expect(editor['form']().attachments).toEqual([]);
    store.busy.set(true);
    expect(items(editor['popupModel']())[0]).toMatchObject({
      disabled: true,
      progress: { state: 'loading' }
    });
    store.busy.set(false);
    store.error.set('campaign.load.failed');
    fixture.detectChanges();
    expect(items(editor['popupModel']())[0].disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('app-form-flow')).toBeNull();
  });
  it('opens the organizer tab in view mode and offers chat only on a rated campaign by someone else', () => {
    const { store } = setup();
    store.editor.set({ userId: 'me' });
    const fixture = TestBed.createComponent(CampaignEditorComponent);
    const editor = fixture.componentInstance;
    fixture.componentRef.setInput('readOnly', true);
    fixture.componentRef.setInput('campaign', rated);
    fixture.detectChanges();
    expect(editor['popupModel']().title).toBe('campaign.view');
    expect(editor['flowModel']().steps.at(-1)?.id).toBe('conversation');
    editor['formAction']({ sourceEvent: { id: 'ask' } } as never, document.createElement('input'));
    expect(store.ask).toHaveBeenCalledWith(rated);
    menu(editor['popupModel'](), 'organizer');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-profile-view-popup')).toBeTruthy();
    expect(editor['popupModel']().bodyLayout).toBe('fill');
    menu(editor['popupModel'](), 'unknown');
    expect(editor['view']()).toBe('organizer');
    menu(editor['popupModel'](), 'details');
    expect(editor['view']()).toBe('details');
    fixture.componentRef.setInput('campaign', ad);
    fixture.detectChanges();
    expect(editor['flowModel']().steps.at(-1)?.id).toBe('attachments');
    expect(store.save).not.toHaveBeenCalled();
  });

  it('uses the history viewer when embedded and does not register a second guide', () => {
    const { store, registerContext } = setup();
    store.historyTarget.set({ userId: 'me', targetUserId: 'other' });
    const fixture = TestBed.createComponent(CampaignEditorComponent);
    fixture.componentRef.setInput('embedded', true);
    fixture.componentRef.setInput('readOnly', true);
    fixture.componentRef.setInput('campaign', rated);
    fixture.detectChanges();
    expect(fixture.componentInstance['form']().userId).toBe('me');
    expect(registerContext).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('app-form-flow')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('app-popup')).toBeNull();
    fixture.componentInstance['documents'].error.set('announcement.attachment.open.failed');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('p[role=alert]')).toBeTruthy();
  });

  it('uses the target history and preserves the expanded campaign while changing tabs', async () => {
    const { store, registerContext } = setup();
    store.historyTarget.set({ userId: 'me', targetUserId: 'other', label: 'Eve' });
    store.historyPage.mockResolvedValue({
      items: [
        { campaign: rated, lastInteractionAtIso: ad.updatedAtIso },
        { campaign: ad, lastInteractionAtIso: ad.createdAtIso }
      ],
      total: 2,
      nextCursor: null
    });
    const fixture = TestBed.createComponent(CampaignHistoryPopupComponent);
    const history = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(registerContext).toHaveBeenCalledWith('work.campaign.history');
    expect(history['model']().title).toBe('Eve');
    expect(store.historyPage.mock.calls[0][0].filters).toEqual({ targetUserId: 'other' });
    const list = fixture.debugElement.query(By.directive(SmartListComponent)).componentInstance;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(list.visibleItemByKey(rated.id)).toBeTruthy();
    });
    const first = list.visibleItemByKey(rated.id);
    expect(first.accordion().items[0].open).toBe(true);
    expect(list.visibleItemByKey(ad.id).accordion().items[0].open).toBe(false);
    fixture.debugElement
      .query(By.css('app-accordion'))
      .triggerEventHandler('itemToggle', { id: rated.id, open: false });
    menu(history['model'](), 'organizer');
    fixture.detectChanges();
    expect(history['view']()).toBe('organizer');
    menu(history['model'](), 'unknown');
    menu(history['model'](), 'details');
    expect(first.accordion().items[0].open).toBe(false);
    expect(store.historyPage).toHaveBeenCalledOnce();
    history['model']().onClose!(new Event('close'));
    expect(store.closeHistory).toHaveBeenCalledOnce();
  });

  it('retries failed history through SmartList and clears the error after an empty response', async () => {
    const { store } = setup();
    store.historyTarget.set({ userId: 'me', targetUserId: 'other' });
    store.historyPage
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ items: [], total: 0, nextCursor: null });
    const fixture = TestBed.createComponent(CampaignHistoryPopupComponent);
    const history = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    expect(history['model']().title).toBe('campaign.view');
    expect(history['model']().errorMessage).toBe('campaign.history.load.failed');
    const empty = history['config'].emptyLabel;
    expect(typeof empty === 'function' && empty(query)).toBeTruthy();
    menu(history['model'](), 'retry');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(store.historyPage).toHaveBeenCalledTimes(2);
    expect(history['model']().errorMessage).toBe('');
    store.historyTarget.set(null);
    fixture.detectChanges();
    expect(history['query']().filters.targetUserId).toBeUndefined();
  });

  it('discards history failures after the reader switches or aborts the request', async () => {
    const { store } = setup();
    const history = TestBed.createComponent(CampaignHistoryPopupComponent).componentInstance;
    const controller = new AbortController();
    const page = () =>
      new Promise<void>((resolve, reject) =>
        history['loadPage']({ ...query, cursor: 'next' }, { signal: controller.signal }).subscribe({
          complete: resolve,
          error: reject
        })
      );
    store.historyPage.mockRejectedValueOnce(new Error('old'));
    const pending = page();
    store.historyTarget.set({ userId: 'me', targetUserId: 'next' });
    await expect(pending).rejects.toThrow('old');
    expect(history['model']().errorMessage).toBe('');
    controller.abort();
    store.historyPage.mockRejectedValueOnce(new Error('aborted'));
    await expect(page()).rejects.toThrow('aborted');
    expect(history['model']().errorMessage).toBe('');
    store.historyPage.mockResolvedValueOnce({ items: [], total: 0 });
    await page();
  });

  it('resets the list filter when reopening the picker in a mounted popup', async () => {
    const { store } = setup();
    const fixture = TestBed.createComponent(CampaignsPopupComponent);
    const popup = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    menu(popup['model'](), 'draft', 'status');
    store.session.set({ ...store.session()!, select: vi.fn() });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(popup['query']().filters).toEqual({ scope: 'all', status: 'published' });
  });
  it('opens the nested editor and history from the campaign host', async () => {
    const { store } = setup();
    store.session.set(null);
    const fixture = TestBed.createComponent(CampaignsPopupComponent);
    store.editor.set({ userId: 'me' });
    fixture.detectChanges();
    const editor = fixture.debugElement.query(By.directive(CampaignEditorComponent));
    expect(editor.componentInstance.form().userId).toBe('me');
    store.editor.set(null);
    store.historyTarget.set({ userId: 'me', targetUserId: 'other' });
    store.historyPage.mockResolvedValue({ items: [], total: 0 });
    fixture.detectChanges();
    const history = fixture.debugElement.query(
      By.directive(CampaignHistoryPopupComponent)
    ).componentInstance;
    history.view.set('organizer');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('app-profile-view-popup')).toBeTruthy();
    expect(history.config.emptyLabel(query)).toBeTruthy();
  });
  it('handles a detached editor without retaining the last owner', () => {
    const { store } = setup();
    store.editor.set({ userId: 'me' });
    const fixture = TestBed.createComponent(CampaignEditorComponent);
    fixture.componentRef.setInput('campaign', ad);
    fixture.detectChanges();
    store.editor.set(null);
    fixture.componentRef.setInput('campaign', null);
    fixture.detectChanges();
    expect(fixture.componentInstance['form']().userId).toBe('');
  });
});
