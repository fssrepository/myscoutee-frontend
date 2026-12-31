import type { ActivityMemberDTO } from '../../../core/contracts/common/activity.interface';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { CASE_TYPES, type CaseBoardTask, type CaseOffer, type CaseFilters, type CaseListContext, type CaseStatus, type CaseType, type CommunityCase } from '../../../core/contracts/community/community-case.interface';
import {
  type InfoCardData,
  type ListQuery,
  type SmartListCalendarBadgeColors,
  type InfoCardOverlayTone,
  type SingleRowData,
  type AppMenuItem,
  type AppMenuPalette,
  type AppMenuTrigger
} from '@fssrepository/myscoutee-components';

export type CommunityCaseCalendarCard = InfoCardData<CommunityCase> & {calendarTask?: CaseBoardTask};
type Presentation = { icon: string; palette: NonNullable<InfoCardData['leadingIcon']>['palette']; hue: number; tone: InfoCardOverlayTone };
const TYPES: Record<CaseType, Presentation> = {
  fault: { icon: 'report_problem', palette: 'orange', hue: 28, tone: 'orange' },
  maintenance: { icon: 'build', palette: 'blue', hue: 215, tone: 'stage-scheduled' },
  'meter-replacement': { icon: 'speed', palette: 'teal', hue: 175, tone: 'teal' },
  'chimney-sweep': { icon: 'fireplace', palette: 'violet', hue: 265, tone: 'purple' },
  renovation: { icon: 'construction', palette: 'green', hue: 140, tone: 'stage-finalized' },
  other: { icon: 'category', palette: 'rose', hue: 340, tone: 'woman' }
};
const STATUSES = {
  active: { icon: 'inbox', palette: 'blue', tone: 'public' },
  open: { icon: 'inbox', palette: 'blue', tone: 'stage-scheduled' },
  'in-progress': { icon: 'play_circle', palette: 'orange', tone: 'orange' },
  completed: { icon: 'check_circle', palette: 'green', tone: 'stage-finalized' },
  cancelled: { icon: 'cancel', palette: 'red', tone: 'stage-suspended' },
  trash: { icon: 'delete', palette: 'danger', tone: 'deleted' }
} as const satisfies Record<CaseStatus | 'active', { icon: string; palette: AppMenuPalette; tone: InfoCardOverlayTone }>;

export class CommunityCaseConverter {
  static readonly calendarColors: Readonly<Record<string, SmartListCalendarBadgeColors>> = Object.fromEntries([
    ...Object.entries(STATUSES).map(([key, style]) => [`status:${key}`, {badgeTone: style.tone}]),
    ...Object.entries(TYPES).map(([key, style]) => [`category:${key}`, {surfaceTone: 'subevent-light' as const, accentHue: style.hue}])
  ]);
  static calendarColorKey(status: CaseStatus | null | undefined, category: CaseType | null | undefined): string | null {
    return this.calendarColors[`status:${status}`] ? `status:${status}`
      : this.calendarColors[`category:${category}`] ? `category:${category}` : null;
  }
  static calendarChanged(previous: CommunityCase | undefined, current: CommunityCase): boolean {
    const tasks = current.boardTasks;
    if (!previous) return tasks.some(task => !!task.startAtIso);
    if (previous.title !== current.title || previous.status !== current.status || previous.caseType !== current.caseType
      || previous.boardTasks.length !== tasks.length) {
      return tasks.some(task => !!task.startAtIso) || previous.boardTasks.some(task => !!task.startAtIso);
    }
    return previous.boardTasks !== tasks && tasks.some((task, index) => {
      const old = previous.boardTasks[index];
      return (task.startAtIso || old.startAtIso) && (task.id !== old.id || task.title !== old.title
        || task.status !== old.status || task.startAtIso !== old.startAtIso || task.endAtIso !== old.endAtIso);
    });
  }

  static calendarCards(c: CommunityCase, query: ListQuery<CaseFilters>): CommunityCaseCalendarCard[] {
    const from = Date.parse(`${query.rangeStart}T00:00:00Z`), to = Date.parse(`${query.rangeEnd}T00:00:00Z`) + 86400000;
    return c.boardTasks.filter(task => task.status !== 'deleted' && task.startAtIso && Date.parse(task.startAtIso) < to
      && (task.endAtIso ? Date.parse(task.endAtIso) > from : Date.parse(task.startAtIso) >= from))
      .map(task => ({...this.card(c), id: `${c.id}:${task.id}`, calendarTask: task}));
  }
  static offerStyle(status: CaseOffer['status'] | 'all') {
    return ({all:{icon:'request_quote',palette:'gold',tone:'neutral'},pending:{icon:'hourglass_top',palette:'gold',tone:'warning'},
      accepted:{icon:'check_circle',palette:'green',tone:'success'},rejected:{icon:'cancel',palette:'danger',tone:'danger'}} as const)[status];
  }
  static offerRow(offer: CaseOffer, providerName: string | undefined, t: (key:string)=>string, menuActions: string[] = []): SingleRowData<CaseOffer> {
    const style=this.offerStyle(offer.status);
    return {id:offer.id,title:`${offer.amount} ${offer.currency}`,subtitle:providerName??'',
      detail:offer.note,icon:'request_quote',eagerDetail:offer,menuActions,
      badges:[{label:t(`case.offer.${offer.status}`),icon:style.icon,tone:style.tone,position:'top-right'}]};
  }
  static offerForm(offer: CaseOffer, t: (key:string)=>string) {
    // Keep already-saved free-text terms visible when opening them in the shared policy editor.
    const policies=(items:CaseOffer['workPolicies'],legacy:string|undefined,kind:string)=>items?.length?structuredClone(items):legacy?.trim()
      ? [{id:`${offer.id}-${kind}`,title:t(`case.offer.${kind}`),description:legacy,required:true}]:[];
    return {amount:offer.amount,currency:offer.currency,note:offer.note,
      workPolicies:policies(offer.workPolicies,offer.workPolicy,'work-policy'),refundPolicies:policies(offer.refundPolicies,offer.refundPolicy,'refund-policy')};
  }
  static offerParticipants(c: CommunityCase, actor: string) {
    const accepted = new Map<string, boolean>();
    let staff = false;
    for (const entry of c.support) {
      if (entry.accountId === actor) staff = true;
      if (entry.status !== 'declined') {
        accepted.set(entry.accountId, entry.status === 'accepted' || accepted.get(entry.accountId) === true);
      }
    }
    const names = new Map<string, string>();
    const providers = c.members.filter(member => {
      names.set(member.accountId, member.name);
      return accepted.has(member.accountId);
    });
    const chat = new Set(c.chatAccountIds);
    const allOffers = c.canManage || !staff || c.audienceAccountIds.includes(actor);
    return {
      names, providers,
      canOffer: accepted.get(actor) === true,
      canChat: (id: string) => c.membershipStatus === 'accepted' && (id === actor || allOffers),
      canInvite: (id: string) => accepted.get(id) === true && !chat.has(id)
    };
  }
  static selectedMembers(members: ActivityMemberDTO[], selection: readonly string[]): ActivityMemberDTO[] {
    const ids = new Set(selection);
    return members.filter(member => ids.has(member.userId));
  }
  static members(c: CommunityCase, selection?: readonly string[]): ActivityMemberDTO[] {
    const ids = selection && new Set(selection);
    const members = ids ? c.members.filter(member => ids.has(member.accountId)) : c.members;
    return members.map(m => ({ id: `${c.id}:${m.accountId}`, userId: m.accountId, name: m.name,
      initials: AppUtils.initialsFromText(m.name), gender: m.gender, city: '', avatarUrl: m.avatarUrl ?? '',
      role: m.accountId === c.ownerAccountId ? 'Admin' : 'Member', status: m.status === 'accepted' ? 'accepted' : m.status === 'invited' ? 'pending' : 'deleted',
      revision: String(c.version), statusText: '', pendingSource: m.status === 'invited' ? 'admin' : null,
      requestKind: m.status === 'invited' ? 'invite' : null, invitedByActiveUser: false, metAtIso: '', actionAtIso: '', metWhere: '' }));
  }
  static card(c: CommunityCase): InfoCardData<CommunityCase> {
    const type = TYPES[c.caseType], status = STATUSES[c.status];
    return { id: c.id, title: c.communityName ?? '', mediaTitle: c.title, menuTitle: c.title, description: c.description, descriptionLines: 2,
      mediaMode: 'title', mediaTone: 'neutral', mediaIcon: type.icon, imageUrl: null,
      dateIso: c.updatedAtIso, leadingIcon: { icon: 'groups', palette: type.palette },
      eagerDetail: c, hasMenuOptions: true, metaRows: [],
      mediaStart: { variant: 'badge', label: `case.type.${c.caseType}`, icon: type.icon, tone: 'stage', interactive: false },
      mediaEnd: { variant: 'badge', label: `case.status.${c.status}`, icon: status.icon, tone: status.tone, interactive: false },
      surfaceTone: 'subevent-light', accentHue: type.hue, menuBadgeCount: c.boardTasks.length };
  }

  static actions(c: CommunityCase, actor: string): AppMenuItem[] {
    const active = c.status === 'open' || c.status === 'in-progress';
    const result: AppMenuItem[] = [];
    const add = (id: string, icon: string, palette: AppMenuPalette, count = 0) => result.push({
      id, icon, label: `case.action.${id}`, palette, surface: 'tinted', context: c,
      counter: count > 0 ? { value: count, max: 99 } : null, counterTone: 'alert'
    });
    add('view', 'view_kanban', 'blue', c.boardTasks.length);
    if (c.canTakeOver) add('take-over', 'assignment_ind', 'violet');
    if (c.canChat) add('chat', 'chat', 'teal');
    if (active && c.membershipStatus === 'invited') { add('join', 'login', 'green'); add('decline', 'close', 'danger'); }
    if (active && ['left', 'declined'].includes(c.membershipStatus ?? '')) add('join', 'login', 'green');
    if (c.status !== 'trash' && c.membershipStatus === 'accepted') add('leave', 'logout', 'orange');
    add('members', 'groups', 'teal');
    if (c.canReviewOffers || c.support.find(s => s.accountId === actor)?.status === 'accepted') add('offers', 'request_quote', 'gold');
    if (c.canManage) {
      if (c.status !== 'trash') add('edit', 'edit', 'blue');
      if (active) {
        add('invite-provider', 'person_add', 'violet');
        if (c.status === 'open') add('start', 'play_arrow', 'orange');
        add('complete', 'done', 'green');
        add('cancel', 'cancel', 'red');
      } else add('reopen', 'restore', 'green');
      if (c.status !== 'trash') add('trash', 'delete', 'danger');
    }
    return result;
  }

  static count(context: CaseListContext, status: CaseFilters['status'], type?: CaseType | null): number {
    const statuses = !status || status === 'active' ? ['open', 'in-progress'] : [status];
    const types: readonly CaseType[] = type ? [type] : CASE_TYPES;
    return statuses.reduce<number>((total, s) => total + types.reduce<number>((sum, t) => sum + (context[`${s}:${t}`] ?? 0), 0), 0);
  }

  static statusOption(id: CaseStatus | 'active', current: CaseFilters, context: CaseListContext | (() => CaseListContext)): AppMenuItem {
    return this.option(id, `case.status.${id}`, STATUSES[id], current.status === id,
      typeof context === 'function' ? () => this.count(context(), id, current.caseType) : this.count(context, id, current.caseType));
  }
  static typeOption(id: CaseType | '', current: CaseFilters, context: CaseListContext | (() => CaseListContext)): AppMenuItem {
    return this.option(id, id ? `case.type.${id}` : 'all', id ? TYPES[id] : { icon: 'category', palette: 'teal' },
      id === (current.caseType ?? ''), typeof context === 'function' ? () => this.count(context(), current.status, id || null) : this.count(context, current.status, id || null));
  }
  static trigger(item: AppMenuItem): AppMenuTrigger {
    return { label: item.label, icon: item.icon, palette: item.palette, counter: item.counter ?? { value: 0, max: 99 }, layout: 'pill' };
  }
  private static option(id: string, label: string, style: { icon: string; palette?: AppMenuPalette }, active: boolean, count: number | (() => number)): AppMenuItem {
    return { id, label, ...style, kind: 'radio', active, checked: active, surface: 'tinted', counterTone: 'alert',
      counter: typeof count === 'function' || count > 0 ? { value: count, max: 99 } : null };
  }
}
