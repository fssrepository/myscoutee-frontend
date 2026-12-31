import { signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { TestBed } from '@angular/core/testing';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { FeedbackStore } from '../../context/stores/feedback/feedback.store';
import { FeedbackEvaluationPopupComponent } from './feedback-evaluation-popup.component';

describe('Service evaluation form', () => {
  const item = { providerName: 'Alex', feedback: { id: 'rating', caseTitle: 'Repair', criteria: { quality: 8 } } };
  function setup() {
    const store = { selected: signal<any>(item), readOnly: signal(false), action: vi.fn(), close: vi.fn() };
    const unregister = vi.fn();
    TestBed.configureTestingModule({ providers: [
      { provide: FeedbackStore, useValue: store },
      { provide: I18nService, useValue: { revision: signal(1), translate: (key: string) => key, translateParams: (key: string) => key } },
      { provide: ExplanationGuideService, useValue: { popupOpen: signal(false), registerContext: () => unregister } }
    ] });
    const view = TestBed.runInInjectionContext(() => new FeedbackEvaluationPopupComponent()) as any;
    return { view, store, unregister };
  }

  it('submits the current FormFlow values through the mounted form', async () => {
    const { store } = setup();
    const fixture = TestBed.createComponent(FeedbackEvaluationPopupComponent);
    fixture.detectChanges();
    const flow = fixture.debugElement.query(By.css('app-form-flow'));
    flow.triggerEventHandler('ngModelChange', { criteria: { quality: 10 } });
    flow.triggerEventHandler('save', {});
    await fixture.whenStable();
    expect(store.action).toHaveBeenCalledExactlyOnceWith(item, { action: 'submit', criteria: { quality: 10 }, comment: '' });
    fixture.destroy();
  });

  it('uses the case title for a missing service and disables received answers', async () => {
    const { view, store, unregister } = setup();
    expect(view.form().criteria).toEqual({ quality: 8 });
    expect(view.flow().steps[0].header.imageCard).toMatchObject({ title: 'Repair', imageUrl: '' });
    expect(view.flow().save.label).toBe('submit.feedback');
    const control = view.flow().steps[0].controls[0];
    expect(control.config.model.groups[0].items.map((i: any) => i.value)).toEqual([2, 4, 6, 8, 10]);
    store.selected.set({ ...item, serviceTitle: 'Painting', serviceImageUrl: 'paint.jpg' });
    store.readOnly.set(true);
    expect(view.flow().save).toBeNull();
    expect(view.flow().steps[0].header.imageCard).toMatchObject({ title: 'Painting', imageUrl: 'paint.jpg' });
    expect(view.flow().steps[0].controls.every((c: any) => c.disabled)).toBe(true);
    await view.submit();
    expect(store.action).not.toHaveBeenCalled();
    view.model().onClose();
    view.ngOnDestroy();
    expect(store.close).toHaveBeenCalledTimes(1);
    expect(unregister).toHaveBeenCalledTimes(1);
  });

  it('keeps the form open after a failed submit and sends one retry', async () => {
    const { view, store } = setup();
    store.action.mockRejectedValueOnce(new Error('offline'));
    await view.submit();
    expect(view.model().errorMessage).toBe('feedback.evaluation.failed');
    expect(store.close).not.toHaveBeenCalled();
    const retry = view.submit();
    await view.submit();
    await retry;
    expect(store.action).toHaveBeenCalledTimes(2);
    expect(store.action).toHaveBeenLastCalledWith(item, { action: 'submit', criteria: { quality: 8 }, comment: '' });
    expect(store.close).toHaveBeenCalledTimes(1);
    expect(view.busy()).toBe(false);
  });

  it('does not close a new selection when the previous evaluation completes', async () => {
    const { view, store } = setup();
    const pending = view.submit();
    store.selected.set({ ...item, feedback: { ...item.feedback, id: 'other' } });
    await pending;
    expect(store.close).not.toHaveBeenCalled();
  });

  it('keeps an older failure out of a new selection', async () => {
    const { view, store } = setup();
    store.action.mockRejectedValueOnce(new Error('offline'));
    const pending = view.submit();
    store.selected.set({ ...item });
    await pending;
    expect(view.error()).toBe('');
  });

  it('can render during teardown after the selection has been cleared', async () => {
    const { view, store } = setup();
    store.selected.set(null);
    await view.submit();
    expect(store.action).not.toHaveBeenCalled();
    expect(view.flow().steps).toEqual([]);
  });
});
