import { describe, expect, it, vi } from 'vitest';
import { SimpleChange } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HomeGameFilterPopupComponent } from './home-game-filter-popup.component';
import { createInitialGameFilter, GameFilterMenuKind } from '../../shared/home-game-filter.shared';
import { APP_STATIC_DATA } from '../../../shared/core/common/app-static-data';
import { ProfileFormFlowConverter } from '../../../shared/ui/converters/profile/profile-form-flow.converter';
import { FORM_FLOW_CONTROLS, type FormFlowMenuControlConfig } from '@fssrepository/myscoutee-components';
import { GameTypeInputComponent } from '../game-type-input/game-type-input.component';

class Filter extends HomeGameFilterPopupComponent {
  model(kind: GameFilterMenuKind | 'campaignKind' | 'campaignCategory') { return this.menus[kind].model; }
  trigger(kind: 'campaignKind' | 'campaignCategory') { return this.menus[kind].trigger; }
  searchable(kind: GameFilterMenuKind) { return this.menus[kind].searchable; }
  ready() { this.preparing.set(false); }
  select = this.onGameFilterMenuSelect.bind(this);
  draft() { return this.filterDraft; }
  applyFilter() { this.apply(); }
  layout() { return this.gameFilterPopupModel(); }
}
function popup(children: string[] = [], work = false) {
  const component = TestBed.runInInjectionContext(() => new Filter());
  component.ready();
  component.context = { work, filter: { ...createInitialGameFilter(), children } };
  component.ngOnChanges({ context: new SimpleChange(null, component.context, true) });
  return component;
}
it('applies one Work choice per field and keeps the saved Dating filters', () => {
  const component = popup(['Yes'], true);
  expect(component.layout().title).toBe('home.filters');
  expect(popup().layout().title).toBe('game.filters');
  const closed = vi.fn();
  component.closed.subscribe(closed);
  for (const [kind, initial, next] of [
    ['campaignKind', 'both', 'business'], ['campaignCategory', 'all', 'technology']
  ] as const) {
    const choices = () => component.model(kind).groups![0].items!;
    const checked = () => choices().filter(item => item.checked).map(item => item.id);
    expect(component.model(kind).summary).toMatchObject({ maxLabels: 1 });
    expect(checked()).toEqual([initial]);
    expect(component.trigger(kind)).toMatchObject({ palette: 'teal', icon: kind === 'campaignKind' ? 'handshake' : 'category' });
    const item = choices().find(option => option.id === next)!;
    component.select({ sourceEvent: new Event('click'), item, id: item.id, context: item.context, value: item.value, action: 'select' });
    expect(checked()).toEqual([next]);
    expect(component.trigger(kind)).toMatchObject({ palette: item.palette, icon: item.icon });
  }
  expect(closed).not.toHaveBeenCalled();
  expect(component.context!.filter.campaignKind).toBeUndefined();
  component.applyFilter();
  expect(closed).toHaveBeenCalledWith(expect.objectContaining({
    campaignKind: 'business', campaignCategory: 'technology', children: ['Yes']
  }));
});

const fields: [GameFilterMenuKind, string][] = [
  ['interests', 'interests'], ['values', 'values'], ['physiques', 'physique'], ['languages', 'languages'],
  ['genders', 'gender'], ['smoking', 'smoking'], ['drinking', 'drinking'], ['workout', 'workout'],
  ['pets', 'pets'], ['familyPlans', 'familyPlans'], ['children', 'children'], ['loveStyles', 'loveStyle'],
  ['communicationStyles', 'communicationStyle'], ['sexualOrientations', 'sexualOrientation'], ['religions', 'religion']
];
describe('profile filter catalogs with an empty result set', () => {
  it.each(fields)('%s keeps every profile editor choice, label, icon and palette as a multi-select', (kind, id) => {
    const field = ProfileFormFlowConverter.convert(null).steps.flatMap(step => step.controls ?? []).find(item => item.id === id)!;
    const config = field.config as FormFlowMenuControlConfig;
    const source = config.items ?? config.model!.groups!.flatMap(group => group.items ?? []);
    const model = popup().model(kind);
    const items = model.groups!.flatMap(group => group.items ?? []);
    expect(items).toHaveLength(source.length);
    for (const item of source) {
      expect(items.find(candidate => candidate.value === item.value)).toMatchObject({
        value: item.value, label: item.label, icon: item.icon, palette: item.palette,
        kind: 'checkbox', disabled: false, closeOnSelect: false
      });
    }
    expect(model.maxSelected).toBeNull();
  });
  it('always offers all 12 zodiac signs and all 8 impression traits', () => {
    const component = popup();
    expect(component.model('horoscopes').groups!.flatMap(group => group.items!)).toHaveLength(12);
    expect(component.model('traitLabels').groups!.flatMap(group => group.items!).map(item => item.value))
      .toEqual(APP_STATIC_DATA.personalityTraitCatalog.map(trait => trait.label));
  });
  it('retains grouped long lists and searches only interests, values and languages', () => {
    const component = popup();
    for (const kind of ['interests', 'values', 'languages'] as const) {
      expect(component.model(kind).groups!.length).toBeGreaterThan(1);
      expect(component.searchable(kind)).toBe(true);
    }
    for (const kind of [...fields.map(([kind]) => kind), 'horoscopes', 'traitLabels'] as GameFilterMenuKind[]) {
      if (!['interests', 'values', 'languages'].includes(kind)) expect(component.searchable(kind)).toBe(false);
    }
  });
  it('keeps stored choices and menu identities separate from translated labels', () => {
    const component = popup();
    const options = component.model('values').groups!.flatMap(group => group.items ?? []);
    expect(options.find(item => item.value === 'Long-term partnership')).toMatchObject({
      label: 'long.term.partnership', value: 'Long-term partnership'
    });
    const traits = component.model('traitLabels').groups!.flatMap(group => group.items ?? []);
    expect(traits.find(item => item.value === 'Social Charmer')).toMatchObject({
      label: 'social.charmer', value: 'Social Charmer'
    });
  });
  it('toggles and removes old lowercase values without duplicate selection and retains custom saved values', () => {
    const component = popup(['yes', 'custom']);
    const sibling = component.model('languages');
    const before = component.model('children');
    let item = component.model('children').groups![0].items!.find(item => item.value === 'Yes')!;
    expect(item.checked).toBe(true);
    component.select({ sourceEvent: new Event('click'), item, id: item.id, context: item.context, value: item.value, action: 'select' });
    expect(component.draft().children).toEqual(['custom']);
    expect(component.model('languages')).toBe(sibling);
    expect(component.model('children')).not.toBe(before);
    item = component.model('children').groups![0].items!.find(item => item.value === 'custom')!;
    component.select({ sourceEvent: new Event('click'), item, id: item.id, context: item.context, value: item.value, action: 'remove' });
    expect(component.draft().children).toEqual([]);
  });
});

describe('Home filter interaction', () => {
  it('provides Game Type with the popup even without the application control registry', async () => {
    const fixture = TestBed.createComponent(HomeGameFilterPopupComponent);
    const controls = fixture.debugElement.injector.get(FORM_FLOW_CONTROLS);
    expect(await controls.renderers['game-type'].load()).toBe(GameTypeInputComponent);
  });

  it('moves the opposite thumb when a range crosses and keeps the selected game type', () => {
    const component = popup();
    const gameType = { pair: true, friends: true, people: [] };
    component.context = { ...component.context!, gameType };
    component.ngOnChanges({ context: new SimpleChange(null, component.context, false) });
    component['onAgeMinChange'](24);
    component['onAgeMaxChange'](50);
    component['onHeightMinChange'](155);
    component['onHeightMaxChange'](190);
    expect(component.draft()).toMatchObject({ ageMin: 24, ageMax: 50, heightMinCm: 155, heightMaxCm: 190 });
    component['onAgeMinChange'](51);
    component['onHeightMinChange'](192);
    expect(component.draft()).toMatchObject({ ageMax: 51, heightMaxCm: 192 });
    component['onAgeMaxChange'](29);
    component['onHeightMaxChange'](170);
    const closed = vi.fn();
    component.closed.subscribe(closed);
    const control = component.layout().headerControls![0];
    if (!('kind' in control) || control.kind !== 'menu') throw Error('Missing filter menu');
    const item = control.items![0];
    component.layout().onMenuSelect!({ control, itemSelect: {
      id: item.id, item, context: item.context, sourceEvent: new Event('click'), action: 'select'
    } });
    expect(closed).toHaveBeenCalledWith(expect.objectContaining({
      ageMin: 29, ageMax: 29, heightMinCm: 170, heightMaxCm: 170, gameType
    }));
    component.ngOnDestroy();
  });

  it('ignores empty actions and toggles a choice without altering the input', () => {
    const component = popup();
    const event = { id: 'value', item: { id: 'value' }, sourceEvent: new Event('click'), action: 'select' as const };
    component.select(event);
    component.select({ ...event, context: { kind: 'children', value: '  ' } });
    expect(component.draft().children).toEqual([]);
    component.select({ ...event, context: { kind: 'children', value: ' Yes ' } });
    expect(component.draft().children).toEqual(['Yes']);
    expect(component.context!.filter.children).toEqual([]);
    component['removeFilterMenuValue']('children', 'YES');
    expect(component.draft().children).toEqual([]);
  });

  it('does not close a picker, a profile or a pending save on Escape', () => {
    const activityInvitePopup = vi.fn();
    const profileViewOpen = vi.fn();
    const fixture = TestBed.createComponent(HomeGameFilterPopupComponent);
    const component = fixture.componentInstance;
    Object.assign(component, { picker: { activityInvitePopup }, profiles: { profileViewOpen } });
    const close = vi.fn();
    component.closed.subscribe(close);
    const escape = () => {
      const event = new Event('keydown', { cancelable: true });
      component['onEscapePressed'](event);
      return event;
    };
    component.ngOnChanges({});
    component['apply']();
    activityInvitePopup.mockReturnValueOnce(true);
    expect(escape().defaultPrevented).toBe(false);
    profileViewOpen.mockReturnValueOnce(true);
    expect(escape().defaultPrevented).toBe(false);
    fixture.componentRef.setInput('saving', true);
    expect(component['gameFilterPopupModel']()).toMatchObject({ closeOnBackdrop: false, headerControls: [
      { items: [{ ariaLabel: 'saving.filters', disabled: true, progress: { state: 'loading' } }] }
    ] });
    component['apply']();
    component['gameFilterPopupModel']().onClose!(new Event('click'));
    expect(close).not.toHaveBeenCalled();
    fixture.componentRef.setInput('saving', false);
    const handled = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    window.dispatchEvent(handled);
    expect(handled.defaultPrevented).toBe(true);
    component['onEscapePressed'](handled);
    expect(close.mock.calls).toEqual([[null]]);
    fixture.destroy();
  });

  it('prepares menus after paint and releases the guide if the popup is dismissed while preparing', () => {
    vi.useFakeTimers();
    try {
      const component = TestBed.runInInjectionContext(() => new Filter());
      component.context = { filter: createInitialGameFilter() };
      const change = { context: new SimpleChange(null, component.context, true) };
      component.ngOnChanges(change);
      component.ngAfterViewInit();
      vi.runAllTimers();
      expect(component.model('languages').groups).toHaveLength(2);
      component.ngOnDestroy();
      const dismissed = TestBed.runInInjectionContext(() => new Filter());
      dismissed.context = component.context;
      dismissed.ngOnChanges(change);
      dismissed.ngAfterViewInit();
      dismissed.context = null;
      dismissed.ngOnChanges({ context: new SimpleChange(component.context, null, false) });
      vi.runAllTimers();
      expect(dismissed['menus']).toEqual({});
      dismissed.ngOnDestroy();
      const cancelled = TestBed.runInInjectionContext(() => new Filter());
      cancelled.ngAfterViewInit();
      cancelled.ngOnDestroy();
      vi.runAllTimers();
      expect(cancelled['preparing']()).toBe(true);
    } finally { vi.useRealTimers(); }
  });
});

it('keeps ID-only options and tolerates catalog sections without items', () => {
  const convert = vi.spyOn(ProfileFormFlowConverter, 'convert');
  const model = ProfileFormFlowConverter.convert(null);
  const fields = model.steps.flatMap(step => step.controls);
  for (const id of ['languages', 'children']) {
    const field = fields.find(control => control.id === id)!;
    const config = field.config as FormFlowMenuControlConfig;
    field.config = { ...config, model: { groups: [{ id: 'empty' }, { id: 'other', items: [{ id: 'other' }] }] } };
  }
  convert.mockReturnValueOnce(model);
  try {
    const component = popup(['other']);
    expect(component.model('children').groups![0].items).toEqual([]);
    expect(component.model('children').groups![1].items).toMatchObject([{ value: 'other', checked: true }]);
    expect(component.model('languages').groups!.flatMap(group => group.items)).toMatchObject([{ value: 'other' }]);
    component.ngOnDestroy();
  } finally { convert.mockRestore(); }
});

it('renders the Work popup from the context input and removes it when closed', async () => {
  const fixture = TestBed.createComponent(HomeGameFilterPopupComponent);
  fixture.detectChanges();
  expect(fixture.nativeElement.querySelector('app-popup')).toBeNull();
  fixture.componentRef.setInput('context', { work: true, filter: createInitialGameFilter() });
  fixture.detectChanges();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.game-filter-menu-field')).toHaveLength(2);
  });
  fixture.componentRef.setInput('context', null);
  fixture.detectChanges();
  expect(fixture.nativeElement.querySelector('app-popup')).toBeNull();
  fixture.destroy();
});
