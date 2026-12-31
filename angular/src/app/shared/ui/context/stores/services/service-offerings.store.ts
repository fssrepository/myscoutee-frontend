import { POPUP_ADAPTERS, POPUP_ADAPTER } from '../../popup-adapter-loaders';
import { type RatingSnapshot, DialogStore, type AppMenuItem, type ListQuery } from '@fssrepository/myscoutee-components';
import { CaseAppointmentsService } from '../../../../core/base/services/community/case-appointments.service';
import { Injectable, Type, computed, effect, inject, signal } from '@angular/core';
import { ServiceOfferingsService } from '../../../../core/base/services/community/service-offerings.service';
import { GroupWorkspaceContextService } from '../../../../core/base/services/groups/group-workspace-context.service';
import { GroupWorkspaceStore } from '../community/group-workspace.store';
import { GameService } from '../../../../core/base/services/accounts/game.service';
import { ActivityMembersService } from '../../../../core/base/services/events/activity-members.service';
import { ActivityInvitePopupStore } from '../activity/activity-invite-popup.store';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { WorkspaceProfileStore } from '../profile/workspace-profile.store';

import type { CaseAppointmentCalendarEntry } from '../../../../core/contracts/community/case-appointment.interface';
import { COMMUNITY_BASE_GROUP_ID } from '../../../../core/contracts/groups/group-type';
import type { ServiceOfferingItem, ServiceOfferingFilters, SaveServiceOffering, ServiceAction } from '../../../../core/contracts/community/service-offering.interface';

import type { ActivityMemberDTO } from '../../../../core/contracts/common/activity.interface';

interface ServiceSession {
  pick: ((item: ServiceOfferingItem) => void) | null;
  providers?: { title: string; ids: string[] };
}

@Injectable({providedIn:'root'})
export class ServiceOfferingsStore {
  private readonly popupAdapters = inject(POPUP_ADAPTERS);
  private readonly appointments=inject(CaseAppointmentsService);
  readonly calendarCancelled=signal<string|null>(null);
  private readonly service=inject(ServiceOfferingsService);
  private readonly workspace=inject(GroupWorkspaceContextService);
  private readonly workspaces=inject(GroupWorkspaceStore);
  private readonly profile=inject(WorkspaceUserProfileStore);
  private readonly profiles=inject(WorkspaceProfileStore);
  private readonly game=inject(GameService);
  private readonly members=inject(ActivityMembersService);
  private readonly picker=inject(ActivityInvitePopupStore);
  private readonly dialogs=inject(DialogStore);
  readonly accountId=computed(()=>this.workspace.accountId(this.profile.activeUserId()));
  readonly profileId=computed(()=>{
    const active=this.workspace.active();
    return (active?.groupId===COMMUNITY_BASE_GROUP_ID?active.profileId
      :this.workspaces.workspaceIndex().get(COMMUNITY_BASE_GROUP_ID)?.profileId)??'';
  });
  readonly session = signal<ServiceSession | null>(null);
  readonly selected=signal<ServiceOfferingItem|null>(null);
  readonly component=signal<Type<unknown>|null>(null);
  readonly editor=signal<{value:ServiceOfferingItem|null;readOnly:boolean}|null>(null);
  readonly changed=signal<ServiceOfferingItem|null>(null);
  readonly busy=signal(false);
  readonly error=signal('');
  private readonly scores = signal(new Map<string, number>(), { equal: () => false });
  private readonly staffMembers = signal<ReadonlyMap<string, ActivityMemberDTO>>(new Map());
  private staffMembersRequest:Promise<ActivityMemberDTO[]>|null=null;
  private generation=0;
  private account=this.accountId();
  constructor(){effect(()=>{if(!this.workspace.isCommunity()&&(this.session()||this.editor()))this.close();const account=this.accountId();if(account!==this.account){this.account=account;this.close();this.scores.set(new Map());this.changed.set(null);}});}
  async open(pick: ServiceSession['pick'] = null, providers?: ServiceSession['providers']): Promise<ServiceSession | null> {
    if (!this.workspace.isCommunity()) return null;
    this.close();
    const session = { pick, providers };
    this.session.set(session);
    if (!this.component()) {
      const loaded = await this.popupAdapters.load(POPUP_ADAPTER.SERVICE_OFFERINGS_POPUP);
      if (this.session() !== session) return null;
      this.component.set(loaded.ServiceOfferingsPopupComponent);
    }
    return session;
  }
  async openProviders(title: string, ids: string[]): Promise<void> {
    await this.open(null, { title, ids: [...new Set(ids)] });
  }
  close():void{this.generation++;this.session.set(null);this.selected.set(null);this.editor.set(null);this.clearStaffMembers();this.busy.set(false);this.error.set('');}
  closeEditor():void{this.generation++;this.editor.set(null);this.clearStaffMembers();this.busy.set(false);this.error.set('');}
  select(item:ServiceOfferingItem):void{const pick=this.session()?.pick;if(pick){this.close();pick(item);}}
  toggleSelection(item:ServiceOfferingItem):void{if(this.session()?.pick)this.selected.update(current=>current?.service.id===item.service.id?null:item);}
  confirmSelection():void{const item=this.selected();if(item)this.select(item);}
  async page(query:ListQuery<ServiceOfferingFilters>,signal?:AbortSignal){
    const id = this.profileId();
    const discovery = query.filters?.scope === 'discover';
    const session = discovery ? null : this.session();
    const providers = session?.providers;
    if(providers&&!providers.ids.length)return {items:[],total:0,nextCursor:null};
    const page=await this.service.page(id,providers?{...query,filters:{scope:'all',serviceIds:providers.ids}}:query,signal);
    if (id !== this.profileId() || (!discovery && session !== this.session())) throw new DOMException('Workspace changed', 'AbortError');
    return page;
  }
  score(item:ServiceOfferingItem):number{return this.scores().get(item.ownerUserId)??item.viewerRating;}
  rate(item:ServiceOfferingItem,rating:number,snapshot?:RatingSnapshot):void{if(item.canManage)return;
    this.game.recordUserGameCardRating(this.profileId(),item.ownerUserId,rating,'single',undefined,undefined,undefined,snapshot);
    this.scores.update(scores => scores.set(item.ownerUserId, rating));
  }
  async openReference(id:string):Promise<void>{
    const session = await this.open();
    if (!session || session !== this.session()) return;
    await this.mutate(async()=>{const value=await this.service.detail(this.profileId(),id);return()=>this.edit(value,true);});
  }
  edit(value:ServiceOfferingItem|null=null,readOnly=false):void{this.closeEditor();const editor={value,readOnly};this.editor.set(editor);
    void this.loadStaffMembers().catch(()=>{if(this.editor()===editor)this.error.set('service.failed');});}
  async save(value:SaveServiceOffering):Promise<void>{await this.mutate(async()=>{const result=await this.service.save({...value,userId:this.profileId()});return()=>{this.changed.set(result);this.editor.set(null);};});}
  async action(item:ServiceOfferingItem,action:ServiceAction,menuItem:AppMenuItem):Promise<void>{
    const actor = this.profileId(), id = item.service.id, version = item.service.version;
    this.confirmMutation(menuItem, item.service.title, `service.confirm.${action}`, async () => {
      const result = await this.service.action(actor, id, action, version);
      return () => this.changed.set(result);
    });
  }
  selectedStaff(ids: readonly string[]): ActivityMemberDTO[] {
    const members = this.staffMembers();
    return ids.flatMap(id => {
      const member = members.get(id);
      return member ? [member] : [];
    });
  }
  async chooseStaff(selected:readonly string[],apply:(ids:string[])=>void):Promise<void>{const gen=this.generation;
    const rows=await this.loadStaffMembers();
    if (gen !== this.generation) return;
    await this.picker.ensureAssetMemberPickerPopupLoaded();
    if (gen !== this.generation) return;
    this.picker.openActivityInvitePopup({ownerType:'community',ownerId:COMMUNITY_BASE_GROUP_ID,headerTitle:'service.staff',parentZIndex:15100,initialCandidates:rows,initialSelection: this.selectedStaff(selected),
      onApply:members=>{if(gen===this.generation)apply(members.map(m=>m.userId));}});}
  openMemberProfile(accountId:string):void{
    const member = this.staffMembers().get(accountId);
    if(member)void this.profiles.openProfileView({userId:accountId,label:member.name});
  }
  private clearStaffMembers():void{this.staffMembersRequest=null;this.staffMembers.set(new Map());}
  private loadStaffMembers():Promise<ActivityMemberDTO[]>{
    if(this.staffMembersRequest)return this.staffMembersRequest;
    const request=this.members.queryMembersByOwner({ownerType:'community',ownerId:COMMUNITY_BASE_GROUP_ID})
      .then(members => {
        const rows = members.filter(member => member.status === 'accepted');
        if (this.staffMembersRequest === request) {
          this.staffMembers.set(new Map(rows.map(member => [member.userId, member])));
        }
        return rows;
      })
      .catch(error=>{if(this.staffMembersRequest===request)this.staffMembersRequest=null;throw error;});
    this.staffMembersRequest=request;return request;
  }
  calendar(rangeStart:string,rangeEnd:string){return this.appointments.calendar(this.profileId(),rangeStart,rangeEnd);}
  async cancelAppointment(entry:CaseAppointmentCalendarEntry,menuItem:AppMenuItem):Promise<void>{
    const appointment = entry.appointment;
    if (!appointment) return;
    const actor = this.profileId(), {caseId, providerAccountId, id, startAtIso} = appointment;
    const message = [entry.caseTitle, entry.serviceTitle, entry.customerName, new Date(startAtIso).toLocaleString()].filter(Boolean).join(' · ');
    this.confirmMutation(menuItem, message, 'case.appointments.cancel.confirm', async () => {
      await this.appointments.cancel(actor, caseId, providerAccountId, id);
      return () => this.calendarCancelled.set(id);
    });
  }
  private confirmMutation(menuItem:AppMenuItem,message:string,warningMessage:string,work:()=>Promise<()=>void>):void{
    if (this.busy()) return;
    const actor = this.profileId(), session = this.session();
    let generation = this.generation;
    const label = (typeof menuItem.label === 'function' ? menuItem.label() : menuItem.label) ?? 'confirm';
    this.dialogs.open({
      title: label, message, warningMessage,
      cancelLabel: 'cancel', confirmLabel: label, confirmPalette: menuItem.palette,
      busyConfirmLabel: 'saving', failureMessage: 'service.failed',
      onConfirm: async () => {
        if (actor !== this.profileId() || session !== this.session() || generation !== this.generation
          || this.busy() || !this.workspace.isCommunity()) throw new Error('service.changed');
        generation++;
        await this.mutate(work, true);
      }
    });
  }
  private async mutate(work:()=>Promise<()=>void>,rethrow=false):Promise<void>{if(this.busy())return;const gen=++this.generation;this.busy.set(true);this.error.set('');
    try{const apply=await work();if(gen===this.generation)apply();}catch{if(gen===this.generation)this.error.set('service.failed');if(rethrow)throw new Error('service.failed');}finally{if(gen===this.generation)this.busy.set(false);}}
}
