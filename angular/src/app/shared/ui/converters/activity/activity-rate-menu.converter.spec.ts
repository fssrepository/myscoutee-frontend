import { describe, expect, it } from 'vitest';
import { ActivityRateMenuConverter, ActivityRateMenuSelectionConverter } from './activity-rate-menu.converter';
import { activityPrimaryMenu } from './activity-primary-menu.converter';
import { EventModeMenuConverter } from '../event/event-mode-menu.converter';

describe('Activity menus', () => {
  it('uses the row score and keeps a selection tied to its source row', () => {
    expect(ActivityRateMenuConverter.convert(null)).toEqual([]);
    const [item] = ActivityRateMenuConverter.convert({
      menu: 'activity-rate-card', id: 'r1', value: 3, ratingBarConfig: { value: 8, label: 'score' }
    });
    expect(item.value).toBe(3);
    expect(item.rateConfig).toEqual({ label: 'score' });
    const event = { item, id: item.id, context: item.context, sourceEvent: new Event('click'), value: '4' };
    const convert = ActivityRateMenuSelectionConverter.convert.bind(ActivityRateMenuSelectionConverter);
    expect(convert(event)).toMatchObject({ rowId: 'r1', value: 4 });
    expect(convert({ ...event, value: 'invalid' })).toBeNull();
    expect(convert({ ...event, id: 'other' })).toBeNull();
    for (const context of [null, {}, { menu: 'activity-rate-card' }, { menu: 'activity-rate-card', subject: {} }]) {
      expect(convert({ ...event, context })).toBeNull();
    }
  });

  it('shows the corresponding badge and falls back to chats when Lite hides the current tab', () => {
    const counts = { rates: 0, chats: 110, events: 0, assets: 5 };
    const lite = activityPrimaryMenu('assets', true, counts);
    expect(lite.trigger).toMatchObject({ label: 'chats', counter: { value: 110, max: 99 } });
    expect(lite.items).toHaveLength(2);
    expect(activityPrimaryMenu('events', false, counts).trigger).toMatchObject({ label: 'events', counter: null });
  });

  it('offers Any on the filter and concrete modes in the editor', () => {
    const trigger = EventModeMenuConverter.trigger('');
    expect(trigger).toMatchObject({ label: 'any', icon: 'category', palette: 'slate' });
    expect(EventModeMenuConverter.items('', true)[0]).toMatchObject({ id: '', checked: true });
    const options = EventModeMenuConverter.items('Tournament');
    expect(options.map(item => item.id)).toEqual(['Casual', 'Tournament', 'Mingle']);
    expect(EventModeMenuConverter.trigger('Tournament').label).toBe(options[1].label);
  });
});
