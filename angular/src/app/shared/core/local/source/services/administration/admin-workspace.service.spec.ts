import { TestBed } from '@angular/core/testing';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { COMMUNITY_BASE_GROUP_ID, WORK_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
import type { AdminFeedbackDto, AdminModerationStore, AdminReportDto } from '../../../../contracts/administration/admin.interface';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalAdminModerationRepository } from '../../repositories/content/admin-moderation.repository';
import { LocalAdminModerationService } from '../content/admin-moderation.service';
import { LocalAdminSupportSessionService } from '../accounts/admin-support-session.service';
import { LocalAdminWorkspaceService } from './admin-workspace.service';

const ava = 'admin-demo-ava', noel = 'admin-demo-noel';
const first = '2026-03-01', latest = '2026-04-04';
const report = (id: string, extra: Partial<AdminReportDto> = {}): AdminReportDto => ({
  id, createdDate: first, targetUserId: 'target', reporterUserId: 'author', reporterName: 'Ann',
  reason: 'Spam', details: '', ...extra
});
const feedback = (id: string, extra: Partial<AdminFeedbackDto> = {}): AdminFeedbackDto => ({
  id, createdDate: first, userId: 'author', userName: 'saved', category: '', subject: 'Map', details: '', ...extra
});

function setup(initial: Partial<AdminModerationStore> | null = {}) {
  let data = initial && { seededAtIso: first, reports: [], feedback: [], ...initial };
  const db = {
    whenReady: vi.fn(),
    readIndexedDbTableEntry: vi.fn(async () => structuredClone(data)),
    writeIndexedDbTableEntry: vi.fn(async (_key, value) => { data = structuredClone(value); }),
    updateIndexedDbTableEntry: vi.fn(async (_key, change) => {
      const updated = change(structuredClone(data));
      data = structuredClone(updated);
      return updated;
    })
  };
  const workAdmin = { id: 'worker', admin: true, workspaceGroupId: WORK_BASE_GROUP_ID, accountUserId: noel,
    name: 'Work Safety Moderation', initials: '', images: ['admin.png'] };
  const profiles = new Map<string, any>([
    ['worker', workAdmin],
    ['target', { id: 'target', profileStatus: 'blocked', name: 'Target', images: ['  ', 'pic'] }],
    ['author', { id: 'author', name: 'Ann', images: ['ann'] }],
    ['work', { id: 'work', profileStatus: 'blocked', workspaceGroupId: WORK_BASE_GROUP_ID }],
    ['park', { id: 'park', workspaceGroupId: COMMUNITY_BASE_GROUP_ID }],
    ['legacy', { id: 'legacy', profileStatus: 'blocked' }]
  ]);
  const user = (id: string) => profiles.get(id) ?? null;
  const support = {
    findUser: user, reportEvidence: vi.fn(),
    supportChatSummary: vi.fn((_admin, id) => ({ hasSupportChat: id === 'target', supportChatId: id === 'target' ? 'chat' : null }))
  };
  const moderation = {
    requireScope: vi.fn(), sendSupportMessage: vi.fn(), sendFeedbackResolvedNotification: vi.fn(),
    baseGroupId: vi.fn((id: string) => user(id)?.workspaceGroupId ?? null)
  };
  const waitForRouteDelay = vi.fn().mockResolvedValue(undefined);
  TestBed.configureTestingModule({ providers: [
    { provide: WorkspaceLocalMemoryDb, useValue: db },
    { provide: LocalAdminModerationService, useValue: moderation },
    { provide: WorkspaceUsersRepository, useValue: {
      queryUserById: user, queryBlockedUsers: () => [...profiles.values()].filter(p => p.profileStatus === 'blocked')
    } },
    { provide: LocalAdminSupportSessionService, useValue: support },
    { provide: RouteDelayService, useValue: { waitForRouteDelay } }
  ] });
  return { db, support, moderation, profiles, waitForRouteDelay, data: () => data,
    service: TestBed.inject(LocalAdminWorkspaceService), repo: TestBed.inject(LocalAdminModerationRepository) };
}

describe('Local admin dashboard', () => {
  it('counts all three products once and sorts only the selected product by latest report', async () => {
    const { service, moderation, support } = setup({
      reports: [report('one', { chatMessages: [{ id: '1', sender: 'A', text: 'message' }] }),
        report('two', { createdDate: latest, resolvedAtIso: latest, chatId: 'gone' }),
        report('unknown', { targetUserId: 'lost', reporterUserId: '', reporterImageUrl: 'fallback' }),
        report('blank', { targetUserId: ' ' }), report('outside', { reporterUserId: 'work' })],
      feedback: [feedback('old'), feedback('park', { userId: 'park', resolvedAtIso: latest }),
        feedback('new', { userId: 'lost', userImageUrl: 'saved.png', createdDate: latest, resolvedAtIso: latest })]
    });
    const main = await service.loadDashboard();
    expect(main.reviewCounts).toEqual({ reportsResolved: 1, reportsUnresolved: 3, feedbackResolved: 1, feedbackUnresolved: 1 });
    expect(main.reviewCountsByScope).toMatchObject({
      main: main.reviewCounts!, [WORK_BASE_GROUP_ID]: { reportsUnresolved: 1 }, [COMMUNITY_BASE_GROUP_ID]: { feedbackResolved: 1 }
    });
    expect(moderation.baseGroupId.mock.calls.filter(([id]) => id === 'author')).toHaveLength(4);
    expect(main.reportedUsers).toMatchObject([
      { userId: 'target', imageUrl: 'pic', reportCount: 2, blockedAtIso: latest, supportChatId: 'chat',
        reports: [{ id: 'two', reporterImageUrl: 'ann', chatMessages: [] }, { id: 'one', chatMessages: [{ id: '1' }] }] },
      { name: 'Reported user', initials: '??', profileStatus: 'public', reports: [{ reporterImageUrl: 'fallback' }] }
    ]);
    expect(support.reportEvidence).toHaveBeenCalledWith('author', 'target', 'gone', '');
    expect(main.blockedUsers).toMatchObject([{ userId: 'target', reportCount: 2 }, { userId: 'legacy', blockedAtIso: first }]);
    expect(main.feedback).toMatchObject([{ id: 'new', userImageUrl: 'saved.png' }, { id: 'old', userName: 'Ann' }]);
    const work = await service.loadDashboard(' worker ');
    expect(work.activeAdmin).toMatchObject({ name: 'Work Safety', initials: 'WS', email: 'admin2@myscoutee.local' });
    expect(work.reportedUsers[0].reports.map(r => r.id)).toEqual(['outside']);
    expect(work.blockedUsers.map(u => u.userId)).toEqual(['work']);
    expect(work.feedback).toEqual([]);
  });

  it('filters reports and feedback independently while keeping totals and blocked evidence', async () => {
    const { service, profiles } = setup({
      reports: [report('open', { resolvedAtIso: ' ' }), report('closed', { resolvedAtIso: first, createdDate: latest })],
      feedback: [feedback('done', { resolvedAtIso: latest }), feedback('missing', { userId: 'gone' })]
    });
    profiles.set(ava, { name: 'Ava Moderation', initials: 'AV', headline: 'Support', about: 'Hello' });
    const open = await service.loadDashboard(ava, { reportsStatus: 'unresolved', feedbackStatus: 'resolved' });
    expect(open.activeAdmin).toMatchObject({ name: 'Ava', initials: 'AV', headline: 'Support', about: 'Hello' });
    expect(open.reportedUsers[0]).toMatchObject({ reportCount: 1, lastReportedAtIso: first, reports: [{ id: 'open' }] });
    expect(open.feedback.map(f => f.id)).toEqual(['done']);
    expect(open.reviewCounts?.reportsResolved).toBe(1);
    const done = await service.loadDashboard(ava, { reportsStatus: 'resolved', feedbackStatus: 'unresolved' });
    expect(done.reportedUsers[0].reports.map(r => r.id)).toEqual(['closed']);
    expect(done.feedback[0].userImageUrl).toBeNull();
    expect((await service.loadBlockedUsers())[0].reports.map(r => r.id)).toEqual(['closed', 'open']);
  });

  it('handles a feedback-only store, empty admin fields and no reviews for the selected status', async () => {
    const { service, profiles, repo } = setup({ feedback: [feedback('f')] });
    profiles.set(ava, { admin: true });
    expect((await service.loadDashboard(ava)).activeAdmin).toMatchObject({ name: 'Ava', initials: 'A' });
    await repo.insertReportIfAbsent(report('r'));
    expect((await service.loadDashboard(ava, { reportsStatus: 'resolved' })).reportedUsers).toEqual([]);
  });

  it('falls back to the seed time when a blocked profile has an undated legacy report', async () => {
    const { service, profiles } = setup({
      reports: [report('old', { createdDate: undefined as never }), report('new', { targetUserId: 'legacy', createdDate: undefined as never })]
    });
    profiles.set('worker', { id: 'worker', admin: true, accountUserId: ava, workspaceGroupId: WORK_BASE_GROUP_ID });
    const main = await service.loadDashboard();
    expect(main.reportedUsers[0].blockedAtIso).toBe(first);
    expect((await service.loadDashboard('worker')).activeAdmin).toMatchObject({ name: 'Admin', initials: 'A', images: [] });
  });

  it('rejects empty stores and propagates transport errors', async () => {
    const { service, waitForRouteDelay } = setup(null);
    await expect(service.loadDashboard()).rejects.toThrow('not bootstrapped');
    waitForRouteDelay.mockRejectedValueOnce(new Error('offline'));
    await expect(service.loadBlockedUsers()).rejects.toThrow('offline');
  });
});

describe('Moderation changes in IndexedDB', () => {
  it('updates and reads back the same record in one transaction, notifying only on transition', async () => {
    const { service, db, moderation } = setup({
      reports: [report('r', { handle: '@target' }), report('s'), report('t', { reporterUserId: '' })],
      feedback: [feedback('f'), feedback('g', { subject: null as never }), feedback('h', { userId: '' })]
    });
    const updated = await service.setReportResolved(' r ', true);
    expect(updated.reviewCounts?.reportsResolved).toBe(1);
    expect(db.updateIndexedDbTableEntry).toHaveBeenCalledOnce();
    expect(db.readIndexedDbTableEntry).not.toHaveBeenCalled();
    await service.setReportResolved('r', true);
    const reopened = await service.setReportResolved('r', false);
    expect(reopened.reviewCounts?.reportsResolved).toBe(0);
    expect(moderation.sendSupportMessage).toHaveBeenCalledExactlyOnceWith(
      'author', expect.objectContaining({ id: ava }), expect.stringContaining('@target'), 'solved'
    );
    await service.setReportResolved('s', true);
    await service.setReportResolved('t', true);
    expect(moderation.requireScope).toHaveBeenLastCalledWith(ava, 'target');
    expect(moderation.sendSupportMessage).toHaveBeenCalledTimes(2);
    await service.setFeedbackResolved(' f ', true);
    await service.setFeedbackResolved('f', true);
    expect(moderation.sendFeedbackResolvedNotification).toHaveBeenCalledExactlyOnceWith(
      'f', 'author', expect.anything(), expect.stringContaining('"Map"'), 'Map'
    );
    await service.setFeedbackResolved('g', true);
    await service.setFeedbackResolved('h', true);
    expect(moderation.sendFeedbackResolvedNotification).toHaveBeenCalledTimes(2);
    expect((await service.setFeedbackResolved('f', false)).feedback[0].resolvedByAdminUserId).toBeNull();
  });

  it('aborts on a scope mismatch or missing item without notification', async () => {
    const { service, data, moderation } = setup({ reports: [report('r')] });
    moderation.requireScope.mockImplementation(() => { throw new Error('wrong group'); });
    await expect(service.setReportResolved('r', true)).rejects.toThrow('wrong group');
    expect(data()?.reports[0].resolvedAtIso).toBeUndefined();
    await expect(service.setReportResolved(null as never, true)).rejects.toThrow('Report not found');
    await expect(service.setFeedbackResolved('gone', false)).rejects.toThrow('Feedback not found');
    expect(moderation.sendSupportMessage).not.toHaveBeenCalled();
  });

  it('refuses updates before the moderation store is seeded', async () => {
    const { repo, service } = setup(null);
    await expect(service.setFeedbackResolved('f', true)).rejects.toThrow('Feedback not found');
    expect(await repo.insertFeedbackIfAbsent(feedback('f'))).toBe(false);
    expect(await repo.insertReportIfAbsent(report('r'))).toBe(false);
    expect(await repo.setReportWarned('r', ava, first)).toBeNull();
  });

  it('initializes absent queues in older local records', async () => {
    const { repo } = setup({ reports: undefined, feedback: undefined });
    expect(await repo.setReportWarned('r', ava, first)).toMatchObject({ reports: [], feedback: [] });
    await repo.writeStore({ seededAtIso: first } as AdminModerationStore);
    expect(await repo.insertReportIfAbsent(report('r'))).toBe(true);
    expect(await repo.readStore()).toMatchObject({ reports: [{ id: 'r' }], feedback: [] });
  });

  it('preserves both queues when inserting, deduplicating and warning', async () => {
    const { repo, data } = setup({ reports: [report('a')] });
    expect(await repo.insertFeedbackIfAbsent(feedback('f'))).toBe(true);
    expect(await repo.insertFeedbackIfAbsent(feedback('f'))).toBe(false);
    expect(await repo.insertReportIfAbsent(report('r'))).toBe(true);
    expect(await repo.insertReportIfAbsent(report('r'))).toBe(false);
    expect(await repo.insertReportIfAbsent(null as never)).toBe(false);
    expect(await repo.setReportWarned(null as never, ava, first)).toEqual(data());
    expect(await repo.setReportWarned(' r ', ava, first)).toMatchObject({
      feedback: [{ id: 'f' }], reports: [{ id: 'a' }, { id: 'r', warnedByAdminUserId: ava, warnedAtIso: first }]
    });
  });
});
