import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { AdminModerationStore, AdminReportDto, AdminFeedbackDto } from '../../../../contracts/administration/admin.interface';
import { APP_INDEXED_DB_KEYS } from '../../../../common/product-storage';

@Injectable({
  providedIn: 'root'
})
export class LocalAdminModerationRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  async whenReady(): Promise<void> {
    await this.memoryDb.whenReady();
  }

  async readStore(): Promise<AdminModerationStore | null> {
    return await this.memoryDb.readIndexedDbTableEntry<AdminModerationStore>(APP_INDEXED_DB_KEYS.adminModeration);
  }

  async writeStore(store: AdminModerationStore): Promise<void> {
    await this.memoryDb.writeIndexedDbTableEntry(APP_INDEXED_DB_KEYS.adminModeration, store);
  }

  async insertFeedbackIfAbsent(feedback: AdminFeedbackDto): Promise<boolean> {
    await this.whenReady();
    const store = await this.readStore();
    if (!store || store.feedback.some(item => item.id === feedback.id)) return false;
    await this.writeStore({ ...store, feedback: [...store.feedback, { ...feedback }] });
    return true;
  }

  async insertReportIfAbsent(report: AdminReportDto): Promise<boolean> {
    const normalizedReportId = `${report?.id ?? ''}`.trim();
    if (!normalizedReportId) {
      return false;
    }
    const store = await this.readStore();
    if (!store || (store.reports ?? []).some(item => item.id === normalizedReportId)) {
      return false;
    }
    await this.writeStore({
      ...store,
      reports: [...(store.reports ?? []), { ...report }],
      feedback: [...(store.feedback ?? [])]
    });
    return true;
  }

  async setReviewResolved(
    queue: 'reports' | 'feedback',
    id: string,
    adminId: string,
    resolved: boolean,
    requireScope: (userId: string) => void
  ) {
    let review!: AdminReportDto | AdminFeedbackDto;
    let wasResolved = false;
    const store = await this.memoryDb.updateIndexedDbTableEntry<AdminModerationStore>(
      APP_INDEXED_DB_KEYS.adminModeration, current => {
        const item = current?.[queue]?.find(entry => entry.id === id);
        if (!current || !item) throw new Error(queue === 'reports' ? 'Report not found' : 'Feedback not found');
        requireScope('userId' in item ? item.userId : item.reporterUserId || item.targetUserId);
        wasResolved = !!item.resolvedAtIso?.trim();
        item.resolvedAtIso = resolved ? new Date().toISOString() : null;
        item.resolvedByAdminUserId = resolved ? adminId : null;
        review = item;
        return current;
      }
    );
    return { store, review, wasResolved };
  }

  async setReportWarned(
    reportId: string,
    adminUserId: string,
    warnedAtIso: string
  ): Promise<AdminModerationStore | null> {
    const normalizedReportId = `${reportId ?? ''}`.trim();
    if (!normalizedReportId) {
      return await this.readStore();
    }
    const store = await this.readStore();
    if (!store) {
      return null;
    }
    const next: AdminModerationStore = {
      ...store,
      reports: (store.reports ?? []).map(report => report.id === normalizedReportId
        ? {
          ...report,
          warnedAtIso,
          warnedByAdminUserId: adminUserId
        }
        : report),
      feedback: [...(store.feedback ?? [])]
    };
    await this.writeStore(next);
    return next;
  }
}
