import { UiDateUtils, type SmartListCalendarBadgeColors } from '@fssrepository/myscoutee-components';

import type { SubEventsSlotDTO } from '../../../core/contracts/common/activity.interface';
import type { SubEventDTO } from '../../../core/contracts/events/event.interface';
import { EventSubeventRuntimeInfoCardConverter, type EventSubeventRuntimeInfoCardConverterOptions } from './event-subevent-runtime-info-card.converter';

export interface EventSubeventsSlotModel {
  calendarCount?: number;
  id: string;
  title: string;
  subtitle: string;
  startAt: string | null;
  endAt: string | null;
  tone: 'blue';
  startMs: number;
  calendarIndex: number;
  isSlot: boolean;
  slot: SubEventsSlotDTO;
  items: SubEventDTO[];
}

export class EventSubeventsSlotConverter {
  static calendarColorKey(
    model: EventSubeventsSlotModel,
    options: EventSubeventRuntimeInfoCardConverterOptions
  ): string {
    const item = model.items[model.calendarIndex];
    return item ? EventSubeventRuntimeInfoCardConverter.statusBadge(item, options)?.tone ?? model.tone : model.tone;
  }

  static readonly calendarColors: Readonly<Record<string, SmartListCalendarBadgeColors>> = {
    'stage-active': {badgeTone: 'stage-active'}, 'stage-blocked': {badgeTone: 'stage-blocked'},
    'stage-start': {badgeTone: 'stage-start'}, 'stage-review': {badgeTone: 'stage-review'},
    'stage-scheduled': {badgeTone: 'stage-scheduled'}, 'stage-finalized': {badgeTone: 'stage-finalized'},
    'stage-suspended': {badgeTone: 'stage-suspended'}, public: {badgeTone: 'public'}, blocked: {badgeTone: 'blocked'},
    blue: {surfaceTone: 'subevent-light', accentHue: 215}
  };

  static convertList(
    slots: readonly SubEventsSlotDTO[],
    order?: string
  ): EventSubeventsSlotModel[] {
    const direction = order?.trim().toLowerCase() === 'past' ? -1 : 1;
    return slots.map((slot, index) => this.convert(slot, index))
      .sort((left, right) => direction * (left.startMs - right.startMs) || left.id.localeCompare(right.id));
  }

  static convert(slot: SubEventsSlotDTO, index: number): EventSubeventsSlotModel {
    const id = `${slot.id ?? ''}`.trim() || `${slot.parentEventId ?? 'event'}:${index}`;
    const items = Array.isArray(slot.subEventItems) ? slot.subEventItems : [];
    const firstItem = items[0];
    const isSlot = Boolean(slot.slotSourceId?.trim() || slot.slotTemplateId?.trim());
    const currentStage = slot.currentStage;
    const title = currentStage?.name
      ? `${currentStage.name} · ${currentStage.stageNumber}/${currentStage.totalStages}`
      : EventSubeventRuntimeInfoCardConverter.isMainEventRuntime(firstItem)
        ? 'Event'
        : isSlot ? `Slot ${index + 1}` : 'Sub events';
    const startAt = slot.startAt?.trim() || firstItem?.startAt || null;
    return {
      id,
      title,
      subtitle: slot.timeframe?.trim()
        || UiDateUtils.dateTimeRangeLabel(slot.startAt ?? firstItem?.startAt, slot.endAt ?? firstItem?.endAt, ''),
      startAt,
      startMs: UiDateUtils.parseDate(startAt)?.getTime() ?? Number.POSITIVE_INFINITY,
      endAt: slot.endAt?.trim() || firstItem?.endAt || slot.startAt || null,
      tone: 'blue',
      calendarIndex: this.calendarIndex(slot, items),
      isSlot,
      slot,
      items
    };
  }

  // Calendar pages can outlive the active popup index. Resolve a mixed or filtered
  // slot once when it arrives, never while rendering its individual calendar cells.
  private static calendarIndex(slot: SubEventsSlotDTO, items: SubEventDTO[]): number {
    const current = slot.currentStage;
    if (!current) return items.length === 1 ? 0 : -1;
    const index = current.stageNumber - 1;
    return items[index]?.id === current.id ? index : items.findIndex(item => item.id === current.id);
  }

  static slotOwnerId(model: EventSubeventsSlotModel): string {
    return `${model.slot.slotSourceId ?? model.slot.parentEventId ?? ''}`.trim();
  }

  static itemKey(model: EventSubeventsSlotModel, item: SubEventDTO, index = 0): string {
    const itemId = `${item.id ?? ''}`.trim() || `subevent-${index + 1}`;
    return `${model.id}:${itemId}`;
  }

  static headerLabel(model: EventSubeventsSlotModel): string {
    const title = model.title.trim();
    const subtitle = model.subtitle.trim();
    return subtitle ? `${title} - ${subtitle}` : title;
  }
}
