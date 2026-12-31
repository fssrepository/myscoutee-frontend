import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ActivitiesRatesController, ActivitiesRateTemplateComponent } from './activities-rate-template.component';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import type { ActivityRateDTO } from '../../../../../shared/core/contracts/common/activity.interface';
import type { UserDto } from '../../../../../shared/core/contracts/accounts/workspace-user.interface';
import { ActivityRateImageCardConverter } from '../../../../../shared/ui/converters/activity/activity-rate-image-card.converter';

describe('received pair card', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('uses the single profile and social badge, edits the suggestion in both views and keeps the saved badge', () => {
    const suggestion: ActivityRateDTO = {
      id: 'pair-received:a:b', userId: 'b', mode: 'pair', direction: 'received',
      scoreGiven: 0, scoreReceived: 7.5, ratingDomain: 'dating-pair', socialContext: 'separated-friends',
      bridgeUserId: 'x', bridgeCount: 3, happenedAt: '2026-01-01', eventName: 'Pair rate',
      ratingSnapshot: { version: 1, profileType: 'dating-pair', average: 7.5,
        criteria: { chemistry: 5, interests: 9, values: 8, compatibility: 8 } }
    };
    const row = ActivityRateImageCardConverter.convert(suggestion, {
      ratedUsers: ['b', 'x'].map(id => ({ id, name: id, age: 30, city: 'City', gender: 'woman', images: [] } as unknown as UserDto))
    });
    let current = suggestion;
    const getRateItem = vi.fn(() => current);
    const controller = new ActivitiesRatesController({
      getRateItem, getActiveUserGender: () => 'man', getSelectedRateId: () => row.id,
      getActivitiesPrimaryFilter: () => 'rates', shouldShowFullscreenToggle: () => true,
      getFullscreenMode: () => true, getSmartListCursorItem: () => row,
      getRatingScale: () => [1,2,3,4,5,6,7,8,9,10],
      isFullscreenPaginationAnimating: () => false
    } as unknown as ConstructorParameters<typeof ActivitiesRatesController>[0]);
    expect(row.contextBadge).toMatchObject({ counterLabel: '+2', profileView: { userId: 'x' } });
    expect(controller.activityRateMenuItems(row)[0]).toMatchObject({
      kind: 'rate', value: 7.5, rateConfig: { readonly: false, ratingSnapshot: suggestion.ratingSnapshot }
    });
    expect(controller.ratingBarConfig()).toMatchObject({ readonly: false, ratingSnapshot: suggestion.ratingSnapshot });
    expect(controller.ratingBarValue()).toBe(7.5);
    TestBed.configureTestingModule({ providers: [
      { provide: I18nService, useValue: { revision: () => 0, translate: vi.fn(() => 'Rate') } }
    ] });
    const fixture = TestBed.createComponent(ActivitiesRateTemplateComponent);
    fixture.componentRef.setInput('row', row);
    fixture.componentRef.setInput('context', controller.templateContext);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('app-pair-card')).toBeNull();
    const badge = () => root.querySelector<HTMLElement>('app-single-card .activities-rate-score-badge')!;
    expect(badge().textContent).toContain('Rate 7.5');
    expect(badge().matches('.is-pending:not(:disabled)')).toBe(true);
    expect(getRateItem).toHaveBeenCalledWith(suggestion.id, 'b');
    current = { ...suggestion, id: 'game-card:a:b', mode: 'individual', direction: 'given', scoreGiven: 8 };
    fixture.componentRef.setInput('presentation', 'fullscreen');
    fixture.detectChanges();
    expect(badge().classList.contains('is-pending')).toBe(false);
    expect(badge().textContent).toContain('8');
    expect(controller.ratingBarValue()).toBe(8);
  });
});

describe('Activities rating editor', () => {
  const vote: ActivityRateDTO = {
    id: 'one', mode: 'individual', userId: 'b', direction: 'given', scoreGiven: 6, scoreReceived: 0,
    happenedAt: '2026-03-01', eventName: 'Hike'
  };
  const row = ActivityRateImageCardConverter.convert(vote, {});
  const second = { ...row, id: 'two' };
  const click = () => new Event('click');

  function setup() {
    const state = {
      selected: null as string | null, fullscreen: false, work: false, mobile: false, available: true,
      cursor: row as typeof row | null, scroll: null as HTMLElement | null
    };
    const paints: (() => void)[] = [];
    const deps = {
      isWork: () => state.work,
      campaignMenuItems: vi.fn(() => []),
      getActiveUserGender: () => 'man' as const,
      getActivitiesPrimaryFilter: () => 'rates' as const,
      preferencesOnly: () => false,
      getRateRowById: vi.fn((id: string) => id === row.id ? row : null),
      getRateItem: vi.fn((): ActivityRateDTO | null => vote),
      getSmartListCursorItem: () => state.cursor,
      getActivitiesListScrollElement: () => state.scroll,
      getPaginationMenuHeight: () => 80,
      isPaginationMenuTarget: vi.fn(() => false),
      isMobileView: () => state.mobile,
      shouldShowFullscreenToggle: () => state.available,
      isFullscreenPaginationAnimating: () => true,
      getRatingScale: () => [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      getSelectedRateId: () => state.selected,
      setSelectedRateId: (id: string | null) => { state.selected = id; },
      getFullscreenMode: () => state.fullscreen,
      setFullscreenMode: (enabled: boolean) => { state.fullscreen = enabled; },
      setSelectedRateIdInContext: vi.fn(), recordActivityRate: vi.fn(), syncVisibleRateItem: vi.fn(),
      refreshRateCards: vi.fn(), markForCheck: vi.fn(),
      runAfterNextPaint: (task: () => void) => paints.push(task)
    };
    const editor = new ActivitiesRatesController(deps);
    return { state, deps, editor, paint: () => paints.splice(0).forEach(task => task()) };
  }

  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('reopens the same row during a close and ignores scroll over pagination', () => {
    const { editor, state, deps, paint } = setup();
    expect(editor.ratingBarConfig()).toMatchObject({ dock: { state: 'hidden' }, label: 'affinity' });
    expect(editor.ratingBarValue()).toBe(0);
    expect(editor.currentFullscreenRow()).toBeNull();
    editor.closeEditorFromUserScroll();
    editor.clearEditorState();
    editor.openEditor(row, click());
    paint();
    expect(editor.isSelectedRow(row)).toBe(true);
    expect(editor.ratingBarValue()).toBe(6);
    expect(editor.ratingBarConfig().dock?.state).toBe('open');
    deps.isPaginationMenuTarget.mockReturnValueOnce(true);
    editor.closeEditorFromUserScroll(click());
    expect(editor.isEditorOpen()).toBe(true);
    editor.openEditor(row);
    expect(editor.ratingBarConfig().dock?.state).toBe('closing');
    editor.clearEditorState();
    vi.advanceTimersByTime(90);
    editor.openEditor(row);
    paint();
    vi.advanceTimersByTime(250);
    expect(editor.isSelectedRow(row)).toBe(true);
    editor.closeEditorFromUserScroll();
    vi.advanceTimersByTime(180);
    expect(state.selected).toBeNull();
    expect(deps.setSelectedRateIdInContext.mock.calls).toEqual([['one'], [null]]);
    expect(deps.refreshRateCards.mock.calls).toEqual([['one'], ['one']]);
  });

  it('does not drop the next selection when a close or a queued reveal finishes late', () => {
    const { editor, state, paint, deps } = setup();
    editor.openEditor(row);
    editor.openEditor(second);
    expect(editor.selectedRow()).toBe(second);
    paint();
    editor.clearEditorState();
    state.selected = 'external';
    vi.advanceTimersByTime(200);
    expect(state.selected).toBe('external');
    editor.openEditor(row);
    editor.clearEditorState();
    paint();
    editor.destroy();
    vi.advanceTimersByTime(500);
    expect(deps.setSelectedRateIdInContext).not.toHaveBeenCalledWith(null);
  });

  it('reads one current rating for the menu, accepts only the rating action and pulses only the edited row', () => {
    const { editor, deps, paint, state } = setup();
    state.work = true;
    expect(editor.matchesFilter(vote, 'individual-given')).toBe(true);
    const item = editor.templateContext.getActivityRateMenuItems(row)[0];
    expect(item).toMatchObject({ value: 6, rateConfig: { label: 'campaign.interest', animation: 'default' } });
    expect(deps.getRateItem).toHaveBeenCalledTimes(1);
    expect(deps.campaignMenuItems).toHaveBeenCalledWith(vote);
    const selection = { id: 'rating', value: 11, context: item.context, item, sourceEvent: click() };
    expect(editor.handleMenuSelect({ ...selection, id: 'dismiss' })).toBe(false);
    expect(editor.handleMenuSelect(selection)).toBe(true);
    expect(deps.recordActivityRate).toHaveBeenCalledWith(vote, 10, 'given', undefined);
    expect(deps.syncVisibleRateItem).toHaveBeenCalledWith(vote);
    expect(state.selected).toBeNull();
    expect(editor.isBlinking(row)).toBe(false);
    editor.setOwnRatingForRowId('one', 5);
    paint();
    expect(editor.isBlinking(row)).toBe(true);
    expect(editor.isBlinking(second)).toBe(false);
    expect(editor.activityRateMenuItems(row)[0].rateConfig?.animation).toBe('blink');
    expect(editor.ratingBarConfig()).toMatchObject({ animation: 'blink', label: 'campaign.interest' });
    vi.advanceTimersByTime(250);
    editor.setOwnRatingForRowId('one', 8);
    paint();
    vi.advanceTimersByTime(250);
    expect(editor.isBlinking(row)).toBe(true);
    vi.advanceTimersByTime(170);
    expect(editor.isBlinking(row)).toBe(false);
    expect(deps.refreshRateCards.mock.calls.every(([id]) => id === 'one')).toBe(true);
  });

  it('uses the selected card when detached and ignores missing, invalid and stale submissions', () => {
    const { editor, state, deps, paint } = setup();
    editor.setSelectedOwnRating(7);
    editor.setOwnRatingForRowId(' ', 6);
    editor.setOwnRatingForRowId('one', NaN);
    editor.setOwnRatingForRowId('missing', 4);
    editor.openEditor(second);
    editor.setOwnRatingForRowId('missing', 5);
    deps.getRateItem.mockReturnValueOnce(null);
    editor.setOwnRatingForRowId('two', 4);
    expect(deps.recordActivityRate).not.toHaveBeenCalled();
    const previous = { ...vote, id: 'two', direction: 'mutual' as const };
    deps.getRateItem.mockReturnValueOnce(previous).mockReturnValueOnce(null);
    editor.setSelectedOwnRating(8);
    expect(deps.recordActivityRate).toHaveBeenCalledWith(previous, 8, 'mutual', undefined);
    expect(deps.syncVisibleRateItem).toHaveBeenCalledWith({ ...previous, scoreGiven: 8 });
    expect(editor.isEditorClosing()).toBe(true);
    paint();
    vi.advanceTimersByTime(180);
    expect(state.selected).toBeNull();
    editor.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the cursor on a received pair while the single reply replaces its score', () => {
    const { editor, state, deps, paint } = setup();
    const suggestion: ActivityRateDTO = { ...vote, mode: 'pair', direction: 'received', scoreGiven: 0, scoreReceived: 7 };
    state.cursor = ActivityRateImageCardConverter.convert(suggestion, {});
    deps.getRateItem.mockReturnValue(suggestion);
    editor.disableFullscreenMode();
    editor.syncFullscreenSelection();
    state.available = false;
    editor.toggleFullscreenMode(click());
    expect(state.fullscreen).toBe(false);
    state.available = true;
    editor.toggleFullscreenMode(click());
    expect(state.selected).toBe('one');
    expect(editor.ratingBarConfig()).toMatchObject({ label: null, dock: { enabled: false } });
    expect(editor.ratingBarValue()).toBe(7);
    editor.setSelectedOwnRating(9);
    expect(deps.recordActivityRate).toHaveBeenCalledWith(suggestion, 9, 'given', undefined);
    expect(deps.syncVisibleRateItem).not.toHaveBeenCalled();
    editor.clearEditorState();
    expect(editor.isEditorOpen()).toBe(true);
    editor.toggleFullscreenMode(click());
    editor.clearEditorState();
    expect(editor.isEditorClosing()).toBe(false);
    state.cursor = null;
    editor.toggleFullscreenMode(click());
    expect(state.selected).toBeNull();
    editor.syncFullscreenSelection();
    editor.destroy();
    paint();
    expect(editor.isBlinking(row)).toBe(false);
  });

  function grid() {
    const test = setup();
    const scroll = document.createElement('section');
    test.state.scroll = scroll;
    scroll.style.scrollSnapType = 'y proximity';
    scroll.scrollTop = 50;
    scroll.getBoundingClientRect = () => new DOMRect(0, 0, 360, 500);
    scroll.innerHTML = '<div data-smart-list-index="299"><article data-activity-rate-row-id="one"><span></span></article></div>';
    const shell = scroll.firstElementChild as HTMLElement;
    shell.getBoundingClientRect = () => new DOMRect(0, 320, 180, 130);
    const card = shell.firstElementChild as HTMLElement;
    const target = card.firstElementChild!;
    target.addEventListener('click', event => test.editor.openEditor(row, event));
    return { ...test, scroll, shell, card, open: () => target.dispatchEvent(click()) };
  }

  it('reveals only the clicked grid shell, restoring scroll snap on interruption and completion', () => {
    const { editor, scroll, state, open, paint } = grid();
    const query = vi.spyOn(scroll, 'querySelector');
    const all = vi.spyOn(scroll, 'querySelectorAll');
    const cancel = vi.fn();
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', cancel);
    open();
    paint();
    expect(scroll.style.scrollSnapType).toBe('none');
    frames[0](performance.now() + 40);
    expect(scroll.scrollTop).toBeGreaterThan(70);
    expect(scroll.scrollTop).toBeLessThan(88);
    editor.closeEditorFromUserScroll();
    expect(cancel).toHaveBeenCalledWith(2);
    expect(scroll.style.scrollSnapType).toBe('y proximity');
    scroll.scrollTop = 50;
    state.mobile = true;
    open();
    paint();
    frames[2](performance.now() + 200);
    expect(scroll.scrollTop).toBe(86);
    expect(scroll.style.scrollSnapType).toBe('y proximity');
    expect(query).not.toHaveBeenCalled();
    expect(all).not.toHaveBeenCalled();
    editor.destroy();
  });

  it('handles programmatic selection, missing rows, a detached card and absence of animation frames', () => {
    const { editor, scroll, shell, card, paint, open } = grid();
    vi.stubGlobal('CSS', { escape: (id: string) => id });
    vi.stubGlobal('requestAnimationFrame', undefined);
    editor.openEditor(second);
    paint();
    expect(scroll.scrollTop).toBe(50);
    open();
    scroll.replaceChildren(card);
    card.getBoundingClientRect = () => new DOMRect(0, 300, 180, 130);
    paint();
    expect(scroll.scrollTop).toBe(68);
    editor.openEditor(row);
    scroll.append(shell);
    shell.append(card);
    shell.getBoundingClientRect = () => new DOMRect(0, 50, 180, 100);
    editor.openEditor(row);
    paint();
    expect(scroll.scrollTop).toBe(68);
    editor.openEditor(second);
    editor.destroy();
    paint();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('renders both card layouts, forwards details and opens only a populated menu', () => {
    const { editor, deps } = setup();
    TestBed.configureTestingModule({ providers: [
      { provide: I18nService, useValue: { revision: () => 0, translate: vi.fn(() => 'Rate') } }
    ] });
    const fixture = TestBed.createComponent(ActivitiesRateTemplateComponent);
    const component = fixture.componentInstance;
    const menu = vi.fn();
    const detail = vi.fn();
    component.detailClick.subscribe(detail);
    const triggerElement = document.createElement('button');
    const request = () => component['onMenuRequest']({ id: 'one', items: [], card: component['singleCard']!, triggerElement });
    request();
    fixture.componentRef.setInput('row', row);
    fixture.detectChanges();
    request();
    expect(component['singleCard']).toBeNull();
    fixture.componentRef.setInput('context', editor.templateContext);
    fixture.detectChanges();
    request();
    fixture.componentRef.setInput('openMenu', menu);
    fixture.detectChanges();
    vi.spyOn(editor.templateContext, 'getActivityRateMenuItems').mockReturnValueOnce([]);
    request();
    expect(menu).not.toHaveBeenCalled();
    request();
    expect(menu).toHaveBeenCalledWith(expect.objectContaining({ id: 'one', panelMode: 'dock', triggerElement }));
    const person = { userId: 'b' };
    component['onDetailClick'](person);
    expect(detail).toHaveBeenCalledWith(person);
    const pair = { ...row, mode: 'pair', secondaryUserId: 'c' };
    fixture.componentRef.setInput('row', pair);
    fixture.detectChanges();
    expect(component['pairCard']?.badge?.layout).toBe('between');
    expect(component['showSplitHandle']).toBe(false);
    fixture.componentRef.setInput('presentation', 'fullscreen');
    fixture.detectChanges();
    expect(component['pairCard']?.badge?.layout).toBe('pair-overlap');
    deps.getRateItem.mockReturnValue(null);
    for (const direction of ['given', 'met', 'mutual', 'received']) {
      fixture.componentRef.setInput('row', { ...row, displayedDirection: undefined, direction, scoreGiven: 14 });
      fixture.detectChanges();
      expect(component['singleCard']?.badge?.label).toBe('10');
      fixture.componentRef.setInput('row', { ...row, displayedDirection: direction, scoreGiven: 0 });
      fixture.detectChanges();
      expect(component['singleCard']?.badge?.label).toBe('Rate');
    }
    fixture.componentRef.setInput('row', { ...row, scoreGiven: undefined });
    fixture.detectChanges();
    expect(component['singleCard']?.badge?.label).toBe('Rate');
    editor.destroy();
  });
});
