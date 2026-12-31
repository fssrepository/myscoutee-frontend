import { planMingleTables } from './mingle-table-planner';

describe('planMingleTables', () => {
  it('avoids previous table peers before considering affinity', () => {
    const first = plan(['a', 'b', 'c', 'd'], 2);
    const next = planMingleTables({ userIds: ['d', 'c', 'b', 'a'], groupSize: 2, roundNumber: 2,
      previousTables: first, genders: new Map(), requireGenderBalance: false,
      affinity: (a, b) => first.some(table => table.memberUserIds.includes(a) && table.memberUserIds.includes(b)) ? 1 : 0 });
    for (const table of next) expect(first.some(previous => previous.memberUserIds.join() === table.memberUserIds.join())).toBe(false);
    expect(next.flatMap(table => table.memberUserIds).sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('rotates the waiting participants and keeps full balanced tables', () => {
    const input = { userIds: ['a', 'b', 'c', 'd', 'e', 'f'], groupSize: 4, previousTables: [],
      genders: new Map([['a','woman'],['b','woman'],['c','woman'],['d','woman'],['e','man'],['f','man']]),
      requireGenderBalance: true, affinity: () => 0 };
    const first = planMingleTables({ ...input, roundNumber: 1 });
    const second = planMingleTables({ ...input, roundNumber: 2 });
    expect(first).toHaveLength(1);
    expect(first[0].memberUserIds).toEqual(['a', 'b', 'e', 'f']);
    expect(second[0].memberUserIds).toEqual(['c', 'd', 'e', 'f']);
  });

  it('handles odd group sizes and redistributes a singleton when a donor exists', () => {
    expect(plan(['a','b','c','d','e','f','g'], 6).map(table => table.memberUserIds.length)).toEqual([4,3]);
    const balanced = planMingleTables({ userIds: ['a','b','c','d','e','f'], groupSize: 3, roundNumber: 1,
      previousTables: [], genders: new Map([['a','woman'],['b','woman'],['c','woman'],['d','man'],['e','man'],['f','man']]),
      requireGenderBalance: true, affinity: () => 0 });
    expect(balanced.map(table => table.memberUserIds.length)).toEqual([3,3]);
  });

  it('handles missing players and categories and scores only previous attendees', () => {
    const input = {
      userIds: ['a', 'b', 'c', 'd'], groupSize: 2, roundNumber: 2, genders: new Map(),
      previousTables: [{ tableNumber: 1, memberUserIds: ['b', 'd'] }], requireGenderBalance: true, affinity: () => 0
    };
    expect(plan([], 2)).toEqual([]);
    expect(planMingleTables(input)).toEqual([]);
    const assigned = planMingleTables({ ...input, requireGenderBalance: false });
    expect(assigned.map(t => t.memberUserIds)).toEqual([['a','b'],['c','d']]);
  });

  it('moves a donor only when compatible with the singleton', () => {
    const input = {
      userIds: ['a', 'b', 'c', 'd', 'e'], groupSize: 4, roundNumber: 1, previousTables: [],
      genders: new Map(), requireGenderBalance: false, affinity: () => 1
    };
    expect(planMingleTables(input).map(t => t.memberUserIds.length)).toEqual([3, 2]);
    const separate = planMingleTables({ ...input, blocked: (a, b) => [a,b].sort().join('') === 'de' });
    expect(separate.map(t => t.memberUserIds.length)).toEqual([4, 1]);
    expect(plan(['a','b','c'], 2)).toHaveLength(2);
    const laterDonor = planMingleTables({ ...input, blocked: (a, b) => a === 'a' || b === 'a' });
    expect(laterDonor.map(t => t.memberUserIds.length)).toEqual([1, 4]);
  });
});
function plan(userIds: string[], groupSize: number) {
  return planMingleTables({ userIds, groupSize, roundNumber: 1, previousTables: [],
    genders: new Map(), requireGenderBalance: false, affinity: () => 0 });
}

 it('random mixing never reads an affinity score',()=>{
   const affinity=vi.fn(()=>1000);
   const tables=planMingleTables({userIds:['a','b','c','d','e','f'],genders:new Map(),groupSize:2,roundNumber:1,requireGenderBalance:false,previousTables:[],randomMixing:true,affinity});
   expect(tables.flatMap(t=>t.memberUserIds).sort()).toEqual(['a','b','c','d','e','f']);expect(affinity).not.toHaveBeenCalled();
 });

it('keeps blocked players apart even with a strong shared connection', () => {
  const request = { userIds: ['a', 'b', 'c', 'd'], groupSize: 2, roundNumber: 1, previousTables: [],
    genders: new Map<string, string>(), requireGenderBalance: false, affinity: () => 10,
    blocked: (a: string, b: string) => [a, b].sort().join('') === 'ab' };
  const rooms = planMingleTables(request);
  expect(rooms.flatMap(room => room.memberUserIds).sort()).toEqual(request.userIds);
  expect(rooms.some(room => room.memberUserIds.includes('a') && room.memberUserIds.includes('b'))).toBe(false);
  expect(planMingleTables({ ...request, groupSize: 4 })).toEqual([]);
});
