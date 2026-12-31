import { FeedbackDetailDto, FeedbackPageResultDto } from '../../../contracts/feedback/feedback.interface';
import type { FeedbackQueryDto, FeedbackNoteRequestDto, FeedbackPageQueryDto, FeedbackStatDto, FeedbackStatQueryDto } from '../../../contracts/feedback/feedback.interface';
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../../../environments/environment';
import type { IFeedbackService, FeedbackEvaluationKey, FeedbackCommand, FeedbackStats } from '../../../contracts/feedback/feedback.interface';

@Injectable({ providedIn: 'root' })
export class HttpFeedbackService implements IFeedbackService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = environment.apiBaseUrl ?? '/api';
  private readonly evaluationsUrl = `${this.apiBaseUrl}/feedback/evaluations`;

  async action({ id }: FeedbackEvaluationKey, command: FeedbackCommand): Promise<void> {
    await firstValueFrom(this.http.post<void>(`${this.evaluationsUrl}/${encodeURIComponent(id)}`, command));
  }

  async stats(userId: string, provider: string, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const result = await firstValueFrom(this.http.get<FeedbackStats>(
      `${this.evaluationsUrl}/stats/${encodeURIComponent(provider)}`, { params: { userId } }
    ));
    signal?.throwIfAborted();
    return result;
  }

  async loadPage(query: FeedbackPageQueryDto): Promise<FeedbackPageResultDto> {
    const normalizedUserId = query.userId.trim();
    if (!normalizedUserId) {
      return new FeedbackPageResultDto();
    }
    const response = await this.http
        .post<FeedbackPageResultDto | null>(`${this.apiBaseUrl}/feedback/page`, {
          userId: normalizedUserId,
          campaignId: query.campaignId,
          filter: query.filter,
          page: Math.max(0, Math.trunc(Number(query.page) || 0)),
          pageSize: Math.max(1, Math.trunc(Number(query.pageSize) || 1))
        })
        .toPromise();
    return new FeedbackPageResultDto(response);
  }

  async loadStatistics(query: FeedbackStatQueryDto): Promise<FeedbackStatDto> {
    const normalizedUserId = query.userId.trim();
    const normalizedEventId = query.eventId.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return this.emptyFeedbackStat(normalizedEventId);
    }
    try {
      const response = await this.http
        .post<Partial<FeedbackStatDto> | null>(`${this.apiBaseUrl}/feedback/stat`, {
          userId: normalizedUserId,
          eventId: normalizedEventId
        })
        .toPromise();
      return this.normalizeFeedbackStat(response, normalizedEventId);
    } catch {
      return this.emptyFeedbackStat(normalizedEventId);
    }
  }

  async loadDetail(query: FeedbackQueryDto): Promise<FeedbackDetailDto> {
    const normalizedUserId = query.userId.trim();
    const normalizedEventId = query.eventId.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return new FeedbackDetailDto({ eventId: normalizedEventId });
    }
    const response = await firstValueFrom(this.http.post<FeedbackDetailDto | null>(
      `${this.apiBaseUrl}/feedback/detail`, { userId: normalizedUserId, eventId: normalizedEventId }
    ));
    return new FeedbackDetailDto({
      ...response,
      eventId: response?.eventId?.trim() || normalizedEventId
    });
  }

  async submit(userId: string, request: FeedbackDetailDto): Promise<FeedbackDetailDto> {
    const normalizedUserId = userId.trim();
    const feedback = new FeedbackDetailDto(request);
    if (!normalizedUserId || !feedback.eventId || feedback.cards.length === 0) {
      throw new Error('A feedback user, event, and at least one answer are required.');
    }
    const response = await this.http
      .post<FeedbackDetailDto | null>(`${this.apiBaseUrl}/feedback/submit`, {
        userId: normalizedUserId,
        feedback
      })
      .toPromise();
    const persisted = new FeedbackDetailDto(response);
    if (persisted.eventId !== feedback.eventId || !persisted.submittedAtIso || persisted.cards.length === 0) {
      throw new Error('The server did not confirm persisted feedback.');
    }
    return persisted;
  }

  async saveNote(request: FeedbackNoteRequestDto): Promise<void> {
    await this.postVoid('/feedback/note', request);
  }

  async remove(userId: string, eventId: string): Promise<void> {
    await this.postVoid('/feedback/remove', { userId: userId.trim(), eventId: eventId.trim() });
  }

  async restore(userId: string, eventId: string): Promise<void> {
    await this.postVoid('/feedback/restore', { userId: userId.trim(), eventId: eventId.trim() });
  }

  private normalizeFeedbackStat(
    response: Partial<FeedbackStatDto> | null | undefined,
    fallbackEventId: string
  ): FeedbackStatDto {
    const eventId = response?.eventId?.trim() || fallbackEventId;
    const sections = (response?.sections ?? [])
      .map(section => {
        const key = section?.key;
        if (key !== 'overall' && key !== 'improve' && key !== 'traits') {
          return null;
        }
        return {
          key,
          responseCount: Math.max(0, Math.trunc(Number(section.responseCount) || 0)),
          options: (section.options ?? [])
            .map(option => ({
              key: option.key?.trim() ?? '',
              count: Math.max(0, Math.trunc(Number(option.count) || 0))
            }))
            .filter(option => option.key.length > 0 && option.count > 0)
        };
      })
      .filter((section): section is FeedbackStatDto['sections'][number] => Boolean(section));
    const maxSectionResponses = sections.reduce((max, section) => Math.max(max, section.responseCount), 0);
    return {
      eventId,
      totalResponses: Math.max(0, Math.trunc(Number(response?.totalResponses) || maxSectionResponses)),
      sections
    };
  }

  private emptyFeedbackStat(eventId: string): FeedbackStatDto {
    return {
      eventId: eventId.trim(),
      totalResponses: 0,
      sections: []
    };
  }

  private async postVoid(route: string, payload: unknown): Promise<void> {
    await firstValueFrom(this.http.post<void>(`${this.apiBaseUrl}${route}`, payload));
  }
}
