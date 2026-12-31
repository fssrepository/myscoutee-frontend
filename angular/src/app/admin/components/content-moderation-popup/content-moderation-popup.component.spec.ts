import { ContentModerationPopupComponent } from './content-moderation-popup.component';
import { GroupWorkspaceContextService } from "../../../shared/core/base/services/groups/group-workspace-context.service";
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { ContentModerationService } from '../../../shared/core/base/services/content/content-moderation.service';
import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { AdminWorkspaceStore } from '../../../shared/ui/context/stores/admin/admin-workspace.store';
import { ContentModerationStore } from '../../../shared/ui/context/stores/content/content-moderation.store';
import { EventEditorPopupStore } from '../../../shared/ui/context/stores/event/event-editor-popup.store';
import { AssetStore } from '../../../shared/ui/context/stores/asset/asset.store';
import { AssetPopupStore } from '../../../shared/ui/context/stores/asset/asset-popup.store';
import { CommunityGroupsStore } from '../../../shared/ui/context/stores/community/community-groups.store';
import { TestBed } from '@angular/core/testing';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { UI_TRANSLATIONS, DialogStore, ImageGalleryStore } from '@fssrepository/myscoutee-components';
import { signal } from '@angular/core';
import type { ContentModerationItem } from '../../../shared/core/contracts/content/content-moderation.interface';

describe('Content moderation dual filters', () => {
  const original: ContentModerationItem = { id: 'feed:post', category: 'feed', sourceId: 'post', ownerUserId: 'owner',
    title: 'Photo', imageUrl: '', submittedAtIso: '2026-09-22T10:00:00Z', status: 'under-review', version: 1,
    commandId: 'submit', reviewedBy: '', reviewedAtIso: '' };
  function popup() {
    const component = Object.create(ContentModerationPopupComponent.prototype);
    Object.assign(component, {
      isOpen: () => true, query: signal({ filters: { category: 'all', status: 'under-review' } }), groupContext: () => null, destroyRef: { destroyed: false },
      snapshot: () => component.state.snapshot(), i18n: { translate: (key: string) => key },
      baseWorkspace: { active: () => null },
      workspace: { dashboard: () => ({ activeAdmin: { id: 'admin' } }) },
      state: { apply: vi.fn(), forScope: vi.fn().mockReturnValue(null), snapshot: () => ({ settings: { enabled: true }, counts: { feed: { 'under-review': 2 }, event: { 'under-review': 3 } } }) },
      error: { set: vi.fn() }, dialogs: { open: vi.fn() }, service: { decide: vi.fn(), page: vi.fn() },
      list: { removeVisibleItemByIdentity: vi.fn(), patchVisibleItem: vi.fn() }, adminMenu: { closePopup: vi.fn() }
    });
    return component;
  }
  it('puts state on the left and All/Event/Asset/Feed/Group on the right with intersecting stored counts', () => {
    const component = popup();
    const [state, category] = component.buildPopupModel().toolbarControls;
    expect([state.id, state.align, category.id, category.align]).toEqual(['status', 'start', 'category', 'end']);
    expect(category.items.map((item: { id: string }) => item.id)).toEqual(['category:all', 'category:event', 'category:asset', 'category:feed', 'category:group']);
    expect(state.items[0].counter.value).toBe(5);
    component.query.set({ filters: { ...component.query().filters, category: 'feed' } });
    expect(component.buildPopupModel().toolbarControls[0].items[0].counter.value).toBe(2);
  });
  it('waits for successful save before removing a row which left the selected bucket', async () => {
    const component = popup();
    let resolve!: (value: unknown) => void;
    component.service.decide.mockReturnValue(new Promise(done => resolve = done));
    component.decide({ id: 'accepted', context: original });
    expect(component.service.decide).not.toHaveBeenCalled();
    const confirm = component.dialogs.open.mock.calls[0][0].onConfirm('');
    expect(component.list.removeVisibleItemByIdentity).not.toHaveBeenCalled();
    resolve({ snapshot: { revision: 2 }, item: { ...original, status: 'accepted', version: 2 } });
    await confirm;
    expect(component.list.removeVisibleItemByIdentity).toHaveBeenCalledOnce();
    expect(component.list.removeVisibleItemByIdentity).toHaveBeenCalledWith(original.id);
    expect(component.state.apply).toHaveBeenCalledWith({ revision: 2 }, undefined);
  });
  it('patches the canonical row when the current two filters still match and removes category mismatches', async () => {
    const component = popup();
    const saved = { ...original, status: 'accepted', version: 7 };
    component.service.decide.mockResolvedValue({ snapshot: {}, item: saved });
    component.decide({ id: 'accepted', context: original });
    component.query.set({ filters: { status: 'accepted', category: 'feed' } });
    await component.dialogs.open.mock.calls[0][0].onConfirm('');
    expect(component.list.patchVisibleItem).toHaveBeenCalledWith(expect.any(Function), saved);
    expect(component.list.removeVisibleItemByIdentity).not.toHaveBeenCalled();
    component.query.set({ filters: { ...component.query().filters, category: 'event' } });
    await component.dialogs.open.mock.calls[0][0].onConfirm('');
    expect(component.list.removeVisibleItemByIdentity).toHaveBeenCalledOnce();
  });
  it('does not change the visible list or counters after a failed save', async () => {
    const component = popup();
    component.service.decide.mockRejectedValue(new Error('unavailable'));
    component.decide({ id: 'rejected', context: original });
    await expect(component.dialogs.open.mock.calls[0][0].onConfirm('Reason')).rejects.toThrow('unavailable');
    expect(component.state.apply).not.toHaveBeenCalled();
    expect(component.list.removeVisibleItemByIdentity).not.toHaveBeenCalled();
    expect(component.list.patchVisibleItem).not.toHaveBeenCalled();
  });
  it('reports a failed page load without replacing the stored counters and clears the error after retry', async () => {
    const component = popup();
    const query = { filters: { category: 'all', status: 'under-review' }, pageSize: 20 };
    component.service.page.mockRejectedValueOnce(new Error('unavailable'));
    await expect(component.load(query)).rejects.toThrow('unavailable');
    expect(component.error.set).toHaveBeenLastCalledWith(true);
    expect(component.state.apply).not.toHaveBeenCalled();
    const page = { items: [original], total: 1, snapshot: { revision: 1 } };
    component.service.page.mockResolvedValueOnce(page);
    await expect(component.load(query)).resolves.toEqual(page);
    expect(component.error.set).toHaveBeenLastCalledWith(false);
    expect(component.state.apply).toHaveBeenCalledWith(page.snapshot, undefined);
  });
  it('hides moderation actions and ignores stale menu events while moderation is off', () => {
    const component = popup();
    component.state.snapshot = () => ({ settings: { enabled: false } });
    expect(component.row(original).menuActions).toEqual([]);
    component.decide({ id: 'rejected', context: original });
    expect(component.dialogs.open).not.toHaveBeenCalled();
    expect(component.service.decide).not.toHaveBeenCalled();
  });
  it('rejects an older list response after a decision so accepted rows cannot reappear', async () => {
    const component = popup();
    let resolve!: (value: unknown) => void;
    component.service.page.mockReturnValue(new Promise(done => resolve = done));
    const request = component.load({ filters: { category: 'all', status: 'under-review' }, pageSize: 20 });
    component.state.forScope.mockReturnValue({ revision: 3, pendingCount: 0 });
    resolve({ items: [original], total: 1, snapshot: { revision: 2, pendingCount: 1 } });
    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    expect(component.state.apply).not.toHaveBeenCalled();
    expect(component.error.set).not.toHaveBeenCalled();
  });
  it('keeps a settings save failure visible across successful list polls until settings are reopened', async () => {
    const component = popup();
    const draft = { enabled: true, autoApprove: false, delayMinutes: 0, categories: ['group'] };
    component.settingsDraft = signal(draft);
    component.settingsError = signal(false);
    component.saving = signal(false);
    component.service.settings = vi.fn().mockRejectedValue(new Error('revision conflict'));
    await component.saveSettings();
    expect(component.settingsError()).toBe(true);
    expect(component.settingsDraft()).toEqual(draft);
    component.service.page.mockResolvedValue({ items: [], total: 0, snapshot: { revision: 2 } });
    await component.load({ filters: { category: 'all', status: 'under-review' }, pageSize: 20 });
    expect(component.settingsError()).toBe(true);
    component.service.snapshot = vi.fn().mockResolvedValue({ revision: 2, settings: draft });
    await component.openSettings();
    expect(component.settingsError()).toBe(false);
  });
  it('unblocks through confirmation into the Under review bucket', () => {
    const component = popup();
    component.decide({ id: 'under-review', context: { ...original, status: 'blocked' } });
    expect(component.dialogs.open.mock.calls[0][0].title).toBe('moderation.unblock.question');
    expect(component.service.decide).not.toHaveBeenCalled();
  });
  it('offers rejection for unapproved content and blocking only after public approval', () => {
    const component = popup();
    component.decide({ id: 'blocked', context: original });
    expect(component.dialogs.open).not.toHaveBeenCalled();
    component.decide({ id: 'rejected', context: original });
    expect(component.dialogs.open).toHaveBeenCalledOnce();
    component.dialogs.open.mockClear();
    const reviewed = { ...original, publiclyVisibleOnce: true };
    component.decide({ id: 'rejected', context: reviewed });
    expect(component.dialogs.open).not.toHaveBeenCalled();
    component.decide({ id: 'blocked', context: reviewed });
    expect(component.dialogs.open).toHaveBeenCalledOnce();
  });

  it('retains Group in the app-admin dropdown but excludes it for group moderators', () => {
    const component = popup();
    component.groupContext = () => ({ groupId: 'A', name: 'Group A', actor: { id: 'moderator-A' } });
    const category = component.buildPopupModel().toolbarControls[1];
    expect(category.items.map((item: { id: string }) => item.id)).toEqual(['category:all', 'category:event', 'category:asset', 'category:feed']);
  });
  it('ignores a late page response after switching groups', async () => {
    const component = popup();
    let groupId = 'A';
    component.groupContext = () => ({ groupId, name: groupId, actor: { id: `moderator-${groupId}` } });
    let resolve!: (value: unknown) => void;
    component.service.page.mockReturnValue(new Promise(done => resolve = done));
    const request = component.load({ filters: { category: 'all', status: 'under-review' }, pageSize: 20 });
    groupId = 'B';
    resolve({ items: [original], total: 1, snapshot: { revision: 8 } });
    await request;
    expect(component.state.apply).not.toHaveBeenCalled();
    expect(component.error.set).not.toHaveBeenCalled();
  });
});

describe('Moderation popup lifecycle', () => {
  const admin = { id: 'admin', name: 'Admin', initials: 'A', email: '' };
  const group = { groupId: 'club', name: 'Club', actor: admin };
  const settings = { enabled: true, autoApprove: false, delayMinutes: 0, categories: ['feed' as const] };
  const snapshot = { settings, pendingCount: 1, revision: 3, counts: { feed: { 'under-review': 1 } } };
  const photo: ContentModerationItem = { id: 'feed:f', category: 'feed', sourceId: 'f', ownerUserId: 'owner',
    title: 'Post', imageUrl: 'image', submittedAtIso: '2026-09-22T10:00:00Z', status: 'under-review',
    version: 1, commandId: 'submit', reviewedBy: '', reviewedAtIso: '' };
  function setup() {
    const activePopup = signal('content-moderation');
    const base = signal<{ groupId: string } | null>(null);
    const dashboard = signal<{ activeAdmin: typeof admin } | null>({ activeAdmin: admin });
    const closePopup = vi.fn(() => activePopup.set(''));
    const api = {
      settings: vi.fn().mockResolvedValue(snapshot), snapshot: vi.fn().mockResolvedValue(snapshot),
      detail: vi.fn(), decide: vi.fn(), page: vi.fn().mockResolvedValue({ items: [], total: 0, snapshot })
    };
    const translations = { revision: signal(0), translate: (key: string) => key };
    const dialogs = { open: vi.fn() }, gallery = { open: vi.fn() }, eventEditor = { openView: vi.fn() };
    const assetEditor = { openAssetEditorEdit: vi.fn() }, assetPopup = { ensureAssetPopupLoaded: vi.fn() };
    const groups = { editor: signal(null), moderationContext: signal<typeof group | null>(group) };
    TestBed.configureTestingModule({ providers: [
      { provide: ExplanationGuideService, useValue: { registerContext: () => vi.fn(), popupOpen: () => false } },
      { provide: UI_TRANSLATIONS, useValue: translations },
      { provide: I18nService, useValue: translations },
      { provide: AdminMenuStore, useValue: { activePopup, closePopup } },
      { provide: AdminWorkspaceStore, useValue: { dashboard } },
      { provide: GroupWorkspaceContextService, useValue: { active: base } },
      { provide: ContentModerationService, useValue: api },
      { provide: ImageGalleryStore, useValue: gallery },
      { provide: DialogStore, useValue: dialogs },
      { provide: AssetStore, useValue: assetEditor },
      { provide: AssetPopupStore, useValue: assetPopup },
      { provide: CommunityGroupsStore, useValue: groups },
      { provide: EventEditorPopupStore, useValue: eventEditor }
    ] });
    const state = TestBed.inject(ContentModerationStore);
    const fixture = TestBed.createComponent(ContentModerationPopupComponent);
    const c = fixture.componentInstance;
    fixture.detectChanges();
    return { fixture, c, api, base, dashboard, closePopup, activePopup, dialogs, state, groups, eventEditor, assetEditor, assetPopup, gallery };
  }

  const sourceEvent = new Event('click');
  const select = (id: string, context?: ContentModerationItem) => ({ id, item: { id }, sourceEvent, context });

  it('builds the status and category controls and resets the Group filter for a group moderator', () => {
    const { c, fixture, groups, closePopup } = setup();
    const model = c['popupModel']();
    const control = model.toolbarControls![0];
    if (!('kind' in control) || control.kind !== 'menu') throw new Error('Expected category menu');
    for (const id of ['category:group', 'status:rejected', 'unknown']) {
      model.onMenuSelect!({ control, itemSelect: select(id) });
    }
    expect(c['query']().filters).toEqual({ category: 'group', status: 'rejected' });
    fixture.componentRef.setInput('groupContext', group);
    fixture.detectChanges();
    expect(c['query']().filters).toEqual({ category: 'all', status: 'rejected' });
    expect(c['popupModel']().title).toBe('moderation.title · Club');
    expect(c['categoryItems']().map(item => item.id)).toEqual(['asset', 'event', 'feed']);
    c['popupModel']().onClose!(sourceEvent);
    expect(groups.moderationContext()).toBeNull();
    fixture.componentRef.setInput('groupContext', null);
    model.onClose!(sourceEvent);
    expect(closePopup).toHaveBeenCalledOnce();
  });

  it('identifies rows and exposes only applicable actions in the SmartList menu', () => {
    const { c, state } = setup();
    const config = c['config'];
    const query = { page: 0, pageSize: 20 };
    const marker = { groupIndex: 1, totalGroups: 2, group: { label: 'Today', items: [photo], startIndex: 1 }, scrollable: true, query };
    expect(config.groupBy!(photo, query)).toBe('2026-09-22');
    expect(config.showGroupMarker!(marker)).toBe(true);
    expect(config.trackBy!(0, photo)).toBe(photo.id);
    const menuItems = config.menuItems!;
    const context = { item: photo, items: [photo], query, request: null, itemId: photo.id, menu: { id: 'moderation' } as Parameters<typeof menuItems>[0]['menu'] };
    state.clearGlobal();
    expect(menuItems(context)).toEqual([]);
    state.apply(snapshot);
    expect(menuItems(context).map(item => item.id)).toEqual(['accepted', 'rejected']);
    expect(c['moderationRow'](photo).surfaceTone).toBe('warning');
    expect(c['moderationRow']({ ...photo, category: 'asset' }).surfaceTone).toBe('success');
    expect(c['moderationRow']({ ...photo, category: 'event', imageUrl: '' })).toMatchObject({ surfaceTone: 'info', avatarUrl: null });
    c['decide'](select('unknown', photo));
    c['decide'](select('accepted'));
  });

  it('routes each detail to the existing read-only viewer', async () => {
    const { c, api, gallery, eventEditor, assetEditor, assetPopup, groups } = setup();
    api.detail.mockResolvedValueOnce({ id: 'f', creatorUserId: 'owner', imageUrls: ['photo'] })
      .mockResolvedValueOnce({ id: 'e' }).mockResolvedValueOnce(group)
      .mockResolvedValueOnce({ id: 'asset', title: 'Bike', type: 'Car' });
    await c['openItem'](photo);
    expect(gallery.open).toHaveBeenCalledWith(expect.objectContaining({ readOnly: true, uploadOwnerId: 'owner', images: ['photo'] }));
    await c['openItem']({ ...photo, category: 'event' });
    expect(eventEditor.openView).toHaveBeenCalledWith({ id: 'e' });
    await c['openItem']({ ...photo, category: 'group' });
    expect(groups.editor()).toEqual({ group, readOnly: true });
    groups.editor.set(null);
    await c['openItem']({ ...photo, category: 'asset' });
    expect(assetEditor.openAssetEditorEdit).toHaveBeenCalledWith(expect.objectContaining({ cardId: 'asset', readOnly: true }));
    expect(assetPopup.ensureAssetPopupLoaded).toHaveBeenCalledOnce();
    api.detail.mockRejectedValueOnce(new Error('offline'));
    await c['openItem'](photo);
    expect(c['error']()).toBe(true);
  });

  it('never applies an old confirmation or a late detail after a group change', async () => {
    const { c, dialogs, state, api, base, fixture, gallery } = setup();
    fixture.componentRef.setInput('groupContext', group);
    fixture.detectChanges();
    state.apply(snapshot, 'club');
    c['decide'](select('rejected', photo));
    const dialog = dialogs.open.mock.calls[0][0];
    expect(dialog.input.label).toBe('moderation.group.message');
    api.decide.mockResolvedValueOnce({ item: photo, snapshot: { ...snapshot, revision: 5 } });
    const confirming = dialog.onConfirm('reason');
    const opening = c['openItem'](photo);
    api.detail.mockRejectedValueOnce(new Error('gone'));
    const failing = c['openItem'](photo);
    base.set({ groupId: 'new' });
    fixture.componentRef.setInput('groupContext', null);
    await Promise.all([confirming, opening, failing]);
    expect(gallery.open).not.toHaveBeenCalled();
    expect(c['error']()).toBe(false);
    expect(state.forScope('club')?.revision).not.toBe(5);
    await expect(dialog.onConfirm('again')).rejects.toThrow('moderation.changed');
    expect(api.decide).toHaveBeenCalledOnce();
  });

  it('edits a copy and sends one versioned settings update', async () => {
    const { c, api, fixture } = setup();
    const menu = c['popupModel']();
    await menu.onAction!({ action: menu.headerActions![0], sourceEvent });
    fixture.detectChanges();
    expect(c['selectedCategoriesLabel']()).toBe('moderation.category.feed');
    expect(c['autoItems']()[0].checked).toBe(false);
    expect(c['enabledItems']()[0].checked).toBe(true);
    c['toggleEnabled']();
    c['toggleCategory'](select('feed'));
    c['toggleAuto']();
    c['delay'](5);
    expect(c['settingsDraft']()).toEqual({ ...settings, enabled: false });
    c['toggleEnabled']();
    c['delay'](5);
    c['toggleAuto']();
    c['delay'](8);
    c['toggleCategory'](select('feed'));
    expect(c['selectedCategoriesLabel']()).toBe('select.option');
    for (const key of ['feed', 'group', 'event', 'asset']) c['toggleCategory'](select(key));
    expect(c['selectedCategoriesLabel']()).toBe('moderation.category.all');
    expect(settings.categories).toEqual(['feed']);
    const model = c['settingsModel']();
    const control = model.headerControls![0];
    if (!('kind' in control) || control.kind !== 'menu') throw new Error('Expected save menu');
    const saving = model.onMenuSelect!({ control, itemSelect: select('save') });
    expect(c['saving']()).toBe(true);
    c['settingsModel']().onClose!(sourceEvent);
    c['toggleEnabled']();
    expect(c['settingsDraft']()).not.toBeNull();
    void c['saveSettings']();
    await saving;
    expect(api.settings).toHaveBeenCalledExactlyOnceWith('admin', 3,
      { enabled: true, autoApprove: true, delayMinutes: 8, categories: ['feed', 'group', 'event', 'asset'] }, undefined);
    expect(c['settingsDraft']()).toBeNull();
    expect(c['selectedCategoriesLabel']()).toBe('select.option');
    await c['saveSettings']();
    await c['openSettings']();
    c['settingsModel']().onClose!(sourceEvent);
    expect(c['settingsDraft']()).toBeNull();
  });

  it('keeps global requests unscoped when the dashboard has no selected profile', async () => {
    const { c, api, dashboard, state, dialogs } = setup();
    dashboard.set(null);
    const query = { page: 0, pageSize: 20, filters: { category: 'feed', status: 'under-review' } };
    await c['load'](query);
    expect(api.page).toHaveBeenCalledWith('', 'feed', 'under-review', query, undefined);
    await c['openSettings']();
    expect(api.snapshot).toHaveBeenCalledWith('', undefined);
    await c['saveSettings']();
    expect(api.settings).toHaveBeenCalledWith('', 3, settings, undefined);
    api.detail.mockResolvedValueOnce({ imageUrls: [] });
    await c['openItem'](photo);
    expect(api.detail).toHaveBeenCalledWith('', photo.id, undefined);
    state.apply(snapshot);
    api.decide.mockResolvedValueOnce({ item: photo, snapshot });
    c['decide'](select('accepted', photo));
    await dialogs.open.mock.calls[0][0].onConfirm('');
    expect(api.decide).toHaveBeenCalledWith(photo.id, expect.objectContaining({ adminUserId: '' }), undefined, undefined);
  });

  it.each([true, false])('discards late settings updates after switching groups, success %s', async success => {
    const { c, api, base, state } = setup();
    await c['openSettings']();
    if (!success) api.settings.mockRejectedValueOnce(new Error('late'));
    const pending = c['saveSettings']();
    base.set({ groupId: 'other' });
    await pending;
    expect(c['settingsError']()).toBe(false);
    expect(state.forScope('other')).toBeNull();
  });

  it('reports setting load errors only in their original scope', async () => {
    const { c, api, activePopup } = setup();
    api.snapshot.mockRejectedValue(new Error('offline'));
    await c['openSettings']();
    expect(c['error']()).toBe(true);
    const pending = c['openSettings']();
    activePopup.set('');
    await pending;
    expect(c['error']()).toBe(false);
  });

  it('discards a late settings response after dismissal', async () => {
    const { c, fixture, activePopup } = setup();
    const pending = c['openSettings']();
    activePopup.set('');
    fixture.detectChanges();
    await pending;
    expect(c['settingsDraft']()).toBeNull();
  });

  it('clears the settings editor when a different base workspace replaces the current one', async () => {
    const { c, fixture, base } = setup();
    await c['openSettings']();
    expect(c['settingsDraft']()).not.toBeNull();
    base.set({ groupId: 'myscoutee-work' });
    fixture.detectChanges();
    expect(c['settingsDraft']()).toBeNull();
  });
});
