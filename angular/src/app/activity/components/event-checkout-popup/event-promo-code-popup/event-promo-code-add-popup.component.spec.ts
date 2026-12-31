import { TestBed } from '@angular/core/testing';

import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { EventPromoCodeAddPopupComponent } from './event-promo-code-add-popup.component';

describe('EventPromoCodeAddPopupComponent validation localization', () => {
  const translate = vi.fn((value: string | null | undefined, fallback?: string | null) => {
    if (value === 'event.checkout.promo.invalid') {
      return 'Ez a promóciós kód nem érvényes ehhez az eseményhez.';
    }
    return `${fallback || value || ''}`;
  });

  beforeEach(() => {
    translate.mockClear();
    TestBed.configureTestingModule({
      imports: [EventPromoCodeAddPopupComponent],
      providers: [{
        provide: I18nService,
        useValue: {
          currentLanguage: () => 'en',
          revision: vi.fn(),
          translate
        }
      }]
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('translates the validation key and keeps the backend message as fallback', () => {
    const fixture = TestBed.createComponent(EventPromoCodeAddPopupComponent);
    fixture.componentRef.setInput('popup', {
      ownerId: 'test-owner',
      title: 'event.checkout.promo.add.title',
      subtitle: 'event.checkout.promo.add.subtitle',
      zIndex: 12900,
      appliedPromoCodes: [],
      busy: false,
      validationErrorKey: 'event.checkout.promo.invalid',
      validationError: 'Backend-localized fallback'
    });
    fixture.detectChanges();

    const alert = fixture.nativeElement.querySelector('[role="alert"]') as HTMLElement | null;
    expect(alert?.textContent?.trim()).toBe('Ez a promóciós kód nem érvényes ehhez az eseményhez.');
    expect(translate).toHaveBeenCalledWith(
      'event.checkout.promo.invalid',
      'Backend-localized fallback'
    );
  });

  it('clears the draft for a new owner and hides the form when detached', () => {
    const fixture = TestBed.createComponent(EventPromoCodeAddPopupComponent);
    const view = fixture.componentInstance as any;
    for (const ownerId of ['first', 'second']) {
      fixture.componentRef.setInput('popup',{ownerId,title:'Code',subtitle:'',zIndex:12900,appliedPromoCodes:[],
        busy:false,validationErrorKey:'',validationError:''});
      fixture.detectChanges();
      expect(view.draftValue().code).toBe('');
      view.updateDraft({code:'save'});
      expect(view.draftValue().code).toBe('SAVE');
    }
    fixture.componentRef.setInput('popup',null);
    fixture.detectChanges();
    expect(view.popupModel()).toBeNull();
    expect(view.flowModel()).toBeNull();
    expect(fixture.nativeElement.querySelector('app-form-flow')).toBeNull();
  });
});
