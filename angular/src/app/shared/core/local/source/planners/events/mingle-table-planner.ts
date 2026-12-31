import { secureRandomInt } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { LocalMingleTable } from '../../entity/events/mingle.entity';

/** Local counterpart of EventGeneratorByMingle: repeats, balance, affinity, size, table index. */
export function planMingleTables(input: {
  randomMixing?:boolean;
  blocked?: (left: string, right: string) => boolean;
  userIds: readonly string[];
  genders: ReadonlyMap<string, string>;
  groupSize: number;
  roundNumber: number;
  requireGenderBalance: boolean;
  previousTables: readonly LocalMingleTable[];
  affinity: (left: string, right: string) => number;
}): LocalMingleTable[] {
  let members = [...new Set(input.userIds.map(id => id.trim()).filter(Boolean))].sort(AppUtils.compareCodeUnits);
  if (!members.length) return [];
  const size = Math.max(2, Math.min(20, input.groupSize));
  const genders = new Map(members.flatMap(id => {
    const gender = input.genders.get(id)?.trim().toLowerCase();
    return gender ? [[id, gender] as const] : [];
  }));
  const categories = [...new Set(genders.values())].sort(AppUtils.compareCodeUnits);
  let quotas: Map<string, number>[] = [];
  if (input.requireGenderBalance) {
    if (categories.length !== 2) return [];
    const [first, second] = categories.map(category => members.filter(id => genders.get(id) === category));
    const base = Math.floor(size / 2);
    const count = Math.min(Math.floor((first.length + second.length) / size),
      Math.floor(first.length / base), Math.floor(second.length / base));
    if (!count) return [];
    const extras = count * (size % 2);
    const firstExtra = Math.min(extras, first.length - count * base);
    const secondExtra = extras - firstExtra;
    const slice = (values: string[], take: number) => Array.from({ length: take },
      (_, index) => values[((Math.max(1, input.roundNumber) - 1) * take + index) % values.length]);
    members = [...slice(first, count * base + firstExtra), ...slice(second, count * base + secondExtra)].sort(AppUtils.compareCodeUnits);
    quotas = Array.from({ length: count }, (_, index) => new Map([
      [categories[0], base + Number(index < firstExtra)],
      [categories[1], base + Number(index >= firstExtra && index < firstExtra + secondExtra)]
    ]));
  }
  const repeats = new Map<string, Map<string, number>>();
  const totals = new Map<string, number>();
  for (const table of input.previousTables) {
    const unique = [...new Set(table.memberUserIds)];
    for (const left of unique) {
      const peers = repeats.get(left) ?? new Map<string, number>();
      for (const right of unique) if (left !== right) peers.set(right, (peers.get(right) ?? 0) + 1);
      repeats.set(left, peers);
      totals.set(left, (totals.get(left) ?? 0) + unique.length - 1);
    }
  }
  const tables: string[][] = Array.from({ length: Math.ceil(members.length / size) }, () => []);
  if (input.randomMixing) {
    for (let i = members.length - 1; i > 0; i--) {
      const j = secureRandomInt(i + 1);
      [members[i], members[j]] = [members[j], members[i]];
    }
  }
  // Stable sorting preserves either the shuffled order or the original ID order for ties.
  if (totals.size) members.sort((a, b) => (totals.get(b) ?? 0) - (totals.get(a) ?? 0));

  for (const member of members) {
    const gender = genders.get(member);
    const peers = repeats.get(member);
    let best: string[] | undefined;
    let bestRepeats = 0, bestGap = 0, bestAffinity = 0;
    for (const [index, table] of tables.entries()) {
      if (table.length >= size || table.some(id => input.blocked?.(id, member))) continue;
      let cost = 0, gap = 0;
      if (peers) cost = table.reduce((sum, id) => sum + (peers.get(id) ?? 0), 0);
      if (input.requireGenderBalance) {
        const same = table.reduce((sum, id) => sum + Number(genders.get(id) === gender), 0);
        if (same >= quotas[index].get(gender!)!) continue;
        gap = Math.abs(2 * same + 1 - table.length);
      }
      const affinity = input.randomMixing ? 0 : table.reduce((sum, id) => sum + input.affinity(member, id), 0);
      // The first table wins ties, as in EventGeneratorByMingle.
      if (best && (cost - bestRepeats || gap - bestGap || bestAffinity - affinity || table.length - best.length) >= 0) continue;
      best = table;
      bestRepeats = cost;
      bestGap = gap;
      bestAffinity = affinity;
    }
    if (!best) return [];
    best.push(member);
  }
  const singleton = tables.find(table => table.length === 1);
  if (singleton) {
    const donor = tables.reduce((largest, table) => table.length > largest.length ? table : largest, tables[0]);
    if (donor.length > 2 && !input.blocked?.(singleton[0], donor[donor.length - 1])) {
      singleton.push(donor.pop()!);
    }
  }
  return tables.map((members, index) => ({ tableNumber: index + 1, memberUserIds: members.sort(AppUtils.compareCodeUnits) }))
    .filter(table => table.memberUserIds.length);
}
