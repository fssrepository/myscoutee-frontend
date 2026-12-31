import { adminGraphStatistics } from '../../builders/affinity/admin-graph-statistics.builder';
import type { AdminStatsDashboardDto, AdminStatsBreakdownItemDto, AdminAffinityGraphDto } from "../../../../contracts/administration/admin.interface";
import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { APP_INDEXED_DB_KEYS } from '../../../../common/product-storage';

@Injectable({
  providedIn: 'root'
})
export class LocalAdminStatsRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  async whenReady(): Promise<void> {
    await this.memoryDb.whenReady();
  }

  async readStore<T>(groupId: string | null = null): Promise<T | null> {
    const root = await this.memoryDb.readIndexedDbTableEntry<T & { baseGroups?: Record<string, T> }>(APP_INDEXED_DB_KEYS.adminStats);
    if (groupId) return root?.baseGroups?.[groupId] ?? null;
    if (!root) return null;
    const { baseGroups: _groups, ...snapshot } = root;
    return snapshot as T;
  }

  groupForAdmin(adminUserId?: string | null): string | null {
    return this.memoryDb.read().users.byId[adminUserId ?? '']?.workspaceGroupId ?? null;
  }

  /** Local statistics project the same selected base profiles as the other app-admin queries. */
  projectGroupSnapshot(template: AdminStatsDashboardDto, groupId: string | null, graph?: AdminAffinityGraphDto | null): AdminStatsDashboardDto {
    const state = this.memoryDb.read();
    const users = Object.values(state.users.byId).filter(u => (u.workspaceGroupId ?? null) === groupId && !u.admin && !u.operator);
    const ids = new Set(users.map(u => u.id));
    const events = [...new Map(Object.values(state.events.byId).filter(e => ids.has(e.creatorUserId)).map(e => [e.id, e])).values()];
    const assets = Object.values(state.assets.byId).filter(a => ids.has(a.ownerUserId));
    const rates = Object.values(state.userRates.byId).filter(r => ids.has(r.ownerUserId ?? '') && ids.has(r.toUserId) && ids.has(r.fromUserId));
    const statuses = new Map<string, number>();
    const cities = new Map<string, number>();
    const topics = new Map<string, number>();
    const modes = new Map<string, number>();
    const increment = (counts: Map<string, number>, key: string) => {
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    };
    let completion = 0;
    for (const user of users) {
      increment(statuses, user.profileStatus ?? '');
      increment(cities, user.city);
      completion += user.completion ?? 0;
    }
    const active = (statuses.get('public') ?? 0) + (statuses.get('friends only') ?? 0);
    const onboarding = statuses.get('onboarding') ?? 0;
    const inactive = statuses.get('inactive') ?? 0;
    const deleted = statuses.get('deleted') ?? 0;
    const today = new Date();
    const timeline = Array.from({ length: 14 }, (_, i) => {
      const dateKey = new Date(today.getTime() - (13 - i) * 86400000).toISOString().slice(0, 10);
      return { dateKey, label: dateKey, registrations: 0, activeUsers: 0, ratings: 0, events: 0, assets: 0, messages: 0, moderation: 0 };
    });
    const days = new Map(timeline.map(day => [day.dateKey, { day, owners: new Set<string>() }]));
    const weeklyUsers = new Set<string>();
    const weekStart = today.getTime() - 7 * 86400000;
    for (const rate of rates) {
      const timestamp = rate.updatedAtIso ?? rate.createdAtIso;
      const bucket = days.get(timestamp.slice(0, 10));
      if (bucket) {
        bucket.day.ratings++;
        bucket.day.activeUsers = bucket.owners.add(rate.ownerUserId!).size;
      }
      if (Date.parse(timestamp) >= weekStart) weeklyUsers.add(rate.ownerUserId!);
    }
    let activeEvents = 0;
    for (const event of events) {
      if (event.status === 'A') activeEvents++;
      increment(modes, event.mode ?? 'Casual');
      for (const topic of event.topics ?? []) increment(topics, topic);
      const bucket = days.get(event.startAtIso.slice(0, 10));
      if (bucket) bucket.day.events++;
    }
    for (const asset of assets) {
      const bucket = days.get(asset.createdAtIso.slice(0, 10));
      if (bucket) bucket.day.assets++;
    }
    const messages = new Map<string, string>();
    for (const message of Object.values(state.chatMessages.byId)) {
      if (ids.has(message.ownerUserId)) messages.set(message.messageId, message.sentAtIso);
    }
    for (const timestamp of messages.values()) {
      const bucket = days.get(timestamp.slice(0, 10));
      if (bucket) bucket.day.messages++;
    }
    const values: Record<string, number> = {
      'active-profiles': active, 'onboarding-users': onboarding, 'inactive-profiles': inactive,
      'departed-users': deleted, 'active-events': activeEvents,
      'all-events': events.length, 'all-assets': assets.length,
      'profile.registered': users.length, 'profile.active': active, 'profile.onboarding': onboarding,
      'profile.inactive': inactive, 'profile.deleted': deleted, 'tried-users': users.length,
      'profile-fill-average': users.length ? Math.round(completion / users.length) : 0,
      'rates.synced': rates.length, profiles: users.length, matching: rates.length, events: events.length, assets: assets.length
    };
    const breakdown = (counts: Map<string, number>, total: number, icon: string): AdminStatsBreakdownItemDto[] =>
      [...counts].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ key: label, labelKey: '', label, value, total, icon, tone: 'blue' }));
    const members = Object.values(state.activityMembers.byId);
    values['chat.message.sent'] = messages.size;
    values['chats'] = messages.size;
    values['active-users'] = weeklyUsers.size;
    values['active-users-7d'] = weeklyUsers.size;
    const activityTotal = template.activityMix.reduce((sum, item) => sum + (values[item.key] ?? 0), 0);
    const health = Math.min(100, 92 + Math.floor((users.length + rates.length + events.length) / 25));
    return { ...template, generatedAtIso: today.toISOString(), healthScore: health, healthLabelKey: 'stats.health.good',
      kpis: template.kpis.map(m => ({ ...m, value: values[m.key] ?? 0, valueLabel: `${values[m.key] ?? 0}`, caption: '', percent: users.length ? Math.min(100, Math.round((values[m.key] ?? 0) * 100 / users.length)) : 0 })),
      segments: template.segments.map(s => ({ ...s, summary: '', total: s.items.reduce((sum, item) => sum + (values[item.key] ?? 0), 0),
        healthPercent: 0, items: s.items.map(i => ({ ...i, value: values[i.key] ?? 0, total: Math.max(users.length, values[i.key] ?? 0) })) })),
      attention: [], topCities: breakdown(cities, users.length, 'location_on'),
      topTopics: breakdown(topics, events.length, 'local_offer'),
      eventTypes: breakdown(modes, events.length, 'category'), timeline,
      activityMix: template.activityMix.map(m => ({ ...m, value: values[m.key] ?? 0, total: activityTotal })),
      graph: adminGraphStatistics(template.graph, graph, users, rates, members, today)
    };
  }

  async writeStore(store: AdminStatsDashboardDto, groupId: string | null = null): Promise<void> {
    await this.memoryDb.updateIndexedDbTableEntry<AdminStatsDashboardDto & { baseGroups?: Record<string, AdminStatsDashboardDto> }>(APP_INDEXED_DB_KEYS.adminStats,
      root => groupId ? { ...root!, baseGroups: { ...root?.baseGroups, [groupId]: store } } : { ...store, baseGroups: root?.baseGroups });
  }

  async refreshGroup(groupId: string | null, graph: AdminAffinityGraphDto | null): Promise<void> {
    const previous = await this.readStore<AdminStatsDashboardDto & { projectionSource?: string }>(groupId);
    const template = previous ?? await this.readStore<AdminStatsDashboardDto>();
    if (!template) throw new Error('Demo stats snapshot is not bootstrapped.');
    const next = this.projectGroupSnapshot(template, groupId, graph);
    const today = next.generatedAtIso.slice(0, 10);
    if (previous?.projectionSource === 'local-records-v1') {
      const history = new Map(previous.graph.timeline.map(day => [day.dateKey, day]));
      next.graph.timeline = next.graph.timeline.map(day => day.dateKey === today ? day : history.get(day.dateKey) ?? day);
    }
    await this.writeStore(Object.assign(next, { projectionSource: 'local-records-v1' }), groupId);
  }
}
