import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { environment } from '../../../../../../../environments/environment';
import type * as ContractTypes from '../../../../contracts';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';

type SeedEventSource = Pick<ContractTypes.ActivityEventRecord, 'id' | 'title' | 'subtitle'>;

export class SeedEventBuilder {
  static seededEventMemberIds(
    eventId: string,
    targetCount: number,
    users: readonly UserDto[],
    activeUserId: string
  ): string[] {
    const normalizedActiveUserId = activeUserId.trim();
    if (!normalizedActiveUserId) {
      return [];
    }
    const count = Math.max(4, Math.min(targetCount, users.length));
    const others = users.filter(user => user.id !== normalizedActiveUserId);
    const seeded = new Set([normalizedActiveUserId]);
    const seed = AppUtils.hashText(`event-members:${eventId}`);
    // A stride of three repeats early when the pool size is divisible by three.
    const cycle = others.length % 3 === 0 ? others.length / 3 : others.length;
    for (let index = 0; index < others.length && seeded.size < count; index += 1) {
      const offset = index * 3 + Math.floor(index / cycle);
      seeded.add(others[(seed + offset) % others.length].id);
    }
    return [...seeded];
  }

  static buildSeededSubEventDefinitionsForEvent(
    source: SeedEventSource,
    startIso: string,
    endIso: string,
    eventMax: number
  ): ContractTypes.SubEventDefinitionDTO[] {
    const start = Date.parse(startIso);
    const startMs = Number.isFinite(start) ? start : UiDateUtils.anchorDate(environment.bootstrapOffsetInDays).getTime();
    const end = Date.parse(endIso);
    const endMs = end > startMs ? end : startMs + 4 * 60 * 60 * 1000;
    const seed = AppUtils.hashText(`event-subevents:${source.id}:${source.title}:${source.subtitle}`);
    const tournamentMode = (seed % 3) === 0;
    if (tournamentMode) {
      return this.buildSeededTournamentSubEventDefinitions(source, startMs, endMs, seed, eventMax);
    }
    return this.buildSeededCasualSubEventDefinitions(source, startMs, endMs, seed, eventMax);
  }

  static inferredEventModeFromDefinitions(items: readonly ContractTypes.SubEventDefinitionDTO[]): ContractTypes.EventMode {
    if (items.some(item => !item.optional && (
      (item.tournamentGroupCapacityMin ?? 0) > 0
      || (item.tournamentGroupCapacityMax ?? 0) > 0
      || item.tournamentLeaderboardType === 'Score'
      || item.tournamentLeaderboardType === 'Fifa'
    ))) {
      return 'Tournament';
    }
    return 'Casual';
  }

  private static buildSeededCasualSubEventDefinitions(
    source: SeedEventSource,
    startMs: number,
    endMs: number,
    seed: number,
    eventMax: number
  ): ContractTypes.SubEventDefinitionDTO[] {
    const count = 2 + (seed % 3);
    const totalMs = Math.max(2 * 60 * 60 * 1000, endMs - startMs);
    const slotMs = Math.max(45 * 60 * 1000, Math.floor(totalMs / count));
    const names = ['Kickoff', 'Main Session', 'Side Activity', 'Wrap-up'];
    const items: ContractTypes.SubEventDefinitionDTO[] = [];
    for (let index = 0; index < count; index += 1) {
      const optional = index > 0 && ((seed + index) % 2 === 0);
      const stageStartMs = startMs + (index * slotMs);
      const stageEndMs = index === count - 1 ? endMs : Math.min(endMs, stageStartMs + slotMs);
      const slice = 0.45 + (((seed + index) % 4) * 0.12);
      const capacityMax = Math.max(0, Math.round(eventMax * slice));
      const capacityMin = optional ? 0 : Math.max(0, Math.min(capacityMax, Math.floor(capacityMax * 0.55)));
      const durationMinutes = Math.max(30, Math.round((Math.max(stageStartMs + (30 * 60 * 1000), stageEndMs) - stageStartMs) / 60000));
      items.push({
        id: `seed-${source.id}-casual-${index + 1}`,
        name: names[index],
        description: `${source.subtitle} (${index + 1}/${count})`,
        timing: index === 0 ? 'During' : 'After',
        offsetMinutes: 0,
        durationMinutes,
        optional,
        capacityMin,
        capacityMax,
        icon: null
      });
    }
    return items;
  }

  private static buildSeededTournamentSubEventDefinitions(
    source: SeedEventSource,
    startMs: number,
    endMs: number,
    seed: number,
    eventMax: number
  ): ContractTypes.SubEventDefinitionDTO[] {
    const stageNames = ['Qualifiers', 'Semifinals', 'Finals'];
    const stageCount = 3;
    const totalMs = Math.max(3 * 60 * 60 * 1000, endMs - startMs);
    const slotMs = Math.max(60 * 60 * 1000, Math.floor(totalMs / stageCount));
    const items: ContractTypes.SubEventDefinitionDTO[] = [];

    for (let index = 0; index < stageCount; index += 1) {
      const groupCount = Math.max(1, 4 >> index);
      const basePerGroupMax = Math.max(2, Math.ceil(Math.max(2, eventMax) / Math.max(1, groupCount * (index + 1))));
      const groupCapacityMax = basePerGroupMax;
      const groupCapacityMin = Math.max(0, Math.floor(groupCapacityMax * 0.6));
      const capacityMin = groupCount * groupCapacityMin;
      const capacityMax = groupCount * groupCapacityMax;
      const stageStartMs = startMs + (index * slotMs);
      const stageEndMs = index === stageCount - 1 ? endMs : Math.min(endMs, stageStartMs + slotMs);
      const durationMinutes = Math.max(45, Math.round((Math.max(stageStartMs + (45 * 60 * 1000), stageEndMs) - stageStartMs) / 60000));
      items.push({
        id: `seed-${source.id}-tournament-${index + 1}`,
        name: `${stageNames[index]}`,
        description: `${source.subtitle} (${stageNames[index]})`,
        timing: index === 0 ? 'During' : 'After',
        offsetMinutes: 0,
        durationMinutes,
        tournamentGroupCapacityMin: groupCapacityMin,
        tournamentGroupCapacityMax: groupCapacityMax,
        tournamentLeaderboardType: (seed + index) % 2 === 0 ? 'Score' : 'Fifa',
        tournamentAdvancePerGroup: index === stageCount - 1 ? 0 : Math.max(1, 2 - index),
        optional: false,
        capacityMin,
        capacityMax,
        icon: 'emoji_events'
      });
    }
    return items;
  }
}
