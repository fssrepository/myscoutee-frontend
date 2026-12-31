import { COMMUNITY_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
import { lastBeforeTime } from '../../../common/record-collection';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { LocalCommunityCasesRepository } from '../../repositories/community/community-cases.repository';
import { caseMembershipStatus, type CommunityCaseRecord } from '../../entity/community/community-case.entity';
import {PricingBuilder} from '../../../../base/builders/payments/pricing.builder';
import { Injectable,inject } from '@angular/core';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';
import { LocalCaseAppointmentsRepository } from '../../repositories/community/case-appointments.repository';
import { LocalServiceOfferingsRepository } from '../../repositories/community/service-offerings.repository';
import { LocalCommunityCasesService } from './community-cases.service';
import { LocalCommunityAccessService } from './community-access.service';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalEventsService } from '../events/events.service';
import type { CaseAppointment,CaseAppointmentCalendarEntry,CaseAppointmentSelection,ICaseAppointmentsService,ServiceProviderCalendar } from '../../../../contracts/community/case-appointment.interface';
import type { ServiceOffering } from '../../../../contracts/community/service-offering.interface';
import { ActivityEventDetailDTO, type EventCheckoutSlotsQuery, type EventCheckoutSlot, type EventCheckoutSlotDay } from '../../../../contracts/common/activity.interface';
interface Occurrence {id:string;templateId:string;start:Date;end:Date;}
@Injectable({providedIn:'root'})
export class LocalCaseAppointmentsService extends LocalRouteDelayService implements ICaseAppointmentsService {
 private readonly caseRecords=inject(LocalCommunityCasesRepository);
 private readonly users=inject(WorkspaceUsersRepository);
 private readonly repository=inject(LocalCaseAppointmentsRepository);private readonly offerings=inject(LocalServiceOfferingsRepository);
 private readonly cases=inject(LocalCommunityCasesService);private readonly access=inject(LocalCommunityAccessService);private readonly events=inject(LocalEventsService);
 private async context(userId: string, caseId: string, serviceId: string, provider: string) {
  await this.repository.ready();
  const actor = this.access.actor(userId);
  const c = this.cases.visible(actor, caseId);
  const s = this.offerings.find(serviceId);
  if (!s || s.baseGroupId !== COMMUNITY_BASE_GROUP_ID || caseMembershipStatus(c, actor) !== 'accepted'
    || this.access.isHiddenPeer(actor, provider) || this.access.isHiddenPeer(actor, s.ownerAccountId)) {
   throw new Error('Forbidden');
  }
  let linked = false, accepted = false;
  c.support.forEach(member => {
   if (member.accountId === provider && member.serviceId === serviceId) {
    linked = true;
    accepted ||= member.status === 'accepted';
   }
  });
  if (!linked) throw new Error('Forbidden');
  const bookable = accepted && (c.status === 'open' || c.status === 'in-progress') && s.status === 'published'
    && s.slotsEnabled && s.staffAccountIds.includes(provider);
  return {actor, c, s, bookable, calendar:this.repository.find(provider)};
 }
 private owns(a:CaseAppointment,actor:string,caseId:string,serviceId:string){return a.customerAccountId===actor&&a.caseId===caseId&&a.serviceId===serviceId;}
 private range(from:string,to:string){const start=new Date(`${from}T00:00:00.000Z`),end=new Date(`${to}T23:59:59.999Z`);
  if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<start||end.getTime()-start.getTime()>93*86400000)throw new Error('Invalid range');return {start,end};}
 private occurrences(s:ServiceOffering,start:Date,end:Date):Occurrence[]{
  const windowStart=new Date(s.startAtIso!),windowEnd=new Date(s.endAtIso!),overrides=new Set(s.slotTemplates.filter(t=>t.overrideDate).map(t=>t.overrideDate!.slice(0,10))),rows:Occurrence[]=[];
  for(const t of s.slotTemplates){if(t.closed)continue;const template=new Date(t.startAt!);
   for(const date of ActivityEventDetailDTO.generateSlotOccurrenceStarts(t.overrideDate?'One-time':s.frequency,template,start,end,true)){
    const anchor=new Date(date.getTime()-(template.getTime()-windowStart.getTime())).toISOString().slice(0,10);
    if(!t.overrideDate&&overrides.has(anchor))continue;const finish=new Date(date.getTime()+s.durationMinutes*60000);
    if(date<windowStart||finish>windowEnd)continue;
    rows.push({id:`${s.id}:slot:${t.id}:${date.toISOString().replace('.000Z','Z')}`,templateId:t.id,start:date,end:finish});
   }
  }return rows.sort((a,b)=>a.start.getTime()-b.start.getTime()||a.id.localeCompare(b.id));
 }
 private overlaps(a:CaseAppointment,o:Occurrence){return Date.parse(a.startAtIso)<o.end.getTime()&&Date.parse(a.endAtIso)>o.start.getTime();}
 private calendarIndex(calendar: ServiceProviderCalendar, actor: string, caseId: string, serviceId: string, view: 'basket' | 'day' | 'save') {
  const own: CaseAppointment[] = [];
  const bySlot = new Map<string, CaseAppointment>();
  const busy: {time: number; end: number}[] = [];
  calendar.appointments.forEach(appointment => {
   if (appointment.status !== 'booked') return;
   if (this.owns(appointment, actor, caseId, serviceId)) {
    own.push(appointment);
    bySlot.set(appointment.slotId, appointment);
    if (view === 'save') return;
   }
   if (view === 'basket') return;
   const time = Date.parse(appointment.startAtIso);
   const end = Date.parse(appointment.endAtIso);
   if (Number.isFinite(time) && Number.isFinite(end)) busy.push({time, end});
  });
  // Each prefix stores its latest finish. Exact end/start boundaries are free.
  busy.sort((a, b) => a.time - b.time);
  busy.forEach((point, index) => {
   if (index) point.end = Math.max(point.end, busy[index - 1].end);
  });
  const occupied = (o: Occurrence) => (lastBeforeTime(busy, o.end.getTime())?.end ?? -Infinity) > o.start.getTime();
  return {own, bySlot, occupied};
 }

 private price(s: ServiceOffering, o: Occurrence, occupied: number, pricing: ReturnType<typeof PricingBuilder.prepareEventPricing>) {
  const quote = this.events.resolveCheckoutSlotPricing(s, {
   id:o.id, parentEventId:s.id, slotTemplateId:o.templateId, title:s.title, timeframe:'',
   startAtIso:o.start.toISOString(), endAtIso:o.end.toISOString(), capacityTotal:1, acceptedMembers:occupied, pendingMembers:0
  }, pricing);
  return {...quote, amount:PricingBuilder.applyPricingRounding(quote.amount, s.pricing?.rounding ?? 'none')};
 }

 async slots(caseId:string,serviceId:string,provider:string,q:EventCheckoutSlotsQuery){
    const [, response] = await Promise.all([
      this.waitForRouteDelay('/community-cases'),
      (async () => {
        const {actor, s, bookable, calendar} = await this.context(q.userId, caseId, serviceId, provider);
        const from = q.rangeStart ?? new Date().toISOString().slice(0, 10);
        const to = q.rangeEnd ?? new Date(Date.parse(`${from}T00:00:00Z`) + 31 * 86400000).toISOString().slice(0, 10);
        const range = this.range(from, to);
        const offset = Number(q.cursor ?? 0);
        if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('Invalid cursor');
        const end = offset + Math.max(1, Math.min(100, q.limit ?? 20));
        const currency = s.pricing?.currency ?? 'USD';
        const now = Date.now();
        const slots: EventCheckoutSlot[] = [];
        const days = new Map<string, EventCheckoutSlotDay>();
        let total = 0;
        const add = (id: string, templateId: string, start: string, finish: string, booked: boolean,
          available: boolean, mine: boolean, quote: Pick<CaseAppointment, 'amount' | 'currency'>, rows: CaseAppointment['pricingSummaryRows']) => {
          const dateKey = start.slice(0, 10);
          const day = days.get(dateKey) ?? {dateKey, slotCount:0, availableSlots:0, bookedByViewer:false, lowestAmount:quote.amount, currency};
          day.slotCount++;
          if (available) day.availableSlots++;
          day.bookedByViewer ||= mine;
          day.lowestAmount = Math.min(day.lowestAmount, quote.amount);
          days.set(dateKey, day);
          const index = total++;
          if (index < offset || index >= end) return;
          slots.push({
            id, parentEventId:caseId, slotSourceId:id, slotTemplateId:templateId, title:s.title,
            timeframe:`${start} – ${finish}`, startAtIso:start, endAtIso:finish, capacityTotal:1,
            acceptedMembers:booked ? 1 : 0, pendingMembers:0, availableSlots:available ? 1 : 0, bookedByViewer:mine,
            amount:quote.amount, currency:quote.currency, pricingSummaryRows:rows
          });
        };
        const basket = q.view === 'basket' || !bookable;
        const {own, bySlot, occupied} = this.calendarIndex(calendar, actor, caseId, serviceId, basket ? 'basket' : 'day');
        if (basket) {
          own.forEach(a => {
            if (Date.parse(a.startAtIso) > now) add(a.slotId, a.slotTemplateId, a.startAtIso, a.endAtIso, true, false, true, a, a.pricingSummaryRows);
          });
        } else {
          const pricing = this.events.prepareCheckoutSlotPricing(s);
          this.occurrences(s, range.start, range.end).forEach(o => {
            const booked = occupied(o);
            const previous = bySlot.get(o.id);
            const mine = !!previous && this.overlaps(previous, o);
            const quote = this.price(s, o, booked ? 1 : 0, pricing);
            add(o.id, o.templateId, o.start.toISOString(), o.end.toISOString(), booked, !booked && o.start.getTime() > now, mine, quote, quote.rows);
          });
        }
        return {service:structuredClone(s), version:calendar.version, appointments:own, result:{
          eventId:caseId, mode:'service', slots, total, nextCursor:end < total ? String(end) : null,
          currency, optionalSubEvents:[], checkoutBasket:null, days:[...days.values()]
        }};
      })()
    ]);
    return response;
  }
 async save(caseId:string,r:CaseAppointmentSelection){
    const [, response] = await Promise.all([
      this.waitForRouteDelay('/community-cases'),
      (async () => {
          if (!r.operationId?.trim() || r.operationId.length > 100 || !Array.isArray(r.slotIds) || r.slotIds.length > 50) {
            throw new Error('Invalid selection');
          }
          const {actor, c, s, bookable, calendar} = await this.context(r.userId, caseId, r.serviceId, r.providerAccountId);
          if (!c.audienceAccountIds.includes(actor) && c.ownerAccountId !== actor) throw new Error('Forbidden');
          const selectedIds = new Set(r.slotIds);
          const ids = [...selectedIds].sort(AppUtils.compareCodeUnits);
          const signature = `${actor}:${caseId}:${r.serviceId}:${ids.join('|')}`;
          if (calendar.lastOperationId === r.operationId) {
            if (calendar.lastOperationSignature !== signature) throw new Error('Conflict');
            this.cases.notify(c, actor, 'appointments-updated', r.operationId);
            return this.saved(calendar, actor, caseId, r.serviceId);
          }
          if (calendar.version !== r.version) throw new Error('case.appointments.changed');
          const nowMs = Date.now(), now = new Date(nowMs).toISOString();
          const {own, bySlot, occupied} = this.calendarIndex(calendar, actor, caseId, r.serviceId, 'save');
          const days = new Map<string, Map<string, Occurrence>>();
          let pricing: ReturnType<typeof PricingBuilder.prepareEventPricing> | undefined;
          const created: CaseAppointment[] = [];
          const selected = ids.map(id => {
            const previous = bySlot.get(id);
            if (previous && Date.parse(previous.startAtIso) > nowMs) return previous;
            if (!bookable) throw new Error('Unavailable slot');
            const iso = id.match(/:(\d{4}-\d{2}-\d{2}T.*Z)$/)?.[1];
            if (!iso || !Number.isFinite(Date.parse(iso))) throw new Error('Invalid slot');
            const day = iso.slice(0, 10);
            let occurrences = days.get(day);
            if (!occurrences) {
              const range = this.range(day, day);
              occurrences = new Map(this.occurrences(s, range.start, range.end).map(o => [o.id, o]));
              days.set(day, occurrences);
            }
            const o = occurrences.get(id);
            if (!o || o.start.getTime() <= nowMs || occupied(o)) throw new Error('Unavailable slot');
            pricing ??= this.events.prepareCheckoutSlotPricing(s);
            const quote = this.price(s, o, 0, pricing);
            const appointment: CaseAppointment = {
              id:crypto.randomUUID(), caseId, serviceId:r.serviceId, providerAccountId:r.providerAccountId,
              customerAccountId:actor, slotId:id, slotTemplateId:o.templateId, startAtIso:o.start.toISOString(),
              endAtIso:o.end.toISOString(), status:'booked', amount:quote.amount, currency:quote.currency,
              pricingSummaryRows:quote.rows, createdAtIso:now, updatedAtIso:now
            };
            created.push(appointment);
            return appointment;
          });
          selected.sort((a, b) => Date.parse(a.startAtIso) - Date.parse(b.startAtIso));
          if (selected.some((a, i) => i > 0 && Date.parse(a.startAtIso) < Date.parse(selected[i - 1].endAtIso))) {
            throw new Error('Unavailable slot');
          }
          // The repository returns an isolated calendar snapshot.
          own.forEach(a => {
            if (Date.parse(a.startAtIso) > nowMs && !selectedIds.has(a.slotId)) {
              a.status = 'cancelled';
              a.updatedAtIso = now;
            }
          });
          calendar.appointments.push(...created);
          const saved = this.repository.save({...calendar, lastOperationId:r.operationId, lastOperationSignature:signature}, r.version);
          this.cases.notify(c, actor, 'appointments-updated', r.operationId);
          await this.repository.flush();
          return this.saved(saved, actor, caseId, r.serviceId);
      })()
    ]);
    return response;
  }
 private saved(c:ServiceProviderCalendar,actor:string,caseId:string,serviceId:string){return {version:c.version,appointments:c.appointments.filter(a=>this.owns(a,actor,caseId,serviceId)&&a.status==='booked')};}
 async calendar(userId:string,rangeStart:string,rangeEnd:string):Promise<CaseAppointmentCalendarEntry[]> {
  await this.repository.ready();const actor=this.access.actor(userId),range=this.range(rangeStart,rangeEnd);
  const active = new Map<string, CommunityCaseRecord>();
  const appointments: CaseAppointmentCalendarEntry[] = [];
  this.caseRecords.cases().forEach(c => {
   if (caseMembershipStatus(c, actor) !== 'accepted') return;
   active.set(c.id, c);
  });
  this.repository.find(actor).appointments.forEach(appointment => {
   const c = active.get(appointment.caseId);
   if (!c || appointment.status !== 'booked' || !(Date.parse(appointment.startAtIso) < range.end.getTime()
    && Date.parse(appointment.endAtIso) > range.start.getTime())) return;
   appointments.push({appointment, caseId:c.id, caseType:c.caseType, caseStatus:c.status, task:null, caseTitle:c.title,
    serviceTitle:this.offerings.find(appointment.serviceId)?.title ?? '',
    customerName:this.users.queryUserById(appointment.customerAccountId)?.name ?? ''});
  });
  active.forEach(c => {
   if (c.status === 'cancelled' || c.status === 'trash') return;
   c.boardTasks?.forEach(task => {
    if (task.status === 'deleted' || !task.assigneeAccountIds.includes(actor) || !task.startAtIso) return;
    const start = Date.parse(task.startAtIso);
    const end = task.endAtIso ? Date.parse(task.endAtIso) : start;
    if (start < range.end.getTime() && (end > range.start.getTime() || start >= range.start.getTime())) {
     appointments.push({appointment:null, caseId:c.id, caseType:c.caseType, caseStatus:c.status,
      task, caseTitle:c.title, serviceTitle:task.title, customerName:''});
    }
   });
  });
  return appointments.sort((a,b)=>(a.task?.startAtIso??a.appointment!.startAtIso).localeCompare(b.task?.startAtIso??b.appointment!.startAtIso));
 }
 async cancel(userId: string, caseId: string, provider: string, appointmentId: string) {
  await this.repository.ready();
  const actor = this.access.actor(userId);
  const c = this.cases.visible(actor, caseId);
  this.repository.cancel(provider, appointmentId, appointment => appointment.caseId === caseId
   && (actor === provider || actor === appointment.customerAccountId || this.cases.canManage(c, actor)));
  this.cases.notify(c, actor, 'appointments-updated', `cancel:${appointmentId}`);
  await this.repository.flush();
 }
}
