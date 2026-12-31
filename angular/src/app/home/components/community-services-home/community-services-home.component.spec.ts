import { signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { ServiceOfferingEditorComponent } from '../../../shared/ui/components/service-offerings/service-offering-editor.component';
import { ServiceOfferingsStore } from '../../../shared/ui/context/stores/services/service-offerings.store';
import { CommunityServicesHomeComponent } from './community-services-home.component';

class ServicesHome extends CommunityServicesHomeComponent {
  readonly menu = this.items;
  readonly params = this.query;
  readonly list = this.config;
  readonly load = this.loadPage;
  readonly show = this.openProfile.bind(this);
  select(id: string) {
    this.headerAction({ id, item: { id }, action: 'select', sourceEvent: new Event('click') });
  }
}

it('filters Community services, opens the provider and rates the selected offer', async () => {
  const item = { service: { id: 'offer', category: 'cleaning', imageUrls: [] }, ownerUserId: 'owner', distanceKm: null };
  const page = vi.fn().mockResolvedValue({ items: [item], total: 1 });
  const registerContext = vi.fn(() => vi.fn());
  const openProfileView = vi.fn();
  const openActivities = vi.fn();
  const rate = vi.fn();
  const profileId = signal('viewer');
  TestBed.configureTestingModule({ providers: [
    { provide: ServiceOfferingsStore, useValue: { profileId, page, rate, score: () => 6 } },
    { provide: WorkspaceProfileStore, useValue: { openProfileView } },
    { provide: ActivitiesPopupStore, useValue: { openActivities, homeChatItem: () => ({ id: 'home-chat' }), homeRatingsItem: () => ({ id: 'rates' }) } },
    { provide: ExplanationGuideService, useValue: { registerContext } },
    { provide: I18nService, useValue: { translate: (key: string) => key } }
  ] });
  const home = TestBed.runInInjectionContext(() => new ServicesHome());
  TestBed.tick();
  expect(registerContext).toHaveBeenCalledWith('community.services.home');
  expect(home.menu()[0].label).toBe('service.category.all');
  home.select('cleaning');
  home.select('unknown');
  expect(home.menu()[0]).toMatchObject({ label: 'service.category.cleaning', icon: 'cleaning_services' });
  const query = { ...home.params(), page: 1, pageSize: 10 };
  expect(query.filters).toEqual({ scope: 'discover', userId: 'viewer', category: 'cleaning' });
  const { signal: abort } = new AbortController();
  const { items: [card] } = await firstValueFrom(home.load(query, { signal: abort }));
  expect(page).toHaveBeenCalledWith(query, abort);
  expect(home.list.trackBy!(0, card)).toBe('offer');
  expect(home.list.groupBy!(card, query)).toBe('service.title');
  expect(home.list.groupBy!({ ...card, eagerDetail: { ...card.eagerDetail, distanceKm: 2 } }, query)).not.toBe('service.title');
  const bar = home.list.pagination!;
  expect(bar.ratingBarValue!(null, query)).toBe(0);
  expect(bar.ratingBarConfig!(null, query)).toBeNull();
  bar.onRatingSelect!(null, 1, query);
  expect(rate).not.toHaveBeenCalled();
  expect(bar.ratingBarValue!(card, query)).toBe(6);
  expect(bar.ratingBarConfig!(card, query)).toMatchObject({ subjectKey: 'viewer:offer' });
  bar.onRatingSelect!(card, 9, query);
  expect(rate).toHaveBeenCalledWith(item, 9, undefined);
  home.show(card.eagerDetail.ownerUserId);
  expect(openProfileView).toHaveBeenCalledWith({ userId: 'owner' });
  home.select('rates');
  home.select('home-chat');
  expect(openActivities.mock.calls).toEqual([['rates'], ['chats']]);
  home.select('');
  profileId.set('other');
  bar.onRatingSelect!(card, 5, query);
  expect(rate).toHaveBeenCalledOnce();
  expect(home.params().filters).toMatchObject({ userId: 'other', category: null });
  await firstValueFrom(home.load({ ...query, ...home.params() }));
  expect(page).toHaveBeenLastCalledWith(expect.objectContaining({ filters: home.params().filters }), undefined);
});

it('renders the provider on Home and hosts the editor only outside the services popup', async () => {
  const session = signal<object | null>(null);
  const editor = signal<object | null>(null);
  const item = { service: { id: 'one', title: 'Clean', category: 'cleaning', imageUrls: [] }, ownerUserId: 'owner', distanceKm: null };
  const page = vi.fn().mockResolvedValue({ items: [item], total: 1, nextCursor: null });
  const openProfileView = vi.fn();
  const rate = vi.fn();
  TestBed.configureTestingModule({ providers: [
    { provide: ServiceOfferingsStore, useValue: {
      page, session, editor, score: () => 0, rate, profileId: () => 'viewer', accountId: () => 'account'
    } },
    { provide: WorkspaceProfileStore, useValue: { openProfileView } }
  ] }).overrideComponent(ServiceOfferingEditorComponent, { set: { template: '', imports: [] } });
  const fixture = TestBed.createComponent(CommunityServicesHomeComponent);
  fixture.detectChanges();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.css('app-single-card'))).toBeTruthy();
  });
  fixture.debugElement.query(By.css('app-single-card')).triggerEventHandler('detailClick', { userId: 'owner' });
  expect(openProfileView).toHaveBeenCalledWith({ userId: 'owner' });
  fixture.debugElement.query(By.css('app-home-header')).triggerEventHandler('itemSelect', { id: 'cleaning' });
  expect(fixture.componentInstance['query']().filters.category).toBe('cleaning');
  const query = { page: 1, pageSize: 10 };
  const { items: [unscoped] } = await firstValueFrom(fixture.componentInstance['loadPage'](query));
  fixture.componentInstance['config'].pagination!.onRatingSelect!(unscoped, 5, query);
  expect(rate).not.toHaveBeenCalled();
  editor.set({ value: null, readOnly: false });
  fixture.detectChanges();
  expect(fixture.debugElement.query(By.directive(ServiceOfferingEditorComponent))).toBeTruthy();
  session.set({});
  fixture.detectChanges();
  expect(fixture.debugElement.query(By.directive(ServiceOfferingEditorComponent))).toBeNull();
  fixture.destroy();
});
