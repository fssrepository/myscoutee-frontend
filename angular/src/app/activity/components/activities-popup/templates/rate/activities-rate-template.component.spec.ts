import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ActivitiesRatesController, ActivitiesRateTemplateComponent } from './activities-rate-template.component';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import type { ActivityRateDTO } from '../../../../../shared/core/contracts/common/activity.interface';
import type { UserDto } from '../../../../../shared/core/contracts/accounts/workspace-user.interface';
import { ActivityRateImageCardConverter } from '../../../../../shared/ui/converters/activity/activity-rate-image-card.converter';

describe('received pair card', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('uses the single profile and social badge, edits the suggestion in both views and keeps the saved badge', () => {
    const suggestion: ActivityRateDTO = {
      id: 'pair-received:a:b', userId: 'b', mode: 'pair', direction: 'received',
      scoreGiven: 0, scoreReceived: 7.5, ratingDomain: 'dating-pair', socialContext: 'separated-friends',
      bridgeUserId: 'x', bridgeCount: 3, happenedAt: '2026-01-01', eventName: 'Pair rate',
      ratingSnapshot: { version: 1, profileType: 'dating-pair', average: 7.5,
        criteria: { chemistry: 5, interests: 9, values: 8, compatibility: 8 } }
    };
    const row = ActivityRateImageCardConverter.convert(suggestion, {
      ratedUsers: ['b', 'x'].map(id => ({ id, name: id, age: 30, city: 'City', gender: 'woman', images: [] } as unknown as UserDto))
    });
    let items = [suggestion];
    const controller = new ActivitiesRatesController({
      getRateItems: () => items, getActiveUserGender: () => 'man', getSelectedRateId: () => row.id,
      getActivitiesPrimaryFilter: () => 'rates', shouldShowFullscreenToggle: () => true,
      getFullscreenMode: () => true, getSmartListCursorItem: () => row,
      getActivityRateBlinkUntilByRowId: () => ({}), getRatingScale: () => [1,2,3,4,5,6,7,8,9,10],
      getEditorClosing: () => false
    } as unknown as ConstructorParameters<typeof ActivitiesRatesController>[0]);
    expect(row.contextBadge).toMatchObject({ counterLabel: '+2', profileView: { userId: 'x' } });
    expect(controller.activityRateMenuItems(row)[0]).toMatchObject({
      kind: 'rate', value: 7.5, rateConfig: { readonly: false, ratingSnapshot: suggestion.ratingSnapshot }
    });
    expect(controller.ratingBarConfig()).toMatchObject({ readonly: false, ratingSnapshot: suggestion.ratingSnapshot });
    expect(controller.ratingBarValue()).toBe(7.5);
    TestBed.configureTestingModule({ providers: [
      { provide: I18nService, useValue: { revision: () => 0, translate: vi.fn(() => 'Rate') } }
    ] });
    const fixture = TestBed.createComponent(ActivitiesRateTemplateComponent);
    fixture.componentRef.setInput('row', row);
    fixture.componentRef.setInput('context', controller.templateContext);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('app-pair-card')).toBeNull();
    const badge = () => root.querySelector<HTMLElement>('app-single-card .activities-rate-score-badge')!;
    expect(badge().textContent).toContain('Rate 7.5');
    expect(badge().matches('.is-pending:not(:disabled)')).toBe(true);
    items = [{ ...suggestion, id: 'game-card:a:b', mode: 'individual', direction: 'given', scoreGiven: 8 }];
    fixture.componentRef.setInput('presentation', 'fullscreen');
    fixture.detectChanges();
    expect(badge().classList.contains('is-pending')).toBe(false);
    expect(badge().textContent).toContain('8');
    expect(controller.ratingBarValue()).toBe(8);
  });
});
