import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER } from '../../product-adapters';
import type { FeedbackQueryDto, FeedbackDetailDto, FeedbackNoteRequestDto, FeedbackPageQueryDto, FeedbackPageResultDto, FeedbackStatDto, FeedbackStatQueryDto } from '../../../contracts/feedback/feedback.interface';
import { Injectable, inject } from '@angular/core';
import { BaseRouteModeService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';

import type { IFeedbackService, FeedbackEvaluationKey, FeedbackCommand } from '../../../contracts/feedback/feedback.interface';

@Injectable({ providedIn: 'root' })
export class FeedbackService extends BaseRouteModeService implements IFeedbackService {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private readonly local = this.transportAdapters.reference(LOCAL_ADAPTER.FEEDBACK);
  private readonly http = this.transportAdapters.reference(HTTP_ADAPTER.FEEDBACK);
  private get adapter(): IFeedbackService {
    return this.resolveRouteService('/feedback', this.local, this.http);
  }

  action(target: FeedbackEvaluationKey, command: FeedbackCommand) {
    return this.adapter.action(target, command);
  }

  stats(userId: string, provider: string, signal?: AbortSignal) {
    return this.adapter.stats(userId, provider, signal);
  }

  loadPage(query: FeedbackPageQueryDto): Promise<FeedbackPageResultDto> {
    return this.adapter.loadPage(query);
  }

  loadStatistics(query: FeedbackStatQueryDto): Promise<FeedbackStatDto> {
    return this.adapter.loadStatistics(query);
  }

  loadDetail(query: FeedbackQueryDto): Promise<FeedbackDetailDto> {
    return this.adapter.loadDetail(query);
  }

  submit(userId: string, request: FeedbackDetailDto): Promise<FeedbackDetailDto> {
    return this.adapter.submit(userId, request);
  }

  saveNote(request: FeedbackNoteRequestDto): Promise<void> {
    return this.adapter.saveNote(request);
  }

  remove(userId: string, eventId: string): Promise<void> {
    return this.adapter.remove(userId, eventId);
  }

  restore(userId: string, eventId: string): Promise<void> {
    return this.adapter.restore(userId, eventId);
  }
}
