import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AdminStatsService, type AdminStatsDashboardDto } from '../../../shared/core';
import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AdminStatsPopupComponent } from './admin-stats-popup.component';

function dashboard(): AdminStatsDashboardDto {
  const timeline = ['first', 'last'].map((dateKey, index) => ({
    dateKey, label: dateKey, registrations: 0, activeUsers: index + 1, ratings: 0,
    events: 0, assets: 0, messages: 0, moderation: 0
  }));
  return {
    generatedAtIso: '', source: 'demo', healthScore: 0, healthLabelKey: '', healthSummaryKey: '',
    kpis: [], segments: [], attention: [], topCities: [], topTopics: [], timeline,
    eventTypes: [], activityMix: [],
    graph: {
      healthScore: 0, healthLabelKey: '', insightKey: '', metrics: [], signals: [], timeline: [],
      communities: [{ key: 'city', labelKey: '', value: 10, total: 20 }],
      bridgeUsers: [{ key: 'bridge', labelKey: '', value: 1 }]
    }
  };
}

describe('admin stats chart', () => {
  it('moves the cursor without rebuilding the series and follows the same date on refresh', () => {
    TestBed.configureTestingModule({ providers: [
      { provide: AdminMenuStore, useValue: { activePopup: signal(null) } },
      { provide: AdminStatsService, useValue: {} },
      { provide: WorkspaceUserProfileStore, useValue: {} }
    ] });
    const component = TestBed.runInInjectionContext(() => new AdminStatsPopupComponent());
    const data = dashboard();
    component['stats'].set(data);
    const chart = component['dashboard']()!;
    expect(chart.series[0].points).toBe('12,58 288,22');
    expect(component['marker']()?.dateKey).toBe('last');
    component['selectTimelinePoint'](data.timeline[0]);
    expect(component['marker']()).toMatchObject({ dateKey: 'first', x: 12, y: 58 });
    expect(component['dashboard']()!.series).toBe(chart.series);
    expect(component['graphMarker']()).toBeUndefined();
    expect(component['graph']()!.links[0]).toMatchObject({ from: [26, 28], to: [26, 28] });
    component['stats'].set({ ...data, timeline: [{ ...data.timeline[0], activeUsers: 5 }, data.timeline[1]] });
    expect(component['marker']()).toMatchObject({ dateKey: 'first', activeUsers: 5, y: 22 });
    component['stats'].set({ ...data, timeline: [] });
    expect(component['marker']()).toBeUndefined();
  });
});
