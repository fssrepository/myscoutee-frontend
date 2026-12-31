import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { UI_BRANDING, UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { DEFAULT_DEPLOYMENT_BRANDING } from '../../../core/contracts';

import { CommunityAnnouncementsComponent } from './community-announcements.component';
import { CommunityAnnouncementEditorComponent } from './community-announcement-editor.component';
import { ActivitiesPopupStore } from '../../context/stores/activity/activities-popup.store';
import { CommunityAnnouncementsStore } from '../../context/stores/community/community-announcements.store';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { AttachmentService } from '../../../core/base/services/media/attachment.service';
import type { CommunityAnnouncement } from '../../../core/contracts/community/community-announcement.interface';

const vote: CommunityAnnouncement = {
  id: 'vote', title: 'Vote', body: 'Proposal', status: 'published', voting: true, closed: false,
  communityId: 'homes', authorAccountId: 'account', results: {yes: 1, no: 0, abstain: 0}, version: 1,
  publishedAtIso: '2026-10-14T10:00:00Z', updatedAtIso: '2026-10-14T10:00:00Z',
  canManage: true, canVote: true, myBallot: null, castVotes: 1, eligibleMembers: 2,
  createdAtIso: '2026-10-14T10:00:00Z', deadlineIso: '2099-01-01T00:00:00Z', attachments: []
};
const i18n = { translate: (key: string) => key, currentLanguage: () => 'en' };
function list() {
  return Object.assign(Object.create(CommunityAnnouncementsComponent.prototype), {
    store: { canManage: () => true }, i18n
  });
}

describe('Announcement voting actions and badges', () => {
  it.each([
    { status: 'draft' }, { status: 'trash' }, { canVote: false }, { myBallot: 'yes' }, { voting: false }
  ])('hides Vote when unavailable: %j', unavailable => {
    expect(list().menu({ ...vote, ...unavailable }).map((item: {id: string}) => item.id)).not.toContain('vote');
  });
  it('uses voting rights independently of admin status and replaces Vote with Results after closure', () => {
    expect(list().menu(vote).map((item: {id: string}) => item.id)).toContain('vote');
    const closed = list().menu({ ...vote, closed: true }).map((item: {id: string}) => item.id);
    expect(closed).toContain('results'); expect(closed).not.toContain('vote');
  });
  it('shows one contextual counter at the top right instead of duplicate voting badges', () => {
    expect(list().row(vote).badges).toEqual([{ label: '1/2', icon: 'how_to_vote', palette: 'blue', position: 'top-right' }]);
    expect(list().row({ ...vote, closed: true }).badges[0].palette).toBe('violet');
    expect(list().row({ ...vote, voting: false }).badges).toEqual([
      { label: 'announcement.notice', tone: 'success', position: 'top-right' }
    ]);
  });
});

describe('Community Home actions', () => {
  function announcements(manager = true) {
    const changed = signal<CommunityAnnouncement | null>(null);
    const notice = { ...vote, id: 'notice', title: 'Meter replacement', voting: false };
    const store = {
      changed, canManage: () => manager, groupId: signal<string | null>('homes'), userId: () => 'account',
      menuCounters: () => ({ announcement_published_votes: 1, announcement_published_notices: 1 }),
      busy: signal(false), error: signal(''), editor: signal<object | null>(null),
      feedback: vi.fn(), viewVoting: vi.fn(), edit: vi.fn(), command: vi.fn(), closeEditor: vi.fn(),
      page: vi.fn(async () => ({ items: [vote, notice], total: 2, nextCursor: null }))
    };
    const translations = { ...i18n, revision: signal(1), translateParams: i18n.translate };
    TestBed.configureTestingModule({ providers: [
      { provide: CommunityAnnouncementsStore, useValue: store },
      { provide: ActivitiesPopupStore, useValue: { homeChatItem: () => ({ id: 'home-chat', label: 'Chats', icon: 'chat' }) } },
      { provide: I18nService, useValue: translations }, { provide: UI_TRANSLATIONS, useValue: translations },
      { provide: UI_BRANDING, useValue: signal(DEFAULT_DEPLOYMENT_BRANDING) },
      { provide: AttachmentService, useValue: {} },
      { provide: ExplanationGuideService, useValue: { popupOpen: () => false, registerContext: () => () => {} } }
    ] });
    const fixture = TestBed.createComponent(CommunityAnnouncementsComponent);
    return { fixture, view: fixture.componentInstance as any, store, notice };
  }

  it('lets one Home SmartList scroll through both notices and votes', async () => {
    const { fixture, view, store } = announcements();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const host = fixture.nativeElement.querySelector('app-smart-list');
    expect(getComputedStyle(host).display).toBe('flex');
    expect(host.querySelector('.smart-list')).toBeTruthy();
    expect(view.headerItems()[0].counter).toBe(2);
    expect(store.page).toHaveBeenCalledWith(expect.objectContaining({
      filters: { communityId: 'homes', status: 'published' }
    }), expect.anything());
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelectorAll('single-row')).toHaveLength(2);
    });
    const row = fixture.debugElement.queryAll(By.css('single-row')).find(row => row.componentInstance.row.id === vote.id)!;
    const trigger = row.nativeElement.querySelector('[data-guide-field="card-actions"]');
    const open = vi.spyOn(view.list, 'openItemMenu');
    trigger.click();
    expect(open).toHaveBeenCalledWith(expect.objectContaining({id: vote.id}), expect.objectContaining({triggerElement: trigger}));
    fixture.debugElement.query(By.css('app-smart-list')).triggerEventHandler('menuItemSelect', {id: 'view', context: vote});
    expect(store.edit).toHaveBeenCalledWith(vote, true);
    fixture.debugElement.query(By.css('app-home-header')).triggerEventHandler('itemSelect', {id: 'draft'});
    expect(view.query().filters.status).toBe('draft');
  });

  it('shows the detail directly over Home and leaves one list when closed', () => {
    const { fixture, view, store } = announcements();
    fixture.detectChanges();
    const list = fixture.nativeElement.querySelector('app-smart-list');
    store.error.set('announcement.failed');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.community-home > single-row')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('app-popup')).toBeNull();
    store.editor.set({ value: vote, readOnly: true });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.community-home > single-row')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('app-popup')).toHaveLength(1);
    expect(fixture.nativeElement.querySelector('.announcement-document h2').textContent).toBe(vote.title);
    expect(fixture.nativeElement.querySelectorAll('app-community-announcement-editor')).toHaveLength(1);
    const flow = fixture.debugElement.query(By.css('app-community-announcement-editor app-form-flow'));
    const picker = vi.spyOn(fixture.nativeElement.querySelector('input[type=file]'), 'click');
    flow.triggerEventHandler('action', { sourceEvent: { id: 'attach' }, control: { id: 'attach' } });
    expect(picker).not.toHaveBeenCalled();
    flow.triggerEventHandler('ngModelChange', { ...vote, body: '' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.announcement-document p')).toBeNull();
    fixture.nativeElement.querySelector('input[type=file]').dispatchEvent(new Event('change'));
    store.editor.set(null);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-popup')).toBeNull();
    expect(fixture.nativeElement.querySelector('app-smart-list')).toBe(list);
    store.groupId.set(null);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-community-announcement-editor')).toBeNull();
    expect(view.query().filters.communityId).toBeNull();
  });

  it('patches votes and notices, removes other statuses and ignores other communities', () => {
    const { view, store, notice, fixture } = announcements();
    fixture.detectChanges();
    const list = { patchVisibleItemByKey: vi.fn().mockReturnValueOnce(true), removeVisibleItemByIdentity: vi.fn(), reinsertVisibleItem: vi.fn() };
    Object.assign(view.list, list);
    const change = (item: CommunityAnnouncement) => { store.changed.set(item); TestBed.tick(); };
    change({ ...vote, communityId: 'other' });
    expect(list.patchVisibleItemByKey).not.toHaveBeenCalled();
    change({ ...vote, castVotes: 2 });
    expect(list.patchVisibleItemByKey).toHaveBeenCalledWith('vote', expect.any(Function));
    expect(list.patchVisibleItemByKey.mock.calls[0][1]().badges[0].label).toBe('2/2');
    change(notice);
    expect(list.patchVisibleItemByKey).toHaveBeenCalledWith('notice', expect.any(Function));
    change({ ...vote, status: 'trash' });
    expect(list.removeVisibleItemByIdentity.mock.calls).toEqual([['vote']]);
    change(vote);
    expect(list.reinsertVisibleItem).toHaveBeenCalledWith(expect.objectContaining({id: vote.id}), { loadedRange: 'before-or-within' });
  });

  it('keeps Home status changes, actions and dialog colours tied to the selected announcement', () => {
    const { view, store } = announcements();
    view.headerAction({id: 'draft'});
    view.headerAction({id: 'unknown'});
    expect(view.query().filters.status).toBe('draft');
    const draft = { ...vote, status: 'draft' };
    const publish = view.menu(draft).find((item: {id: string}) => item.id === 'publish');
    view.action(publish);
    expect(store.command).toHaveBeenCalledWith(draft, 'publish', undefined, 'green');
    expect(view.menu({ ...vote, status: 'trash' })).toContainEqual(expect.objectContaining({ id: 'restore' }));
    view.action({ id: 'view', context: vote });
    view.action({ id: 'edit', context: vote });
    expect(store.edit.mock.calls).toEqual([[vote, true], [vote, false]]);
    view.action({ id: 'vote', context: vote });
    view.action({ id: 'results', context: vote });
    expect(store.viewVoting.mock.calls).toEqual([[vote], [vote]]);
  });

  it('offers feedback to members and omits the management toolbar', () => {
    const { view, store } = announcements(false);
    const row = view.row({ ...vote, canManage: false, publishedAtIso: null });
    expect(view.config.trackBy(0, row)).toBe(vote.id);
    expect(view.config.cacheable.identity(row)).toBe(vote.id);
    expect(view.config.sortable.sortKey(row)).toEqual([-Date.parse(vote.createdAtIso), vote.id]);
    expect(view.config.sortable.sortKey({ id: 'missing' })).toEqual([NaN, 'missing']);
    expect(view.config.groupBy(row)).toBe(view.config.groupBy(view.row(vote)));
    expect(view.config.menuItems({})).toEqual([]);
    const items = view.config.menuItems({ item: row });
    expect(items.map((item: {id:string}) => item.id)).toEqual(['view', 'feedback', 'vote']);
    view.action(items[1]);
    expect(store.feedback).toHaveBeenCalledWith(row.eagerDetail);
    expect(view.headerItems().map((item: {id:string}) => item.id)).toEqual(['home-chat']);
    expect(view.query().filters.status).toBe('published');
  });

  afterEach(() => TestBed.resetTestingModule());
  it.each([
    [true, ['status', 'home-chat', 'create']],
    [false, ['home-chat']]
  ] as const)('shows Home actions without a separate voting list (manager %s)', (manager, ids) => {
    const store = { canManage: () => manager, groupId: () => 'homes', menuCounters: () => ({}),
      edit: vi.fn(), changed: () => null };
    const activities = { homeChatItem: () => ({ id: 'home-chat', label: 'chats' }), openActivities: vi.fn() };
    TestBed.configureTestingModule({ providers: [
      { provide: CommunityAnnouncementsStore, useValue: store }, { provide: ActivitiesPopupStore, useValue: activities },
      { provide: I18nService, useValue: i18n }, { provide: ExplanationGuideService, useValue: { registerContext: () => () => {} } }
    ] });
    const component = TestBed.runInInjectionContext(() => new CommunityAnnouncementsComponent()) as any;
    const items = component.headerItems();
    expect(items.map((item: {id:string}) => item.id)).toEqual(ids);
    component.headerAction({id:'home-chat'});
    expect(activities.openActivities).toHaveBeenCalledWith('chats');
    if (manager) {
      expect(items.at(-1).compactOnMobile).toBe(true);
      component.headerAction({id:'create'});
      expect(store.edit).toHaveBeenCalledWith();
    }
  });
});

describe('Announcement editor', () => {
  const store = { userId: () => 'account', groupId: () => 'homes', busy: signal(false), error: () => '', command:vi.fn(), save:vi.fn(), closeEditor:vi.fn() };
  const media = {uploadDocument:vi.fn(),downloadDocument:vi.fn()};
  beforeEach(()=>{vi.clearAllMocks();store.busy.set(false);});
  beforeEach(() => TestBed.configureTestingModule({ providers: [
    { provide: CommunityAnnouncementsStore, useValue: store },
    { provide: AttachmentService, useValue: media }, { provide: I18nService, useValue: i18n },
    { provide: ExplanationGuideService, useValue: { registerContext: () => () => {} } }
  ] }));
  afterEach(() => TestBed.resetTestingModule());
  it.each([
    [null, false, 'announcement.draft.hint'], ['draft', false, 'announcement.draft.hint'],
    ['published', false, null], ['draft', true, null]
  ])('shows the draft hint only for new or draft editors: %s, readOnly %s', (status, readOnly, expected) => {
    const editor = TestBed.runInInjectionContext(() => new CommunityAnnouncementEditorComponent());
    Object.assign(editor, { editor: signal({ value: status ? { ...vote, status } : null, readOnly }) });
    editor.ngOnChanges();
    expect((editor as unknown as { popup: () => {subtitle: string | null} }).popup().subtitle).toBe(expected);
    editor.ngOnDestroy();
  });

  function setup(
    value: CommunityAnnouncement | null = null,
    view: 'details' | 'voting' = 'details',
    readOnly = view === 'voting'
  ) {
    const fixture = TestBed.createComponent(CommunityAnnouncementEditorComponent);
    const editor = fixture.componentInstance as any;
    const show = (item: CommunityAnnouncement | null) => {
      fixture.componentRef.setInput('editor', { value: item, view, readOnly });
      editor.ngOnChanges();
    };
    show(value);
    const input = { click: vi.fn() };
    const action = (id: string, index = 0, control = 'attachment-files') =>
      editor.attachmentAction({ control: { id: control }, sourceEvent: { id }, context: index }, input);
    const upload = (...files: File[]) => editor.upload({ target: { files } });
    return { editor, show, input, action, upload };
  }

  it('saves a notice without a deadline and locks voting after the first ballot', () => {
    const { editor, show } = setup();
    expect(editor.popup().headerControls[0].disabled).toBe(true);
    expect(editor.flow().steps[1].controls).toEqual([]);
    editor.form.update((value: object) => ({ ...value, title: 'Notice' }));
    editor.popup().onAction();
    expect(store.save).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Notice', deadlineIso: null })
    );
    show(vote);
    const step = editor.flow().steps[1];
    expect(step.headerControl.disabled).toBe(true);
    expect(step.controls[0].id).toBe('deadline');
    editor.popup().onAction();
    expect(store.save.mock.calls[1][0].deadlineIso).toBe(new Date(vote.deadlineIso!).toISOString());
    editor.popup().onClose();
    expect(store.closeEditor).toHaveBeenCalledOnce();
  });
  it('clears deadline validation on correction and when switching documents', () => {
    const { editor, show } = setup(vote);
    const deadline = editor.form().deadline;
    const set = (deadline: string) => editor.form.update((value: object) => ({ ...value, deadline }));
    set('');
    editor.popup().onAction();
    expect(store.save).not.toHaveBeenCalled();
    expect(editor.popup().errorMessage).toBe('announcement.failed');
    set(deadline);
    editor.popup().onAction();
    expect(editor.popup().errorMessage).toBe('');
    set('');
    editor.popup().onAction();
    show(null);
    expect(editor.popup().errorMessage).toBe('');
  });
  it('confirms the selected vote with its menu colour and refuses a late click', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2098-12-31T23:59:59Z'));
      const { editor, action } = setup(vote, 'voting');
      expect(editor.popup().title).toBe('announcement.voting');
      const [summary, ballot] = editor.flow().steps;
      expect(summary.controls[1].summary.value()).toBe('announcement.results.after.deadline');
      expect(ballot.controls[0].config.model.groups[0].items.map((i: any) => i.palette)).toEqual([
        'green',
        'red',
        'slate'
      ]);
      action('invalid', 0, 'vote-member');
      action('no', 0, 'vote-member');
      expect(store.command).toHaveBeenCalledExactlyOnceWith(vote, 'vote', 'no', 'red');
      vi.setSystemTime(new Date(vote.deadlineIso!));
      action('yes', 0, 'vote-member');
      expect(store.command).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
  it('shows results only at closure and retains the personal choice', () => {
    const { editor, show, action } = setup({ ...vote, closed: true, myBallot: 'yes' }, 'voting');
    expect(editor.popup().title).toBe('announcement.results');
    const [, mine, results] = editor.flow().steps;
    expect(mine.controls[0].summary.value()).toBe('announcement.choice.yes');
    expect(results.controls[0].config.rows.map((r: any) => r.value)).toEqual(['1 / 2', '1', '0', '0']);
    action('yes', 0, 'vote-member');
    show({ ...vote, deadlineIso: '2000-01-01' });
    expect(editor.flow().steps[1].id).toBe('voting-results');
    show({ ...vote, canVote: false, deadlineIso: null });
    expect(editor.flow().steps[1].controls[0].summary.value()).toBe('announcement.vote.not.eligible');
    show({ ...vote, status: 'draft' });
    expect(editor.flow().steps).toHaveLength(1);
    action('yes', 0, 'vote-member');
    show(null);
    expect(editor.flow().steps).toEqual([]);
    action('no', 0, 'vote-member');
    expect(store.command).not.toHaveBeenCalled();
  });

  const file = new File(['minutes'], 'minutes.txt', { type: 'text/plain' });
  const document = {
    name: file.name,
    url: '/assets/minutes.txt',
    mimeType: file.type,
    sizeBytes: file.size
  };
  it('adds and removes a document and prevents duplicate uploads', async () => {
    const { editor, upload, input, action, show } = setup();
    action('attach');
    expect(input.click).toHaveBeenCalledOnce();
    media.uploadDocument.mockResolvedValue({ uploaded: true, url: document.url });
    const pending = upload(file);
    action('attach');
    await upload(file);
    await pending;
    expect(media.uploadDocument).toHaveBeenCalledExactlyOnceWith('account', 'announcement-draft', file);
    expect(editor.form().attachments).toEqual([document]);
    expect(editor.flow().steps.at(-1).controls[0].config.rows[0].actions[0].id).toBe('remove');
    action('remove', 1);
    action('remove', 0.5);
    action('unknown');
    store.busy.set(true);
    action('remove');
    await upload(file);
    expect(editor.form().attachments).toHaveLength(1);
    store.busy.set(false);
    action('remove');
    expect(editor.form().attachments).toEqual([]);
    show(vote);
    const late = upload(file);
    show(null);
    await late;
    expect(media.uploadDocument).toHaveBeenLastCalledWith('account', vote.id, file);
    expect(editor.form().attachments).toEqual([]);
  });
  it('keeps failed uploads on their own document and enforces the ten file limit', async () => {
    const { editor, upload, show } = setup();
    await upload(...Array(11).fill(file));
    expect(media.uploadDocument).not.toHaveBeenCalled();
    expect(editor.popup().errorMessage).toBe('announcement.attachment.failed');
    media.uploadDocument
      .mockResolvedValueOnce({ uploaded: false })
      .mockResolvedValueOnce({ uploaded: true })
      .mockRejectedValueOnce(new Error());
    await upload(file);
    await upload(file);
    expect(editor.form().attachments).toEqual([]);
    const late = upload(file);
    show(vote);
    await late;
    expect(editor.popup().errorMessage).toBe('');
    await editor.upload({ target: { files: null } });
    expect(media.uploadDocument).toHaveBeenCalledTimes(3);
  });
  it('only offers downloads on a read-only document', async () => {
    const { editor, upload, action, show } = setup(vote, 'details', true);
    expect(editor.flow().steps[0].controls[0].summary.value()).toBe('announcement.attachments.empty');
    show({ ...vote, attachments: [document] });
    expect(editor.flow().steps[0].controls[0].config.rows[0].actions[0].id).toBe('download');
    await upload(file);
    expect(media.uploadDocument).not.toHaveBeenCalled();
    media.downloadDocument.mockRejectedValue(new Error());
    action('download');
    await Promise.resolve();
    expect(media.downloadDocument).toHaveBeenCalledWith(document.url, document.name);
    expect(editor.popup().errorMessage).toBe('announcement.attachment.open.failed');
    action('download');
    show(vote);
    await Promise.resolve();
    expect(editor.popup().errorMessage).toBe('');
  });
});
