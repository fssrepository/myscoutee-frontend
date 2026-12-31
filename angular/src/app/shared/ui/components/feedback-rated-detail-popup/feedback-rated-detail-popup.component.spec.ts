import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { FeedbackService } from '../../../core/base/services/feedback/feedback.service';
import { FeedbackDetailDto } from '../../../core/contracts/feedback/feedback.interface';
import { ActivitiesPopupStore, type FeedbackRatedDetailPopupSession } from '../../context/stores/activity/activities-popup.store';
import { FeedbackRatedDetailPopupComponent } from './feedback-rated-detail-popup.component';

describe('Saved event feedback', () => {
  const request = { eventId: 'event', userId: 'viewer', openedAtIso: '2026-01-01', eventTitle: 'Training' };
  const saved = new FeedbackDetailDto({ eventId: 'event', submittedAtIso: '2026-01-01T10:00:00Z', cards: [{
    id: 'one', eventId: 'event', eventTitle: 'Training', kind: 'event', eventSubtitle: '', eventImageUrl: '',
    eventTimeframe: '12:00', eventStartAtIso: '', eventLabel: '', targetName: 'Alex',
    selectedTraitIds: ['reliable-one', 'legacy'], answerPrimary: 'good', answerSecondary: 'custom'
  }] });

  function setup() {
    const session = signal<FeedbackRatedDetailPopupSession | null>(null);
    const unregister = vi.fn();
    const registerContext = vi.fn(() => unregister);
    const closeFeedbackRatedDetail = vi.fn(() => session.set(null));
    const loadDetail = vi.fn().mockResolvedValue(saved);
    TestBed.configureTestingModule({ providers: [
      { provide: ExplanationGuideService, useValue: { registerContext } },
      { provide: ActivitiesPopupStore, useValue: { feedbackRatedDetailSession: session, closeFeedbackRatedDetail } },
      { provide: FeedbackService, useValue: { loadDetail } }
    ] });
    const fixture = TestBed.createComponent(FeedbackRatedDetailPopupComponent);
    const view = fixture.componentInstance as any;
    fixture.detectChanges();
    const open = () => { session.set({ ...request }); fixture.detectChanges(); };
    return { view, open, session, loadDetail, registerContext, unregister, fixture };
  }

  it('displays saved option and trait labels with the original values for unknown keys', async () => {
    const { view, open, unregister, registerContext, loadDetail, fixture } = setup();
    expect(view.popupModel()).toBeNull();
    expect(view.cards()).toEqual([]);
    expect(view.submittedAtLabel()).toBe('');
    open();
    expect(view.loading()).toBe(true);
    await Promise.resolve();
    expect(loadDetail).toHaveBeenCalledExactlyOnceWith({ eventId: 'event', userId: 'viewer' });
    expect(view.popupModel().subtitle).toBe('Training');
    expect(view.cards()[0]).toMatchObject({ primaryLabel: 'Good', secondaryLabel: 'custom', traits: ['reliable.one', 'legacy'] });
    expect(view.submittedAtLabel()).toContain('2026');
    view.detail.set(new FeedbackDetailDto({ ...saved, submittedAtIso: 'unknown', cards: [{ ...saved.cards[0], answerPrimary: '' }] }));
    expect(view.cards()[0].primaryLabel).toBe('No answer saved');
    expect(view.submittedAtLabel()).toBe('unknown');
    view.popupModel().onClose(new Event('click'));
    fixture.detectChanges();
    expect(view.cards()).toEqual([]);
    expect(registerContext).toHaveBeenCalledWith('feedback.detail');
    expect(unregister).toHaveBeenCalledOnce();
    fixture.destroy();
    expect(unregister).toHaveBeenCalledOnce();
  });

  it('rejects a wrong event, missing timestamp, empty answers and network errors', async () => {
    const { view, open, loadDetail, fixture, unregister } = setup();
    loadDetail.mockResolvedValueOnce({ ...saved, eventId: 'wrong' }).mockResolvedValueOnce({ ...saved, submittedAtIso: '' })
      .mockResolvedValueOnce({ ...saved, cards: [] }).mockRejectedValueOnce(new Error('offline'));
    for (let i = 0; i < 4; i++) {
      open();
      await Promise.resolve();
      expect(view.loading()).toBe(false);
      expect(view.loadError()).toContain('could not be loaded');
      expect(view.cards()).toEqual([]);
    }
    fixture.destroy();
    expect(unregister).toHaveBeenCalledOnce();
  });

  it('discards late success and failure after close or a changed session', async () => {
    const { view, open, loadDetail, session } = setup();
    open();
    view.close();
    await Promise.resolve();
    expect(view.detail()).toBeNull();
    loadDetail.mockRejectedValueOnce(new Error('offline'));
    open();
    view.close();
    await Promise.resolve();
    expect(view.loadError()).toBe('');
    open();
    session.set({ ...request, openedAtIso: 'later' });
    await Promise.resolve();
    expect(view.detail()).toBeNull();
  });
});
