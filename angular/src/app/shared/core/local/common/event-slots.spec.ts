import type { ActivityEventRecord } from '../../contracts/common/activity.interface';
import type { EventSlotTemplateDTO } from '../../contracts/events/event.interface';
import { generatedSlotSourceId, mapEventSlots } from './event-slots';

describe('Local event slots', () => {
  const start = new Date(2030, 1, 1, 8);
  const end = new Date(2030, 1, 3, 17);
  const parent = { id: 'course', subEventsEnabled: true } as ActivityEventRecord;
  const display = (template: EventSlotTemplateDTO, from: Date, until: Date) => ({
    id: generatedSlotSourceId(parent.id, template.id, from),
    minutes: (until.getTime() - from.getTime()) / 60_000
  });

  it('handles a missing schedule and keeps the main-event duration specific to the calendar', () => {
    expect(mapEventSlots(parent, start, end, { start, end }, display)).toEqual([]);
    const course = { ...parent, slotTemplates: [{ id: 'first', startAt: start.toISOString() }] };
    const id = 'course:slot:first:' + start.toISOString();
    expect(mapEventSlots(course, start, end, { start, end }, display)).toEqual([{ id, minutes: 0 }]);
    expect(mapEventSlots(course, start, end, { start, end }, display, () => 55)).toEqual([{ id, minutes: 55 }]);
  });

  it('applies local overrides to the anchor day and retains a replacement at the query boundary', () => {
    const first = new Date(2030, 1, 1, 10);
    const replacement = new Date(2030, 1, 2, 12);
    const course = { ...parent, frequency: 'Daily', slotTemplates: [
      { id: 'special', startAt: replacement.toISOString(), overrideDate: '2030-02-02' },
      { id: 'regular', startAt: first.toISOString() },
      { id: 'closed', startAt: end.toISOString(), overrideDate: '2030-02-03', closed: true }
    ] };
    const visible = mapEventSlots(course, start, end, { start, end: replacement }, display);
    expect(visible.map(slot => slot.id)).toEqual([
      'course:slot:regular:' + first.toISOString(), 'course:slot:special:' + replacement.toISOString()
    ]);
    expect(mapEventSlots(course, start, end, { start: new Date(2030, 1, 2, 13), end }, display)).toEqual([]);
  });
});
