import { PricingBuilder } from '../../../shared/core/base/builders';
import { TestBed } from '@angular/core/testing';
import { EventSubeventStageFormPopupComponent, type EventSubeventStageFormPopupView } from './event-subevent-stage-form-popup.component';

describe('stage editor', () => {
  it('updates validity and group bounds without rebuilding the header on every keystroke', () => {
    const fixture = TestBed.createComponent(EventSubeventStageFormPopupComponent);
    const component = fixture.componentInstance;
    fixture.componentRef.setInput('view', {
      ...component.view(), open: true, showTournamentFields: true
    });
    fixture.componentRef.setInput('model', {
      ...component.model, capacityMin: 12, capacityMax: 20,
      tournamentGroupCapacityMin: 4, tournamentGroupCapacityMax: 6
    });
    component.ngOnChanges();
    const draft = component['draftModel']();
    expect(component['draftTournamentEstimatedGroupCountLabel']()).toBe('2 - 5');
    expect(component['canSaveCurrentModel']()).toBe(false);
    const initial = component['stagePopupModel']();
    component['changeField']('name', 'Round');
    component['changeField']('description', 'Group stage');
    expect(component['canSaveCurrentModel']()).toBe(true);
    const ready = component['stagePopupModel']();
    expect(ready).not.toBe(initial);
    component['changeField']('name', 'Round one');
    component['changeField']('capacityMax', 24);
    expect(component['stagePopupModel']()).toBe(ready);
    expect(component['draftTournamentEstimatedGroupCountLabel']()).toBe('2 - 6');
    expect(draft.capacityMax).toBe(20);
    component['changeField']('name', '  ');
    expect(component['canSaveCurrentModel']()).toBe(false);
    expect(component['stagePopupModel']()).not.toBe(ready);
  });

  function editor(view: Partial<EventSubeventStageFormPopupView> = {}) {
    const fixture = TestBed.createComponent(EventSubeventStageFormPopupComponent);
    const component = fixture.componentInstance;
    const save = vi.fn();
    const cancelled = vi.fn();
    component.save.subscribe(save);
    component.cancelled.subscribe(cancelled);
    fixture.componentRef.setInput('view', { ...component.view(), open: true, showOptionalToggle: true, ...view });
    component.ngOnChanges();
    const click = new Event('click');
    type Selection = Parameters<typeof component['onStageFormMenuSelect']>[0];
    const select = (item: Selection['item']) => component['onStageFormMenuSelect']({
      id: item.id, context: item.context, item, sourceEvent: click
    });
    function header(context: Selection['context']) {
      const id = context?.menu === 'save' ? 'subevent-save' : 'subevent-mode';
      component['stagePopupModel']().onMenuSelect!({
        control: { id, kind: 'menu' }, itemSelect: { id, context, item: { id, context }, sourceEvent: click }
      });
    }
    return { component, fixture, save, cancelled, select, header, click };
  }

  it('updates optional and mandatory badges and reports cancellation without saving', () => {
    const { component, header, select, cancelled, save, click } = editor({ parentTitle: 'Event' });
    expect(component['stagePopupModel']().subtitle).toBe('Event');
    expect(component['optionalMenuTrigger']()).toMatchObject({ label: 'mandatory', icon: 'lock', palette: 'red' });
    expect(component['positionPanelClass']()).toBe('subevent-position-panel--mandatory');
    expect(component['draftModeClass']()).toBe('subevent-mode-mandatory');
    select({ id: 'unknown' });
    header(component['optionalMenuItems']()[1].context);
    expect(component['optionalMenuTrigger']()).toMatchObject({ label: 'optional', icon: 'toggle_on', palette: 'blue' });
    expect(component['positionPanelClass']()).toBe('subevent-position-panel--optional');
    expect(component['draftModeClass']()).toBe('subevent-mode-optional');
    expect(component['optionalMenuItems']().map(item => item.active)).toEqual([false, true]);
    header({ menu: 'save' });
    expect(save).not.toHaveBeenCalled();
    component['stagePopupModel']().onClose!(click);
    expect(cancelled).toHaveBeenCalledWith(click);
  });

  it('starts after the last stage, follows a changed insertion target and emits its id', () => {
    const { component, select, header, save } = editor({
      showInsertControls: true, showDuringInsertPlacement: true,
      insertOptions: [
        { id: 'a', label: 'First', description: 'Optional', icon: 'toggle_on', palette: 'blue' },
        { id: 'b', label: 'Second', description: 'Required', icon: 'lock', palette: 'red' }
      ]
    });
    expect(component['insertTargetMenuTrigger']()).toMatchObject({ label: 'Second', icon: 'lock', palette: 'red' });
    expect(component['insertPlacementMenuTrigger']()).toMatchObject({ label: 'after', palette: 'green' });
    const options = component['insertTargetMenuItems']();
    expect(options.map(item => item.active)).toEqual([false, true]);
    select(options[0]);
    expect(component['insertTargetMenuTrigger']()).toMatchObject({ label: 'First', icon: 'toggle_on', palette: 'blue' });
    const placements = component['insertPlacementMenuItems']();
    expect(placements.map(item => item.label)).toEqual(['before', 'during', 'after']);
    select(placements[0]);
    expect(component['insertPlacementMenuTrigger']()).toMatchObject({ label: 'before', palette: 'orange' });
    select(placements[1]);
    expect(component['insertPlacementMenuTrigger']()).toMatchObject({ label: 'during', icon: 'merge_type' });
    const name = document.createElement('input');
    name.value = '  Walk  ';
    component['changeField']('description', '  Details  ');
    component['syncDraftTextInput']('name', new Event('input'));
    name.addEventListener('input', e => component['syncDraftTextInput']('name', e));
    name.dispatchEvent(new Event('input'));
    expect(component['draftModel']().name).toBe('  Walk  ');
    component['changeField']('capacityMin', -2);
    component['changeField']('capacityMax', 7.5);
    component['changeField']('location', '  square ');
    header({ menu: 'save' });
    expect(save.mock.calls[0][0]).toMatchObject({
      insertPlacement: 'during', insertTargetId: 'a',
      model: { name: 'Walk', description: 'Details', location: 'square', capacityMin: 0, capacityMax: 7 }
    });
  });

  it('keeps tournament stages mandatory, sequential and independent of the input pricing', () => {
    const { component, fixture, select, header, save } = editor({
      showTournamentFields: true, showOptionalToggle: false, insertPlacement: 'during'
    });
    expect(component['draftTournamentEstimatedGroupCountLabel']()).toBe('1 - 1');
    const pricing = PricingBuilder.createDefaultPricingConfig('subevent');
    fixture.componentRef.setInput('model', {
      ...component.model, name: 'Match', description: 'Details', optional: true, pricing,
      tournamentGroupCapacityMin: 3, tournamentGroupCapacityMax: 2, tournamentAdvancePerGroup: 1,
      offsetMinutes: -3, durationMinutes: NaN
    });
    component.ngOnChanges();
    expect(component['draftInsertPlacement']()).toBe('after');
    expect(component['insertPlacementMenuItems']().map(item => item.label)).toEqual(['before', 'after']);
    expect(component['insertTargetMenuTrigger']()).toMatchObject({ label: 'event.editor.subevents.stage.select' });
    expect(component['positionPanelClass']()).toBe('subevent-position-panel--tournament');
    expect(component['tournamentLeaderboardMenuTrigger']()).toMatchObject({ label: 'Score', palette: 'blue' });
    header({ menu: 'optional', optional: true });
    header({ menu: 'insert-placement', placement: 'during' });
    expect(component['draftModel']().optional).toBe(false);
    expect(component['draftInsertPlacement']()).toBe('after');
    select(component['tournamentLeaderboardMenuItems']()[1]);
    expect(component['tournamentLeaderboardMenuTrigger']()).toMatchObject({ label: 'Fifa', icon: 'sports_soccer', palette: 'orange' });
    component.ngOnChanges();
    header({ menu: 'save' });
    const result = save.mock.calls[0][0];
    expect(result).toMatchObject({ insertTargetId: null, model: {
      optional: false, offsetMinutes: 0, durationMinutes: 60, tournamentGroupCapacityMax: 3,
      tournamentLeaderboardType: 'Fifa', tournamentAdvancePerGroup: 1
    } });
    expect(result.model.pricing).toEqual(pricing);
    expect(result.model.pricing).not.toBe(pricing);
    expect(component.model.optional).toBe(true);
  });

  it('blocks saving with invalid duration or a read-only form', () => {
    const { component, fixture, header, save } = editor();
    component['changeField']('name', 'Walk');
    component['changeField']('description', 'Details');
    component['changeField']('durationMinutes', 0);
    header({ menu: 'save' });
    expect(save).not.toHaveBeenCalled();
    component['changeField']('durationMinutes', 15);
    fixture.componentRef.setInput('view', { ...component.view(), readOnly: true });
    component.ngOnChanges();
    expect(component['stagePopupModel']().headerControls?.map(control => control.id)).toEqual(['subevent-mode']);
    header({ menu: 'save' });
    expect(save).not.toHaveBeenCalled();
  });
});
