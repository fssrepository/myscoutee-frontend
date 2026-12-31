import { Injectable, inject } from '@angular/core';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { ServiceOffering } from '../../../../contracts/community/service-offering.interface';
@Injectable({ providedIn: 'root' })
export class LocalServiceOfferingsRepository {
  private readonly db = inject(WorkspaceLocalMemoryDb);
  ready() { return this.db.whenReady(); }
  flush() { return this.db.flushToIndexedDb(); }
  records(serviceIds?: readonly string[]) {
    const table = this.db.read().serviceOfferings;
    if (!serviceIds) return table.ids.map(id => table.byId[id]);
    const records: ServiceOffering[] = [];
    for (const id of new Set(serviceIds)) {
      if (Object.hasOwn(table.byId, id)) records.push(table.byId[id]);
    }
    return records;
  }
  find(id: string) { return this.db.read().serviceOfferings.byId[id] ?? null; }
  ratingsByProvider(profileId: string): Map<string, number> {
    const rates = this.db.read().userRates;
    const result = new Map<string, number>();
    for (const id of rates.idsByRelevantUserId[profileId] ?? []) {
      const rate = rates.byId[id];
      if (rate.fromUserId === profileId && !rate.campaignId && !result.has(rate.toUserId)) {
        // The user index is ordered newest first.
        result.set(rate.toUserId, rate.scoreGiven ?? rate.rate);
      }
    }
    return result;
  }
  save(s: ServiceOffering, expected?: number): ServiceOffering {
    this.db.write(state => {
      const t = state.serviceOfferings;
      if (t.byId[s.id]?.version !== expected) throw new Error('service.changed');
      return { ...state, serviceOfferings: { ids: t.byId[s.id] ? t.ids : [...t.ids, s.id], byId: { ...t.byId, [s.id]: structuredClone(s) } } };
    }); return structuredClone(s);
  }
}
