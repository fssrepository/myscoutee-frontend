import { describe, expect, it } from 'vitest';
import { CommunityCaseConverter as convert } from './community-case.converter';

describe('Community case menus and calendar', () => {
  const item: any = { id:'case', title:'Meter', status:'open', caseType:'fault', membershipStatus:'accepted', members:[],
    boardTasks:[], support:[], chatAccountIds:[], audienceAccountIds:[] };
  const date = '2027-01-03T10:00:00Z';

  it('uses the status colour first, then the category, including empty selections', () => {
    expect(convert.calendarColorKey('open','fault')).toBe('status:open');
    expect(convert.calendarColorKey(null,'fault')).toBe('category:fault');
    expect(convert.calendarColorKey(null,null)).toBeNull();
  });

  it('only includes tasks intersecting the requested date range', () => {
    const task = { id:'t', title:'Work', startAtIso:date, status:'todo' };
    const previous = {...item, boardTasks:[task]};
    const spanning = {...task,id:'span',startAtIso:'2027-01-01T10:00:00Z',endAtIso:date};
    const current = {...item, communityName:'Home', boardTasks:[task, spanning, {...task,status:'deleted'},
      {...spanning,endAtIso:'2027-01-03T00:00:00Z'}, {...task,startAtIso:null}, {...task,startAtIso:'2027-01-04T00:00:00Z'}]};
    expect(convert.calendarCards(current,{page:0,pageSize:5,rangeStart:'2027-01-03',rangeEnd:'2027-01-03'}).map(card=>card.id))
      .toEqual(['case:t','case:span']);
    expect(convert.calendarChanged(previous,previous)).toBe(false);
    expect(convert.calendarChanged(previous,current)).toBe(true);
    for (const change of [{id:'new'},{status:'done'},{title:'new'},{startAtIso:null},{endAtIso:date}]) {
      expect(convert.calendarChanged(previous,{...item,boardTasks:[{...task,...change}]})).toBe(true);
    }
    for (const change of [{status:'trash'},{caseType:'other'},{title:'new'}]) {
      expect(convert.calendarChanged(previous,{...previous,...change})).toBe(true);
    }
    expect(convert.calendarChanged(item,{...item,boardTasks:[{}]})).toBe(false);
  });

  it('derives actions from membership, task totals, management and review permissions', () => {
    const actions = (change: object) => convert.actions({...item,...change}, 'me').map(action=>action.id);
    expect(actions({membershipStatus:null})).toEqual(['view','members']);
    expect(actions({membershipStatus:'invited'})).toEqual(['view','join','decline','members']);
    expect(actions({membershipStatus:'left'})).toContain('join');
    expect(actions({canTakeOver:true,canChat:true,canManage:true,canReviewOffers:true})).toEqual([
      'view','take-over','chat','leave','members','offers','edit','invite-provider','start','complete','cancel','trash'
    ]);
    expect(actions({status:'in-progress',canManage:true})).not.toContain('start');
    expect(actions({status:'trash',canManage:true})).toEqual(['view','members','reopen']);
    expect(actions({support:[{accountId:'me',status:'accepted'}]})).toContain('offers');
    expect(convert.actions({...item,boardTasks:[{}]},'me')[0].counter).toEqual({value:1,max:99});
    expect(convert.members({...item,ownerAccountId:'me',members:[{accountId:'me',name:'Mo',avatarUrl:'avatar',status:'left'}]}))
      .toMatchObject([{role:'Admin',status:'deleted',avatarUrl:'avatar'}]);
  });

  it('preserves accepted staff on repeat invitations and limits provider chats to their own offers', () => {
    const staff = {accountId:'me',status:'accepted'};
    const c = {...item, members:[staff,{accountId:'other'}],support:[staff,{...staff,status:'invited'},{accountId:'other',status:'declined'}]};
    const access = convert.offerParticipants(c,'me');
    expect(access.providers).toEqual([staff]);
    expect(access.canOffer).toBe(true);
    expect(access.canChat('me')).toBe(true);
    expect(access.canChat('other')).toBe(false);
    expect(access.canInvite('other')).toBe(false);
    expect(access.canInvite('me')).toBe(true);
    expect(convert.offerParticipants({...c,chatAccountIds:['me']},'other').canInvite('me')).toBe(false);
    expect(convert.offerParticipants({...c,audienceAccountIds:['me']},'me').canChat('other')).toBe(true);
    expect(convert.offerParticipants(c,'external').canChat('me')).toBe(true);
    expect(convert.offerParticipants({...c,membershipStatus:'invited'},'me').canChat('me')).toBe(false);
  });

  it('supports both fixed and live counters without counting trash as active', () => {
    const counts = {'open:fault':1,'in-progress:fault':2,'trash:fault':4,total:3};
    const filters = {status:'active' as const,caseType:'fault' as const};
    expect(convert.count(counts,undefined)).toBe(3);
    expect(convert.statusOption('trash', filters, counts).counter).toMatchObject({value:4});
    expect(convert.typeOption('fault',filters,counts).counter).toMatchObject({value:3});
    expect(convert.typeOption('',{},counts).counter).toMatchObject({value:3});
    const live = [convert.statusOption('active',filters,()=>counts),convert.typeOption('',filters,()=>counts), convert.typeOption('fault',filters,()=>counts)];
    counts['open:fault']++;
    for (const option of live) expect((option.counter as any).value()).toBe(4);
    expect(convert.trigger(convert.statusOption('cancelled',filters,counts)).counter).toMatchObject({value:0});
  });
});
