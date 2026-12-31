import { TestBed } from '@angular/core/testing';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { AppMenuComponent } from '@fssrepository/myscoutee-components';
import { impressionBadge, navigatorContentMenuItem, navigatorTableMenuModel, resolveSideMenuPresentation } from './side-menu-presenters';

describe('navigator content actions', () => {
  beforeEach(() => TestBed.configureTestingModule({
    imports: [AppMenuComponent],
    providers: [{ provide: I18nService, useValue: {
      revision: () => 0, translate: (key: string) => key
    } }]
  }));
  afterEach(() => {
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });
  it.each([
    ['feed', 'feed.title', 'gemini'],
    ['followed', 'event.following', 'cyan'],
    ['groups', 'groups.title', 'lime'],
    ['cases', 'case.title', 'slate'],
    ['services', 'service.title', 'scorpio'],
    ['campaigns', 'campaign.title', 'blue']
  ] as const)('keeps the %s shortcut colour and action when its counter clears', (id, label, palette) => {
    const fixture = TestBed.createComponent(AppMenuComponent);
    fixture.componentRef.setInput('kind', 'inline');
    const selected = vi.fn();
    fixture.componentInstance.itemSelect.subscribe(selected);
    for (const count of [0, 3, 0]) {
      const item = navigatorContentMenuItem(id, count);
      const model = { groups: [{ id, items: [item] }] };
      expect(item).toMatchObject({ palette, counterTone: 'alert' });
      fixture.componentRef.setInput('model', model);
      fixture.detectChanges();
      const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
      expect(button).not.toBeNull();
      expect(button.disabled).toBe(false);
      expect(button.textContent).toContain(label);
      const badge = button.querySelector('.app-menu__counter');
      if (count) expect(badge?.textContent?.trim()).toBe('3');
      else expect(badge).toBeNull();
      button.click();
      expect(selected).toHaveBeenLastCalledWith(expect.objectContaining({ id }));
    }
  });
  it('renders the waiting/assigned table action and clears only its attention badge', () => {
    const fixture = TestBed.createComponent(AppMenuComponent);
    fixture.componentRef.setInput('kind', 'inline');
    const selected = vi.fn();
    fixture.componentInstance.itemSelect.subscribe(selected);
    for (const [label, attention] of [['Tables', false], ['Table 4', true], ['Table 4', false]] as const) {
      fixture.componentRef.setInput('model', navigatorTableMenuModel(label, attention));
      fixture.detectChanges();
      const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
      expect(button).not.toBeNull();
      expect(button.disabled).toBe(false);
      expect(button.textContent).toContain(label);
      expect(button.querySelector('mat-icon')?.textContent).toContain('table_restaurant');
      expect(button.querySelector('.app-menu__button-row-caret')?.textContent).toContain('chevron_right');
      expect(button.getAttribute('aria-label')).toBe(label);
      expect(button.querySelector('.app-menu__counter') !== null).toBe(attention);
      button.click();
      expect(selected).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'table' }));
    }
  });

  it.each([320, 375])('keeps the assigned table accessible at %i px', width => {
    vi.stubGlobal('innerWidth', width);
    const fixture = TestBed.createComponent(AppMenuComponent);
    fixture.componentRef.setInput('kind', 'inline');
    fixture.componentRef.setInput('model', navigatorTableMenuModel('Table 4', true, width));
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    expect(button.getAttribute('aria-label')).toBe('Table 4');
    expect(button.querySelector('.app-menu__counter')).not.toBeNull();
    expect(button.textContent?.includes('Table 4')).toBe(width === 375);
    expect(button.textContent?.includes('chevron_right')).toBe(width === 375);
  });
});

it('uses distinct avatar badges at the score thresholds', () => {
  expect([0, 4, 5, 19, 20, 49, 50, 99, 100].map(score => impressionBadge(score).level)).toEqual([
    'starter', 'starter', 'bronze', 'bronze', 'silver', 'silver', 'gold', 'gold', 'platinum'
  ]);
  expect(new Set([0, 5, 20, 50, 100].map(score => impressionBadge(score).icon)).size).toBe(5);
});

it('uses the matching impression title and keeps custom traits readable', () => {
  expect(resolveSideMenuPresentation('trait', 'Empath')).toMatchObject({
    icon: 'favorite', memberTitle: 'Empathetic Attendee'
  });
  expect(resolveSideMenuPresentation('trait', '  Curious  ')).toMatchObject({
    icon: 'auto_awesome', memberTitle: 'Curious Attendee'
  });
  expect(resolveSideMenuPresentation('trait', '').memberTitle).toBe('Attendee');
  expect(resolveSideMenuPresentation('hostTier', 'unknown')).toMatchObject({
    icon: 'workspace_premium', menuPalette: 'blue'
  });
});
