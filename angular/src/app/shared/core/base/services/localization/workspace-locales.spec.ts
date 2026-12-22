import { HttpClient } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { environment } from '../../../../../../environments/environment';
import { I18nBundleRepository } from '@fssrepository/myscoutee-base/app/shared/core/base/repositories/localization/i18n-bundle.repository';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { type AppSession, SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';

describe('Additional workspace languages', () => {
  const originalDataSource = environment.activitiesDataSource;

  afterEach(() => {
    vi.restoreAllMocks();
    environment.activitiesDataSource = originalDataSource;
    TestBed.resetTestingModule();
  });

  it.each(['de', 'es'])('loads the %s landing catalog without a server call', async lang => {
    environment.activitiesDataSource = 'local';
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue([lang, 'en-US']);
    const get = vi.fn((_url: string) => of({ lang, version: 'static.1', messages: { greeting: lang } }));
    const session = signal<AppSession | null>(null);
    TestBed.configureTestingModule({ providers: [
      { provide: HttpClient, useValue: { get } },
      { provide: I18nBundleRepository, useValue: {
        firstStoredBundle: async () => null, readStoredBundle: async () => null, writeStoredBundle: async () => {}
      } },
      { provide: SessionService, useValue: { session, currentSession: session } }
    ] });
    const service = TestBed.inject(I18nService);
    await service.initialize();
    expect(service.currentLanguage()).toBe(lang);
    expect(service.translate('greeting')).toBe(lang);
    expect(get).toHaveBeenCalledOnce();
    expect(get.mock.calls[0][0]).toBe(`assets/i18n/${lang}.json`);
  });
});
