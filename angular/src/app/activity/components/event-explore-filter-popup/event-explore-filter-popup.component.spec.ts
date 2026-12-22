import { TestBed } from '@angular/core/testing';
import { EventExploreFilterPopupComponent } from './event-explore-filter-popup.component';
import type { AppMenuItemSelectEvent } from '@fssrepository/myscoutee-components';
import type { EventExploreFilterPreferences } from '../../../shared/core/contracts/common/activity.interface';

function createFilter(filters?: EventExploreFilterPreferences) {
  const fixture = TestBed.createComponent(EventExploreFilterPopupComponent);
  const component = fixture.componentInstance;
  if (filters) {
    fixture.componentRef.setInput('filters', filters);
    component.ngOnInit();
  }
  return {
    closed: component.closed,
    changeMode: (id: string) => component['selectMode']({ id } as AppMenuItemSelectEvent),
    changeFriends: () => component['toggle']({ id: 'friendsOnly' } as AppMenuItemSelectEvent),
    popupModel: component['model'],
    apply: () => component['model']().onMenuSelect!({} as never),
    cancel: () => component['model']().onClose!(new Event('close')),
    saving: (value: boolean) => fixture.componentRef.setInput('saving', value)
  };
}

describe('Explore filter draft', () => {
  it('uses a content-sized compact popup with a dim backdrop on desktop and mobile', () => {
    expect(createFilter().popupModel()).toMatchObject({
      size: 'small', height: 'auto', mobilePresentation: 'compact', backdropTone: 'dim'
    });
  });
  it('keeps edits private until the header tick is clicked, and cancels without applying', () => {
    const filters: EventExploreFilterPreferences = { friendsOnly: false, openSpotsOnly: false, mode: '', topic: '' };
    const popup = createFilter(filters);
    const results: (EventExploreFilterPreferences | null)[] = [];
    popup.closed.subscribe(value => results.push(value));
    popup.changeMode('Mingle');
    popup.changeFriends();
    expect(results).toEqual([]);
    expect(filters.mode).toBe('');
    expect(filters.friendsOnly).toBe(false);
    popup.cancel();
    expect(results).toEqual([null]);
    popup.apply();
    expect(results[1]).toEqual({ ...filters, mode: 'Mingle', friendsOnly: true });
  });

  it('prevents double submission and cancellation during a save', () => {
    const popup = createFilter({ friendsOnly: false, openSpotsOnly: false, mode: 'Tournament', topic: '' });
    let emissions = 0;
    popup.closed.subscribe(() => emissions++);
    popup.saving(true);
    popup.changeMode('Mingle');
    popup.apply();
    popup.cancel();
    expect(emissions).toBe(0);
    popup.saving(false);
    popup.closed.subscribe(value => expect(value?.mode).toBe('Tournament'));
    popup.apply();
  });
});
