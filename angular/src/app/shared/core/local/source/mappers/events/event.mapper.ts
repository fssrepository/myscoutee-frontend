import { lastBeforeTime } from '../../../common/record-collection';
import { isGeneratedSlotRecord } from '../../repositories/events/event-record-index';
import { generatedSlotSourceId, mapEventSlots } from '../../../common/event-slots';
import { normalizeScheduleFrequency, UiDateUtils } from '@fssrepository/myscoutee-components';

import { normalizeImageDetails } from '../../../../contracts/media/image-gallery.interface';
import type { DtoListMapper, DtoMapper } from '@fssrepository/myscoutee-base/app/shared/core/local/source/mappers/common/mapper.types';
import { ActivityUtils } from '../../../../base/activity-utils';
import { PricingBuilder } from '../../../../base/builders';
import {
  ActivityEventDetailDTO,
  type ActivityEventDTO,
  type ActivityEventRecord,
  type ActivityEventPageResultDTO,
  type ActivityEventSubEventsQueryDTO,
  type ActivityEventSubEventsCalendarCellDTO,
  type ActivitySubEventStageRuntimeStateDTO,
  type ActivitySubEventStageRuntimeStateRefDTO,
  type ActivitySubEventResourceStateDTO,
  type SubEventDefinitionDTO,
  type SubEventsSlotDTO
} from '../../../../contracts/common/activity.interface';
import * as AppConstants from '../../../../common/workspace-constants';
import type * as EventContracts from '../../../../contracts/events/event.interface';
import type { LocationCoordinates } from '../../../../contracts/accounts/workspace-user.interface';
import {
  tournamentCurrentStageFromSubEvents,
  tournamentGroupCountForIncoming
} from '../../../../common/tournament-group-count';

export interface SubEventResourceLookup {
  ownerId: string;
  subEventId: string;
  assetOwnerUserId: string;
}

export interface SubEventStateLookups {
  resourceLookups: SubEventResourceLookup[];
  stageRuntimeLookups: ActivitySubEventStageRuntimeStateRefDTO[];
}

export interface SubEventResourceMetric {
  accepted: number;
  pending: number;
}

interface CalendarInterval {
  index: number;
  time: number;
  end: number;
  starts: number;
  ends: number;
  lastDetailed: number;
}

interface SlotStage {
  item: SubEventDefinitionDTO;
  startOffsetMinutes: number;
  durationMinutes: number;
  groupsCount: number;
}

interface SubEventsSlotSource {
  id: string;
  parentEventId: string;
  slotSourceId: string | null;
  slotTemplateId: string | null;
  title: string | null;
  timeframe: string | null;
  startAt: string | null;
  endAt: string | null;
  definitions: SubEventDefinitionDTO[];
}

export class LocalActivityEventsMapper {
  static toDto(record: ActivityEventRecord): ActivityEventDTO {
    return {
      id: record.id,
      cancelled: record.cancelled,
      cancellationRefundsPending: record.cancellationRefundsPending,
      canCancelForFullRefund: record.canCancelForFullRefund,
      userId: record.userId,
      type: record.type,
      status: record.status,
      moderationStatus: record.moderationStatus,
      statusBeforeSuppression: record.statusBeforeSuppression ?? null,
      trashedAtIso: record.trashedAtIso ?? null,
      adminIds: [...(record.adminIds ?? [])],
      title: record.title,
      subtitle: record.subtitle,
      timeframe: record.timeframe,
      inviter: record.inviter ?? null,
      activity: LocalActivityEventsMapper.aggregateRuntimeActivity(record),
      creatorUserId: record.creatorUserId,
      creatorName: record.creatorName,
      creatorInitials: record.creatorInitials,
      creatorCity: record.creatorCity,
      campaignId: record.campaignId ?? null,
      sourceLink: record.sourceLink ?? '',
      organizerUserId: record.organizerUserId ?? record.creatorUserId,
      visibility: record.visibility,
      startAtIso: record.startAtIso,
      endAtIso: record.endAtIso,
      distanceKm: record.distanceKm,
      imageUrl: record.imageUrl,
      location: record.location,
      capacityTotal: record.capacityTotal,
      full: record.full === true,
      capacityMin: record.capacityMin,
      capacityMax: record.capacityMax,
      eventType: record.eventType,
      mode: ActivityEventDetailDTO.normalizeMode(record.mode),
      currentStage: record.currentStage ? { ...record.currentStage } : null,
      ticketing: record.ticketing === true,
      pricing: record.pricing ? PricingBuilder.clonePricingConfig(record.pricing) : record.pricing,
      policiesEnabled: record.policiesEnabled === true,
      policies: (record.policies ?? []).map(item => ({ ...item })),
      slotsEnabled: record.slotsEnabled === true,
      slotTemplates: (record.slotTemplates ?? []).map(item => ({
        ...item,
        subEventDefinitions: (item.subEventDefinitions ?? []).map(definition => ({
          ...definition,
          pricing: definition.pricing
            ? PricingBuilder.clonePricingConfig(definition.pricing)
            : definition.pricing
        }))
      })),
      nextSlot: record.nextSlot ? { ...record.nextSlot } : null,
      upcomingSlots: (record.upcomingSlots ?? []).map(item => ({ ...item })),
      subEventsEnabled: record.subEventsEnabled !== false,
      subEventDefinitions: (record.subEventDefinitions ?? []).map(item => ({
        ...item,
        pricing: item.pricing ? PricingBuilder.clonePricingConfig(item.pricing) : item.pricing
      })),
      subEvents: (record.subEvents ?? []).map(item => ({
        ...item,
        pricing: item.pricing ? PricingBuilder.clonePricingConfig(item.pricing) : item.pricing
      })),
      acceptedMembers: record.acceptedMembers,
      pendingMembers: record.pendingMembers,
      acceptedMemberUserIds: [...(record.acceptedMemberUserIds ?? [])],
      pendingMemberUserIds: [...(record.pendingMemberUserIds ?? [])],
      invitedMemberUserIds: [...(record.invitedMemberUserIds ?? [])],
      pendingRequestMemberUserIds: [...(record.pendingRequestMemberUserIds ?? [])],
      pendingReason: record.pendingReason,
      approvalRequired: record.approvalRequired === true,
      paymentDeadlineHours: record.paymentDeadlineHours ?? 4,
      paymentDeadlineEnabled: record.paymentDeadlineEnabled ?? true,
      checkoutResultState: null,
      watched: record.watched === true,
      boost: record.boost
    };
  }

  static toDtoList(records: readonly ActivityEventRecord[]): ActivityEventDTO[] {
    return records.map(record => this.toDto(record));
  }

  static toDtoPage(page: {
    records: readonly ActivityEventRecord[];
    total: number;
    nextCursor?: string | null;
  }): ActivityEventPageResultDTO {
    return {
      items: this.toDtoList(page.records),
      total: page.total,
      nextCursor: page.nextCursor
    };
  }

  static toSubEventsSlots(
    parentEventId: string,
    parentRecord: ActivityEventRecord,
    query?: ActivityEventSubEventsQueryDTO | null,
    targetId?: string
  ): SubEventsSlotDTO[] {
    if (!parentRecord) return [];
    const past = query?.order?.trim().toLowerCase() === 'past';
    const now = Date.now();
    const rangeStart = UiDateUtils.parseDateOnlyLocal(query?.rangeStart)?.getTime() ?? -Infinity;
    const rangeEnd = UiDateUtils.parseDateOnlyLocal(query?.rangeEnd)?.setHours(23, 59, 59, 999) ?? Infinity;
    const sources = this.subEventsSlotSources(parentEventId.trim(), parentRecord, query);
    if (!sources.length) return [];

    const stored = new Map((parentRecord.subEvents ?? []).map(item => [item.id?.trim(), item]));
    const slots: { start: number; slot: SubEventsSlotDTO }[] = [];
    // mapEventSlots emits each template's occurrences together, sharing the same normalized definitions.
    let previous: SubEventDefinitionDTO[] | undefined;
    let stages: SlotStage[] = [];
    for (const source of sources) {
      if (targetId && targetId !== source.id) continue;
      const start = this.dateMs(source.startAt);
      if (query?.calendarTimeZone || source.slotSourceId || source.definitions.length) {
        const finish = this.dateMs(source.endAt);
        const end = Number.isFinite(finish) && finish > 0 ? finish : start;
        if (!Number.isFinite(end) || end <= 0 || (!targetId && (end < now) !== past) || end < rangeStart || start > rangeEnd) continue;
      }
      if (source.definitions !== previous) {
        previous = source.definitions;
        stages = this.slotStages(previous, parentRecord.capacityMax);
      }
      const items = stages.length
        ? this.subEventItemsForSlot(Number.isFinite(start) ? start : now, stages)
        : [this.slotMainEventItem(source, parentRecord)];
      const { definitions, ...slot } = source;
      slots.push({ start, slot: { ...slot, subEventItems: stored.size
        ? items.map(item => this.withStoredSubEventCounters(item, stored.get(item.id)))
        : items } });
    }
    const direction = past ? -1 : 1;
    return slots.sort((a, b) => direction * (a.start - b.start)).map(entry => entry.slot);
  }

  static compactCalendarSlots(slots: SubEventsSlotDTO[], query?: ActivityEventSubEventsQueryDTO) {
    const cells: ActivityEventSubEventsCalendarCellDTO[] = [];
    if (query?.calendarCellLimit == null || !['week', 'month'].includes(query.view ?? '')) return {slots, cells};
    const first = UiDateUtils.parseDateOnlyLocal(query.rangeStart), last = UiDateUtils.parseDateOnlyLocal(query.rangeEnd);
    if (!first || !last || last < first || (last.getTime() - first.getTime()) / 86400000 > 42
      || query.calendarCellLimit < 1 || query.calendarCellLimit > 20) throw new Error('Invalid calendar cell range or limit');
    if (!slots.length) return {slots, cells};
    const intervals: CalendarInterval[] = [];
    const hourly = query.view === 'week';
    const until = last.setDate(last.getDate() + 1);
    // Advance in local wall time so skipped hours never produce a zero-length cell.
    const cursor = new Date(first);
    while (cursor.getTime() < until) {
      const time = cursor.getTime();
      if (hourly) cursor.setHours(cursor.getHours() + 1, 0, 0, 0);
      else cursor.setDate(cursor.getDate() + 1);
      intervals.push({ index: intervals.length, time, end: cursor.getTime(), starts: 0, ends: 0, lastDetailed: -1 });
    }

    // Count each span at its two boundaries. A point event occupies just its starting cell.
    const spans: { slot: SubEventsSlotDTO; from: CalendarInterval; to: CalendarInterval }[] = [];
    for (const slot of slots) {
      const start = this.dateMs(slot.startAt);
      if (start >= until) continue;
      const end = slot.endAt ? this.dateMs(slot.endAt) : start;
      const to = lastBeforeTime(intervals, end > start ? end : start + 1);
      if (!to) continue;
      const from = lastBeforeTime(intervals, start + 1) ?? intervals[0];
      from.starts++;
      to.ends++;
      spans.push({ slot, from, to });
    }

    let count = 0;
    let lastDetailed = -1;
    for (const interval of intervals) {
      count += interval.starts;
      if (count > query.calendarCellLimit) {
        cells.push({ startAt: new Date(interval.time).toISOString(), endAt: new Date(interval.end).toISOString(), count });
      } else {
        lastDetailed = interval.index;
      }
      interval.lastDetailed = lastDetailed;
      count -= interval.ends;
    }
    // Keep input order and show a spanning slot if any cell it touches still shows details.
    const detailed: SubEventsSlotDTO[] = [];
    for (const { slot, from, to } of spans) {
      if (to.lastDetailed >= from.index) detailed.push(slot);
    }
    return { slots: detailed, cells };
  }

  static subEventStateLookups(
    slots: readonly SubEventsSlotDTO[],
    assetOwnerUserId: string
  ): SubEventStateLookups {
    const normalizedAssetOwnerUserId = `${assetOwnerUserId ?? ''}`.trim();
    const resourceLookups: SubEventResourceLookup[] = [];
    const stageRuntimeLookups: ActivitySubEventStageRuntimeStateRefDTO[] = [];
    for (const slot of slots ?? []) {
      const ownerId = this.subEventResourceOwnerIdFromSlot(slot);
      if (!ownerId) {
        continue;
      }
      for (let index = 0; index < (slot.subEventItems ?? []).length; index += 1) {
        const item = slot.subEventItems[index];
        const subEventId = `${item.id ?? ''}`.trim() || this.fallbackSubEventId(index);
        stageRuntimeLookups.push({ ownerId, subEventId });
        if (normalizedAssetOwnerUserId) {
          resourceLookups.push({ ownerId, subEventId, assetOwnerUserId: normalizedAssetOwnerUserId });
        }
      }
    }
    return {
      resourceLookups,
      stageRuntimeLookups
    };
  }

  static subEventResourceRecordKey(ref: SubEventResourceLookup): string {
    const ownerId = `${ref.ownerId ?? ''}`.trim();
    const subEventId = `${ref.subEventId ?? ''}`.trim();
    const assetOwnerUserId = `${ref.assetOwnerUserId ?? ''}`.trim();
    return ownerId && subEventId && assetOwnerUserId
      ? `${ownerId}:${subEventId}:${assetOwnerUserId}`
      : '';
  }

  static subEventStageRuntimeRecordKey(ref: ActivitySubEventStageRuntimeStateRefDTO): string {
    const ownerId = `${ref.ownerId ?? ''}`.trim();
    const subEventId = `${ref.subEventId ?? ''}`.trim();
    return ownerId && subEventId ? `${ownerId}:${subEventId}` : '';
  }

  static subEventResourceMetricKey(
    ownerIdValue: string | null | undefined,
    subEventIdValue: string | null | undefined,
    typeValue: string | null | undefined
  ): string {
    const ownerId = `${ownerIdValue ?? ''}`.trim();
    const subEventId = `${subEventIdValue ?? ''}`.trim();
    const type = `${typeValue ?? ''}`.trim();
    return ownerId && subEventId && type ? `${ownerId}:${subEventId}:${type}` : '';
  }

  static withSubEventStates(
    slots: readonly SubEventsSlotDTO[],
    resourcesByKey: ReadonlyMap<string, ActivitySubEventResourceStateDTO>,
    stageRuntimeByKey: ReadonlyMap<string, ActivitySubEventStageRuntimeStateDTO>,
    assetOwnerUserId: string,
    resourceMetricsByKey: ReadonlyMap<string, SubEventResourceMetric> = new Map()
  ): SubEventsSlotDTO[] {
    return slots.map(slot => this.withSubEventStatesForSlot(
      slot,
      resourcesByKey,
      stageRuntimeByKey,
      assetOwnerUserId,
      resourceMetricsByKey
    ));
  }

  private static withSubEventStatesForSlot(
    slot: SubEventsSlotDTO,
    resourcesByKey: ReadonlyMap<string, ActivitySubEventResourceStateDTO>,
    stageRuntimeByKey: ReadonlyMap<string, ActivitySubEventStageRuntimeStateDTO>,
    assetOwnerUserId: string,
    resourceMetricsByKey: ReadonlyMap<string, SubEventResourceMetric>
  ): SubEventsSlotDTO {
    const ownerId = this.subEventResourceOwnerIdFromSlot(slot);
    const subEventItems = (slot.subEventItems ?? []).map((item, index) => {
        const subEventId = `${item.id ?? ''}`.trim() || this.fallbackSubEventId(index);
        const resource = resourcesByKey.get(this.subEventResourceRecordKey({
          ownerId,
          subEventId,
          assetOwnerUserId
        })) ?? null;
        const stageRuntime = stageRuntimeByKey.get(this.subEventStageRuntimeRecordKey({
          ownerId,
          subEventId
        })) ?? null;
        return this.withSubEventStageRuntime(this.withSubEventResource(item, resource, resourceMetricsByKey), stageRuntime);
      });
    return { ...slot, subEventItems, currentStage: tournamentCurrentStageFromSubEvents(subEventItems) };
  }

  private static subEventsSlotSources(
    parentEventId: string,
    parentRecord: ActivityEventRecord,
    query: ActivityEventSubEventsQueryDTO | null | undefined
  ): SubEventsSlotSource[] {
    if (isGeneratedSlotRecord(parentRecord)) {
      return [this.recordSlotSource(parentEventId, parentRecord)];
    }
    const templates = parentRecord.slotsEnabled === true ? parentRecord.slotTemplates ?? [] : [];
    if (templates.length > 0) {
      return this.templateSlotSources(parentEventId, parentRecord, query);
    }
    const definitions = parentRecord.subEventsEnabled === false
      ? []
      : ActivityEventDetailDTO.normalizeSubEventDefinitions(parentRecord.subEventDefinitions ?? []);
    if (definitions.length === 0 && ['D', 'T', 'I'].includes(parentRecord.status ?? '')) {
      return [];
    }
    return [{
      id: definitions.length > 0 ? `${parentEventId}:default` : `main-event:${parentEventId}`,
      parentEventId,
      slotSourceId: null,
      slotTemplateId: null,
      title: definitions.length > 0 ? null : parentRecord.title,
      timeframe: definitions.length > 0 ? null : parentRecord.timeframe,
      startAt: `${parentRecord.startAtIso ?? ''}`.trim() || null,
      endAt: `${parentRecord.endAtIso ?? ''}`.trim() || null,
      definitions
    }];
  }

  private static recordSlotSource(parentEventId: string, record: ActivityEventRecord): SubEventsSlotSource {
    return {
      id: `${record.id ?? ''}`.trim() || `${parentEventId}:slot`,
      parentEventId,
      slotSourceId: `${record.id ?? ''}`.trim() || null,
      slotTemplateId: `${record.slotTemplateId ?? ''}`.trim() || null,
      title: `${record.title ?? ''}`.trim() || null,
      timeframe: `${record.timeframe ?? ''}`.trim() || null,
      startAt: `${record.startAtIso ?? ''}`.trim() || null,
      endAt: `${record.endAtIso ?? ''}`.trim() || null,
      definitions: ActivityEventDetailDTO.normalizeSubEventDefinitions(record.subEventDefinitions ?? [])
    };
  }

  private static templateSlotSources(
    parentEventId: string,
    parentRecord: ActivityEventRecord,
    query: ActivityEventSubEventsQueryDTO | null | undefined
  ): SubEventsSlotSource[] {
    const parentStart = UiDateUtils.parseDate(`${parentRecord.startAtIso ?? ''}`.trim());
    const parentEnd = UiDateUtils.parseDate(`${parentRecord.endAtIso ?? ''}`.trim());
    if (!parentStart || !parentEnd || parentEnd.getTime() < parentStart.getTime()) {
      return [];
    }
    const horizon = this.slotGenerationHorizon(parentStart, parentEnd, query);
    if (!horizon) {
      return [];
    }
    return mapEventSlots(parentRecord, parentStart, parentEnd, horizon,
      (template, start, end, definitions) => this.templateSlotSource(parentEventId, parentRecord, template, definitions, start, end),
      start => this.mainEventDuration(parentStart, parentEnd, parentRecord.frequency, start));
  }

  private static templateSlotSource(
    parentEventId: string,
    parentRecord: ActivityEventRecord,
    template: EventContracts.EventSlotTemplateDTO,
    definitions: SubEventDefinitionDTO[],
    startAt: Date,
    endAt: Date
  ): SubEventsSlotSource {
    const slotTemplateId = `${template.id ?? ''}`.trim();
    const sourceId = generatedSlotSourceId(parentEventId, slotTemplateId, startAt);
    return {
      id: sourceId,
      parentEventId,
      slotSourceId: sourceId,
      slotTemplateId,
      title: `${parentRecord.title ?? ''}`.trim() || null,
      timeframe: ActivityEventDetailDTO.formatTimeframeLabel(startAt, endAt, 'One-time'),
      startAt: startAt.toISOString(),
      endAt: endAt.toISOString(),
      definitions
    };
  }

  private static mainEventDuration(parentStart: Date, parentEnd: Date, schedule: string | undefined, slotStart: Date): number {
    if (parentEnd <= parentStart) return 0;
    const frequency = normalizeScheduleFrequency(schedule ?? 'One-time');
    if (frequency === 'One-time' || frequency === 'Custom') {
      return Math.max(0, Math.trunc((parentEnd.getTime() - slotStart.getTime()) / (60 * 1000)));
    }
    const parentStartMinutes = (parentStart.getHours() * 60) + parentStart.getMinutes();
    const parentEndMinutes = (parentEnd.getHours() * 60) + parentEnd.getMinutes();
    const duration = parentEndMinutes - parentStartMinutes;
    return duration > 0 ? duration : duration + (24 * 60);
  }

  private static slotGenerationHorizon(
    parentStart: Date,
    parentEnd: Date,
    query: ActivityEventSubEventsQueryDTO | null | undefined
  ): { start: Date; end: Date } | null {
    const rangeStart = UiDateUtils.parseDateOnlyLocal(query?.rangeStart);
    const rangeEnd = UiDateUtils.parseDateOnlyLocal(query?.rangeEnd);
    rangeEnd?.setHours(23, 59, 59, 999);
    const nowMs = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const isPast = `${query?.order ?? ''}`.trim().toLowerCase() === 'past';
    const defaultStart = new Date(nowMs - ((isPast ? 45 : 1) * dayMs));
    const defaultEnd = new Date(nowMs + ((isPast ? 1 : 45) * dayMs));
    const start = new Date(Math.max(parentStart.getTime(), (rangeStart ?? defaultStart).getTime()));
    const end = new Date(Math.min(parentEnd.getTime(), (rangeEnd ?? defaultEnd).getTime()));
    return end.getTime() < start.getTime() ? null : { start, end };
  }

  private static dateMs(value: string | null | undefined): number {
    return UiDateUtils.parseDate(value)?.getTime() ?? Number.POSITIVE_INFINITY;
  }

  private static slotMainEventItem(
    source: SubEventsSlotSource,
    parentRecord: ActivityEventRecord
  ): EventContracts.SubEventDTO {
    const slotSourceId = `${source.slotSourceId ?? source.parentEventId}`.trim();
    const startAt = `${source.startAt ?? parentRecord.startAtIso ?? ''}`.trim();
    const endAt = `${source.endAt ?? parentRecord.endAtIso ?? startAt}`.trim() || startAt;
    const startMs = this.dateMs(startAt);
    const endMs = this.dateMs(endAt);
    const slotDurationMinutes = Number.isFinite(startMs) && Number.isFinite(endMs)
      ? Math.max(0, Math.trunc((endMs - startMs) / (60 * 1000)))
      : 0;
    return {
      id: `main-event:${slotSourceId}`,
      runtimeKind: 'MAIN_EVENT',
      eventId: source.parentEventId,
      name: `${parentRecord.title ?? source.title ?? ''}`.trim(),
      description: `${parentRecord.subtitle ?? ''}`.trim(),
      startAt,
      endAt,
      location: `${parentRecord.location ?? ''}`.trim(),
      createdByUserId: `${parentRecord.creatorUserId ?? ''}`.trim(),
      optional: false,
      pricing: parentRecord.pricing ? PricingBuilder.clonePricingConfig(parentRecord.pricing) : parentRecord.pricing,
      capacityMin: this.nonNegativeInteger(parentRecord.capacityMin),
      capacityMax: this.nonNegativeInteger(parentRecord.capacityMax),
      membersAccepted: this.nonNegativeInteger(parentRecord.acceptedMembers),
      membersPending: this.nonNegativeInteger(parentRecord.pendingMembers),
      carsPending: 0,
      accommodationPending: 0,
      suppliesPending: 0,
      carsAccepted: 0,
      accommodationAccepted: 0,
      suppliesAccepted: 0,
      slotStartOffsetMinutes: 0,
      slotDurationMinutes
    };
  }

  private static subEventItemsForSlot(start: number, stages: SlotStage[]): EventContracts.SubEventDTO[] {
    return stages.map(({ item, startOffsetMinutes, durationMinutes, groupsCount }) => {
      const startAt = new Date(start + startOffsetMinutes * 60_000);
      const endAt = new Date(startAt.getTime() + (durationMinutes * 60 * 1000));
      const stageStatus = item.optional ? undefined : 'RS';
      return {
        id: item.id,
        name: item.name,
        description: item.description,
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        location: item.location,
        tournamentGroupCapacityMin: item.tournamentGroupCapacityMin,
        tournamentGroupCapacityMax: item.tournamentGroupCapacityMax,
        tournamentLeaderboardType: item.tournamentLeaderboardType,
        tournamentAdvancePerGroup: item.tournamentAdvancePerGroup,
        optional: item.optional,
        pricing: item.pricing ? PricingBuilder.clonePricingConfig(item.pricing) : item.pricing,
        capacityMin: item.capacityMin,
        capacityMax: item.capacityMax,
        membersAccepted: 0,
        membersPending: 0,
        groupsCount,
        groupsPending: 0,
        carsPending: 0,
        accommodationPending: 0,
        suppliesPending: 0,
        slotStartOffsetMinutes: startOffsetMinutes,
        slotDurationMinutes: durationMinutes,
        stageStatus,
        stageStatusReason: stageStatus === 'RS' ? 'awaiting-tournament-start' : undefined
      };
    });
  }

  static tournamentStages(record: ActivityEventRecord): EventContracts.SubEventDTO[] {
    if (record.subEvents?.length) {
      const count = this.stageGroupCounter(record.capacityMax);
      // The repository normalized the stages on read. Stored totals may include manual groups.
      return record.subEvents.map(stage => ({ ...stage, groupsCount: count(stage) }));
    }
    const start = UiDateUtils.parseDate(record.startAtIso)?.getTime() ?? Date.now();
    return this.subEventItemsForSlot(start, this.slotStages(record.subEventDefinitions, record.capacityMax));
  }

  private static slotStages(definitions: readonly SubEventDefinitionDTO[] | undefined, capacity: number | null | undefined): SlotStage[] {
    const count = this.stageGroupCounter(capacity);
    return ActivityEventDetailDTO.subEventDefinitionTimeline(definitions)
      .map(entry => ({ ...entry, groupsCount: entry.item.optional ? 0 : count(entry.item) }));
  }

  static stageGroupCounter(capacity: number | null | undefined) {
    let incoming = this.nonNegativeInteger(capacity);
    return (stage: SubEventDefinitionDTO | EventContracts.SubEventDTO) => {
      const groups = tournamentGroupCountForIncoming({
        groupCapacityMin: stage.tournamentGroupCapacityMin,
        groupCapacityMax: stage.tournamentGroupCapacityMax,
        incomingCapacityMax: incoming,
        stageCapacityMax: stage.capacityMax
      });
      if (groups > 0 && !stage.optional) incoming = groups * this.nonNegativeInteger(stage.tournamentAdvancePerGroup);
      return groups;
    };
  }

  private static withSubEventResource(
    item: EventContracts.SubEventDTO,
    resource: ActivitySubEventResourceStateDTO | null,
    resourceMetricsByKey: ReadonlyMap<string, SubEventResourceMetric>
  ): EventContracts.SubEventDTO {
    if (item.runtimeKind !== 'MAIN_EVENT') {
      return item;
    }
    const car = this.resourceMetric(resource, AppConstants.ASSET_TYPE_TRANSPORT, {
      accepted: item.carsAccepted,
      pending: item.carsPending,
      capacityMin: item.carsCapacityMin,
      capacityMax: item.carsCapacityMax
    }, resourceMetricsByKey);
    const accommodation = this.resourceMetric(resource, AppConstants.ASSET_TYPE_ACCOMMODATION, {
      accepted: item.accommodationAccepted,
      pending: item.accommodationPending,
      capacityMin: item.accommodationCapacityMin,
      capacityMax: item.accommodationCapacityMax
    }, resourceMetricsByKey);
    const supplies = this.resourceMetric(resource, AppConstants.ASSET_TYPE_SUPPLIES, {
      accepted: item.suppliesAccepted,
      pending: item.suppliesPending,
      capacityMin: item.suppliesCapacityMin,
      capacityMax: item.suppliesCapacityMax
    }, resourceMetricsByKey);
    return {
      ...item,
      carsAccepted: car.accepted,
      carsPending: car.pending,
      carsCapacityMin: car.capacityMin,
      carsCapacityMax: car.capacityMax,
      accommodationAccepted: accommodation.accepted,
      accommodationPending: accommodation.pending,
      accommodationCapacityMin: accommodation.capacityMin,
      accommodationCapacityMax: accommodation.capacityMax,
      suppliesAccepted: supplies.accepted,
      suppliesPending: supplies.pending,
      suppliesCapacityMin: supplies.capacityMin,
      suppliesCapacityMax: supplies.capacityMax
    };
  }

  static withSubEventStageRuntime(
    item: EventContracts.SubEventDTO,
    stageRuntime: ActivitySubEventStageRuntimeStateDTO | null
  ): EventContracts.SubEventDTO {
    if (!stageRuntime) {
      return item;
    }
    return {
      ...item,
      stageStatus: `${stageRuntime.stageStatus ?? ''}`.trim() || item.stageStatus,
      stageStatusReason: `${stageRuntime.stageStatusReason ?? ''}`.trim() || item.stageStatusReason,
      stageStatusUpdatedAt: `${stageRuntime.stageStatusUpdatedAt ?? ''}`.trim() || item.stageStatusUpdatedAt,
      stageFinalizedAt: `${stageRuntime.stageFinalizedAt ?? ''}`.trim() || item.stageFinalizedAt,
      stageFinalizedByUserId: `${stageRuntime.stageFinalizedByUserId ?? ''}`.trim() || item.stageFinalizedByUserId,
      stageResultRevision: stageRuntime.stageResultRevision ?? item.stageResultRevision,
      groupsCount: stageRuntime.groupsCount ?? item.groupsCount,
      groupsPending: Math.max(0, Math.trunc(Number(item.groupsPending) || 0))
    };
  }

  private static resourceMetric(
    resource: ActivitySubEventResourceStateDTO | null,
    type: AppConstants.AssetType,
    fallback: {
      accepted?: number | null;
      pending?: number | null;
      capacityMin?: number | null;
      capacityMax?: number | null;
    },
    resourceMetricsByKey: ReadonlyMap<string, SubEventResourceMetric>
  ): { accepted: number; pending: number; capacityMin: number; capacityMax: number } {
    if (!resource) {
      return {
        accepted: this.nonNegativeInteger(fallback.accepted),
        pending: this.nonNegativeInteger(fallback.pending),
        capacityMin: this.nonNegativeInteger(fallback.capacityMin),
        capacityMax: this.nonNegativeInteger(fallback.capacityMax)
      };
    }
    const settingsById = resource.assetSettingsByType[type] ?? {};
    const assignedIds = resource.assetAssignmentIds[type] ?? [];
    const assetIds = ActivityUtils.uniqueTrimmedStrings(assignedIds.length > 0 ? assignedIds : Object.keys(settingsById));
    const metric = resourceMetricsByKey.get(this.subEventResourceMetricKey(resource.ownerId, resource.subEventId, type));
    const countContributions = !metric && type === AppConstants.ASSET_TYPE_SUPPLIES;
    let capacityMin = 0;
    let capacityMax = 0;
    let accepted = countContributions ? 0 : assetIds.length;
    for (const id of assetIds) {
      const settings = settingsById[id];
      capacityMin += this.nonNegativeInteger(settings?.capacityMin);
      capacityMax += this.nonNegativeInteger(settings?.capacityMax);
      if (countContributions) {
        for (const entry of resource.supplyContributionEntriesByAssetId[id] ?? []) {
          accepted += this.nonNegativeInteger(entry.quantity);
        }
      }
    }
    return {
      accepted: metric ? this.nonNegativeInteger(metric.accepted) : accepted,
      pending: this.nonNegativeInteger(metric?.pending),
      capacityMin,
      capacityMax
    };
  }

  private static withStoredSubEventCounters(
    item: EventContracts.SubEventDTO,
    stored: EventContracts.SubEventDTO | undefined
  ): EventContracts.SubEventDTO {
    if (!stored) {
      return item;
    }
    return {
      ...item,
      membersAccepted: this.nonNegativeInteger(stored.membersAccepted),
      membersPending: this.nonNegativeInteger(stored.membersPending),
      carsAccepted: this.nonNegativeInteger(stored.carsAccepted),
      carsPending: this.nonNegativeInteger(stored.carsPending),
      carsCapacityMin: this.nonNegativeInteger(stored.carsCapacityMin),
      carsCapacityMax: this.nonNegativeInteger(stored.carsCapacityMax),
      accommodationAccepted: this.nonNegativeInteger(stored.accommodationAccepted),
      accommodationPending: this.nonNegativeInteger(stored.accommodationPending),
      accommodationCapacityMin: this.nonNegativeInteger(stored.accommodationCapacityMin),
      accommodationCapacityMax: this.nonNegativeInteger(stored.accommodationCapacityMax),
      suppliesAccepted: this.nonNegativeInteger(stored.suppliesAccepted),
      suppliesPending: this.nonNegativeInteger(stored.suppliesPending),
      suppliesCapacityMin: this.nonNegativeInteger(stored.suppliesCapacityMin),
      suppliesCapacityMax: this.nonNegativeInteger(stored.suppliesCapacityMax),
      groupsPending: this.nonNegativeInteger(stored.groupsPending)
    };
  }

  private static subEventResourceOwnerIdFromSlot(slot: SubEventsSlotDTO): string {
    return `${slot.slotSourceId ?? ''}`.trim()
      || `${slot.parentEventId ?? ''}`.trim()
      || `${slot.id ?? ''}`.trim();
  }

  static fallbackSubEventId(index: number): string {
    return `subevent-${index + 1}`;
  }

  static aggregateRuntimeActivity(record: ActivityEventRecord): number {
    const mode = ActivityEventDetailDTO.normalizeMode(record.mode);
    const subEventPending = (record.subEvents ?? []).reduce((total, item) => {
      if (mode === 'Tournament') {
        return total + this.nonNegativeInteger(item.groupsPending);
      }
      return total
        + (item.optional === true ? this.nonNegativeInteger(item.membersPending) : 0)
        + this.nonNegativeInteger(item.carsPending)
        + this.nonNegativeInteger(item.accommodationPending)
        + this.nonNegativeInteger(item.suppliesPending);
    }, 0);
    return Math.max(this.nonNegativeInteger(record.activity), subEventPending);
  }

  static nonNegativeInteger(value: unknown): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      return 0;
    }
    return Math.max(0, Math.trunc(parsed));
  }

}

export class LocalActivityEventDetailsMapper {
  static toRecord(payload: ActivityEventDetailDTO): ActivityEventRecord {
    const id = payload.id.trim();
    const imageUrls = ActivityEventDetailDTO.normalizeImageUrls(payload.imageUrls, payload.imageUrl);
    const creatorUserId = payload.creatorUserId.trim() || payload.userId.trim();
    const adminIds = ActivityUtils.uniqueTrimmedStrings([
      ...(payload.adminIds ?? []),
      creatorUserId
    ]);
    const creatorName = payload.creatorName.trim() || 'Unknown Host';
    const creatorInitials = payload.creatorInitials.trim() || ActivityUtils.initialsFromText(creatorName);
    const startAtIso = payload.startAtIso.trim();
    const endAtIso = payload.endAtIso.trim();
    const title = payload.title.trim() || 'Untitled draft event';
    const subtitle = payload.subtitle.trim() || 'Draft event in progress';
    const type = this.normalizeRepositoryItemType(payload.type);
    const visibility = ActivityEventDetailDTO.normalizeVisibility(payload.visibility);
    const blindMode = ActivityEventDetailDTO.normalizeBlindMode(payload.blindMode);
    const requestedFrequency = normalizeScheduleFrequency(payload.frequency);
    const normalizedSlotTemplates = ActivityEventDetailDTO.normalizeSlotTemplates(payload.slotTemplates);
    const hasSlots = payload.slotsEnabled === true && normalizedSlotTemplates.length > 0;
    const frequency = hasSlots ? requestedFrequency : 'One-time';
    const topics = this.normalizeTopics(payload.topics);
    const slotTemplates = hasSlots ? normalizedSlotTemplates : [];
    const subEvents = ActivityEventDetailDTO.normalizeSubEvents(payload.subEvents);
    // Normalized mandatory stages carry a leaderboard, including legacy stages without a mode.
    const mode = ActivityEventDetailDTO.normalizeMode(payload.mode ?? (subEvents.some(item => !item.optional) ? 'Tournament' : 'Casual'));
    const subEventDefinitions = ActivityEventDetailDTO.normalizeSubEventDefinitions(payload.subEventDefinitions);
    const subEventsEnabled = payload.subEventsEnabled !== false
      && (mode === 'Mingle' || subEventDefinitions.length > 0);
    const policiesEnabled = payload.policiesEnabled === true;
    const policies = ActivityEventDetailDTO.normalizePolicies(payload.policies);
    const slotCatalog = PricingBuilder.slotCatalogFromEventSlotTemplates(slotTemplates);
    const ticketing = payload.ticketing === true;
    const approvalRequired = payload.approvalRequired === true;
    const pricing = PricingBuilder.syncSlotOverrides(
      PricingBuilder.normalizePricingConfig(payload.pricing, {
        context: 'event',
        slotCatalog
      }),
      slotCatalog
    );
    const acceptedMembers = this.nonNegativeInteger(payload.acceptedMembers);
    const pendingMembers = this.nonNegativeInteger(payload.pendingMembers);
    const capacityTotal = Math.max(
      acceptedMembers,
      this.normalizeCount(payload.capacityTotal)
        ?? this.normalizeCount(payload.capacityMax)
        ?? acceptedMembers
    );
    const rating = this.nonNegativeInteger(payload.rating) || (6 + ((ActivityUtils.hashText(`${id}:${title}`) % 35) / 10));
    const boost = this.nonNegativeInteger(payload.boost) || (50 + (ActivityUtils.hashText(`${id}:${title}`) % 51));
    const affinity = this.nonNegativeInteger(payload.affinity) || ActivityUtils.resolveEventAffinity({
      id,
      title,
      subtitle,
      topics,
      visibility,
      blindMode,
      rating,
      acceptedMembers,
      capacityTotal
    });

    return {
      id,
      userId: payload.userId.trim() || creatorUserId,
      type,
      status: this.normalizeEventStatus(payload.status),
      statusBeforeSuppression: payload.statusBeforeSuppression ?? null,
      adminIds,
      avatar: payload.avatar.trim() || creatorInitials,
      title,
      subtitle,
      timeframe: payload.timeframe.trim() || ActivityEventDetailDTO.buildTimeframeLabel(startAtIso, endAtIso, frequency),
      inviter: payload.inviter ?? null,
      unread: this.nonNegativeInteger(payload.unread),
      activity: this.nonNegativeInteger(payload.activity),
      trashedAtIso: payload.trashedAtIso ?? null,
      creatorUserId,
      creatorName,
      creatorInitials,
      creatorGender: payload.creatorGender ?? 'man',
      creatorCity: payload.creatorCity,
      visibility,
      blindMode,
      startAtIso,
      endAtIso,
      distanceKm: Math.max(0, Number(payload.distanceKm) || 0),
      imageUrl: imageUrls[0] ?? '',
      imageUrls,
      imageDetails: normalizeImageDetails(payload.imageDetails, imageUrls),
      campaignId: payload.campaignId ?? null,
      sourceLink: payload.sourceLink.trim(),
      location: ActivityEventDetailDTO.normalizeLocation(payload.location),
      locationCoordinates: ActivityUtils.normalizeLocationCoordinates(payload.locationCoordinates),
      capacityMin: this.normalizeCount(payload.capacityMin) ?? 0,
      capacityMax: this.normalizeCount(payload.capacityMax) ?? capacityTotal,
      capacityTotal,
      full: payload.full === true || (capacityTotal > 0 && acceptedMembers >= capacityTotal),
      autoInviter: payload.autoInviter === true,
      frequency,
      ticketing,
      approvalRequired,
      paymentDeadlineHours: payload.paymentDeadlineHours ?? 4,
      paymentDeadlineEnabled: payload.paymentDeadlineEnabled ?? true,
      pricing,
      policiesEnabled,
      policies,
      slotsEnabled: hasSlots,
      slotTemplates,
      parentEventId: payload.parentEventId ?? null,
      slotTemplateId: payload.slotTemplateId ?? null,
      generated: payload.generated === true,
      eventType: payload.eventType ?? 'main',
      nextSlot: payload.nextSlot ? { ...payload.nextSlot } : null,
      upcomingSlots: payload.upcomingSlots.map(item => ({ ...item })),
      checkoutBasket: ActivityEventDetailDTO.cloneCheckoutBasket(payload.checkoutBasket),
      acceptedMembers,
      pendingMembers,
      acceptedMemberUserIds: [...payload.acceptedMemberUserIds],
      pendingMemberUserIds: [...payload.pendingMemberUserIds],
      invitedMemberUserIds: [...payload.invitedMemberUserIds],
      pendingRequestMemberUserIds: [...payload.pendingRequestMemberUserIds],
      pendingReason: payload.pendingReason,
      topics,
      subEventsEnabled,
      subEventDefinitions,
      subEvents,
      mode,
      mingleConfiguration: mode === 'Mingle' && payload.mingleConfiguration != null
        ? ActivityEventDetailDTO.normalizeMingleConfiguration(payload.mingleConfiguration)
        : null,
      currentStage: tournamentCurrentStageFromSubEvents(subEvents),
      rating,
      boost,
      affinity
    };
  }

  static toDto(record: ActivityEventRecord): ActivityEventDetailDTO {
    return new ActivityEventDetailDTO().apply({
      id: record.id,
      userId: record.userId,
      type: record.type,
      status: record.status,
      moderationStatus: record.moderationStatus,
      statusBeforeSuppression: record.statusBeforeSuppression,
      adminIds: record.adminIds,
      avatar: record.avatar,
      title: record.title,
      subtitle: record.subtitle,
      timeframe: record.timeframe,
      inviter: record.inviter ?? null,
      unread: record.unread,
      activity: LocalActivityEventsMapper.aggregateRuntimeActivity(record),
      trashedAtIso: record.trashedAtIso,
      creatorUserId: record.creatorUserId,
      creatorName: record.creatorName,
      creatorInitials: record.creatorInitials,
      creatorGender: record.creatorGender,
      creatorCity: record.creatorCity,
      visibility: record.visibility,
      blindMode: record.blindMode,
      startAtIso: record.startAtIso,
      endAtIso: record.endAtIso,
      distanceKm: record.distanceKm,
      imageUrl: record.imageUrl,
      imageUrls: record.imageUrls,
      imageDetails: record.imageDetails,
      campaignId: record.campaignId,
      sourceLink: record.sourceLink,
      location: record.location,
      locationCoordinates: this.cloneLocationCoordinates(record.locationCoordinates),
      capacityMin: record.capacityMin,
      capacityMax: record.capacityMax,
      capacityTotal: record.capacityTotal,
      full: record.full === true,
      autoInviter: record.autoInviter,
      frequency: record.frequency,
      ticketing: record.ticketing,
      approvalRequired: record.approvalRequired === true,
      paymentDeadlineHours: record.paymentDeadlineHours,
      paymentDeadlineEnabled: record.paymentDeadlineEnabled,
      pricing: record.pricing,
      policiesEnabled: record.policiesEnabled === true,
      policies: record.policies,
      slotsEnabled: record.slotsEnabled === true,
      slotTemplates: record.slotTemplates,
      parentEventId: record.parentEventId,
      slotTemplateId: record.slotTemplateId,
      generated: record.generated === true,
      eventType: record.eventType,
      nextSlot: record.nextSlot,
      upcomingSlots: record.upcomingSlots,
      checkoutBasket: record.checkoutBasket,
      acceptedMembers: record.acceptedMembers,
      pendingMembers: record.pendingMembers,
      acceptedMemberUserIds: record.acceptedMemberUserIds,
      pendingMemberUserIds: record.pendingMemberUserIds,
      invitedMemberUserIds: record.invitedMemberUserIds,
      pendingRequestMemberUserIds: record.pendingRequestMemberUserIds,
      pendingReason: record.pendingReason,
      topics: record.topics,
      subEventsEnabled: record.subEventsEnabled !== false,
      subEventDefinitions: record.subEventDefinitions,
      subEvents: record.subEvents,
      mode: record.mode,
      mingleConfiguration: record.mode === 'Mingle' && record.mingleConfiguration != null
        ? record.mingleConfiguration
        : null,
      currentStage: record.currentStage,
      rating: record.rating,
      boost: record.boost,
      affinity: record.affinity,
      paymentSessionId: null
    });
  }

  private static cloneLocationCoordinates(
    value: LocationCoordinates | null | undefined
  ): LocationCoordinates | null {
    if (!value || !Number.isFinite(value.latitude) || !Number.isFinite(value.longitude)) {
      return null;
    }
    return {
      latitude: value.latitude,
      longitude: value.longitude
    };
  }

  static normalizeEventStatus(status: string | null | undefined): NonNullable<ActivityEventRecord['status']> {
    const normalized = `${status ?? ''}`.trim();
    switch (normalized) {
      case 'A':
      case 'DR':
      case 'T':
      case 'UR':
      case 'B':
      case 'D':
      case 'I':
        return normalized;
      default:
        return 'A';
    }
  }

  static normalizeTopics(topics: readonly string[]): string[] {
    return Array.from(new Set(topics
      .map(topic => `${topic ?? ''}`.trim().replace(/^#+/, ''))
      .filter(topic => topic.length > 0)
      .slice(0, 5)));
  }

  private static normalizeRepositoryItemType(value: unknown): ActivityEventRecord['type'] {
    return value === 'hosting' || value === 'invitations' ? value : 'events';
  }

  private static normalizeCount(value: unknown): number | null {
    if (!Number.isFinite(Number(value))) {
      return null;
    }
    return Math.max(0, Math.trunc(Number(value)));
  }

  static nonNegativeInteger(value: unknown): number {
    return this.normalizeCount(value) ?? 0;
  }
}
