import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { AppMenuComponent, provideUiTranslations } from '@fssrepository/myscoutee-components';
import { I18nService } from '../../../shared/core';
import { EventSubeventDefinitionsPanelComponent } from './event-subevent-definitions-panel.component';

describe('Create Event sub-events', () => {
  it('renders the switch and exposes all three modes after enabling it', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: I18nService, useValue: { currentLanguage: () => 'en', revision: () => 0, translate: (key: string) => key, translateParams: (key: string) => key } },
        provideUiTranslations(I18nService)
      ]
    });
    const fixture = TestBed.createComponent(EventSubeventDefinitionsPanelComponent);
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    const toggle = host.querySelector<HTMLButtonElement>('[data-guide-field="event-stages-enabled"]')!;
    const selector = '[data-guide-control="event-mode"]';
    expect(toggle.disabled).toBe(false);
    expect(host.querySelector(selector)).toBeNull();
    toggle.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.enabled()).toBe(true);
    const menu: AppMenuComponent = fixture.debugElement.query(By.css(selector)).componentInstance;
    expect(menu.items.map(item => [item.id, item.label])).toEqual([
      ['Casual', 'event.mode.standard'], ['Tournament', 'event.mode.tournament'], ['Mingle', 'event.mode.mingle']
    ]);
    expect(host.querySelector(selector + ' button')).not.toBeNull();
  });
});
