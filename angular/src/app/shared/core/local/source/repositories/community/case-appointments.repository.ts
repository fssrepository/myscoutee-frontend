import { Injectable, inject } from '@angular/core';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { CaseAppointment, ServiceProviderCalendar } from '../../../../contracts/community/case-appointment.interface';

@Injectable({providedIn: 'root'})
export class LocalCaseAppointmentsRepository {
  private readonly db = inject(WorkspaceLocalMemoryDb);
  private readonly positions = new WeakMap<CaseAppointment[], Map<string, number>>();

  ready() { return this.db.whenReady(); }
  flush() { return this.db.flushToIndexedDb(); }

  find(id: string): ServiceProviderCalendar {
    return structuredClone(this.db.read().serviceProviderCalendars.byId[id] ?? {
      id, appointments: [], lastOperationId: null, lastOperationSignature: null, version: null
    });
  }

  save(record: ServiceProviderCalendar, expected: number | null): ServiceProviderCalendar {
    const saved = {...record, version: (expected ?? -1) + 1};
    const stored = structuredClone(saved);
    this.index(stored.appointments);
    this.persist(stored, expected);
    return saved;
  }

  cancel(provider: string, id: string, allowed: (item: Readonly<CaseAppointment>) => boolean): void {
    const calendar = this.db.read().serviceProviderCalendars.byId[provider];
    if (!calendar) throw new Error('Forbidden');
    const positions = this.index(calendar.appointments);
    const index = positions.get(id);
    if (index === undefined) throw new Error('Forbidden');
    const current = calendar.appointments[index];
    if (!allowed(current)) throw new Error('Forbidden');
    if (current.status === 'cancelled') return;
    const appointments = calendar.appointments.slice();
    appointments[index] = {...current, status: 'cancelled', updatedAtIso: new Date().toISOString()};
    this.positions.set(appointments, positions);
    this.persist({...calendar, appointments, version: (calendar.version ?? -1) + 1,
      lastOperationId: null, lastOperationSignature: null}, calendar.version);
  }

  private index(appointments: CaseAppointment[]) {
    let positions = this.positions.get(appointments);
    if (!positions) {
      positions = new Map(appointments.map((item, index) => [item.id, index]));
      this.positions.set(appointments, positions);
    }
    return positions;
  }

  private persist(record: ServiceProviderCalendar, expected: number | null): void {
    this.db.write(state => {
      const table = state.serviceProviderCalendars;
      if ((table.byId[record.id]?.version ?? null) !== expected) throw new Error('case.appointments.changed');
      const ids = table.byId[record.id] ? table.ids : [...table.ids, record.id];
      return {...state, serviceProviderCalendars: {ids, byId: {...table.byId, [record.id]: record}}};
    });
  }
}
