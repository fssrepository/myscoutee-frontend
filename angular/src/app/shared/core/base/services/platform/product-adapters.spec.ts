import { TestBed } from '@angular/core/testing';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';

import { TRANSPORT_ADAPTERS, ADAPTER_LOADERS, cachedAdapterType, HTTP_ADAPTER, LOCAL_ADAPTER } from '../../product-adapters';
import { ContactsService } from '../accounts/contacts.service';
import { WorkspaceContactsRepository } from '../../../local/source/repositories/accounts/workspace-contacts.repository';
import { WorkspaceUsersRepository } from '../../../local/source/repositories/accounts/workspace-users.repository';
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

  it('uses the local chat request snapshot and persists decisions without loading HTTP', async () => {
    const records = [{ id: 'request', status: 'pending', requestedBy: 'peer', version: 3 }];
    const contacts = {
      queryContactRecordsByUser: vi.fn().mockReturnValue([]),
      queryChatAccess: vi.fn().mockReturnValue(records),
      changeChatAccess: vi.fn(),
      flushToIndexedDb: vi.fn().mockResolvedValue(undefined)
    };
    const users = { queryUserById: vi.fn().mockReturnValue({ activities: { contactRequestsPending: 1 } }) };
    const delay = vi.fn().mockResolvedValue(undefined);
    TestBed.configureTestingModule({ providers: [
      { provide: SessionService, useValue: { activeUserId: () => 'member' } },
      { provide: WorkspaceContactsRepository, useValue: contacts },
      { provide: WorkspaceUsersRepository, useValue: users },
      { provide: RouteDelayService, useValue: { waitForRouteDelay: delay } }
    ] });
    const httpLoader = vi.spyOn(ADAPTER_LOADERS, HTTP_ADAPTER.CONTACTS);
    const service = TestBed.inject(ContactsService);
    expect(await service.loadChatAccess()).toEqual({ records, contacts: [], pendingCount: 1, blockedCount: 0 });
    expect(contacts.queryChatAccess).toHaveBeenCalledExactlyOnceWith('member');
    expect(contacts.flushToIndexedDb).not.toHaveBeenCalled();

    users.queryUserById.mockReturnValue({ activities: { contactRequestsPending: 0 }, blockedUserIds: ['other'] });
    const approved = [{ ...records[0], status: 'approved', version: 4 }];
    contacts.queryChatAccess.mockReturnValue(approved);
    expect(await service.changeChatAccess('peer', 'approve', 3)).toEqual({
      records: approved, contacts: [], pendingCount: 0, blockedCount: 1
    });
    expect(contacts.changeChatAccess).toHaveBeenCalledExactlyOnceWith('member', 'peer', 'approve', 3, undefined);
    expect(contacts.flushToIndexedDb).toHaveBeenCalledTimes(1);
    expect(delay).toHaveBeenCalledTimes(2);
    expect(httpLoader).not.toHaveBeenCalled();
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
    const event = { id: 'trip' };
    const localInstance = { event, peekKnownItemById() { return this.event; } };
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
    expect(localReference.peekKnownItemById('actor', 'trip')).toBe(event);
    expect(localReference.peekKnownItemById('actor', 'trip')).toBe(event);
    expect(await proxy.get(LOCAL_ADAPTER.EVENTS)).toBe(TestBed.inject(localType));
    expect(localFactory).toHaveBeenCalledTimes(1);
    expect(httpFactory).not.toHaveBeenCalled();
  });
});
