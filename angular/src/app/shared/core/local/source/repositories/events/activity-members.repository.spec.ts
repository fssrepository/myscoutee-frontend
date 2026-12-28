import { LocalActivityMembersRepository } from './activity-members.repository';

describe('Local social-card request scope', () => {
  function fixture() {
    let revision = '1';
    const users = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, gender: 'man', profileStatus: 'public',
      locationCoordinates: { latitude: 47, longitude: 19 } }));
    const byId = Object.fromEntries(users.map(u => [u.id, { ...u, blockedUserIds: [] as string[] }]));
    const graph = { neighborsByUserId: new Map([
      ['a', new Set(['b', 'd'])], ['b', new Set(['a', 'c'])],
      ['c', new Set(['b'])], ['d', new Set(['a'])]
    ]), edgeEventNameByKey: new Map() };
    const repository = Object.assign(Object.create(LocalActivityMembersRepository.prototype), {
      localUsersRepository: { usersTable: () => ({ byId, ids: Object.keys(byId) }) },
      memoryDb: { read: () => ({ activityMembers: {} }) },
      normalizeCollection: () => ({}), gameSocialCardsCacheTokenForTable: () => revision,
      queryAcceptedMemberGraph: () => graph, gameSocialCardsCacheToken: '',
      gameSocialCardsByUserId: new Map()
    });
    Object.defineProperty(repository, 'localActivityMemberUsers', { value: users });
    return { repository, graph, byId, advance: () => { revision = '2'; } };
  }

  it('preserves all three social modes while calculating only the requested account', () => {
    const { repository } = fixture();
    const build = vi.spyOn(repository, 'refreshGameSocialCardsCache');
    expect(repository.queryGameSocialCards('a', 'friends-in-common').map((c: any) => c.userId)).toEqual(['c']);
    expect(repository.queryGameSocialCards('a', 'separated-friends').map((c: any) => [c.userId, c.secondaryUserId])).toEqual([['b', 'd']]);
    expect(repository.queryGameSocialCards('a', 'outside-network').map((c: any) => [c.userId, c.secondaryUserId])).toEqual([['c', 'e']]);
    expect(build).toHaveBeenCalledExactlyOnceWith('a');
    repository.queryGameSocialCards('b', 'friends-in-common');
    expect(build).toHaveBeenCalledTimes(2);
    expect(build).toHaveBeenLastCalledWith('b');
    repository.queryGameSocialCards('a', 'outside-network');
    expect(build).toHaveBeenCalledTimes(2);
  });

  it('filters blocked pairs and chooses an eligible bridge before ranking', () => {
    const { repository, graph, byId } = fixture();
    graph.neighborsByUserId.get('c')!.add('d');
    const bridges = () => repository.queryGameSocialCards('a', 'friends-in-common');
    expect(bridges()[0].bridgeCount).toBe(2);
    byId['b'].blockedUserIds.push('c', 'd');
    byId['e'].blockedUserIds.push('c');
    expect(bridges()[0]).toMatchObject({ bridgeCount: 1, bridgeUserId: 'd' });
    expect(repository.queryGameSocialCards('a', 'separated-friends')).toEqual([]);
    expect(repository.queryGameSocialCards('a', 'outside-network')).toEqual([]);
    byId['a'].blockedUserIds.push('d');
    expect(bridges()).toEqual([]);
    byId['b'].blockedUserIds.length = 0;
    expect(bridges()[0].bridgeUserId).toBe('b');
  });

  it('invalidates prior accounts on graph changes and returns detached cards', () => {
    const { repository, graph, advance } = fixture();
    const first = repository.queryGameSocialCards('a', 'outside-network');
    first[0].userId = 'changed by caller';
    expect(repository.queryGameSocialCards('a', 'outside-network')[0].userId).toBe('c');
    repository.queryGameSocialCards('b', 'outside-network');
    graph.neighborsByUserId.get('c')!.add('e');
    advance();
    expect(repository.queryGameSocialCards('a', 'outside-network')).toEqual([]);
    expect([...repository.gameSocialCardsByUserId.keys()]).toEqual(['a']);
  });
});
