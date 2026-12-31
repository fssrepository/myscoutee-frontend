import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { I18nService } from '../../../shared/core';
import type * as AssetContracts from '../../../shared/core/contracts/assets/asset.interface';
import { AssetTicketCodePopupComponent } from './asset-ticket-code-popup.component';

describe('AssetTicketCodePopupComponent', () => {
  const currentLanguage = signal('en');

  beforeEach(() => {
    currentLanguage.set('en');
    TestBed.configureTestingModule({
      imports: [AssetTicketCodePopupComponent],
      providers: [{
        provide: I18nService,
        useValue: {
          currentLanguage: currentLanguage.asReadonly(),
          revision: () => 0,
          translate: (value: string | null | undefined) => value ?? ''
        }
      }]
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('clears the label on a missing row and keeps an unparseable check-in value', () => {
    const fixture = TestBed.createComponent(AssetTicketCodePopupComponent);
    const label = () => fixture.componentInstance['checkedInAtLabel']();
    expect(label()).toBe('');
    fixture.componentRef.setInput('selectedTicketRow', ticketRow({usedAtIso: ' pending '}));
    expect(label()).toBe('pending');
    fixture.componentRef.setInput('selectedTicketRow', ticketRow());
    expect(label()).toBe('');
  });

  it('removes the QR image once a ticket is checked in', () => {
    const fixture = TestBed.createComponent(AssetTicketCodePopupComponent);
    const element = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    expect(element.querySelector('.ticket-code-sheet')).toBeNull();
    fixture.componentRef.setInput('initials', 'AB');
    fixture.componentRef.setInput('selectedTicketRow', ticketRow());
    fixture.detectChanges();
    expect(element.textContent).toContain('AB');
    fixture.componentRef.setInput('qrImageUrl', 'data:image/png;base64,AA==');
    fixture.detectChanges();
    expect(element.querySelector('.ticket-code-qr-image')).toBeTruthy();
    fixture.componentRef.setInput('roleBadgeLabel', 'Member');
    fixture.componentRef.setInput('avatarUrl', '/photo');
    fixture.componentRef.setInput('selectedTicketRow', ticketRow({usedAtIso: '2030-04-18T18:45:00Z'}));
    fixture.detectChanges();
    expect(element.querySelector('.ticket-code-qr-image')).toBeNull();
    expect(element.querySelector('.ticket-code-used-panel')).toBeTruthy();
  });

  it('formats the check-in timestamp with the language selected in the app', () => {
    currentLanguage.set('hu');
    const fixture = TestBed.createComponent(AssetTicketCodePopupComponent);
    fixture.componentRef.setInput('selectedTicketRow', ticketRow({
      usedAtIso: '2030-04-18T18:45:00.000Z'
    }));
    const toLocaleString = vi.spyOn(Date.prototype, 'toLocaleString')
      .mockReturnValue('2030. 04. 18. 20:45:00');

    const label = (fixture.componentInstance as unknown as {
      checkedInAtLabel(): string;
    }).checkedInAtLabel();

    expect(toLocaleString).toHaveBeenCalledWith('hu');
    expect(label).toBe('2030. 04. 18. 20:45:00');
  });
});

function ticketRow(
  overrides: Partial<AssetContracts.AssetTicketDTO> = {}
): AssetContracts.AssetTicketDTO {
  return {
    id: 'event-1',
    scanCode: 'TKT-code',
    holderUserId: 'holder-1',
    usedAtIso: null,
    type: 'events',
    title: 'Evening event',
    subtitle: 'Main hall',
    detail: 'Tonight',
    dateIso: '2030-04-18T19:00:00.000Z',
    ...overrides
  };
}
