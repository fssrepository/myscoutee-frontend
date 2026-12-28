import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { InfoCardComponent } from '@fssrepository/myscoutee-components';
import { describe, expect, it, vi } from 'vitest';
import { ActivitiesEventTemplateComponent } from './activities-event-template.component';

function cardTemplate() {
  const fixture = TestBed.createComponent(ActivitiesEventTemplateComponent);
  const component = fixture.componentInstance;
  const set = (key: string, value: unknown) => {
    fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
  };
  const card = () => fixture.debugElement.query(By.directive(InfoCardComponent));
  return { component, set, card };
}

describe('activities event card', () => {
  it('updates the visible group, re-reads in-place changes on a revision and clears the card on removal', () => {
    const { card, set } = cardTemplate();
    const row = { id: 'walk', title: 'Hike', groupLabel: 'source' };
    set('row', row);
    set('groupLabel', 'Today');
    expect(card().componentInstance.card).toEqual({ ...row, groupLabel: 'Today' });
    expect(row.groupLabel).toBe('source');
    row.title = 'Hill walk';
    set('cardRevision', 2);
    expect(card().componentInstance.card.title).toBe('Hill walk');
    set('row', null);
    expect(card()).toBeNull();
  });

  it('forwards menu payloads and member clicks from the rendered card', () => {
    const { card, component, set } = cardTemplate();
    const row = { id: 'trip', title: 'Weekend' };
    set('row', row);
    const members = vi.fn();
    const menu = vi.fn();
    const action = vi.fn();
    component.mediaEndClick.subscribe(members);
    component.menuRequest.subscribe(menu);
    component.menuAction.subscribe(action);
    const request = { card: row };
    const selected = { ...request, actionId: 'shareEvent' };
    card().triggerEventHandler('mediaEndClick', new Event('click'));
    card().triggerEventHandler('menuRequest', request);
    card().triggerEventHandler('menuAction', selected);
    expect(members).toHaveBeenCalledOnce();
    expect(menu).toHaveBeenCalledWith(request);
    expect(action).toHaveBeenCalledWith(selected);
  });

  it('prefers the organizer user id, falls back to the owner, and skips anonymous cards', () => {
    const { card, component, set } = cardTemplate();
    const profile = vi.fn();
    component.profileClick.subscribe(profile);
    for (const owner of [{ ownerUserId: ' alice ', ownerId: 'other' }, { ownerId: 'bob' }, {}]) {
      set('row', { id: 'trip', title: 'Weekend', ...owner });
      card().triggerEventHandler('mediaStartClick', new Event('click'));
    }
    expect(profile.mock.calls).toEqual([[{ userId: 'alice', label: null }], [{ userId: 'bob', label: null }]]);
  });
});
