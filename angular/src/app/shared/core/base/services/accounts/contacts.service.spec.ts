import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { HTTP_ADAPTER, TRANSPORT_ADAPTERS } from '../../product-adapters';
import { HttpContactsService } from '../../../http/services/accounts/contacts.service';
import { ContactsService } from './contacts.service';

describe('Contact requests', () => {
  let service: ContactsService;
  let http: HttpTestingController;
  const request = (method: string, suffix: string) => http.expectOne(r =>
    r.method === method && r.url.endsWith('/navigator/contacts' + suffix));

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: SessionService, useValue: {} },
      { provide: TRANSPORT_ADAPTERS, useValue: {
        reference: (id: unknown) => id === HTTP_ADAPTER.CONTACTS ? TestBed.inject(HttpContactsService) : {}
      } }
    ] });
    service = TestBed.inject(ContactsService);
    Object.assign(service, { resolveRouteMode: () => 'http' });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('saves and deletes in one request each and normalizes the returned list', async () => {
    const write = service.saveContacts(' actor ', []);
    const put = request('PUT', '');
    expect(put.request.body).toEqual({ userId: 'actor', contacts: [] });
    put.flush([null, {}, { id: ' manual ', name: ' Maya ', gender: 'woman', city: ' Paris ',
      initials: ' M ', avatarUrl: ' image ', headline: ' News ', createdAtIso: ' then ', updatedAtIso: ' now ',
      methods: [null, {}, { type: 'email', value: '  ' }, { type: ' email ', value: ' test@example.com ', id: ' address ' },
        { type: 'unknown', value: ' 123 ' }] }, { userId: ' peer ' }]);
    const contacts = await write;
    expect(contacts).toHaveLength(2);
    expect(contacts[0]).toEqual({
      id: 'manual', userId: '', name: 'Maya', initials: 'M', gender: 'woman', city: 'Paris',
      avatarUrl: 'image', headline: 'News', createdAtIso: 'then', updatedAtIso: 'now',
      methods: [{ id: 'address', type: 'email', value: 'test@example.com' }, { id: '', type: 'phone', value: '123' }]
    });
    expect(contacts[1]).toMatchObject({ id: 'peer', userId: 'peer', name: 'Contact', methods: [] });
    const retry = service.saveContacts('actor', contacts);
    const copy = request('PUT', '');
    contacts[0].methods[0].value = 'edited';
    expect(copy.request.body.contacts[0].methods[0].value).toBe('test@example.com');
    copy.flush(null);
    expect(await retry).toEqual([]);
    const remove = service.deleteContact(' actor ', ' a/b ');
    const del = request('DELETE', '/a%2Fb');
    expect(del.request.body).toEqual({ userId: 'actor' });
    del.flush([{ id: 'kept' }]);
    expect(await remove).toMatchObject([{ id: 'kept' }]);
  });

  it('gets the visible user and experiences together with a single escaped profile request', async () => {
    const result = service.loadContactProfile(' a/b ');
    const user = { id: 'a/b', languages: ['English'], images: ['image'],
      profileDetails: [{ title: 'Education', rows: [{ labelKey: 'key', value: 'test', options: ['A'] }, {}] }, {}],
      activities: { event: { active: 3 }, asset: { active: 2 }, feedbackCounts: { pending: 1 } } };
    request('GET', '/a%2Fb/profile').flush({ user, experiences: [{}, { id: ' one ', title: ' Engineer ' }],
      hiddenFields: [2, 'profile.profession', null] });
    const response = await result;
    expect(response).toMatchObject({ hiddenFields: ['profile.profession'], experiences: [{ id: 'one', title: 'Engineer' }] });
    expect(response.user?.profileDetails?.[0].rows[1]).toMatchObject({ labelKey: '', value: '', options: [] });
    expect(response.user?.activities.event).toEqual({ active: 3 });
    expect(response.user?.activities.asset).not.toBe(user.activities.asset);
    expect(response.user?.activities.feedbackCounts).not.toBe(user.activities.feedbackCounts);
    response.user!.profileDetails![0].rows[0].options.push('B');
    expect(user.profileDetails[0].rows![0].options).toEqual(['A']);
  });

  it('skips missing targets and handles empty or partial profile responses', async () => {
    expect(await service.loadContactProfile(' ')).toEqual({ user: null, experiences: [] });
    const denied = service.loadContactProfile('denied');
    request('GET', '/denied/profile').flush(null);
    expect(await denied).toEqual({ user: null, experiences: [], hiddenFields: [] });
    const partial = service.loadContactProfile('partial');
    request('GET', '/partial/profile').flush({ user: { id: 'partial' } });
    expect((await partial).user).toMatchObject({ languages: [], images: [], profileDetails: [] });
  });
});
