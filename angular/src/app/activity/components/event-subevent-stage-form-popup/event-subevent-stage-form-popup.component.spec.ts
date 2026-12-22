import { TestBed } from '@angular/core/testing';
import { EventSubeventStageFormPopupComponent } from './event-subevent-stage-form-popup.component';

describe('stage editor', () => {
  it('updates validity and group bounds without rebuilding the header on every keystroke', () => {
    const fixture = TestBed.createComponent(EventSubeventStageFormPopupComponent);
    const component = fixture.componentInstance;
    fixture.componentRef.setInput('view', {
      ...component.view(), open: true, timingInputMode: 'duration', showTournamentFields: true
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
});
