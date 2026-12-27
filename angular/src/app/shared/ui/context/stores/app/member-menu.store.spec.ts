import { TestBed } from '@angular/core/testing';
import { ASSET_FILTER_TICKET } from '../../../../core/common/workspace-constants';
import { MemberMenuStore } from './member-menu.store';

describe('Member menu navigation', () => {
  it('clears the administrator chat restriction and event scope when changing destinations', () => {
    const store = TestBed.inject(MemberMenuStore);
    store.openNavigatorActivitiesRequest('chats', undefined, { adminServiceOnly: true });
    expect(store.navigatorActivitiesRequest()).toMatchObject({ primaryFilter: 'chats', adminServiceOnly: true });
    store.openNavigatorActivitiesRequest('events', 'drafts');
    expect(store.navigatorActivitiesRequest()).toMatchObject({
      primaryFilter: 'events', eventScope: 'drafts', adminServiceOnly: false
    });
    store.openNavigatorActivitiesRequest('rates');
    expect(store.navigatorActivitiesRequest()?.eventScope).toBeUndefined();
    store.clearNavigatorActivitiesRequest();
    expect(store.navigatorActivitiesRequest()).toBeNull();
  });

  it('keeps independent pending asset, feedback and activity requests when one is consumed', () => {
    const store = TestBed.inject(MemberMenuStore);
    store.openNavigatorFeedbackRequest();
    const feedback = store.navigatorFeedbackRequest();
    store.openNavigatorAssetRequest(ASSET_FILTER_TICKET);
    expect(store.navigatorAssetRequest()?.assetFilter).toBe(ASSET_FILTER_TICKET);
    store.openNavigatorActivitiesRequest('events', 'watchlist');
    store.clearNavigatorAssetRequest();
    expect(store.navigatorAssetRequest()).toBeNull();
    expect(store.navigatorFeedbackRequest()).toBe(feedback);
    expect(feedback).not.toBeNull();
    store.clearNavigatorFeedbackRequest();
    expect(store.navigatorFeedbackRequest()).toBeNull();
    expect(store.navigatorActivitiesRequest()?.eventScope).toBe('watchlist');
  });

  it('preserves a read-only member snapshot and keeps chat synchronization scoped to its new owner', () => {
    const store = TestBed.inject(MemberMenuStore);
    const members = Object.freeze([]);
    store.requestActivitiesNavigation({ type: 'members', ownerId: 'team', snapshotOnly: true, members });
    expect(store.activitiesNavigationRequest()).toEqual({ type: 'members', ownerId: 'team', snapshotOnly: true, members });
    store.syncChatMembers('a', 'one', members);
    store.syncChatMembers('b', 'two', members);
    store.clearActivitiesNavigationRequest();
    expect(store.activitiesNavigationRequest()).toBeNull();
    expect(store.chatMembersSync()).toEqual({ chatId: 'b', userId: 'two', members });
  });
});
