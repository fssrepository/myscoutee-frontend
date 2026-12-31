import { TestBed } from '@angular/core/testing';
import { NG_VALUE_ACCESSOR } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { AppMenuComponent, DialogStore, provideUiTranslations } from '@fssrepository/myscoutee-components';
import { ActivityEventDetailDTO, type SubEventDefinitionDTO } from '../../../shared/core/contracts/common/activity.interface';
import { I18nService } from '../../../shared/core';
import { EventSubeventDefinitionsPanelComponent } from './event-subevent-definitions-panel.component';

describe('Create Event sub-events', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: I18nService, useValue: { currentLanguage: () => 'en', revision: () => 0, translate: (key: string) => key, translateParams: (key: string, values: object) => [key, ...Object.values(values)].join(' ') } },
        { provide: DialogStore, useValue: { open: vi.fn() } },
        provideUiTranslations(I18nService)
      ]
    });
  });

  function panel(...stages: SubEventDefinitionDTO[]) {
    const component = TestBed.createComponent(EventSubeventDefinitionsPanelComponent).componentInstance;
    const change = vi.fn();
    const touched = vi.fn();
    const open = vi.mocked(TestBed.inject(DialogStore).open);
    component.enabled.set(true);
    component.writeValue(stages);
    component.registerOnChange(change);
    component.registerOnTouched(touched);
    return { component, change, touched, open };
  }

  function stage(id: string, fields: Partial<SubEventDefinitionDTO> = {}): SubEventDefinitionDTO {
    return {
      id, name: id, description: 'Details', timing: 'After', offsetMinutes: 0,
      durationMinutes: 60, optional: false, capacityMin: 0, capacityMax: 0, ...fields
    };
  }

  function select<T extends string>(id: T, definitionId?: string) {
    return { id, item: { id }, context: { definitionId }, sourceEvent: new Event('click') };
  }

  function submit(component: EventSubeventDefinitionsPanelComponent, name: string) {
    const { insertPlacement, insertOptions } = component['definitionFormView'];
    const insertTargetId = insertOptions.at(-1)?.id ?? null;
    return {
      model: { ...component['definitionFormModelValue'], name, description: 'Details' },
      sourceEvent: new Event('click'), insertPlacement, insertTargetId
    };
  }

  it('renders the switch and exposes all three modes after enabling it', () => {
    const fixture = TestBed.createComponent(EventSubeventDefinitionsPanelComponent);
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    const toggle = host.querySelector<HTMLButtonElement>('[data-guide-field="event-stages-enabled"] button')!;
    const selector = '[data-guide-control="event-mode"]';
    expect(toggle.disabled).toBe(false);
    const body = host.querySelector<HTMLElement>('.panel-slide')!;
    const mode = body.querySelector(selector);
    const list = body.querySelector('app-smart-list');
    expect(body.inert).toBe(true);
    expect(mode).not.toBeNull();
    expect(list).not.toBeNull();
    toggle.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.enabled()).toBe(true);
    expect(body.inert).toBe(false);
    expect(body.querySelector(selector)).toBe(mode);
    expect(body.querySelector('app-smart-list')).toBe(list);
    const menu: AppMenuComponent = fixture.debugElement.query(By.css(selector)).componentInstance;
    expect(menu.items.map(item => [item.id, item.label])).toEqual([
      ['Casual', 'event.mode.standard'], ['Tournament', 'event.mode.tournament'], ['Mingle', 'event.mode.mingle']
    ]);
    expect(host.querySelector(selector + ' button')).not.toBeNull();
    toggle.click();
    fixture.detectChanges();
    expect(body.inert).toBe(true);
    expect(host.querySelector('app-smart-list')).toBe(list);
  });

  it('keeps overlapping ranges and the longest end when a later stage is shorter', () => {
    const { component } = panel(stage('a', { durationMinutes: 305, offsetMinutes: 5 }),
      stage('b', { timing: 'During', offsetMinutes: 30 }), stage('c', { offsetMinutes: 10 }));
    const config = component['smartListConfig'];
    const timeline = config.timeline!;
    const query = { page: 0, pageSize: 20, filters: { revision: 1 } };
    const rows = component['definitions'];
    expect(rows.map(item => timeline.resolveRange(item, query))).toEqual([
      { startOffsetMinutes: 5, endOffsetMinutes: 310 },
      { startOffsetMinutes: 35, endOffsetMinutes: 95 },
      { startOffsetMinutes: 105, endOffsetMinutes: 165 }
    ]);
    expect(timeline.resolveRange(stage('missing'), query)).toBeNull();
    expect(timeline.badgeToneClass!(rows[2], query)).toBe('calendar-badge-tone-3');
    expect(timeline.badgeLabel!(rows[0], query)).toBe('a');
    expect(timeline.badgeMeta!(rows[0], query)).toBe('Duration 5h 5m');
    expect(timeline.offsetLabel!(120, query)).toBe('2h');
    expect(timeline).toMatchObject({ rowCount: 1, useItemTemplate: true });
    const { visibleDurationMinutes, pageStepMinutes } = timeline;
    expect(typeof visibleDurationMinutes === 'function' && visibleDurationMinutes(query)).toBe(360);
    expect(typeof pageStepMinutes === 'function' && pageStepMinutes(query)).toBe(360);
    component.writeValue([stage('d')]);
    expect(typeof visibleDurationMinutes === 'function' && visibleDurationMinutes(query)).toBe(300);
    expect(timeline.resolveRange(rows[0], query)).toBeNull();
    expect(timeline.badgeToneClass!(rows[0], query)).toBe('calendar-badge-tone-1');
  });

  it('keeps a replacement stage when the confirmed stage has disappeared', () => {
    const { component, open, change } = panel(stage('a'));
    component['onDefinitionMenuSelect'](select('delete', 'a'));
    component.writeValue([stage('b')]);
    open.mock.calls[0][0].onConfirm!('');
    expect(change).not.toHaveBeenCalled();
    expect(component['definitions'][0].id).toBe('b');
  });

  it('follows the edited stage across a reorder and ignores a vanished target', () => {
    const { component, change } = panel(stage('a'), stage('b'));
    component['onDefinitionMenuSelect'](select('edit', 'a'));
    component.writeValue([stage('b'), stage('a')]);
    component['saveDefinitionForm'](submit(component, 'Updated'));
    expect(change.mock.calls[0][0]).toMatchObject([{ id: 'b' }, { id: 'a', name: 'Updated' }]);
    component['onDefinitionMenuSelect'](select('edit', 'b'));
    component.writeValue([stage('c')]);
    component['saveDefinitionForm'](submit(component, 'Stale'));
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('checks edit permission again on confirmation', () => {
    const { component, change, open } = panel(stage('a'));
    component['onDefinitionMenuSelect'](select('delete', 'a'));
    component.setDisabledState(true);
    open.mock.calls[0][0].onConfirm!('');
    expect(change).not.toHaveBeenCalled();
  });

  it('handles disabled and read-only views without changing the model', () => {
    const { component, touched, change, open } = panel(stage('a'));
    component.disabled = true;
    expect(component['shouldShowPanel']()).toBe(true);
    expect(component['modeBadgeTrigger']()).toMatchObject({ trailingIcon: '', disabled: true });
    expect(component['addMenuItems']()).toEqual([]);
    component['toggleSubEventsEnabled'](new Event('click'));
    component['onModeMenuSelect'](select('Tournament'));
    component['onAddMenuSelect'](select('add'));
    component['onDefinitionMenuSelect'](select('delete', 'a'));
    expect(open).not.toHaveBeenCalled();
    expect(component.mode).toBe('Casual');
    expect(component.enabled()).toBe(true);
    expect(component['definitionForm']).toBeNull();
    component['onViewMenuSelect'](select('list'));
    expect(component['listCards']().get('a')?.card.menuActions).toEqual([]);
    component.enabled.set(false);
    expect(component['shouldShowPanel']()).toBe(false);
    expect(component['panelSubtitle']()).toBe('event.editor.subevents.disabled.description');
    component.setDisabledState(false);
    expect(component['shouldShowPanel']()).toBe(true);
    component['onAddMenuSelect'](select('ignore'));
    expect(touched).not.toHaveBeenCalled();
    expect(change).not.toHaveBeenCalled();
  });

  it('projects the configured rounds and breaks without replacing casual definitions', () => {
    const { component, change, touched } = panel(stage('a'));
    const mode = vi.fn();
    const update = vi.fn();
    component.modeChange.subscribe(mode);
    component.mingleConfigurationChange.subscribe(update);
    expect(component['panelSubtitle']()).toBe('1 item');
    component['onModeMenuSelect'](select('Mingle'));
    expect(mode).toHaveBeenCalledWith('Mingle');
    expect(component['panelSubtitle']()).toBe('event.editor.mingle.panel.description');
    expect(component['countLabel']()).toBe('0 items');
    component.mingleConfiguration = null;
    component.enabled.set(false);
    expect(component['addMenuItems']()).toMatchObject([{ palette: 'rose' }]);
    component['onAddMenuSelect'](select('add'));
    expect(component['mingleConfigurationPopupOpen']()).toBe(false);
    component.enabled.set(true);
    expect(component['addMenuItems']()).toMatchObject([{ palette: 'rose' }]);
    component['onAddMenuSelect'](select('add'));
    expect(component['mingleConfigurationPopupOpen']()).toBe(true);
    component['closeMingleConfiguration'](new Event('click'));
    expect(component['mingleConfigurationPopupOpen']()).toBe(false);
    component['onAddMenuSelect'](select('add'));
    const config = ActivityEventDetailDTO.normalizeMingleConfiguration({ plannedRounds: 2 });
    component['saveMingleConfiguration']({ ...config, groupSize: 1 });
    expect(update).toHaveBeenCalledWith({ ...config, groupSize: 2 });
    expect(touched).toHaveBeenCalledTimes(3);
    expect(component['mingleConfigurationPopupOpen']()).toBe(false);
    const query = component['smartListQuery'];
    component.mingleConfiguration = { ...component.mingleConfiguration! };
    component.mode = 'Mingle';
    expect(component['smartListQuery']).toBe(query);
    const page = vi.fn();
    component['loadDefinitionsPage']({ page: 0, pageSize: 20 }).subscribe(page);
    const rounds = page.mock.calls[0][0].items;
    expect(rounds).toMatchObject([
      { id: 'mingle-round-1', durationMinutes: 20, offsetMinutes: 0 },
      { id: 'mingle-round-2', durationMinutes: 20, offsetMinutes: 5 }
    ]);
    const timeline = component['timeline']();
    expect(timeline.visibleDurationMinutes).toBe(60);
    expect(timeline.cards['mingle-round-2']).toMatchObject({
      menu: null, accentHue: 326, range: { startOffsetMinutes: 25, endOffsetMinutes: 45 },
      statusBadge: { icon: 'table_restaurant', label: 'event.editor.mingle.round.number 2' }
    });
    component['onDefinitionMenuSelect'](select('edit', 'a'));
    expect(component['definitionForm']).toBeNull();
    component['onViewMenuSelect'](select('list'));
    expect(component['listCards']().get('mingle-round-2')?.card).toMatchObject({
      mediaStart: null, mediaIcon: 'table_restaurant', menuActions: [],
      metaRows: ['Starts 5m after Round 1', 'event.editor.mingle.table.size 2']
    });
    component.mingleConfiguration = { ...config, plannedRounds: 1 };
    expect(component['listCards']().get('mingle-round-1')?.card.accentHue).toBe(340);
    component.mingleConfiguration = null;
    expect(component['listCards']().size).toBe(0);
    component['onModeMenuSelect'](select('Casual'));
    expect(component['listCards']().has('a')).toBe(true);
    expect(change).not.toHaveBeenCalled();
  });

  it('switches SmartList views and describes starts, optional places and custom icons', () => {
    const { component } = panel(stage('a', { optional: true, capacityMax: 3 }),
      stage('b', { timing: 'During', icon: 'train' }),
      stage('c', { timing: 'During', offsetMinutes: 75, description: '' }),
      stage('d', { optional: true }), stage('e', { offsetMinutes: 10 }));
    const config = component['smartListConfig'];
    const first = component['definitions'][0];
    expect(config.showGroupMarker!({
      group: { label: 'Stages', items: [first], startIndex: 0 }, groupIndex: 0,
      query: { page: 0, pageSize: 20 }, totalGroups: 1, scrollable: false
    })).toBe(false);
    expect(config.trackBy!(0, first)).toBe('a');
    expect(component['panelSubtitle']()).toBe('5 items');
    expect(component['viewMenuTrigger']()).toMatchObject({ label: 'timeline', palette: 'teal' });
    expect(component['viewMenuItems']().map(item => item.checked)).toEqual([true, false]);
    expect(component['listCards']().size).toBe(0);
    const { cards } = component['timeline']();
    expect(cards['a']).toMatchObject({ icon: 'inventory_2', tone: 'subevent-light', statusBadge: { label: 'optional' } });
    expect(cards['b']).toMatchObject({ icon: 'train', tone: 'subevent-strong', menu: { context: { definitionId: 'b' } } });
    component['onViewMenuSelect'](select('list'));
    expect(component['viewMenuTrigger']()).toMatchObject({ label: 'cards', palette: 'violet' });
    expect(component['viewMenuItems']().map(item => item.checked)).toEqual([false, true]);
    expect(component['timeline']().cards).toEqual({});
    const list = component['listCards']();
    expect(list.get('a')?.card).toMatchObject({
      mediaIcon: 'inventory_2', mediaTitle: 'Sub Event 1', menuActions: ['edit', 'delete'],
      metaRows: ['Starts at event start', 'Capacity 0 - 3'], mediaEnd: { label: 'optional' }
    });
    expect(list.get('b')?.card).toMatchObject({ mediaIcon: 'train', metaRows: ['Starts with Sub Event 1'] });
    expect(list.get('c')?.card).toMatchObject({
      description: 'no.description', metaRows: ['Starts 1h 15m after Sub Event 2 starts']
    });
    expect(list.get('d')?.card.metaRows).toEqual(['Starts after Sub Event 3']);
    expect(list.get('e')?.card.metaRows).toEqual(['Starts 10m after Sub Event 4']);
    component.writeValue([stage('f', { offsetMinutes: 15 })]);
    expect(component['listCards']().get('f')?.card.metaRows).toEqual(['Starts 15m after event start']);
    component['onViewMenuSelect'](select('timeline'));
    expect(component['smartListQuery'].view).toBe('timeline');
  });

  it('creates a stage only for a complete form with a valid duration', () => {
    const { component, change, touched } = panel();
    component.writeValue(null);
    component['saveDefinitionForm']();
    component['onDefinitionMenuSelect']({ ...select('edit'), context: undefined });
    component['onDefinitionMenuSelect'](select('delete', 'missing'));
    expect(component['definitionForm']).toBeNull();
    expect(component['addMenuItems']()).toMatchObject([{ palette: 'amber' }]);
    component['onAddMenuSelect'](select('add'));
    expect(component['definitionFormView']).toMatchObject({
      title: 'Create Sub Event', showOptionalToggle: true, showInsertControls: false
    });
    const draft = submit(component, 'Picnic');
    component['saveDefinitionForm']({ ...draft, model: { ...draft.model, durationMinutes: 0 } });
    component['saveDefinitionForm']({ ...draft, model: { ...draft.model, durationMinutes: NaN } });
    component['saveDefinitionForm']({ ...draft, model: { ...draft.model, name: ' ' } });
    component['saveDefinitionForm']({ ...draft, model: { ...draft.model, description: '' } });
    component['saveDefinitionForm']();
    component.disabled = true;
    component['saveDefinitionForm'](draft);
    expect(change).not.toHaveBeenCalled();
    component.disabled = false;
    component['saveDefinitionForm']({ ...draft, model: {
      ...draft.model, capacityMin: 5, capacityMax: 2, location: '  park ', durationMinutes: 45, offsetMinutes: 10
    } });
    expect(change.mock.calls[0][0]).toMatchObject([{
      name: 'Picnic', capacityMin: 5, capacityMax: 5, location: 'park', optional: true,
      timing: 'After', durationMinutes: 45, offsetMinutes: 10
    }]);
    expect(component['definitionForm']).toBeNull();
    expect(touched).toHaveBeenCalledTimes(2);
    expect(change.mock.calls[0][0][0]).not.toBe(component['definitions'][0]);
    component['onDefinitionAction'](component['definitions'][0].id, 'edit');
    expect(component['definitionFormModelValue'].pricing).toEqual(component['definitions'][0].pricing);
    expect(component['definitionFormModelValue'].pricing).not.toBe(component['definitions'][0].pricing);
    component['cancelDefinitionForm'](new Event('click'));
    expect(component['definitionForm']).toBeNull();
    expect(change).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['before', 'a', 0, 'Before'], ['during', 'a', 1, 'During'],
    ['after', 'a', 1, 'After'], ['after', 'removed', 2, 'After']
  ] as const)('inserts %s relative to %s in the card view', (insertPlacement, insertTargetId, index, timing) => {
    const { component, change } = panel(stage('a'), stage('b', { optional: true }));
    component['onViewMenuSelect'](select('list'));
    component['openCreateDefinitionForm']();
    expect(component['definitionFormView']).toMatchObject({
      showInsertControls: true, showDuringInsertPlacement: true,
      insertOptions: [{ label: 'a', icon: 'lock' }, { label: 'b', icon: 'toggle_on' }]
    });
    const draft = submit(component, 'New');
    component['saveDefinitionForm']({
      ...draft, insertPlacement, insertTargetId,
      model: { ...draft.model, pricing: null, tournamentGroupCapacityMin: undefined,
        tournamentGroupCapacityMax: undefined, tournamentAdvancePerGroup: undefined, offsetMinutes: undefined }
    });
    const stages = change.mock.calls[0][0];
    expect(stages).toHaveLength(3);
    expect(stages[index]).toMatchObject({ name: 'New', timing, pricing: null, offsetMinutes: 0 });
    component['onDefinitionAction'](stages[index].id, 'edit');
    expect(component['definitionFormView']).toMatchObject({ title: 'Edit Sub Event', insertPlacement });
  });

  it('keeps tournament stages sequential and projects group limits and FIFA scoring', () => {
    const { component, change, open } = panel(stage('a', {
      timing: 'During', name: 'Sub Event 1', optional: true, icon: 'sports_soccer', capacityMin: 8, capacityMax: 12,
      tournamentGroupCapacityMin: 2, tournamentGroupCapacityMax: 4, tournamentLeaderboardType: 'Fifa',
      tournamentAdvancePerGroup: 1
    }));
    component['onModeMenuSelect'](select('Tournament'));
    expect(component['timeline']().cards['a']).toMatchObject({
      accentHue: 210, tone: 'stage', statusBadge: { label: 'Stage 1', ariaLabel: 'Stage 1 definition' }
    });
    component['onDefinitionMenuSelect'](select('edit', ' a '));
    expect(component['definitionFormView']).toMatchObject({
      title: 'Edit Stage', showInsertControls: false, showDuringInsertPlacement: false, insertPlacement: 'after',
      showTournamentFields: true, showOptionalToggle: false
    });
    const draft = submit(component, 'League');
    component['saveDefinitionForm']({ ...draft, insertPlacement: 'during' });
    expect(change.mock.calls[0][0][0]).toMatchObject({
      name: 'League', tournamentLeaderboardType: 'Fifa', icon: 'sports_soccer', optional: false, timing: 'After', tournamentAdvancePerGroup: 1
    });
    component.writeValue([...component['definitions'], stage('b')]);
    component['onViewMenuSelect'](select('list'));
    const cards = component['listCards']();
    expect(cards.get('a')?.card).toMatchObject({
      mediaTitle: 'Stage 1', metaRows: ['Starts at event start', 'Group capacity 2 - 4']
    });
    expect(cards.get('b')?.card).toMatchObject({
      mediaIcon: 'emoji_events', metaRows: ['Starts after Stage 1'], accentHue: 0
    });
    component['onDefinitionAction']('b', 'edit');
    component['onDefinitionAction']('b', 'delete');
    expect(open.mock.calls[0][0]).toMatchObject({
      title: 'event.editor.subevents.stage.delete.title', message: 'Delete Stage 2 - b?'
    });
    component.writeValue([stage('b'), stage('a')]);
    open.mock.calls[0][0].onConfirm!('');
    expect(component['definitionForm']).toBeNull();
    expect(change.mock.calls[1][0]).toMatchObject([{ id: 'a' }]);
  });

  it('uses the tournament palette for insertion and replaces stale casual fallback labels', () => {
    const { component } = panel(...Array.from({ length: 11 }, (_, i) => stage('s' + i, { name: i ? 'Match ' + i : 'Sub Event 1' })));
    component.mode = 'Tournament';
    component['openCreateDefinitionForm']();
    const view = component['definitionFormView'];
    expect(view.title).toBe('Create Stage');
    expect(view.insertOptions[0]).toMatchObject({ label: 'Stage 1', icon: 'emoji_events', description: 'Stage 1' });
    expect(view.insertOptions[1].label).toBe('Match 1');
    expect(view.insertOptions.map(option => option.palette)).toEqual([
      'blue', 'teal', 'teal', 'green', 'green', 'gold', 'gold', 'gold', 'amber', 'orange', 'red'
    ]);
    component['cancelDefinitionForm']();
    component['onDefinitionMenuSelect'](select('unknown', 's0'));
    expect(component['definitionForm']).toBeNull();
  });

  it('provides its form accessor and accepts standalone edits before registration', () => {
    const fixture = TestBed.createComponent(EventSubeventDefinitionsPanelComponent);
    const component = fixture.componentInstance;
    expect(fixture.debugElement.injector.get(NG_VALUE_ACCESSOR)).toContain(component);
    component.enabled.set(true);
    component['openCreateDefinitionForm']();
    const draft = submit(component, 'First');
    draft.model.tournamentGroupCapacityMin = NaN;
    draft.model.capacityMax = Infinity;
    component['saveDefinitionForm'](draft);
    expect(component['definitions']).toMatchObject([{ name: 'First', capacityMax: 0 }]);
    expect(component['durationLabel'](NaN)).toBe('1h');
  });

  it('discards pending actions on a mode change and deletes a different stage without closing the editor', () => {
    const { component, open, change } = panel(stage('a'), stage('b'));
    component['onDefinitionAction']('b', 'edit');
    component['onDefinitionAction']('a', 'delete');
    open.mock.calls[0][0].onConfirm!('');
    expect(component['definitionForm']?.id).toBe('b');
    component['onDefinitionAction']('b', 'delete');
    component.mode = 'Mingle';
    open.mock.calls[1][0].onConfirm!('');
    expect(component['definitionForm']).toBeNull();
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('renders the stage form for the active definition and saves a changed name from the input', () => {
    const fixture = TestBed.createComponent(EventSubeventDefinitionsPanelComponent);
    const component = fixture.componentInstance;
    const change = vi.fn();
    component.registerOnChange(change);
    component.enabled.set(true);
    component.writeValue([stage('First')]);
    component['onDefinitionAction']('First', 'edit');
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    const name = host.querySelector<HTMLInputElement>('[data-guide-field="stage-name"] input')!;
    const description = host.querySelector<HTMLTextAreaElement>('[data-guide-field="stage-description"] textarea')!;
    expect(name.value).toBe('First');
    expect(host.querySelector('[data-guide-field="stage-duration"] input')).not.toBeNull();
    expect(host.querySelector('[data-guide-field="stage-offset"] input')).not.toBeNull();
    name.value = 'Changed';
    description.value = 'New details';
    name.dispatchEvent(new Event('input'));
    const submit = host.querySelector<HTMLButtonElement>('[data-guide-field="subevent-save"] button')!;
    submit.click();
    fixture.detectChanges();
    expect(change.mock.calls[0][0]).toMatchObject([{ id: 'First', name: 'Changed', description: 'New details' }]);
    expect(host.querySelector('app-event-subevent-stage-form-popup')).toBeNull();
  });
});
