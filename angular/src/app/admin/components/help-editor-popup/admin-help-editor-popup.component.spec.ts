import '@angular/compiler';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogStore, UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { I18nService } from '../../../shared/core';
import { WorkspaceHelpCenterService } from '../../../shared/core/base/services/help/workspace-help-center.service';
import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminHelpEditorPopupComponent, HelpPreviewHtmlPipe } from './admin-help-editor-popup.component';

describe('Admin help section clipboard', () => {
  it.each(['text/plain', 'text/html'])('cleans %s while preserving panel layout and local pictures', type => {
    const component = Object.create(AdminHelpEditorPopupComponent.prototype);
    const section = { contentHtml: '<section data-panel="wide"><img src="indexeddb:preview"></section>' };
    const target = document.createElement('textarea');
    target.value = section.contentHtml;
    const position = target.value.indexOf('</section>');
    target.setSelectionRange(position, position);
    const preventDefault = vi.fn();
    component.formatPastedSectionHtml(section, {
      target, preventDefault, stopPropagation: vi.fn(),
      clipboardData: { getData: (key: string) => key === type ? '<p onclick="bad()">Hello</p><script>bad()</script>' : '' }
    });
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(section.contentHtml).toBe('<section data-panel="wide">\n  <img src="indexeddb:preview">\n  <p>Hello</p>\n</section>');
    expect(component.sectionPanelSpan(section)).toBe('span-2');
  });
});

function revision(id: string, version: number, extra: object = {}) {
  return {
    id, version, title: 'Revision ' + id, active: false, sections: [], contextKey: 'home.game',
    createdAtIso: '2026-09-10T12:00:00Z', ...extra
  };
}

function editor() {
  const activePopup = signal<string | null>('help-editor');
  const activeUserId = signal('admin');
  const help = {
    state: signal<any>(null), explanationState: signal<any>(null), privacyState: signal<any>(null),
    termsState: signal<any>(null), loadAdminState: vi.fn().mockResolvedValue(null),
    activateRevision: vi.fn(), saveRevision: vi.fn(), deleteRevision: vi.fn()
  };
  const i18n = {
    currentLanguage: () => 'en', revision: signal(0), translate: (key: string) => key, translateParams: (key: string) => key,
    translateForLanguage: (key: string) => key, ensureLanguageLoaded: vi.fn().mockResolvedValue(undefined)
  };
  const admin = { activePopup, closePopup: vi.fn(() => activePopup.set(null)) };
  const dialog = { open: vi.fn() };
  TestBed.configureTestingModule({ providers: [
    { provide: WorkspaceUserProfileStore, useValue: { activeUserId } },
    { provide: AdminMenuStore, useValue: admin },
    { provide: WorkspaceHelpCenterService, useValue: help },
    { provide: DialogStore, useValue: dialog },
    { provide: I18nService, useValue: i18n },
    { provide: UI_TRANSLATIONS, useValue: i18n }
  ] });
  const fixture = TestBed.createComponent(AdminHelpEditorPopupComponent);
  const view = fixture.componentInstance as any;
  return { view, fixture, help, admin, activeUserId, dialog, i18n };
}

describe('Admin help editor', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('resolves menu revisions once per snapshot, preferring active over newer inactive content', () => {
    const { view, help } = editor();
    const rows = Array.from({ length: 300 }, (_, i) => revision(String(i), i, {
      active: i === 1 || i === 21, contextKey: i % 2 ? 'home.game' : 'chats'
    }));
    help.explanationState.set({ revisions: rows });
    const normalize = vi.spyOn(view, 'normalizeExplanationContextKey');
    const items = view.documentMenuModel().groups[0].items[0].items[3].items;
    expect(items.find((item: any) => item.id === 'explanation:admin.navigation')).toBeUndefined();
    expect(items.find((item: any) => item.id === 'explanation:home.game')).toMatchObject({
      label: 'Revision 21', description: 'Home cards · v21'
    });
    expect(items.find((item: any) => item.id === 'explanation:chats').label).toBe('Revision 298');
    const draft = { contextKey: 'home.game', title: ' Draft ' };
    view.documentKind.set('explanation');
    view.draft.set(draft);
    expect(view.explanationMenuItemLabel(view.selectedExplanationSurface())).toBe('Draft');
    expect(view.contextMenuItems(draft).some((item: any) => item.checked && item.description === 'v21')).toBe(true);
    expect(view.revisions()).toHaveLength(150);
    expect(view.activeRevision()).toBe(rows[1]);
    expect(normalize).toHaveBeenCalledTimes(300);
    help.explanationState.set({ revisions: [rows[7]] });
    expect(view.explanationMenuItemMeta(view.selectedExplanationSurface())).toBe('v7');
    expect(view.revisions()).toEqual([rows[7]]);
  });

  it('keeps the active explanation separate from the menu and updates a context draft', async () => {
    const { view, help } = editor();
    const chat = revision('chat', 2, { contextKey: 'chats', active: true });
    const home = revision('home', 1, { active: true });
    help.explanationState.set({ revisions: [home, chat], activeRevision: home });
    const select = (context?: object) => view.onHelpEditorPopupMenuSelect({ itemSelect: { context } });
    await select();
    await select({ action: 'select-explanation', surface: { enabled: false } });
    expect(help.loadAdminState).not.toHaveBeenCalled();
    const surface = view.explanationSurface(' home.game ');
    await select({ action: 'select-explanation', surface });
    expect(view.selectedRevision()).toBe(home);
    expect(view.explanationSurfaceLabel('home.game')).toBe('Home cards');
    expect(view.explanationSurfaceLabel(null)).toBe('ui.home.cards');
    await view.selectExplanationSurface(view.explanationSurface('chats'));
    expect(view.selectedRevision()).toBe(chat);
    expect(help.loadAdminState).toHaveBeenLastCalledWith('admin', 'explanation', 'en', 'chats', false);
    await select({ action: 'create-explanation' });
    expect(view.draft()).toMatchObject({ contextKey: null, presentation: 'tour' });
    view.onContextMenuSelect({});
    view.onContextMenuSelect({ context: { surface: { enabled: false } } });
    expect(view.draft().contextKey).toBeNull();
    view.onContextMenuSelect({ context: { surface } });
    view.draftTitleChanged('New title');
    expect(view.draft()).toMatchObject({ contextKey: 'home.game', title: 'New title' });
    expect(view.explanationMenuItemLabel(surface)).toBe('New title');
    expect(view.explanationMenuItemMeta(surface)).toBe('v1');
    expect(view.contextMenuTrigger(view.draft())).toMatchObject({ palette: 'green' });
    view.selectDraftContext('missing');
    expect(view.draft().contextKey).toBe(view.explainableSurfaces()[0].key);
  });

  it.each(['help', 'privacy', 'terms'])('loads the %s state and the explanation list in the chosen language', async kind => {
    const { view, help, i18n, admin } = editor();
    const active = revision('current', 1, { active: true, sections: [{ id: 'notice' }] });
    const state = { activeRevision: active, revisions: [active], availableLanguages: [{ lang: 'hu', label: 'Magyar' }] };
    ({ help: help.state, privacy: help.privacyState, terms: help.termsState } as any)[kind].set(state);
    await view.onHelpEditorPopupMenuSelect({ itemSelect: { context: { action: 'select-document', documentKind: kind } } });
    await view.onHelpEditorPopupMenuSelect({ itemSelect: { context: { action: 'select-language', lang: ' HU-hu ' } } });
    expect(view.currentState()).toBe(state);
    expect(view.activeRevision()).toBe(active);
    expect(view.openPreviewSectionId()).toBe('notice');
    expect(view.selectedContentLanguageLabel()).toBe('Magyar');
    expect(view.languageMenuItemLabel('hu')).toContain('Magyar');
    expect(view.languageMenuItemLabel('de')).toContain('DE');
    expect(view.helpEditorPopupModel().headerControls[0].id).toBe('help-document');
    expect(view.helpEditorPopupModel().toolbarControls[0].id).toBe('help-language');
    expect(view.editorLabels().popupHeaderPlaceholder).toContain(kind);
    expect(view.defaultDescription()).toBeTruthy();
    expect(help.loadAdminState).toHaveBeenLastCalledWith('admin', kind, 'hu', null, true);
    expect(i18n.ensureLanguageLoaded).toHaveBeenLastCalledWith('hu');
    view.close();
    expect(admin.closePopup).toHaveBeenCalledOnce();
  });

  it('keeps the active language when a closed editor finishes loading late', async () => {
    const { view, help, admin, fixture } = editor();
    let fail!: (e: Error) => void;
    help.loadAdminState.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    admin.activePopup.set('help-editor');
    fixture.detectChanges();
    expect(view.loading()).toBe(true);
    view.close();
    fixture.detectChanges();
    admin.activePopup.set('help-editor');
    fixture.detectChanges();
    await vi.waitFor(() => expect(view.loading()).toBe(false));
    expect(help.loadAdminState).toHaveBeenCalledTimes(2);
    fail(new Error('old'));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(view.error).toBe('');
    expect(view.loading()).toBe(false);
  });

  it.each(['save', 'activate', 'delete'])('does not apply a late %s result to a reopened editor', async action => {
    const { view, admin, fixture, help, dialog } = editor();
    admin.activePopup.set('help-editor');
    fixture.detectChanges();
    await vi.waitFor(() => expect(view.loading()).toBe(false));
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const row = revision('old', 1);
    let operation: Promise<void>;
    if (action === 'save') {
      view.startNewRevision();
      help.saveRevision.mockReturnValueOnce(pending);
      operation = view.saveDraft();
    } else if (action === 'activate') {
      help.activateRevision.mockReturnValueOnce(pending);
      operation = view.activateRevision(row);
    } else {
      help.deleteRevision.mockReturnValueOnce(pending);
      view.deleteRevision(row);
      operation = dialog.open.mock.calls[0][0].onConfirm();
    }
    view.close();
    fixture.detectChanges();
    admin.activePopup.set('help-editor');
    fixture.detectChanges();
    await vi.waitFor(() => expect(view.loading()).toBe(false));
    view.startNewRevision();
    const draft = view.draft();
    view.selectedRevisionId.set('new');
    finish();
    await operation;
    expect(view.draft()).toBe(draft);
    expect(view.selectedRevisionId()).toBe('new');
    expect(view.isAnyActionPending()).toBe(false);
  });

  it('does not delete a revision through a previous document confirmation', async () => {
    const { view, help, dialog } = editor();
    view.deleteRevision(revision('old', 1));
    await view.selectDocumentKind('privacy');
    await dialog.open.mock.calls[0][0].onConfirm();
    expect(help.deleteRevision).not.toHaveBeenCalled();
  });

  it.each(['language', 'new explanation'])('does not restore a draft after closing during %s loading', async action => {
    const { view, help, admin, fixture } = editor();
    admin.activePopup.set('help-editor');
    fixture.detectChanges();
    await vi.waitFor(() => expect(view.loading()).toBe(false));
    let finish!: () => void;
    help.loadAdminState.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
    view.startNewRevision();
    const loading = action === 'language' ? view.selectContentLanguage('de') : view.createExplanationItem();
    view.close();
    fixture.detectChanges();
    finish();
    await loading;
    expect(view.draft()).toBeNull();
  });

  it.each(['activate', 'delete', 'save'])('shows a %s error and releases the pending action', async action => {
    const { view, help, dialog, fixture } = editor();
    fixture.detectChanges();
    await vi.waitFor(() => expect(view.loading()).toBe(false));
    const previous = revision('previous', 2);
    const error = new Error('offline');
    if (action === 'activate') {
      help.activateRevision.mockRejectedValueOnce(error);
      await view.activateRevision(previous);
    } else if (action === 'delete') {
      help.deleteRevision.mockRejectedValueOnce(error);
      view.deleteRevision(previous);
      await dialog.open.mock.calls[0][0].onConfirm();
    } else {
      view.startEditing();
      help.saveRevision.mockRejectedValueOnce(error);
      await view.saveDraft();
      expect(view.draft()).toBeTruthy();
    }
    expect(view.error).toContain('Unable to ' + action);
    expect(view.isAnyActionPending()).toBe(false);
  });

  it('saves only once, selects the newest revision and returns to the active one on deletion', async () => {
    const { view, fixture, help, dialog } = editor();
    const previous = revision('previous', 1, { active: true });
    const next = revision('saved', 2, { sections: [{ id: 'notice' }] });
    help.state.set({ activeRevision: previous, revisions: [previous] });
    fixture.detectChanges();
    await vi.waitFor(() => expect(view.loading()).toBe(false));
    await view.activateRevision(previous);
    expect(help.activateRevision).not.toHaveBeenCalled();
    view.startEditing();
    help.saveRevision.mockImplementationOnce(async () => help.state.set({
      activeRevision: previous, revisions: [previous, next]
    }));
    const first = view.saveDraft();
    await view.saveDraft();
    await first;
    expect(help.saveRevision).toHaveBeenCalledOnce();
    expect(view.selectedRevision()).toBe(next);
    expect(view.draft()).toBeNull();
    await view.activateRevision(next);
    expect(help.activateRevision).toHaveBeenCalledWith('saved', 'admin', 'help');
    view.deleteRevision(next);
    await dialog.open.mock.calls[0][0].onConfirm();
    expect(help.deleteRevision).toHaveBeenCalledWith('saved', 'admin', 'help');
    expect(view.selectedRevision()).toBe(previous);
  });

  it('previews an existing picture without adding a second one and escapes a seeded title', () => {
    const pipe = new HelpPreviewHtmlPipe();
    expect(pipe.transform(null, undefined, '')).toBe('');
    expect(pipe.transform('  <img src="first">  ', 'second', 'Title')).toBe('<img src="first">');
    const seeded = pipe.transform('<p>Text</p>', '/media/public?id=1', 'A & B');
    expect(seeded).toContain('explanation-seeded-visual');
    expect(seeded).toContain('A &amp; B');
  });

  it('supports legacy layout labels, attributes and fallback panel widths', () => {
    const { view } = editor();
    const groups = [
      ['span-1', 'compact', 'single', 'one', '1'],
      ['span-2', 'wide', 'double', 'two', '2'],
      ['span-3', 'full', 'row', 'all', '3']
    ];
    groups.forEach(aliases => aliases.forEach(name => {
      expect(view.sectionPanelSpan({ panelLayout: ' ' + name.toUpperCase() + ' ' })).toBe(aliases[0]);
    }));
    expect(view.sectionPanelSpan({ id: 'assets-requests' })).toBe('span-2');
    expect(view.sectionPanelSpan({ contentHtml: '<!-- width: full -->' })).toBe('span-3');
    expect(view.sectionPanelSpan({ contentHtml: '<div class="help-panel--compact"></div>' })).toBe('span-1');
    expect(view.sectionPanelSpan({ contentHtml: '<p>No layout</p>' })).toBeNull();
    expect(view.sectionPanelSpan({ panelSpan: '1', panelLayout: '3' })).toBe('span-1');
  });

  it('edits a legacy revision without changing the saved sections or repeating pictures', async () => {
    const { view, help } = editor();
    const images = [' ', null, ' a ', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
    const section = { id: 'assets-requests', title: '  Photos ', blurb: 'A & B', details: ['<b>'], points: ['"abc"'],
      optional: true, imageUrls: images };
    const source = revision('original', 3, { sections: [section], description: ' Details ', headerColor: 'blue' });
    help.privacyState.set({ revisions: [source] });
    view.documentKind.set('privacy');
    view.toggleRevision(source);
    expect(view.previewSpan()).toBe('span-2');
    view.togglePreviewSection(section.id);
    expect(view.previewSpan()).toBe('span-1');
    view.togglePreviewSection(section.id);
    view.toggleRevision(source);
    expect(view.openRevisionId()).toBe('');
    view.startEditingRevision(source);
    const draft = view.draft();
    const first = draft.sections[0];
    expect(first).toMatchObject({ title: 'Photos', panelSpan: 'span-2', optional: true, mode: 'html' });
    expect(first.contentHtml).toContain('A &amp; B');
    expect(first.contentHtml).toContain('&lt;b&gt;');
    expect(first.imageUrls).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
    expect(view.sectionIconMenuPalette(first)).toBe('blue');
    view.toggleDraftRevision();
    expect(view.draftAccordionOpen).toBe(false);
    view.toggleDraftSection(first);
    expect(view.openDraftSectionId).toBe('');
    view.toggleDraftSectionMode(first);
    expect(first.mode).toBe('preview');
    view.toggleDraftSectionMode(first);
    expect(first.mode).toBe('html');
    view.setDraftSectionPanelSpan(first, 'span-3');
    view.addDraftSection();
    const second = view.draft().sections[1];
    expect(view.sectionIconMenuPalette(second)).toBe('amber');
    view.onSectionIconMenuSelect(second, {});
    view.onSectionIconMenuSelect(second, { context: { icon: ' help ' } });
    expect(view.draft().sections[1].icon).toBe('help');
    expect(first.panelSpan).toBe('span-3');
    expect(section.imageUrls).toEqual(images);
    const sourceEvent = new Event('click');
    view.onHeaderColorMenuSelect({ sourceEvent });
    view.onHeaderColorMenuSelect({ sourceEvent, context: { color: 'rose' } });
    expect(view.draftControls().colors.find((option: any) => option.checked).context.color).toBe('rose');
    view.removeDraftSection(view.draft().sections[1]);
    expect(view.openDraftSectionId).toBe(first.localId);
    view.removeDraftSection(first);
    expect(view.openDraftSectionId).toBe('');
    view.cancelEditing();
    view.removeDraftSection(first);
    view.addDraftSection();
    expect(view.draft()).toBeNull();
    expect(view.draftSections()).toEqual([]);
    expect(view.draftControls()).toBeNull();
  });

  it('keeps ratings guide choices bound to the current tour and i18n language', async () => {
    const { view, help } = editor();
    help.explanationState.set({ revisions: [revision('one', 1, { title: 'New item 7' }), revision('two', 2, { title: '' })],
      guideFields: [{ id: 'rank', screenKey: 'activities.rates', i18nKey: 'rating.rank', group: 'order' },
        { id: 'other', screenKey: 'home.game', i18nKey: 'other', group: 'menus' }] });
    await view.createExplanationItem();
    expect(view.draft().title).toBe('New item 8');
    await view.saveDraft();
    expect(view.error).toBe('admin.help.select.screen.before.saving');
    expect(help.saveRevision).not.toHaveBeenCalled();
    view.selectDraftContext('activities.rates');
    const first = view.draft().sections[0];
    const trigger = view.draftSections()[0].guideTrigger;
    expect(trigger.label).toBe('Guide step');
    const fields = view.draftSections()[0].guideModel.groups.flatMap((group: any) => group.items);
    expect(fields).toMatchObject([{ id: 'rank', label: 'rating.rank.label', description: 'rating.rank.description' }]);
    view.onGuideFieldSelect(first, { context: fields[0].context });
    expect(view.draftSections()[0].guideTrigger.label).toBe('rating.rank.label');
    view.onGuideFieldSelect(view.draft().sections[0], {});
    expect(view.draft().sections[0].guideStepId).toBeNull();
    view.toggleDraftPresentation(new Event('click'));
    expect(view.draftSections()[0].guideTrigger).toBeNull();
    view.toggleDraftPresentation(new Event('click'));
    expect(view.draft().presentation).toBe('tour');
    view.addDraftSection();
    expect(view.draftControls().contextTrigger.label).toBeTruthy();
    expect(view.draftSections()[1].icons).toBe(view.draftSections()[0].icons);
  });

  it('keeps the active row and draft ahead of stable version ties without rebuilding on a title edit', () => {
    const { view, help } = editor();
    const active = revision('live', 2, { active: true });
    const first = revision('first', 8);
    const second = revision('second', 8);
    const initial = revision('initial', 0, { createdAtIso: '' });
    const revisions = Object.freeze([initial, first, active, second]);
    view.documentKind.set('explanation');
    help.explanationState.set({ revisions, activeRevision: active });
    expect(view.selectedRevision()).toBe(active);
    view.startEditingRevision(second);
    const rows = view.revisionRows();
    expect(rows.map((row: any) => row.id)).toEqual([
      'revision-live', 'draft', 'revision-first', 'revision-second', 'revision-initial'
    ]);
    expect(rows.at(-1).subtitle).toContain('Just now');
    expect(view.draftVersionLabel()).toBe('v8 -> v9');
    view.draftTitleChanged('Other title');
    expect(view.revisionRows()).toBe(rows);
    expect(view.selectedRevision()).toBe(second);
    view.cancelEditing();
    help.explanationState.set({ revisions: [initial, first] });
    expect(view.selectedRevision()).toBe(initial);
    expect(view.revisionRows().map((row: any) => row.id)).toEqual(['revision-first', 'revision-initial']);
    expect(view.nextRevisionVersion()).toBe(9);
    help.explanationState.set(null);
    expect(view.selectedRevision()).toBeNull();
    expect(view.nextRevisionVersion()).toBe(1);
  });

  it('numbers colliding section names without reusing reserved suffixes or changing source IDs', () => {
    const { view } = editor();
    view.startNewRevision();
    const section = { ...view.draft().sections[0], contentHtml: '<p>text</p>', icon: '', panelSpan: 'unknown' };
    const repeated = Array.from({ length: 300 }, () => ({ ...section, id: 'FAQ' }));
    const sections = view.toSections([
      { ...section, id: 'faq-2' }, ...repeated, { ...section, id: 'faq-2' }, { ...section, title: '!!!' }
    ]);
    expect(sections.slice(0, 3).map((item: any) => item.id)).toEqual(['faq-2', 'faq', 'faq-3']);
    expect(sections[300]).toMatchObject({ id: 'faq-301', panelSpan: 'span-1', icon: view.defaultSectionIcon() });
    expect(sections[301].id).toBe('faq-2-2');
    expect(sections[302].id).toBe('section-303');
    expect(repeated[299].id).toBe('FAQ');
  });

  it.each([
    ['help', 'en', 'New help revision', 'help', 'help', 'Describe this help section.'],
    ['privacy', 'en', 'New privacy revision', 'privacy', 'privacy', 'Describe this privacy section.'],
    ['terms', 'en', 'New terms revision', 'terms', 'terms', 'Describe this terms section.'],
    ['explanation', 'en', 'New item 1', 'explanation', 'Explanation', 'Describe what the user should know on this screen.'],
    ['help', 'hu', 'Új súgóverzió', 'súgó', 'Súgó', 'Írd le ezt a súgó szakaszt.'],
    ['privacy', 'hu', 'Új adatvédelmi verzió', 'adatvédelmi', 'Adatvédelmi', 'Írd le ezt az adatvédelmi szakaszt.'],
    ['terms', 'hu', 'Új feltételek verzió', 'feltételek', 'Feltételek', 'Írd le ezt a feltételek szakaszt.'],
    ['explanation', 'hu', 'New item 1', 'magyarázat', 'Magyarázat', 'Írd le, mit érdemes tudni erről a képernyőről.']
  ])('uses %s section defaults in %s for new, numbered and untitled content', (kind, lang, title, name, numbered, html) => {
    const { view } = editor();
    view.selectedContentLang.set(lang);
    view.documentKind.set(kind);
    const suffix = name + (lang === 'hu' ? ' szakasz' : ' section');
    const popup = view.helpEditorPopupModel();
    popup.onAction({ action: { id: 'help-new-revision' }, sourceEvent: new Event('click') });
    view.draftTitleChanged(title);
    view.addDraftSection();
    const draft = view.draft();
    expect(draft.title).toBe(title);
    expect(draft.sections[1]).toMatchObject({
      title: (lang === 'hu' ? 'Új ' : 'New ') + suffix, contentHtml: '<p>' + html + '</p>'
    });
    const data = view.toSections([{ ...draft.sections[0], contentHtml: '<p>text</p>', optional: true }]);
    expect(data[0]).toMatchObject({
      title: numbered + (lang === 'hu' ? ' szakasz 1' : ' section 1'), optional: kind === 'privacy'
    });
    view.startEditingRevision(revision('old', 1, {
      presentation: 'tour', sections: [{ title: ' ', contentHtml: '<p>text</p>' }]
    }));
    expect(view.draft().sections[0]).toMatchObject({
      id: '', title: (lang === 'hu' ? 'Névtelen ' : 'Untitled ') + suffix, panelSpan: 'span-1'
    });
    expect(view.draft().contextKey).toBe(kind === 'explanation' ? 'home.game' : null);
  });

  it('handles empty, translated and failed language changes without reopening an old draft', async () => {
    const { view, help, i18n, admin } = editor();
    const model = view.helpEditorPopupModel();
    model.onAction({ action: { id: 'unknown' } });
    model.onMenuSelect({ itemSelect: { context: { action: 'invalid' } } });
    expect(view.draft()).toBeNull();
    view.startEditing();
    await view.selectContentLanguage('EN-us');
    expect(help.loadAdminState).not.toHaveBeenCalled();
    await view.selectContentLanguage('hu');
    expect(view.draft().title).toBe('Új súgóverzió');
    const translated = revision('translated', 1, { description: ' Details ' });
    help.state.set({ revisions: [translated], availableLanguages: [{ lang: 'hu', label: 'Magyar' }] });
    await view.selectContentLanguage('de');
    expect(view.draft().baseRevisionId).toBe('translated');
    expect(view.selectedContentLanguageLabel()).toBe('English');
    expect(view.revisionDescription(translated)).toBe('Details');
    expect(view.revisionDescription({})).toBe(view.defaultDescription());
    i18n.ensureLanguageLoaded.mockRejectedValueOnce(new Error('offline'));
    await view.selectContentLanguage('es');
    expect(view.error).toContain('Unable to load help');
    expect(view.draft()).toBeNull();
    model.onClose();
    await view.load();
    expect(admin.closePopup).toHaveBeenCalledOnce();
    expect(i18n.ensureLanguageLoaded).toHaveBeenCalledTimes(3);
  });

  it('keeps new explanation items unassigned until the editor picks a screen', async () => {
    const { view, help, fixture } = editor();
    fixture.detectChanges();
    await vi.waitFor(() => expect(view.loading()).toBe(false));
    await view.onHelpEditorPopupMenuSelect({ itemSelect: { context: { action: 'create-explanation' } } });
    expect(view.selectedExplanationSurface()).toBeNull();
    expect(view.draftControls().contextTrigger).toMatchObject({ label: 'Choose screen', icon: 'add', palette: 'amber' });
    expect(view.draftVersionLabel()).toBe('v1');
    view.selectDraftContext('chats');
    view.draftTitleChanged('Message overview');
    expect(view.documentMenuModel().groups[0].items[0].items[3].items).toContainEqual(
      expect.objectContaining({ id: 'explanation:chats', checked: true })
    );
    view.addDraftSection();
    await view.saveDraft();
    expect(help.saveRevision).toHaveBeenCalledWith(expect.objectContaining({
      presentation: 'tour', contextKey: 'chats', title: 'Message overview'
    }), 'explanation');
    expect(view.openRevisionId()).toBe('');
    expect(view.openPreviewSectionId()).toBe('');
  });

  it('ignores repeated editor actions while activating and rejects stale errors after closing', async () => {
    const { view, fixture, help, dialog } = editor();
    const item = revision('latest', 3);
    fixture.detectChanges();
    await vi.waitFor(() => expect(view.loading()).toBe(false));
    let fail!: (reason: Error) => void;
    help.activateRevision.mockReturnValueOnce(new Promise((_, reject) => fail = reject));
    const first = view.activateRevision(item);
    view.deleteRevision(item);
    await view.activateRevision(item);
    await view.createExplanationItem();
    await view.selectContentLanguage('hu');
    expect(help.activateRevision).toHaveBeenCalledOnce();
    expect(dialog.open).not.toHaveBeenCalled();
    expect(view.documentKind()).toBe('help');
    expect(view.selectedContentLang()).toBe('en');
    view.close();
    fail(new Error('gone'));
    await first;
    expect(view.error).toBe('');
  });

  it('pastes local images at the end without a textarea and ignores an empty clipboard', async () => {
    const { view } = editor();
    const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    const section = { contentHtml: undefined };
    view.formatPastedSectionHtml(section, event);
    expect(event.preventDefault).not.toHaveBeenCalled();
    view.formatPastedSectionHtml(section, {
      ...event, clipboardData: { getData: (key: string) => key === 'text/plain' ? 'indexeddb:abc' : 'other' }
    });
    await Promise.resolve();
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(section.contentHtml).toBe('<img src="indexeddb:abc" alt="">');
  });

  it('keeps the first matching revision and selects the first remaining item without an active revision', async () => {
    const { view, help, fixture } = editor();
    fixture.detectChanges();
    await vi.waitFor(() => expect(view.loading()).toBe(false));
    const first = revision('same', 1);
    const duplicate = revision('same', 2);
    help.state.set({ revisions: [first, duplicate] });
    view.toggleRevision(first);
    expect(view.openPreviewSectionId()).toBe('');
    expect(view.selectedRevision()).toBe(first);
    const later = revision('later', 3);
    help.state.set({ revisions: [later, first] });
    await view.activateRevision(first);
    expect(view.selectedRevision()).toBe(later);
    expect(view.activeRevisionLabel(null)).toContain('v0');
  });

  it('keeps the expanded section when removing a different incomplete legacy section', () => {
    const { view } = editor();
    view.toggleDraftPresentation(new Event('click'));
    view.startEditingRevision(revision('legacy', 1, {
      sections: [{ blurb: '', details: [null, "Rock 'n' roll"] }, { title: 'No content', blurb: '' }]
    }));
    const [first, second] = view.draft().sections;
    expect(first.contentHtml).toContain("Rock 'n' roll");
    expect(second.contentHtml).toBe('');
    view.toggleDraftSection(second);
    view.removeDraftSection(first);
    expect(view.openDraftSectionId).toBe(second.localId);
    expect(view.sectionIconMenuTrigger({ ...second, icon: '' }).icon).toBe('help_outline');
    second.contentHtml = null;
    expect(view.toSections([second])).toEqual([]);
  });

  it('keeps fallback controls when a legacy palette or screen catalog is incomplete', () => {
    const { view } = editor();
    view.headerColorOptions = [{ id: 'amber', label: 'Amber' }];
    expect(view.headerColorMenuTrigger('blue').palette).toBe('amber');
    view.explainableSurfaces = signal([]);
    expect(view.normalizeExplanationContextKey('retired')).toBe('home.game');
    expect(view.explanationSurfacePalette({ key: 'other', owner: 'route' })).toBe('green');
    expect(view.explanationSurfacePalette({ key: 'other', owner: 'navigator' })).toBe('purple');
    expect(view.explanationSurfacePalette({ key: 'other', owner: 'popup' })).toBe('blue');
  });

  it('shares menus only for identical guide selections and refreshes on a changed field list', () => {
    const { view, help } = editor();
    const rank = { id: 'rank', screenKey: 'activities.rates', i18nKey: 'rank', group: 'order' };
    const sort = { ...rank, id: 'sort', i18nKey: 'sort' };
    view.documentKind.set('explanation');
    view.selectedExplanationContextKey.set('activities.rates');
    view.startNewRevision();
    view.addDraftSection();
    expect(view.draftSections()[0].guideModel.groups.every((group: any) => !group.items.length)).toBe(true);
    help.explanationState.set({ revisions: [
      revision('empty', 3, { title: null }), revision('ignored', 1, { title: 'New item 0' }),
      revision('last', 2, { title: ' new ITEM 42 ', contextKey: 'chats' })
    ], guideFields: [rank, sort] });
    expect(view.draftSections()[0].guideModel).toBe(view.draftSections()[1].guideModel);
    view.onGuideFieldSelect(view.draft().sections[1], { context: { stepId: 'sort' } });
    const [first, second] = view.draftSections();
    expect(first.guideModel).not.toBe(second.guideModel);
    expect(second.guideModel.groups[2].items).toMatchObject([
      { id: 'rank', checked: false }, { id: 'sort', checked: true }
    ]);
    expect(first.guideModel.groups[2].items[1].checked).toBe(false);
    view.startNewRevision();
    expect(view.draft().title).toBe('New item 43');
  });
});
