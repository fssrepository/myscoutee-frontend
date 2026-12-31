import { PartnerIntegrationRepository } from '../../repositories/integrations/partner-integration.repository';
import { LocalPaymentCardArtworkRepository } from '../../repositories/payments/payment-card-artwork.repository';
import {WorkspaceUsersMapper} from '../../mappers/accounts/workspace-user.mapper';
import {LocalActivityInviteCandidatesRepository} from '../../repositories/events/activity-invite-candidates.repository';
import {SeedCommunityGroupsRepository} from '../../../seed/repositories/groups/community-groups-seed.repository';
import {TestBed} from '@angular/core/testing';
import {WorkspaceLocalMemoryDb} from '../../../../common/workspace.db';
import {RouteDelayService} from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import {SeedUsersRepository} from '../../../seed/repositories/accounts/users-seed.repository';
import {SeedEventsRepository} from '../../../seed/repositories/events/events-seed.repository';
import {SeedAssetsRepository} from '../../../seed/repositories/assets/assets-seed.repository';
import {SeedPaymentsRepository} from '../../../seed/repositories/payments/payments-seed.repository';
import {LocalPaymentMethodsService} from './payment-methods.service';
describe('Canonical local payment history and member filter',()=>{
 let db:WorkspaceLocalMemoryDb,service:LocalPaymentMethodsService,alex:string,anna:string,elijah:string;
 beforeEach(async()=>{TestBed.configureTestingModule({providers:[{provide:RouteDelayService,useValue:{waitForRouteDelay:async()=>undefined}}]});
  db=TestBed.inject(WorkspaceLocalMemoryDb);await db.resetStorage();const users=TestBed.inject(SeedUsersRepository).seedDefaults();
  TestBed.inject(SeedEventsRepository).seedDefaults();TestBed.inject(SeedAssetsRepository).seedDefaults(users.map(u=>u.id),users);TestBed.inject(SeedPaymentsRepository).seedDefaults();
  const id=(name:string)=>users.find(u=>u.name===name&&!u.workspaceGroupId)!.id;alex=id('Alex Turner');anna=id('Farkas Anna');elijah=id('Elijah Brooks');service=TestBed.inject(LocalPaymentMethodsService);
 });
 afterEach(()=>TestBed.resetTestingModule());
 it('uses stable real actors and one persisted ledger for both sides and card history',async()=>{
  const query={page:0,pageSize:20},all=await service.queryAllHistory(alex,query);expect(all.items).toHaveLength(4);
  expect(all.spendingTotals).toEqual({HUF:17400});expect(all.incomeTotals).toEqual({HUF:8400});
  const filtered=await service.queryAllHistory(alex,{...query,filters:{counterpartyUserId:anna}});expect(filtered.items).toHaveLength(3);expect(filtered.spendingTotals).toEqual(all.spendingTotals);
  expect((await service.queryAllHistory(elijah,query)).items[0]).toMatchObject({direction:'income',counterpartyUserId:alex,amount:12500});
  expect((await service.queryHistory(alex,'pm_demo_alex_visa_1881',query)).items).toHaveLength(2);
  expect(await service.queryAllHistory(alex,query)).toEqual(all);
  await expect(service.requestRefund(alex,'payment-demo-alex-failed')).rejects.toThrow();
  expect(WorkspaceUsersMapper.toDto(db.read().users.byId[alex])).not.toHaveProperty('savedPaymentMethods');
  await service.deletePaymentMethod(alex,'pm_demo_alex_visa_4242');TestBed.inject(SeedPaymentsRepository).seedDefaults();expect(db.read().users.byId[alex].savedPaymentMethods).toHaveLength(2);
 });
 it('offers all current-group payment members without a prior meeting and keeps group profiles separate',async()=>{
  const users=Object.values(db.read().users.byId);TestBed.inject(SeedCommunityGroupsRepository).seedDefaults(users);
  const active=`group:myscoutee-community:${alex}`,other=`group:myscoutee-community:${anna}`;
  const repo=TestBed.inject(LocalActivityInviteCandidatesRepository);
  const query={activeUserId:active,purpose:'payment' as const,owner:{ownerType:'asset' as const,ownerId:active,title:'Payment',subtitle:'',detail:'',dateIso:'',distanceKm:0,sourceType:'events' as const,isAdmin:false},parentOwner:null,existingMemberUserIds:[],pendingInviteUserIds:[],sort:'recent' as const,page:0,pageSize:100};
  const page=await repo.queryCandidateRecords(query);expect(page.items.map(i=>i.user.id)).toContain(other);expect(page.items.map(i=>i.user.id)).not.toContain(anna);expect(page.items.map(i=>i.user.id)).not.toContain(active);
  expect((await repo.queryCandidateRecords({...query,owner:{...query.owner,ownerId:alex}})).items).toEqual([]);
 });
 it('records transfers once, notifies only the payer and preserves the member filter after mutations',async()=>{
  const req={method:'bank-transfer' as const,requestId:'b5e0289c-1b09-47ca-8ba1-20cf5e2dcb02',payerUserId:anna,amount:25,currency:'EUR',note:'Meter deposit'};
  await service.recordCashReceipt(alex,req);await service.recordCashReceipt(alex,req);
  const list=await service.queryAllHistory(alex,{page:0,pageSize:20,filters:{counterpartyUserId:anna}});expect(list.items.filter(p=>p.provider==='bank-transfer')).toHaveLength(1);
  const notifications=Object.values(db.read().notifications.byId).filter(n=>n.kind==='payment-transfer-received');expect(notifications).toHaveLength(1);expect(notifications[0].recipientUserId).toBe(anna);
  await expect(service.recordCashReceipt(alex,{...req,payerUserId:alex})).rejects.toThrow();
  const payment=list.items.find(p=>p.provider==='bank-transfer')!;
  await service.requestRefund(anna,payment.id);await service.requestRefund(anna,payment.id);
  const requests=Object.values(db.read().notifications.byId).filter(n=>n.kind==='payment-refund-requested');expect(requests).toHaveLength(1);expect(requests[0].recipientUserId).toBe(alex);
  const pending=(await service.queryAllHistory(alex,{page:0,pageSize:20})).items.find(p=>p.refundRequestStatus==='pending')!;
  await service.approveRefund(alex,pending.id);await service.approveRefund(alex,pending.id);
  const approvals=Object.values(db.read().notifications.byId).filter(n=>n.kind==='payment-refund-approved');expect(approvals).toHaveLength(1);expect(approvals[0].recipientUserId).toBe(anna);

 });

  it('only resolves artwork for the requested page and handles unknown cards and cancelled requests', async () => {
    const artwork = vi.spyOn(TestBed.inject(LocalPaymentCardArtworkRepository), 'resolveUrl').mockResolvedValue('art');
    const page = await service.queryPage(alex, { page: 1, pageSize: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.items[0].artworkUrl).toBe('art');
    expect(artwork).toHaveBeenCalledOnce();
    expect((await service.queryPage('missing', { page: 0, pageSize: 0 })).items).toEqual([]);
    await expect(service.queryPage(alex, { page: 0, pageSize: 5 }, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
    await expect(service.beginRegistration(alex, {})).rejects.toThrow('disabled');
    await expect(service.refreshRegistration(alex, 'id')).rejects.toThrow('disabled');
    await expect(service.deletePaymentMethod(alex, 'missing')).rejects.toThrow('not found');
    expect((await service.queryHistory(alex, 'missing', { page: 0, pageSize: 20 })).items).toEqual([]);
  });

  it('prepares only the requested rows for 300 payments and keeps account totals independent of filters', async () => {
    const repository = TestBed.inject(PartnerIntegrationRepository);
    const payments = Object.fromEntries(Array.from({ length: 300 }, (_, i) => ['bulk-' + i, {
      gross: 10, refunded: 0, eventBooking: true, sourceId: 'trip', recipientUserId: i % 2 ? anna : elijah,
      ownerId: '', currency: 'EUR', createdAtIso: new Date(Date.UTC(2032, 0, 1, 0, i)).toISOString()
    }]));
    db.write(state => ({ ...state, users: { ...state.users, byId: { ...state.users.byId,
      [alex]: { ...state.users.byId[alex], affiliatePayments: payments }
    } } }));
    const preview = vi.spyOn(repository as any, 'refundPreview');
    const query = { page: 0, pageSize: 20, filters: { direction: 'expenses', counterpartyUserId: anna } };
    const first = await service.queryAllHistory(alex, query);
    expect(first).toMatchObject({ total: 150, nextCursor: '1', spendingTotals: { EUR: 3000 } });
    expect(first.items[0].id).toBe('bulk-299');
    expect(preview).toHaveBeenCalledTimes(20);
    const index = repository.historyFor(alex);
    first.items[0].amount = 999;
    first.spendingTotals['EUR'] = 999;
    const second = await service.queryAllHistory(alex, { ...query, page: 1 });
    expect(second.items[0].id).toBe('bulk-259');
    expect(second.spendingTotals['EUR']).toBe(3000);
    expect(preview).toHaveBeenCalledTimes(40);
    expect(repository.historyFor(alex)).toBe(index);
    expect((await service.queryAllHistory(alex, query)).items[0].amount).toBe(10);
    expect((await service.queryAllHistory(alex, { ...query, filters: { counterpartyUserId: 'unknown' } })).total).toBe(0);
    expect((await service.queryHistory(alex, 'pm_demo_alex_visa_1881', query)).items).toEqual([]);
    const income = await service.queryAllHistory(anna, { ...query, filters: { direction: 'income', counterpartyUserId: alex } });
    expect(income.items[0]).toMatchObject({ id: 'bulk-299', counterpartyUserId: alex, direction: 'income' });
    repository.recordPayment(alex, 'bulk-299', 'EUR', 10, 4);
    expect(repository.historyFor(alex)).not.toBe(index);
    expect((await service.queryAllHistory(alex, query)).incomeTotals).toMatchObject({ EUR: 4 });
  });

  it('refreshes only the summary currency and does not retain deleted receipts', async () => {
    const query = { page: 0, pageSize: 20 };
    const key = 'myscoutee.summary-currency.' + alex;
    const previous = localStorage.getItem(key);
    const request = { requestId: 'b5e0289c-1b09-47ca-8ba1-20cf5e2dcb02', payerUserId: anna, amount: 25, currency: 'EUR', note: 'Lunch' };
    try {
      await service.selectSummaryCurrency(alex, 'EUR');
      const created = await service.recordCashReceipt(alex, request);
      expect(created.item.provider).toBe('cash');
      expect(created.incomeTotals?.['EUR']).toBe(25);
      await service.selectSummaryCurrency(alex, 'HUF');
      const updated = await service.queryAllHistory(alex, query);
      expect(updated.euroSummary?.currency).toBe('HUF');
      await expect(service.selectSummaryCurrency(alex, 'unknown')).rejects.toThrow('payment.currency.save.error');
      await expect(service.deleteCashReceipt(anna, created.item.id)).rejects.toThrow('unavailable');
      const deleted = await service.deleteCashReceipt(alex, created.item.id);
      expect(deleted.item.status).toBe('deleted');
      expect(deleted.incomeTotals?.['EUR']).toBeUndefined();
      await expect(service.recordCashReceipt(alex, request)).rejects.toThrow('deleted');
      await expect(service.requestRefund(anna, created.item.id)).rejects.toThrow('deleted');
      await expect(service.requestRefund(anna, 'missing')).rejects.toThrow('no longer');
      await expect(service.approveRefund(alex, 'missing')).rejects.toThrow('no pending');
      await expect(service.recordCashReceipt(alex, { ...request, payerUserId: 'missing' })).rejects.toThrow('unavailable');
    } finally {
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    }
  });

  it('reevaluates the next refund deadline while paging the same snapshot', async () => {
    const repository = TestBed.inject(PartnerIntegrationRepository);
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2032-02-29T12:00:00Z'));
    try {
      repository.recordPayment(alex, 'spring', 'EUR', 100, 0, true, 'trip', anna, '2032-03-31T12:00:00Z', {
        enabled: true, rules: [
          { id: 'month', offsetValue: 1, offsetUnit: 'months', refundKind: 'full', refundValue: 100 },
          { id: 'week', offsetValue: 1, offsetUnit: 'weeks', refundKind: 'fixed_amount', refundValue: 70 },
          { id: 'day', offsetValue: 1, offsetUnit: 'days', refundKind: 'percent', refundValue: 25 }
        ]
      });
      const query = async () => (await service.queryAllHistory(alex, { page: 0, pageSize: 20 })).items.find(item => item.id === 'spring');
      expect((await query())?.refundPreview?.refundableAmount).toBe(100);
      now.mockReturnValue(Date.parse('2032-03-01T12:00:00Z'));
      expect((await query())?.refundPreview?.refundableAmount).toBe(70);
      now.mockReturnValue(Date.parse('2032-03-29T12:00:00Z'));
      expect((await query())?.refundPreview?.refundableAmount).toBe(25);
      now.mockReturnValue(Date.parse('2032-03-31T12:00:00Z'));
      expect((await query())?.canRequestRefund).toBe(false);
    } finally {
      now.mockRestore();
    }
  });

  it('keeps expense order and missing exchange rates in old payment snapshots', async () => {
    const key = 'myscoutee.summary-currency.' + alex;
    const saved = localStorage.getItem(key);
    localStorage.setItem(key, 'unsupported');
    const base = { ownerId: '', currency: '', gross: 0, refunded: 0, eventBooking: true, sourceId: 'trip' };
    db.write(state => {
      const byId = { ...state.users.byId };
      byId[alex] = { ...byId[alex], affiliatePayments: { old: base } };
      byId[anna] = { ...byId[anna], affiliatePayments: {
        incoming: { ...base, currency: 'EUR', gross: 1, recipientUserId: alex }
      } };
      return { ...state, users: { ...state.users, byId } };
    });
    try {
      const query = { page: 0, pageSize: 20 };
      const result = await service.queryAllHistory(alex, query);
      const old = result.items.findIndex(item => item.id === 'old');
      expect(old).toBeGreaterThanOrEqual(0);
      expect(result.items.findIndex(item => item.id === 'incoming')).toBeGreaterThan(old);
      expect(result.euroSummary).toMatchObject({ currency: 'EUR', missingRates: 1 });
      expect(result.spendingTotals).toMatchObject({ USD: 0 });
      const member = await service.queryAllHistory(alex, { ...query, filters: { counterpartyUserId: anna } });
      expect(member.items.map(item => item.id)).toEqual(['incoming']);
    } finally {
      if (saved === null) localStorage.removeItem(key);
      else localStorage.setItem(key, saved);
    }
  });

  it('addresses refunds by the exact payment even when two payments share a checkout session', async () => {
    const base = { ownerId: '', currency: 'EUR', gross: 10, refunded: 0, eventBooking: false,
      sourceId: 'trip', recipientUserId: alex, manualCash: true, checkoutSessionId: 'same' };
    db.write(state => ({ ...state, users: { ...state.users, byId: { ...state.users.byId,
      [alex]: { ...state.users.byId[alex], workspaceGroupId: 'team' },
      [anna]: { ...state.users.byId[anna], workspaceGroupId: 'team', affiliatePayments: {
        first: base, second: { ...base, gross: 15 }
      } }
    } } }));
    await service.requestRefund(anna, 'first');
    const update = await service.requestRefund(anna, 'second');
    expect(update.items?.map(item => item.id)).toEqual(['first', 'refund:first:1000', 'second', 'refund:second:1500']);
    const notifications = Object.values(db.read().notifications.byId);
    expect(notifications).toContainEqual(expect.objectContaining({
      recipientUserId: alex, sourceId: 'refund:second:1500', payload: expect.objectContaining({ workspaceGroupId: 'team' })
    }));
    expect((await service.approveRefund(alex, 'refund:second:1500')).pendingRefundCount).toBe(1);
    expect((await service.requestRefund(anna, 'second')).item.canRequestRefund).toBe(false);
    const receipt = await service.recordCashReceipt(alex, {
      payerUserId: anna, requestId: 'c1b0289c-1b09-47ca-8ba1-20cf5e2dcb02', amount: 10, currency: 'EUR', note: 'Group'
    });
    expect(receipt.item.counterpartyUserId).toBe(anna);
  });

  it('reports a lost payment after a successful local write without publishing a receipt', async () => {
    const repository = TestBed.inject(PartnerIntegrationRepository);
    vi.spyOn(repository, 'requestPolicyRefund').mockReturnValue(true);
    await expect(service.requestRefund(anna, 'missing')).rejects.toThrow('history was not recorded');
  });
});
