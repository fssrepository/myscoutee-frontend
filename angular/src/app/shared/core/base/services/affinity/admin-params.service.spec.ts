import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import type { AdminParamFieldDto, AdminParamsDemoStore } from '../../../contracts/administration/admin.interface';
import { LocalAdminParamsRepository } from '../../../local/source/repositories/affinity/admin-params.repository';
import { AdminParamsService } from './admin-params.service';

const date = '2026-01-01T10:00:00.000Z';
const limit: AdminParamFieldDto = {
  key: 'limit', label: 'Limit', group: 'Search', valueType: 'number', numberValue: 3
};
const strategy: AdminParamFieldDto = {
  key: ' mode ', label: '', group: 'Search Filter', valueType: 'text', textValue: ' fast ',
  options: [{ value: ' fast ', label: ' ' }], strategy: ' fast ', readOnly: true
};
const section = {
  key: 'matching', label: 'Matching', version: 2, changedDate: date, changedBy: 'system',
  summary: 'Initial settings', fields: [limit]
};
const state = { sections: [section], updatedDate: date };
const skipDelay = { skipDemoDelay: true };

function setup(mode: 'local' | 'http') {
  let store: AdminParamsDemoStore = {
    ...state, sections: [section, { ...section, key: 'other', version: 4 }],
    historyBySection: { matching: [{ ...section, active: true }] }
  };
  const readStore = vi.fn(async () => store);
  const writeStore = vi.fn(async (next: AdminParamsDemoStore) => { store = next; });
  const waitForRouteDelay = vi.fn().mockResolvedValue(undefined);
  const withRequestTimeout = vi.fn((_route: string, work: Promise<unknown>) => work);
  const get = vi.fn(), post = vi.fn();
  TestBed.configureTestingModule({ providers: [
    { provide: SessionService, useValue: {} },
    { provide: LocalAdminParamsRepository, useValue: { whenReady: vi.fn(), readStore, writeStore } },
    { provide: RouteDelayService, useValue: { waitForRouteDelay, withRequestTimeout } },
    { provide: HttpClient, useValue: { get, post } }
  ] });
  const service = TestBed.inject(AdminParamsService);
  service['resolveRouteMode'] = () => mode;
  return { service, readStore, writeStore, waitForRouteDelay, withRequestTimeout, get, post };
}

afterEach(() => {
  vi.useRealTimers();
  TestBed.resetTestingModule();
});

describe('Local admin parameters', () => {
  it('versions across sections and restores a previous value as a new active version', async () => {
    const { service, readStore, writeStore, waitForRouteDelay } = setup('local');
    const before = await service.loadParamsState('admin', skipDelay);
    const saved = await service.saveParamsSection(' matching ', [strategy], ' ', 'admin', skipDelay);
    expect(saved.sections[1]).toEqual(before.sections[1]);
    expect(saved.sections[0]).toMatchObject({
      version: 5, changedBy: 'admin', summary: 'Updated Matching parameters.',
      summaryKey: 'admin.params.summary.updated.matching',
      fields: [{ key: 'mode', label: 'mode', labelKey: 'admin.params.field.mode',
        groupKey: 'admin.params.group.search.filter', textValue: 'fast', numberValue: null,
        options: [{ value: 'fast', label: 'fast', labelKey: 'admin.params.strategy.fast' }],
        strategyKey: 'admin.params.strategy.fast', readOnly: true }]
    });
    expect(readStore).toHaveBeenCalledWith('admin');
    expect(writeStore).toHaveBeenCalledWith(expect.anything(), 'admin');
    expect(waitForRouteDelay).not.toHaveBeenCalled();
    const restored = await service.revertParamsSection(' matching ', 2.8, 'admin');
    expect(waitForRouteDelay.mock.calls.map(([route]) => route)).toEqual(['/admin/params/revert']);
    expect(restored.sections[0]).toMatchObject({ version: 6, fields: before.sections[0].fields,
      summary: 'Reverted Matching parameters to version 2.' });
    const history = await service.loadParamsHistory(' matching ', 'admin', skipDelay);
    expect(history.versions).toMatchObject([
      { version: 6, active: true, configId: 'demo-params-v6' },
      { version: 5, active: false, fields: [{ textValue: 'fast' }] },
      { version: 2, active: false, fields: [{ numberValue: 3 }] }
    ]);
    expect(await service.revertParamsSection('matching', 42, 'admin')).toEqual(restored);
    expect(writeStore).toHaveBeenCalledTimes(2);
  });

  it('starts history for a legacy store and uses the demo identity for anonymous edits', async () => {
    const { service, readStore } = setup('local');
    readStore.mockResolvedValueOnce({ ...state, historyBySection: {} });
    const saved = await service.saveParamsSection('matching', [limit], ' Adjust limit ');
    expect(saved.sections[0]).toMatchObject({ changedBy: 'demo-admin', version: 3, summary: 'Adjust limit' });
    expect(await service.loadParamsHistory('missing')).toEqual({
      sectionKey: 'missing', label: 'missing', labelKey: 'admin.params.section.missing', versions: []
    });
  });

  it('propagates a missing store after the simulated delay without writing defaults', async () => {
    const { service, readStore, writeStore, waitForRouteDelay } = setup('local');
    readStore.mockResolvedValueOnce({ ...state, sections: [], historyBySection: {} });
    await expect(service.loadParamsState()).rejects.toThrow('Demo params store is not bootstrapped.');
    expect(waitForRouteDelay).toHaveBeenCalledOnce();
    expect(writeStore).not.toHaveBeenCalled();
  });
});

describe('HTTP admin parameters', () => {
  it('normalizes labels, dates, numeric fields and a missing section list at the transport boundary', async () => {
    const { service, get } = setup('http');
    vi.useFakeTimers();
    vi.setSystemTime(new Date(date));
    get.mockReturnValueOnce(of({ sections: [{ key: ' matching ', summary: 'Updated Matching parameters.',
      fields: [{ key: ' limit ', numberValue: 'bad' }] }] })).mockReturnValueOnce(of({}));
    expect(await service.loadParamsState(' admin ')).toMatchObject({
      updatedDate: date, sections: [{ key: 'matching', label: 'matching', labelKey: 'admin.params.section.matching',
        summaryKey: 'admin.params.summary.updated.matching', changedBy: 'system', changedDate: date, version: 1,
        fields: [{ key: 'limit', valueType: 'number', numberValue: 0, group: 'General' }] }]
    });
    expect(get).toHaveBeenCalledWith(expect.stringMatching(/\/admin\/params$/), { params: { adminUserId: 'admin' } });
    expect(await service.loadParamsState()).toEqual({ sections: [], updatedDate: date });
  });

  it('encodes the history and revert paths and sends normalized save and revert payloads', async () => {
    const { service, post, get, withRequestTimeout } = setup('http');
    post.mockReturnValue(of(state));
    get.mockReturnValueOnce(of({ sectionKey: 'a/b', versions: [{ version: 1 }, { version: 4, active: true }] }));
    const saved = await service.saveParamsSection(' a/b ', [strategy], 'Edit', ' admin ');
    expect(post).toHaveBeenCalledWith(expect.stringMatching(/\/admin\/params$/), expect.objectContaining({
      sectionKey: 'a/b', adminUserId: 'admin', summary: 'Edit', fields: [expect.objectContaining({ key: 'mode' })]
    }));
    expect((await service.loadParamsHistory(' a/b ', ' admin ')).versions).toMatchObject([
      { version: 4, active: true }, { version: 1, active: false }
    ]);
    expect(get).toHaveBeenCalledWith(expect.stringMatching(/\/a%2Fb\/history$/), { params: { adminUserId: 'admin' } });
    expect(await service.revertParamsSection(' a/b ', 0, ' admin ')).toEqual(saved);
    expect(post).toHaveBeenLastCalledWith(expect.stringMatching(/\/a%2Fb\/revert$/), { adminUserId: 'admin', version: 1 });
    expect(withRequestTimeout.mock.calls.map(([route]) => route)).toEqual([
      '/admin/params/save', '/admin/params/history', '/admin/params/revert'
    ]);
  });

  it('accepts empty history but rejects missing state on load, save or revert', async () => {
    const { service, get, post } = setup('http');
    get.mockReturnValue(of(null));
    post.mockReturnValue(of(null));
    expect(await service.loadParamsHistory('matching')).toMatchObject({ label: 'matching', versions: [] });
    await expect(service.loadParamsState()).rejects.toThrow('Admin params state is unavailable.');
    await expect(service.saveParamsSection('matching', [], '')).rejects.toThrow('save returned no state');
    await expect(service.revertParamsSection('matching', 1)).rejects.toThrow('revert returned no state');
  });
});
