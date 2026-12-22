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
    return new Map(rates.ids.map(id => rates.byId[id]).filter(rate => rate.fromUserId === profileId && !rate.campaignId).map(rate => [rate.toUserId, rate.scoreGiven ?? rate.rate]));
  }
  save(s: ServiceOffering, expected?: number): ServiceOffering {
    this.db.write(state => {
      const t = state.serviceOfferings;
      if (t.byId[s.id]?.version !== expected) throw new Error('service.changed');
      return { ...state, serviceOfferings: { ids: t.byId[s.id] ? t.ids : [...t.ids, s.id], byId: { ...t.byId, [s.id]: structuredClone(s) } } };
    }); return structuredClone(s);
  }
}
