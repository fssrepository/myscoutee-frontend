import { LocalFeedbackEvaluationsRepository } from '../../repositories/feedback/feedback-evaluations.repository';
import { LocalCommunityAccessService } from '../community/community-access.service';
import { LocalCommunityGroupsRepository } from '../../repositories/groups/community-groups.repository';
import { LocalServiceOfferingsRepository } from '../../repositories/community/service-offerings.repository';
import { FeedbackDetailDto, type FeedbackEvaluation } from '../../../../contracts/feedback/feedback.interface';
import { LocalEventsRepository } from '../../repositories/events/events.repository';
import { WorkspaceNotificationsRepository } from '../../repositories/notifications/workspace-notifications.repository';
import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { SeedUsersRepository } from '../../../seed/repositories/accounts/users-seed.repository';
import { SeedCommunityGroupsRepository } from '../../../seed/repositories/groups/community-groups-seed.repository';
import { SeedCommunityCasesRepository } from '../../../seed/repositories/community/community-cases-seed.repository';
import { SeedServiceOfferingsRepository } from '../../../seed/repositories/community/service-offerings-seed.repository';
import { LocalCommunityCasesRepository } from '../../repositories/community/community-cases.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalFeedbackRepository } from '../../repositories/feedback/feedback.repository';
import { FEEDBACK_EVALUATIONS_TABLE_NAME, FEEDBACK_STATES_TABLE_NAME } from '../../entity/feedback/feedback.entity';
import { LocalFeedbackService } from './feedback.service';
import { activeCaseParticipantIds } from '../../entity/community/community-case.entity';

describe('Local feedback pagination', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('excludes blocks in either direction from feedback choices and stored responses', async () => {
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    const [me, outgoing, incoming, visible] = TestBed.inject(SeedUsersRepository).seedDefaults().filter(u => !u.workspaceGroupId);
    const feedback = TestBed.inject(LocalFeedbackRepository);
    const users = TestBed.inject(WorkspaceUsersRepository);
    const rows = [outgoing, incoming, visible].map(({ id }) => ({
      id, userId: id, eventId: 'event', removed: false, submittedAtIso: null, organizerNote: 'note', answersByCardId: {}
    }));
    db.write(state => ({ ...state, users: { ...state.users, byId: { ...state.users.byId,
      [me.id]: { ...state.users.byId[me.id], blockedUserIds: [outgoing.id] },
      [incoming.id]: { ...state.users.byId[incoming.id], blockedUserIds: [me.id] }
    } }, [FEEDBACK_STATES_TABLE_NAME]: { ids: rows.map(row => row.id), byId: Object.fromEntries(rows.map(row => [row.id, row])) } }));
    const ids = users.queryVisibleUsers(me.id).map(user => user.id);
    expect(ids).toContain(visible.id);
    expect(ids).not.toContain(incoming.id);
    expect(ids).not.toContain(outgoing.id);
    expect(feedback.queryReceivedFeedback(me.id, ['event'])[0].entries.map(row => row.viewerUserId)).toEqual([visible.id]);
    expect(db.read()[FEEDBACK_STATES_TABLE_NAME].ids).toHaveLength(3);
  });

  it('pages worker-created feedback with image metadata and moves a submitted answer between buckets', async () => {
    TestBed.configureTestingModule({ providers: [
      { provide: RouteDelayService, useValue: { waitForRouteDelay: async () => undefined } }
    ] });
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    const users = TestBed.inject(SeedUsersRepository).seedDefaults();
    TestBed.inject(SeedCommunityGroupsRepository).seedDefaults(users);
    TestBed.inject(SeedCommunityCasesRepository).seedDefaults();
    TestBed.inject(SeedServiceOfferingsRepository).seedDefaults();
    const actor = users.find(u => u.name === 'Alex Turner' && !u.workspaceGroupId)!.id;
    const repository = TestBed.inject(LocalCommunityCasesRepository);
    const service = TestBed.inject(LocalFeedbackService);
    const source = repository.findCase('community-case-park-meters')!;
    for (let i = 0; i < 13; i++) {
      const completed = { ...structuredClone(source), id: `feedback-page-${i}`, status: 'completed' as const,
        counterOwners: undefined,
        updatedAtIso: `2026-10-15T12:00:${String(i).padStart(2, '0')}.000Z` };
      const active = activeCaseParticipantIds(completed);
      completed.feedbackWork = { reviewers: active.filter(id => !completed.support.some(p => p.accountId === id)
        || completed.audienceAccountIds.includes(id) || id === completed.ownerAccountId),
        providers: completed.support.filter(p => p.status === 'accepted' && active.includes(p.accountId)),
        createdAtIso: completed.updatedAtIso, caseTitle: completed.title };
      repository.saveCase(completed);
    }
    await service.drain();
    const userId = `group:myscoutee-community:${actor}`;
    const query = { userId, page: 0, pageSize: 12, filter: 'pending' as const };
    const first = await service.loadPage(query);
    expect(first.evaluationCounts['pending']).toBe(13);
    expect(first.evaluations).toHaveLength(12);
    const target = first.evaluations[0].feedback;
    const provider = `group:myscoutee-community:${target.providerAccountId}`;
    const setBlock = (blockedUserIds: string[]) => db.write(state => ({ ...state, users: { ...state.users, byId: {
      ...state.users.byId, [provider]: { ...state.users.byId[provider], blockedUserIds }
    } } }));
    setBlock([userId]);
    const hidden = await service.loadPage(query);
    expect(hidden.evaluations).toEqual([]);
    expect(hidden.evaluationCounts['pending']).toBe(0);
    await expect(service.action(target, { userId, action: 'remove' })).rejects.toThrow('Feedback not found');
    await expect(service.stats(userId, target.providerAccountId)).rejects.toThrow('Feedback not found');
    setBlock([]);
    expect((await service.loadPage(query)).evaluationCounts['pending']).toBe(13);
    const second = await service.loadPage({ ...query, page: 1 });
    expect(second.evaluations).toHaveLength(1);
    expect(new Set([...first.evaluations, ...second.evaluations].map(item => item.feedback.id)).size).toBe(13);
    expect([...first.evaluations, ...second.evaluations].every(item => item.serviceTitle && item.serviceImageUrl)).toBe(true);
    await service.action(target, { userId, action: 'submit',
      criteria: { quality: 8, reliability: 8, communication: 8, value: 10 }, comment: '' });
    expect((await service.loadPage(query)).evaluationCounts['pending']).toBe(12);
    const submitted = await service.loadPage({ ...query, filter: 'feedbacked' });
    expect(submitted.evaluations).toHaveLength(1);
    expect(submitted.evaluations[0].feedback.average).toBe(8.5);
    expect((await service.loadPage({ ...query, page: 1 })).evaluations).toHaveLength(0);
    const stats = await service.stats(userId, target.providerAccountId);
    expect(stats).toMatchObject({ count: 1, average: 8.5, criteria: { quality: 8, value: 10 } });
    const incoming = await service.loadPage({ ...query, userId: provider, filter: 'own-events' });
    expect(incoming.evaluations.some(row => row.feedback.id === target.id)).toBe(true);
    const next = first.evaluations[1].feedback;
    const batches = TestBed.inject(LocalFeedbackEvaluationsRepository);
    const all = vi.spyOn(batches, 'rows');
    await service.action(next, { userId, action: 'remove' });
    expect(batches.forCase(next.caseId).find(row => row.id === next.id)?.status).toBe('removed');
    await expect(service.action(next, { userId, action: 'remove' })).rejects.toThrow('Feedback changed');
    await expect(service.action(next, { userId, action: 'submit' })).rejects.toThrow('Feedback changed');
    await service.action(next, { userId, action: 'restore' });
    await expect(service.action(next, { userId, action: 'restore' })).rejects.toThrow('Feedback changed');
    await expect(service.action({ ...next, caseId: 'missing' }, { userId, action: 'remove' })).rejects.toThrow('Feedback not found');
    expect(all).not.toHaveBeenCalled();
  });
});

describe('Persistence of event feedback', () => {
  const request = new FeedbackDetailDto({ eventId: 'event', submittedAtIso: '2026-03-04T10:00:00Z', cards: [{
    id: 'feedback-event-event', kind: 'event', eventId: 'event', eventTitle: 'Tennis', eventSubtitle: '',
    eventImageUrl: '', eventLabel: '', eventTimeframe: '', eventStartAtIso: '', targetUserId: 'host',
    targetName: 'Alex', answerPrimary: 'good', answerSecondary: 'timing', eventComment: 'Great game!'
  }] });

  async function setup() {
    TestBed.configureTestingModule({ providers: [
      { provide: RouteDelayService, useValue: { waitForRouteDelay: async () => undefined } }
    ] });
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    const [guest, host] = TestBed.inject(SeedUsersRepository).seedDefaults();
    const users = TestBed.inject(WorkspaceUsersRepository);
    const events = TestBed.inject(LocalEventsRepository);
    const repository = TestBed.inject(LocalFeedbackRepository);
    const notifications = vi.spyOn(TestBed.inject(WorkspaceNotificationsRepository), 'append').mockImplementation(() => undefined!);
    const service = TestBed.inject(LocalFeedbackService);
    const record = {
      id: 'event', title: 'Tennis', startAtIso: '2020-03-01T10:00Z', endAtIso: '2020-03-01T11:00Z',
      type: 'events', userId: guest.id, creatorUserId: host.id, mode: 'Casual', status: 'A',
      acceptedMemberUserIds: [guest.id, host.id], pendingMemberUserIds: []
    } as any;
    const candidates = vi.spyOn(events, 'queryFeedbackCandidateItemsByUser').mockReturnValue([record]);
    vi.spyOn(events, 'queryEventRecordById').mockReturnValue(record);
    vi.spyOn(events, 'feedbackAdminUserIds').mockReturnValue([host.id]);
    const query = { userId: guest.id, eventId: 'event' };
    const submission = new FeedbackDetailDto({ ...request, cards: [{ ...request.cards[0], targetUserId: host.id }] });
    return { db, guest, host, users, events, repository, notifications, service, query, candidates, submission };
  }

  it('rejects an empty submission without changing state', async () => {
    const { guest, service, repository } = await setup();
    await expect(service.submit(guest.id, new FeedbackDetailDto({ eventId: 'event' }))).rejects.toThrow();
    expect(repository.queryFeedbackStates(guest.id)).toEqual([]);
  });

  it('does not use a client-supplied timestamp as proof that the write persisted', async () => {
    const { service, repository, guest, submission } = await setup();
    vi.spyOn(repository, 'submitFeedback').mockImplementation(() => undefined);
    await expect(service.submit(guest.id, submission)).rejects.toThrow('persistence was not confirmed');
  });

  it('loads one event without materializing the feedback history and notifies its host once', async () => {
    const { service, repository, guest, submission, host, notifications, candidates, query } = await setup();
    const history = vi.spyOn(repository, 'queryFeedbackStates');
    expect((await service.loadDetail(query)).cards[0].targetUserId).toBe(host.id);
    expect((await service.submit(guest.id, submission)).submittedAtIso).toBe(submission.submittedAtIso);
    expect((await service.loadDetail(query)).cards[0].eventComment).toBe('Great game!');
    await service.submit(guest.id, submission);
    expect(notifications).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ recipientUserId: host.id, senderUserId: guest.id })]);
    expect(history).not.toHaveBeenCalled();
    expect(candidates).toHaveBeenCalledWith(guest.id, 'event');
  });

  it('rejects a missing user, event or mismatched answer without persisting', async () => {
    const { guest, service, submission, repository } = await setup();
    await expect(service.submit('', submission)).rejects.toThrow('required');
    await expect(service.submit(guest.id, new FeedbackDetailDto())).rejects.toThrow('required');
    for (const change of [{ id: 'other' }, { kind: 'attendee' as const }, { targetUserId: 'other' }]) {
      const wrong = new FeedbackDetailDto({ ...submission, cards: [{ ...submission.cards[0], ...change }] });
      await expect(service.submit(guest.id, wrong)).rejects.toThrow('Invalid feedback target');
    }
    vi.spyOn(repository, 'submitFeedback').mockImplementation(() => undefined);
    vi.spyOn(repository, 'queryFeedbackState').mockReturnValue({
      eventId: 'event', submittedAtIso: '2020-03-01', removed: false, organizerNote: ''
    });
    await expect(service.submit(guest.id, submission)).rejects.toThrow('persistence was not confirmed');
  });

  it('restores a removed event and persists organizer notes and statistics', async () => {
    const { service, guest, host, submission, events, repository, query } = await setup();
    const [record] = events.queryFeedbackCandidateItemsByUser(guest.id);
    vi.spyOn(events, 'queryItemsByUser').mockReturnValue([record]);
    await service.saveNote({ ...query, text: ' Great game ' });
    expect((await service.loadDetail(query)).organizerNote).toBe('Great game');
    await service.remove(guest.id, query.eventId);
    expect(repository.queryFeedbackState(guest.id, query.eventId)?.removed).toBe(true);
    await service.restore(guest.id, query.eventId);
    expect(repository.queryFeedbackState(guest.id, query.eventId)?.removed).toBe(false);
    await service.submit(guest.id, submission);
    const stats = await service.loadStatistics({ ...query, userId: host.id });
    expect(stats.totalResponses).toBe(1);
    expect(stats.sections[0].options).toContainEqual({ key: 'good', count: 1 });
  });

  it('returns an empty result for absent identity or event', async () => {
    const { service, query } = await setup();
    for (const invalid of [{ ...query, eventId: '' }, { ...query, userId: ' ' }]) {
      expect((await service.loadDetail(invalid)).cards).toEqual([]);
      expect((await service.loadStatistics(invalid)).totalResponses).toBe(0);
    }
    for (const userId of ['', 'deleted']) {
      expect((await service.loadPage({ userId, page: 0, pageSize: 0, filter: 'pending' })).items).toEqual([]);
    }
    expect((await service.loadDetail({ ...query, userId: 'deleted' })).cards).toEqual([]);
  });

  it('isolates campaign events and hosted responses from other campaigns', async () => {
    const { service, query, candidates, events, repository } = await setup();
    const [record] = events.queryFeedbackCandidateItemsByUser(query.userId);
    const matching = { ...record, campaignId: 'one' };
    candidates.mockReturnValue([record, matching]);
    vi.spyOn(events, 'queryHostingItemsByUser').mockReturnValue([record, matching,
      { ...matching, id: 'trash', status: 'T' }, { ...matching, id: 'invitation', type: 'invitations' }]);
    const received = vi.spyOn(repository, 'queryReceivedFeedback');
    const page = await service.loadPage({ userId: query.userId, page: 1, pageSize: 10, filter: 'pending', campaignId: 'one' });
    expect(page.evaluations).toEqual([]);
    expect(received).toHaveBeenCalledWith(query.userId, ['event']);
  });


  it('handles a non-community workspace and no profile data for a late notification', async () => {
    const { guest, service, query, events, submission, users, notifications } = await setup();
    const groups = TestBed.inject(LocalCommunityGroupsRepository);
    const lookup = users.queryUserById.bind(users);
    const profile = lookup(guest.id)!;
    const find = vi.spyOn(users, 'queryUserById').mockImplementation(id =>
      id === guest.id ? { ...profile, workspaceGroupId: 'other' } : lookup(id));
    const group = vi.spyOn(groups, 'find').mockReturnValue(null);
    const page = { userId: guest.id, page: 0, pageSize: 1, filter: 'pending' as const };
    await service.loadPage(page);
    expect(group).toHaveBeenCalledWith('other');
    find.mockRestore();
    await service.loadPage(page);
    vi.mocked(events.queryEventRecordById).mockReturnValue({ id: query.eventId, title: '' } as any);
    vi.spyOn(users, 'queryUserById').mockImplementation(id =>
      id === guest.id ? { ...profile, name: null!, images: [] } : lookup(id));
    await service.submit(guest.id, submission);
    expect(notifications).toHaveBeenCalledWith([expect.objectContaining({ senderName: null, senderAvatarUrl: null, sourceId: 'event' })]);
  });
});

describe('Local service ratings', () => {
  const criteria = { quality: 8, reliability: 8, communication: 8, value: 10 };
  const rating: FeedbackEvaluation = {
    id: 'case:provider:viewer', caseId: 'case', baseGroupId: 'myscoutee-community', caseTitle: 'Repair',
    serviceId: null, providerAccountId: 'provider', viewerAccountId: 'viewer', status: 'pending',
    average: null, criteria: {}, comment: '', createdAtIso: '2026-03-03', submittedAtIso: null
  };
  async function setup() {
    TestBed.configureTestingModule({ providers: [
      { provide: RouteDelayService, useValue: { waitForRouteDelay: async () => undefined } }
    ] });
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    const cases = TestBed.inject(LocalCommunityCasesRepository);
    const batches = TestBed.inject(LocalFeedbackEvaluationsRepository);
    const access = TestBed.inject(LocalCommunityAccessService);
    vi.spyOn(access, 'actor').mockImplementation(id => id);
    const service = TestBed.inject(LocalFeedbackService);
    return { db, cases, batches, access, service };
  }

  it('drains only one job for concurrent wakes and skips self ratings and duplicates', async () => {
    const { cases, batches, service } = await setup();
    batches.save('case', [rating]);
    const work = { caseId: 'case', work: {
      caseTitle: 'Repair', createdAtIso: '2026-03-03',
      reviewers: ['viewer', 'provider', 'another'], providers: [{ accountId: 'provider', serviceId: null }]
    } };
    const pending = vi.spyOn(cases, 'pendingFeedbackWork').mockReturnValue([work]);
    const all = vi.spyOn(batches, 'rows');
    await Promise.all([service.drain(), service.drain()]);
    expect(pending).toHaveBeenCalledTimes(1);
    expect(all).not.toHaveBeenCalled();
    expect(batches.forCase('case').map(r => r.viewerAccountId)).toEqual(['viewer', 'another']);
  });

  it('releases the worker after a failed wake so a later retry can run', async () => {
    const { cases, service } = await setup();
    const failed = new Error('offline');
    vi.spyOn(cases, 'ready').mockRejectedValueOnce(failed);
    const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      service.wake();
      await vi.waitFor(() => expect(report).toHaveBeenCalledWith('Feedback worker failed', failed));
      await expect(service.drain()).resolves.toBeUndefined();
    } finally { report.mockRestore(); }
  });

  it('checks the current owner, status, complete scale and comment length before submitting', async () => {
    const { batches, service } = await setup();
    batches.save('case', [rating, { ...rating, id: 'other', viewerAccountId: 'other' }]);
    const submit = { action: 'submit' as const, userId: 'viewer' };
    await expect(service.action(rating, { ...submit, userId: 'other' })).rejects.toThrow('not found');
    for (const invalid of [undefined, { ...criteria, value: 0 }, { ...criteria, value: 11 }, { ...criteria, value: 2.5 }]) {
      await expect(service.action(rating, { ...submit, criteria: invalid })).rejects.toThrow('Invalid');
    }
    await expect(service.action(rating, { ...submit, criteria, comment: 'x'.repeat(161) })).rejects.toThrow('Invalid');
    await service.action(rating, { ...submit, criteria });
    expect(batches.forCase('case')[0].average).toBe(8.5);
    expect(batches.forCase('case')[1].status).toBe('pending');
    expect((await service.stats('viewer', 'other')).average).toBe(0);
    await expect(service.stats('viewer', 'provider', AbortSignal.abort())).rejects.toBeDefined();
  });

  it('keeps ratings without legacy buckets and filters hidden reviewers out of averages', async () => {
    const { db, batches, access, service } = await setup();
    const old = { ...rating, status: 'feedbacked' as const, criteria };
    db.write(state => ({ ...state, [FEEDBACK_EVALUATIONS_TABLE_NAME]: {
      ids: ['case'], byId: { case: { id: 'case', feedback: [old] } }
    } }));
    batches.save('other', [{ ...old, caseId: 'other', viewerAccountId: 'hidden', average: 8.5 }]);
    vi.spyOn(access, 'isHiddenPeer').mockImplementation((_, id) => id === 'hidden');
    expect(await service.stats('viewer', 'provider')).toEqual({ count: 1, average: 0, criteria });
  });

  it('orders ties by ID, showing draft service details only to owners and staff', async () => {
    const { batches, service } = await setup();
    batches.save('case', ['staff', 'owner', 'private', null].map((serviceId, index) => ({
      ...rating, id: String(4 - index), serviceId
    })));
    vi.spyOn(TestBed.inject(LocalServiceOfferingsRepository), 'find').mockImplementation(id => ({
      title: id, status: 'draft', ownerAccountId: id === 'owner' ? 'viewer' : 'other',
      baseGroupId: 'myscoutee-community', staffAccountIds: id === 'staff' ? ['viewer'] : [], imageUrls: []
    } as any));
    const page = await service['evaluationWindow']('viewer', 'pending', 0, 4);
    expect(page.items.map(row => row.feedback.id)).toEqual(['1', '2', '3', '4']);
    expect(page.items.map(row => row.serviceTitle)).toEqual([null, null, 'owner', 'staff']);
    expect(page.items.every(row => row.serviceImageUrl === null)).toBe(true);
  });
});
