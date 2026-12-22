import { TestBed } from '@angular/core/testing';

import { TRANSPORT_ADAPTERS, ADAPTER_LOADERS, cachedAdapterType, HTTP_ADAPTER, LOCAL_ADAPTER } from '../../product-adapters';
import { HttpUserExperiencesService } from '../../../http/services/accounts/user-experiences.service';
import { LocalUserExperiencesService } from '../../../local/source/services/accounts/user-experiences.service';

describe('Workspace adapter registrations', () => {
  const local = { queryUserExperiences: vi.fn(), saveUserExperiences: vi.fn() };
  const http = { queryUserExperiences: vi.fn(), saveUserExperiences: vi.fn() };

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [
      { provide: LocalUserExperiencesService, useValue: local },
      { provide: HttpUserExperiencesService, useValue: http }
    ] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('binds local experiences through the workspace registry without loading HTTP', async () => {
    const httpLoader = vi.spyOn(ADAPTER_LOADERS, HTTP_ADAPTER.USER_EXPERIENCES);
    const proxy = TestBed.inject(TRANSPORT_ADAPTERS);
    expect(await proxy.get(LOCAL_ADAPTER.USER_EXPERIENCES)).toBe(local);
    expect(httpLoader).not.toHaveBeenCalled();
  });

  it('loads HTTP independently without loading local code', async () => {
    const localLoader = vi.spyOn(ADAPTER_LOADERS, LOCAL_ADAPTER.USER_EXPERIENCES);
    const httpLoader = vi.spyOn(ADAPTER_LOADERS, HTTP_ADAPTER.USER_EXPERIENCES)
      .mockResolvedValue(HttpUserExperiencesService);
    expect(await TestBed.inject(TRANSPORT_ADAPTERS).get(HTTP_ADAPTER.USER_EXPERIENCES)).toBe(http);
    expect(httpLoader).toHaveBeenCalledTimes(1);
    expect(localLoader).not.toHaveBeenCalled();
  });

  it('preserves synchronous reads and method binding while leaving the counterpart unconstructed', async () => {
    const items: unknown[] = [];
    const localInstance = { items, peekItemsByUser() { return this.items; } };
    const localFactory = vi.fn(() => localInstance);
    const httpFactory = vi.fn(() => ({}));
    const localType = cachedAdapterType(LOCAL_ADAPTER.EVENTS)!;
    const httpType = cachedAdapterType(HTTP_ADAPTER.EVENTS)!;
    TestBed.configureTestingModule({ providers: [
      { provide: localType, useFactory: localFactory },
      { provide: httpType, useFactory: httpFactory }
    ] });
    const proxy = TestBed.inject(TRANSPORT_ADAPTERS);
    const localReference = proxy.reference(LOCAL_ADAPTER.EVENTS);
    proxy.reference(HTTP_ADAPTER.EVENTS);
    expect(localFactory).not.toHaveBeenCalled();
    expect(httpFactory).not.toHaveBeenCalled();
    expect(localReference.peekItemsByUser('actor')).toBe(items);
    expect(localReference.peekItemsByUser('actor')).toBe(items);
    expect(await proxy.get(LOCAL_ADAPTER.EVENTS)).toBe(TestBed.inject(localType));
    expect(localFactory).toHaveBeenCalledTimes(1);
    expect(httpFactory).not.toHaveBeenCalled();
  });
});
