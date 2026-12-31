import { normalizeSlotOverrideDate, UiDateUtils } from '@fssrepository/myscoutee-components';
import { ActivityEventDetailDTO, type ActivityEventRecord, type SubEventDefinitionDTO } from '../../contracts/common/activity.interface';
import type { EventSlotTemplateDTO } from '../../contracts/events/event.interface';

export function generatedSlotSourceId(parentId: string, templateId: string, start: Date): string {
  return `${parentId}:slot:${templateId}:${start.toISOString()}`;
}

// All local projections put ordinary occurrences before replacements, regardless of template order.
// A closed override still suppresses the ordinary occurrence on that date.
export function mapEventSlots<T>(
  parent: ActivityEventRecord,
  parentStart: Date,
  parentEnd: Date,
  horizon: { start: Date; end: Date },
  project: (template: EventSlotTemplateDTO, start: Date, end: Date, definitions: SubEventDefinitionDTO[]) => T,
  mainEventDuration?: (start: Date) => number
): T[] {
  const ordinary: EventSlotTemplateDTO[] = [];
  const replacements: EventSlotTemplateDTO[] = [];
  const overrideDates = new Set<string>();
  for (const template of parent.slotTemplates ?? []) {
    const raw = template.overrideDate?.trim();
    const date = raw && normalizeSlotOverrideDate(raw.includes('T') ? raw : `${raw}T00:00`);
    if (date) overrideDates.add(date);
    if (template.closed) continue;
    if (date) replacements.push(template);
    else ordinary.push(template);
  }

  const result: T[] = [];
  for (const group of [ordinary, replacements]) {
    const override = group === replacements;
    for (const template of group) {
      const first = UiDateUtils.parseDate(template.startAt);
      if (!first) continue;
      const starts = override
        ? [first]
        : ActivityEventDetailDTO.generateSlotOccurrenceStarts(parent.frequency ?? 'One-time', first, horizon.start, horizon.end);
      if (override && (first < horizon.start || first > horizon.end)) continue;

      // The list can display a main event with no stages. Stored records use the enabled stages only.
      let definitions: SubEventDefinitionDTO[] = [];
      if (parent.subEventsEnabled === true || mainEventDuration) {
        definitions = ActivityEventDetailDTO.normalizeSubEventDefinitions(template.subEventDefinitions ?? []);
        if (!definitions.length) definitions = ActivityEventDetailDTO.normalizeSubEventDefinitions(parent.subEventDefinitions ?? []);
      }
      const minutes = ActivityEventDetailDTO.subEventDefinitionTimeline(definitions)
        .reduce((max, entry) => Math.max(max, entry.startOffsetMinutes + entry.durationMinutes), 0);
      const duration = minutes || mainEventDuration?.(first) || 0;
      const offset = first.getTime() - parentStart.getTime();
      for (const start of starts) {
        if (!override && overrideDates.size && overrideDates.has(UiDateUtils.toIsoDate(new Date(start.getTime() - offset)))) continue;
        const end = new Date(start.getTime() + duration * 60_000);
        if (start >= parentStart && end <= parentEnd) result.push(project(template, start, end, definitions));
      }
    }
  }
  return result;
}
