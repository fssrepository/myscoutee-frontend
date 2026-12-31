import { describe, expect, it } from 'vitest';
import { EventSubeventsSlotConverter } from './event-subevents-slot.converter';
import { EventSubeventRuntimeInfoCardConverter } from './event-subevent-runtime-info-card.converter';
import type { SubEventsSlotDTO } from '../../../core/contracts/common/activity.interface';

describe('Subevents slot current-stage presentation', () => {
  it.each([
    ['A', 'stage-active'],
    ['RS', 'stage-scheduled'],
    ['S', 'stage-suspended'],
    ['SR', 'stage-review'],
    ['F', 'stage-finalized']
  ])('uses the slot current stage and the same %s status tone as its daily card', (status, tone) => {
    const current = {
      id: 'finals',
      name: 'Finals',
      stageStatus: status,
      startAt: status === 'RS' ? '2099-01-01T10:00:00Z' : '2020-01-01T10:00:00Z',
      endAt: '2099-01-01T12:00:00Z',
      tournamentLeaderboardType: 'Score',
      optional: false
    };
    const slot = {
      id: 'slot',
      parentEventId: 'event',
      currentStage: {
        id: 'finals',
        name: 'Finals',
        stageNumber: 2,
        totalStages: 2,
        status
      },
      subEventItems: [{ ...current, id: 'qualifiers', name: 'Qualifiers', stageStatus: 'F' }, current]
    } as SubEventsSlotDTO;
    const model = EventSubeventsSlotConverter.convert(slot, 0);
    expect(model.title).toBe('Finals · 2/2');
    expect(EventSubeventsSlotConverter.headerLabel(model)).toContain('Finals · 2/2');
    const color = EventSubeventsSlotConverter.calendarColorKey(model, { mode: 'Tournament' });
    expect(color).toBe(tone);
    expect(EventSubeventsSlotConverter.calendarColors[color].badgeTone).toBe(
      EventSubeventRuntimeInfoCardConverter.convert(slot.subEventItems[1], { mode: 'Tournament' }).mediaEnd
        ?.tone
    );
  });
});

describe('Slot order and card identities', () => {
  const converter = EventSubeventsSlotConverter;
  const from = (id: string, startAt?: string) =>
    ({ id, parentEventId: 'event', startAt, subEventItems: [] }) as SubEventsSlotDTO;
  it('orders upcoming and past slots by time with a stable id tie-breaker, including missing dates', () => {
    const slots = [
      from('z'),
      from('y'),
      from('b', '2026-03-01'),
      from('a', '2026-03-01'),
      from('c', '2026-04-02')
    ];
    expect(converter.convertList(slots).map(row => row.id)).toEqual(['a', 'b', 'c', 'y', 'z']);
    expect(converter.convertList(slots, 'past').map(row => row.id)).toEqual([
      'y',
      'z',
      'c',
      'a',
      'b'
    ]);
    expect(slots[0].id).toBe('z');
  });
  it('keeps generated, flat and main-event labels, owner ids and keys distinct', () => {
    const generated = converter.convert(
      { ...from('', '2026-07-14'), slotSourceId: ' owner ', timeframe: ' Morning ' },
      2
    );
    expect(generated).toMatchObject({ title: 'Slot 3', id: 'event:2', endAt: '2026-07-14', isSlot: true });
    expect(converter.slotOwnerId(generated)).toBe('owner');
    expect(converter.headerLabel(generated)).toBe('Slot 3 - Morning');
    expect(converter.itemKey(generated, {} as any)).toBe('event:2:subevent-1');
    const main = {
      id: 'match',
      runtimeKind: 'MAIN_EVENT',
      startAt: '2026-01-03T10:00',
      endAt: '2026-01-03T12:00'
    } as any;
    const event = converter.convert({ ...from('x'), subEventItems: [main] }, 0);
    expect(event).toMatchObject({ title: 'Event', startAt: main.startAt, endAt: main.endAt });
    expect(converter.itemKey(event, main, 3)).toBe('x:match');
    expect(converter.slotOwnerId(event)).toBe('event');
    const flat = converter.convert({} as SubEventsSlotDTO, 1);
    expect(flat).toMatchObject({ id: 'event:1', items: [], startAt: null, endAt: null, isSlot: false });
    expect(converter.slotOwnerId(flat)).toBe('');
    expect(converter.headerLabel(flat)).toBe('Sub events');
    expect(converter.convert({ ...from('slot'), slotTemplateId: 'detail' }, 0).title).toBe('Slot 1');
  });

  it('uses the single card status, including reopened scores, or the slot colour without a status', () => {
    const stage = { id: 'one', stageStatus: 'SR', stageStatusReason: 'scores-reopened' };
    const model = converter.convert({ ...from('one'), subEventItems: [stage as any] }, 0);
    expect(converter.calendarColorKey(model, { nowMs: 1 })).toBe('stage-start');
    stage.stageStatus = '';
    expect(converter.calendarColorKey(model, { mode: 'Tournament' })).toBe('blue');
    stage.stageStatus = 'A';
    expect(converter.calendarColorKey(model, { mode: 'Tournament' })).toBe('stage-active');
  });
});
