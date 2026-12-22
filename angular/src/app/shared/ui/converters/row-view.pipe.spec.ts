import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { RowViewPipe } from './row-view.pipe';

@Component({
  imports: [RowViewPipe],
  template: `
    @for (item of items(); track item.id) {
      @let view = item | rowView:project:group();
      <span>{{ view() }}</span>
    }
  `
})
class RowHost {
  items = signal([{ id: 1, label: 'One' }, { id: 2, label: 'Two' }]);
  group = signal('A');
  selected = signal(0);
  locale = signal('en');
  calls = 0;
  readonly project = (item: { id: number; label: string }, group: string) => {
    this.calls++;
    return [this.locale(), group, item.label, this.selected() === item.id].join('/');
  };
}

describe('RowViewPipe', () => {
  it('updates live selections and translations, reusing unchanged rows during edits and reordering', () => {
    const fixture = TestBed.createComponent(RowHost);
    const host = fixture.componentInstance;
    const render = () => {
      fixture.detectChanges();
      return Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('span')).map(node => node.textContent);
    };
    expect(render()).toEqual(['en/A/One/false', 'en/A/Two/false']);
    render();
    expect(host.calls).toBe(2);
    host.items.set([host.items()[1], { id: 1, label: 'First' }]);
    expect(render()).toEqual(['en/A/Two/false', 'en/A/First/false']);
    expect(host.calls).toBe(3);
    host.selected.set(2);
    expect(render()).toEqual(['en/A/Two/true', 'en/A/First/false']);
    host.locale.set('hu');
    expect(render()).toEqual(['hu/A/Two/true', 'hu/A/First/false']);
    host.items.set([host.items()[0]]);
    host.group.set('B');
    expect(render()).toEqual(['hu/B/Two/true']);
  });
});
