import {
  InfoCardComponent,
  type InfoCardData,
  type AppMenuPalette,
  type CardMenuAction,
  type CardMenuActionEvent,
  type CardProfileViewData,
  type CardMenuRequestEvent
} from '@fssrepository/myscoutee-components';
import type * as ActivityContracts from '../../../../../shared/core/contracts/common/activity.interface';

import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output
} from '@angular/core';

import {
  AppUtils
} from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { ChatDTO } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import { chatMemberOwnerType } from '../../../../../shared/core/contracts/chat/event-chat.interface';
import {
  ActivityEventDetailDTO
} from '../../../../../shared/core/contracts/common/activity.interface';
import type * as ContractTypes from '../../../../../shared/core/contracts';
import type { UserMenuCounterDeltasDto } from '../../../../../shared/core/contracts/accounts/workspace-user.interface';

import {
  ActivityEventInfoCardConverter,
  ActivityEventInfoCardMenuConverter,
  ChatPopupHeaderContextConverter
} from '../../../../../shared/ui/converters';

import type * as AppConstants from '../../../../../shared/core/common/workspace-constants';
import type { MemberMenuStore } from '../../../../../shared/ui/context/stores/app/member-menu.store';
import type { EventSubeventsPopupStore } from '../../../../../shared/ui/context/stores/event/event-subevents-popup.store';
import type { EventCheckoutDraft } from '../../../../../shared/ui/context/stores/event/event-checkout-draft.store';

@Component({
  selector: 'app-activities-event-template',
  standalone: true,
  imports: [InfoCardComponent],
  templateUrl: './activities-event-template.component.html',
  styleUrl: './activities-event-template.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ActivitiesEventTemplateComponent implements OnChanges {

  @Input() row: InfoCardData | null = null;
  @Input() groupLabel: string | null = null;
  @Input() cardRevision = 0;

  @Output() readonly profileClick = new EventEmitter<CardProfileViewData>();
  @Output() readonly mediaEndClick = new EventEmitter<void>();
  @Output() readonly menuAction = new EventEmitter<CardMenuActionEvent<InfoCardData>>();
  @Output() readonly menuRequest = new EventEmitter<CardMenuRequestEvent<InfoCardData>>();

  protected card: InfoCardData | null = null;

  ngOnChanges(): void {
    this.card = this.row ? { ...this.row, groupLabel: this.groupLabel } : null;
  }

  protected onMediaEndClick(): void {
    this.mediaEndClick.emit();
  }

  protected onMediaStartClick(): void {
    const userId = `${this.card?.ownerUserId ?? this.card?.ownerId ?? ''}`.trim();
    if (!userId) {
      return;
    }
    this.profileClick.emit({
      userId,
      label: null
    });
  }

  protected onMenuAction(event: CardMenuActionEvent<InfoCardData>): void {
    this.menuAction.emit(event);
  }

  protected onMenuRequest(event: CardMenuRequestEvent<InfoCardData>): void {
    this.menuRequest.emit(event);
  }

}

type ActivityInfoCardActionId =
  | 'accept'
  | 'askOrganizer'
  | 'continueBooking'
  | 'cancelEvent'
  | 'cancelBooking'
  | 'deleteEvent'
  | 'editEvent'
  | 'leaveEvent'
  | 'manageEvent'
  | 'notifyParticipants'
  | 'paymentSummary'
  | 'publish'
  | 'rejectInvitation'
  | 'reportOrganizer'
  | 'restore'
  | 'shareEvent'
  | 'takeOver'
  | 'unpublish'
  | 'view'
  | 'viewInvitation';
type ActivitiesEventsHost = any;
export class ActivitiesEventsController {

  private checkoutJoinOptions(selection?: ActivityContracts.EventCheckoutSelection | null): ActivityContracts.EventJoinOptions {
    return {
      slotSourceId: selection?.slotSourceId ?? null,
      optionalSubEventIds: selection?.optionalSubEventIds ?? [],
      assetSelections: selection?.assetSelections ?? [],
      acceptedPolicyIds: selection?.acceptedPolicyIds ?? [],
      appliedPromoCodes: selection?.appliedPromoCodes ?? [],
      paymentSessionId: selection?.paymentSessionId ?? null,
      bookingConfirmed: selection?.bookingConfirmed !== false,
      pendingReason: selection?.pendingReason ?? null,
      checkoutState: selection?.checkoutState,
      basketItems: selection?.basketItems?.length ? selection.basketItems : undefined,
      pricingSummaryRows: selection?.basketItems?.length ? (selection.pricingSummaryRows ?? []) : undefined,
      lineItems: selection?.basketItems?.length ? selection.lineItems : undefined,
      totalAmount: selection?.basketItems?.length ? selection.totalAmount : undefined,
      currency: selection?.basketItems?.length ? selection.currency : undefined,
      skipLocalRouteDelay: Boolean(selection?.paymentSessionId)
    };
  }

  constructor(private readonly host: ActivitiesEventsHost) {}

  private get activeUser() { return this.host.activeUser as any; }
  private get activitiesEventScope(): ContractTypes.ActivitiesEventScope { return this.host.activitiesEventScope(); }
  private get activitiesSmartList() { return this.host.activitiesSmartList; }
  private get activityMembersService() { return this.host.activityMembersService; }
  private get activityStore() { return this.host.activityStore; }
  private get chatsService() { return this.host.chatsService; }
  private get cdr() { return this.host.cdr; }
  private get dialogStore() { return this.host.dialogStore; }
  private get eventCheckoutDraftStore() { return this.host.eventCheckoutDraftStore; }
  private get eventCheckoutDialogStore() { return this.host.eventCheckoutDialogStore; }
  private get eventsService() { return this.host.eventsService; }
  private get activitiesStore() { return this.host.activitiesStore; }
  private get usersService() { return this.host.usersService; }
  private get hostingPublicationFilter(): ContractTypes.HostingPublicationFilter { return this.host.hostingPublicationFilter(); }
  private get memberMenuStore() { return this.host.memberMenuStore as MemberMenuStore; }
  private get eventSubeventsStore() { return this.host.eventSubeventsStore as EventSubeventsPopupStore; }
  private get profileStore() { return this.host.profileStore; }
  private get activeHostingIds() { return this.host.activeHostingIds as ReadonlySet<string>; }
  private set activeHostingIds(value: ReadonlySet<string>) { this.host.activeHostingIds = value; }
  private get trashedActivityKeys() { return this.host.trashedActivityKeys as ReadonlySet<string>; }

  private activityRowIdentity(row: InfoCardData): string { return this.host.activityRowIdentity(row); }
  private chatCountValue(value: unknown): number { return this.host.chatCountValue(value); }
  private openActivityChat(chat: ChatDTO): void { this.host.openActivityChat(chat); }
  private refreshSectionBadges(): void { this.host.refreshSectionBadges(); }
  private signalActivityCounterDelta(activeUserId: string, delta: UserMenuCounterDeltasDto | null | undefined): void {
    if (!delta) {
      return;
    }
    this.activityStore.patchUserCounterDeltas(activeUserId, delta, this.activeUser?.activities ?? null);
  }

  private uniqueUserIds(userIds: readonly string[]): string[] {
    const unique = new Set<string>();
    for (const userId of userIds) {
      const normalized = (userId ?? '').trim();
      if (normalized) {
        unique.add(normalized);
      }
    }
    return [...unique];
  }

  private activeUserId(): string {
    return `${this.activeUser?.id ?? ''}`.trim();
  }

  private activityEventDTOForRow(row: InfoCardData): ActivityContracts.ActivityEventDTO | null {
    if (typeof this.host.activityEventDTOForRow === 'function') {
      return this.host.activityEventDTOForRow(row);
    }
    const visibleSource = this.activitiesSmartList?.sourceItemSnapshot?.(this.activityRowIdentity(row));
    if (
      visibleSource
      && typeof visibleSource === 'object'
      && `${(visibleSource as Partial<ActivityContracts.ActivityEventDTO>).id ?? ''}`.trim() === row.id
    ) {
      return visibleSource as ActivityContracts.ActivityEventDTO;
    }
    const activeUserId = this.activeUserId();
    return activeUserId
      ? this.eventsService.peekKnownItemById(activeUserId, row.id) ?? null
      : null;
  }

  private isActivityEventListType(value: unknown): value is ActivityContracts.ActivityEventRepositoryItemType {
    return value === 'events' || value === 'hosting' || value === 'invitations';
  }

  private activityEventListTypeForRow(
    row: InfoCardData,
    dto = this.activityEventDTOForRow(row)
  ): ActivityContracts.ActivityEventRepositoryItemType {
    if (this.activitiesEventScope === 'drafts') {
      return 'hosting';
    }
    const fromHost = typeof this.host.activityEventListTypeForRow === 'function'
      ? this.host.activityEventListTypeForRow(row, dto)
      : null;
    const type = dto ? this.resolveActivityEventListTypeFromDTO(dto) : 'events';
    if (type === 'hosting') {
      return 'hosting';
    }
    if (this.isActivityEventListType(fromHost)) {
      return fromHost;
    }
    return type;
  }

  private resolveActivityEventListTypeFromDTO(
    dto: ActivityContracts.ActivityEventDTO
  ): ActivityContracts.ActivityEventRepositoryItemType {
    const activeUserId = this.activeUserId();
    if (activeUserId && (dto.invitedMemberUserIds ?? []).includes(activeUserId)) {
      return 'invitations';
    }
    if (activeUserId && (`${dto.creatorUserId ?? ''}`.trim() === activeUserId || (dto.adminIds ?? []).includes(activeUserId))) {
      return 'hosting';
    }
    return 'events';
  }

  private isActivityRowAdmin(row: InfoCardData, dto = this.activityEventDTOForRow(row)): boolean {
    if (this.activitiesEventScope === 'drafts') {
      return true;
    }
    const activeUserId = this.activeUserId();
    return !!activeUserId
      && (
        `${dto?.creatorUserId ?? ''}`.trim() === activeUserId
        || (dto?.adminIds ?? []).includes(activeUserId)
      );
  }

  private activityRowTimeframe(row: InfoCardData, dto = this.activityEventDTOForRow(row)): string | null {
    return dto?.timeframe?.trim()
      || row.metaRows?.[0]?.trim()
      || row.description?.trim()
      || null;
  }

  public isExitActivityRow(row: InfoCardData): boolean {
    const dto = this.activityEventDTOForRow(row);
    return !this.isActivityRowAdmin(row, dto) && this.activityEventListTypeForRow(row, dto) !== 'invitations';
  }

  public onActivityEventCardMenuAction(row: InfoCardData, action: CardMenuActionEvent<InfoCardData>): void {
    switch (action.actionId as ActivityInfoCardActionId) {
      case 'publish':
        this.runActivityItemPublishAction(row, undefined, action.action);
        break;
      case 'unpublish':
        this.runActivityItemUnpublishAction(row, undefined, action.action);
        break;
      case 'takeOver':
        this.runActivityItemTakeOverAction(row, undefined, action.action);
        break;
      case 'editEvent':
        this.runActivityItemPrimaryAction(row);
        break;
      case 'manageEvent':
      case 'viewInvitation':
      case 'view':
        this.runActivityItemViewAction(row);
        break;
      case 'continueBooking':
        this.runActivityItemCheckoutAction(row, false);
        break;
      case 'paymentSummary':
        this.runActivityItemCheckoutAction(row, true);
        break;
      case 'notifyParticipants':
      case 'askOrganizer':
        this.runActivityItemServiceChatAction(row, action.card);
        break;
      case 'shareEvent':
        this.runActivityItemShareAction(row, action.card);
        break;
      case 'reportOrganizer':
        this.runActivityItemReportAction(row, action.card);
        break;
      case 'accept':
        this.runActivityItemApproveAction(row);
        break;
      case 'cancelEvent':
      case 'cancelBooking':
        this.runActivityCancellation(row, action.action);
        break;
      case 'leaveEvent':
      case 'deleteEvent':
      case 'rejectInvitation':
        this.runActivityItemSecondaryAction(row, undefined, action.action);
        break;
      case 'restore':
        this.runActivityItemRestoreAction(row, undefined, action.action);
        break;
    }
  }

  public runActivityItemPrimaryAction(row: InfoCardData, event?: Event): void {
    event?.stopPropagation();
    this.openActivityRowInEventModule(row, false);
  }

  public runActivityItemViewAction(row: InfoCardData, event?: Event): void {
    event?.stopPropagation();
    const dto = this.activityEventDTOForRow(row);
    const memberSummary = ActivityEventInfoCardConverter.toActivityMembersSummary(row);
    const type = this.activityEventListTypeForRow(row, dto);
    const startAtIso = dto?.startAtIso ?? row.dateIso ?? null;
    this.eventSubeventsStore.openEventSubeventsListPopup({
      eventId: row.id,
      host: 'activities',
      target: this.isActivityRowAdmin(row, dto) || type === 'hosting' ? 'hosting' : 'events',
      title: row.title,
      timeframe: this.activityRowTimeframe(row, dto),
      startAtIso,
      endAtIso: dto?.endAtIso ?? startAtIso,
      mode: dto?.mode ?? null,
      acceptedMembers: memberSummary?.acceptedMembers,
      pendingMembers: memberSummary?.pendingMembers,
      capacityTotal: memberSummary?.capacityTotal,
      resourceOwnerUserId: dto?.creatorUserId ?? row.ownerUserId ?? null,
      editorAction: type === 'invitations' ? 'view' : ActivityEventInfoCardMenuConverter.eventEditorAction({
        menu: 'activity-event-card',
        id: row.id,
        status: dto?.status ?? row.status,
        ownerUserId: dto?.creatorUserId ?? row.ownerUserId ?? row.ownerId,
        adminIds: dto?.adminIds
      }, { activeUserId: this.activeUser.id })
    });
  }

  public runActivityItemCheckoutAction(row: InfoCardData, readOnlySummary: boolean, event?: Event): void {
    event?.stopPropagation();
    void this.openActivityCheckout(row, readOnlySummary);
  }

  private async openActivityCheckout(row: InfoCardData, readOnlySummary: boolean): Promise<void> {
    const activeUserId = this.activeUserId();
    if (!activeUserId) {
      return;
    }
    const dto = this.activityEventDTOForRow(row);
    const draft = this.eventCheckoutDraftStore.read(activeUserId, row.id);
    const loadingDialog = this.eventCheckoutDialogStore.open({
      mode: 'join',
      userId: activeUserId,
      record: this.buildCheckoutLoadingRecord(row, activeUserId, dto, this.activityEventListTypeForRow(row, dto)),
      loading: true,
      readOnlySummary,
      title: readOnlySummary ? 'event.checkout.payment.summary' : 'event.checkout.continue.booking',
      confirmLabel: 'join.resource',
      busyConfirmLabel: 'Joining...',
      failureMessage: readOnlySummary ? 'event.payment.summary.open.error' : 'event.booking.continue.error',
      onSubmit: () => { throw new Error('event.booking.continue.error'); }
    });
    if (!loadingDialog) {
      return;
    }
    const loadingDialogId = loadingDialog.id;
    let record: ActivityContracts.ActivityEventRecord | null;
    try {
      record = await this.eventsService.queryKnownRecordById(activeUserId, row.id);
    } catch {
      record = null;
    }
    if (!this.isCurrentCheckout(loadingDialogId, activeUserId)) {
      return;
    }
    if (!record) {
      this.eventCheckoutDialogStore.close();
      this.dialogStore.openInfo('This checkout can no longer be restored.', {
        title: 'checkout.basket.unavailable.title',
        confirmTone: 'neutral'
      });
      this.cdr.markForCheck();
      return;
    }

    const currentDraft = this.eventCheckoutDraftStore.read(activeUserId, row.id) ?? draft;
    const approvalGranted = readOnlySummary || this.activityCheckoutApprovalGranted(record, currentDraft, row.id, activeUserId);
    const pendingReason = readOnlySummary || approvalGranted
      ? null
      : this.activityCheckoutPendingReason(currentDraft, record);
    this.eventCheckoutDialogStore.update(loadingDialogId, {
      mode: 'join',
      userId: activeUserId,
      record,
      readOnlySummary,
      requiresApprovalBeforePayment: this.activityCheckoutRequiresApprovalBeforePayment(record, currentDraft),
      approvalGranted,
      pendingReason,
      title: readOnlySummary ? 'event.checkout.payment.summary' : 'event.checkout.continue.booking',
      subtitle: record.timeframe,
      confirmLabel: 'join.resource',
      busyConfirmLabel: 'Joining...',
      failureMessage: readOnlySummary ? 'event.payment.summary.open.error' : 'event.booking.continue.error',
      onSubmit: (selection: ActivityContracts.EventCheckoutSelection) => this.submitActivityCheckout(row, activeUserId, selection)
    });
  }

  private activityCheckoutPendingReason(
    draft: EventCheckoutDraft | null | undefined,
    record: ActivityContracts.ActivityEventRecord | null | undefined
  ): AppConstants.ActivityPendingReason {
    if (draft?.pendingReason === 'waitlist' || draft?.checkoutState === 'waiting') {
      return 'waitlist';
    }
    if (draft?.pendingReason === 'approval' || draft?.checkoutState === 'approval-pending') {
      return 'approval';
    }
    if (record?.pendingReason === 'waitlist' || record?.pendingReason === 'approval') {
      return record.pendingReason;
    }
    return null;
  }

  private activityCheckoutRequiresApprovalBeforePayment(
    record: ActivityContracts.ActivityEventRecord | null,
    draft: EventCheckoutDraft | null = null
  ): boolean {
    return record?.approvalRequired === true || draft?.pendingReason === 'approval';
  }

  private activityCheckoutApprovalGranted(
    record: ActivityContracts.ActivityEventRecord,
    draft: EventCheckoutDraft | null,
    sourceId: string,
    activeUserId: string
  ): boolean {
    if (record.acceptedMemberUserIds?.includes(activeUserId)
      || draft?.checkoutState === 'approved'
      || draft?.checkoutState === 'confirmed'
      || draft?.checkoutState === 'pay') {
      return true;
    }
    const ownerId = sourceId.trim();
    if (!ownerId) {
      return false;
    }
    const members = this.activityMembersService.peekMembersByOwner({ ownerType: 'event', ownerId });
    return members.find((item: ActivityContracts.ActivityMemberDTO) => item.userId === activeUserId)?.status === 'accepted';
  }

  private isCurrentCheckout(dialogId: number | null, viewerId: string): boolean {
    if (!this.eventCheckoutDialogStore.isCurrent(dialogId)) {
      return false;
    }
    if (this.activeUserId() !== viewerId) {
      this.eventCheckoutDialogStore.close();
      return false;
    }
    return true;
  }

  private async submitActivityCheckout(
    row: InfoCardData,
    viewerId: string,
    selection: ActivityContracts.EventCheckoutSelection | null,
    invitation?: { requiresAdminApproval: boolean }
  ): Promise<void> {
    if (viewerId !== this.activeUserId()) {
      throw new Error('Unable to resolve active user.');
    }
    const options = this.checkoutJoinOptions(selection);
    if (invitation) {
      if (options.pendingReason !== 'waitlist') {
        options.pendingReason = invitation.requiresAdminApproval || options.pendingReason === 'approval' ? 'approval' : null;
      }
      options.bookingConfirmed = options.pendingReason == null && options.bookingConfirmed;
    }
    const result = await this.eventsService.requestJoin(viewerId, row.id, options);
    if (viewerId !== this.activeUserId()) {
      throw new Error('Unable to resolve active user.');
    }
    if (result?.reason === 'tournament-registration-closed') {
      throw new Error('event.tournament.registration.closed.message');
    }
    if (!result || result.membershipStatus === 'unchanged') {
      throw new Error(invitation ? 'Unable to accept invitation.' : 'Unable to continue booking.');
    }
    this.emitAcceptedCheckoutActivityEventSync(row, viewerId, result);
    if (invitation) {
      this.activitiesSmartList?.removeVisibleItemByIdentity(this.activityRowIdentity(row));
      this.signalActivityCounterDelta(viewerId, result.counterDelta);
      this.cdr.markForCheck();
    }
  }

  private emitAcceptedCheckoutActivityEventSync(
    row: InfoCardData,
    activeUserId: string,
    result: ActivityContracts.EventParticipationActionResultDTO
  ): void {
    if (result.membershipStatus !== 'accepted') {
      return;
    }
    const dto = this.activityEventDTOForRow(row);
    if (!dto) {
      return;
    }
    const acceptedMemberUserIds = this.uniqueUserIds([
      ...(dto.acceptedMemberUserIds ?? []),
      activeUserId
    ]);
    const pendingMemberUserIds = this.uniqueUserIds(dto.pendingMemberUserIds ?? [])
      .filter(userId => userId !== activeUserId);
    const invitedMemberUserIds = this.uniqueUserIds(dto.invitedMemberUserIds ?? [])
      .filter(userId => userId !== activeUserId);
    const pendingRequestMemberUserIds = this.uniqueUserIds(dto.pendingRequestMemberUserIds ?? [])
      .filter(userId => userId !== activeUserId);
    const acceptedMembers = Math.max(
      this.nonNegativeInteger(result.acceptedMembers),
      acceptedMemberUserIds.length
    );
    const pendingMembers = Math.max(
      this.nonNegativeInteger(result.pendingMembers),
      pendingMemberUserIds.length,
      pendingRequestMemberUserIds.length
    );
    const capacityTotal = Math.max(
      acceptedMembers,
      this.nonNegativeInteger(result.capacityTotal),
      this.nonNegativeInteger(dto.capacityTotal)
    );
    this.activitiesStore.emitActivityEventSync({
      ...dto,
      status: dto.status ?? 'A',
      acceptedMembers,
      pendingMembers,
      capacityTotal,
      full: result.full === true || (capacityTotal > 0 && acceptedMembers >= capacityTotal),
      acceptedMemberUserIds,
      pendingMemberUserIds,
      invitedMemberUserIds,
      pendingRequestMemberUserIds,
      pendingReason: null,
      checkoutResultState: 'succeeded'
    });
  }

  private nonNegativeInteger(value: unknown): number {
    return Math.max(0, Math.trunc(Number(value) || 0));
  }

  public runActivityItemServiceChatAction(
    row: InfoCardData,
    card: InfoCardData | null = null,
    event?: Event
  ): void {
    event?.stopPropagation();
    const chat = this.resolveActivityServiceChat(row, card);
    if (!chat) {
      return;
    }
    this.openActivityChat(chat);
  }

  public runActivityItemShareAction(
    row: InfoCardData,
    card: InfoCardData | null = null,
    event?: Event
  ): void {
    event?.stopPropagation();
    const entityId = this.resolveActivityShareEntityId(row, card);
    if (!entityId) {
      return;
    }
    void this.host.externalInvites.openExternalInvitePopup('event', entityId, row.title, this.activeUser.id.trim());
  }

  private resolveActivityShareEntityId(row: InfoCardData, card: InfoCardData | null = null): string {
    return card?.id?.trim() || row.id.trim();
  }

  public runActivityItemReportAction(
    row: InfoCardData,
    card: InfoCardData | null = null,
    event?: Event
  ): void {
    event?.stopPropagation();
    const target = this.resolveActivityReportTarget(row, card ?? row);
    if (!target || target.userId === this.activeUser.id.trim()) {
      return;
    }
    this.profileStore.openReportUserPopup({
      targetUserId: target.userId,
      targetName: target.name,
      eventId: this.resolveActivityShareEntityId(row, card),
      eventTitle: row.title,
      eventStartAtIso: target.startAtIso,
      eventTimeframe: target.timeframe,
      ownerType: 'event'
    });
    this.cdr.markForCheck();
  }

  private resolveActivityReportTarget(row: InfoCardData, card: InfoCardData | null = null): {
    userId: string;
    name: string;
    startAtIso?: string | null;
    timeframe?: string | null;
  } | null {
    const dto = this.activityEventDTOForRow(row);
    const ownerId = this.eventOwnerId(row, dto, card);
    if (!ownerId) {
      return null;
    }
    const creator = dto ? dto.creatorName : row.description || row.title;
    const ownerName = creator?.trim()
      || (this.activityEventListTypeForRow(row, dto) === 'invitations' ? dto?.inviter?.trim() : '')
      || 'Organizer';
    return {
      userId: ownerId,
      name: ownerName,
      startAtIso: dto?.startAtIso ?? row.dateIso ?? null,
      timeframe: dto?.timeframe ?? this.activityRowTimeframe(row, dto)
    };
  }

  private eventOwnerId(row: InfoCardData, dto: ActivityContracts.ActivityEventDTO | null, card: InfoCardData | null): string {
    const ownerId = dto ? dto.creatorUserId : row.ownerId ?? row.ownerUserId;
    return (ownerId ?? card?.ownerId ?? '').trim();
  }

  private resolveActivityServiceChat(row: InfoCardData, card: InfoCardData | null = null): ChatDTO | null {
    const activeUserId = this.activeUser.id.trim();
    if (!activeUserId) {
      return null;
    }
    const dto = this.activityEventDTOForRow(row);
    const eventId = (dto?.id ?? row.id).trim();
    const ownerId = this.eventOwnerId(row, dto, card ?? row);
    if (!eventId || !ownerId) {
      return null;
    }
    const title = row.title.trim() || dto?.title?.trim() || card?.title?.trim() || 'Event';
    const creatorName = dto ? dto.creatorName ?? null : row.description || row.title;
    const hosting = this.isActivityRowAdmin(row, dto);
    const chat = this.chatsService.buildActivityServiceChat({
      activeUserId,
      eventId,
      ownerId,
      title,
      actionLabel: this.host.i18nService.translate(hosting ? 'notify.participants' : 'ask.organizer'),
      creatorName,
      hosting,
      notification: hosting
    });
    return {
      ...chat,
      members: ChatPopupHeaderContextConverter.memberSummaries([
        { id: activeUserId, user: this.activeUser },
        {
          id: ownerId,
          fallbackName: creatorName?.trim() || 'Organizer',
          imageUrl: dto?.creatorAvatarUrl?.trim() || null
        }
      ])
    };
  }

  private activityRowDistanceKm(row: InfoCardData): number {
    const meters = Number.isFinite(row.distanceMetersExact)
      ? Math.max(0, Math.trunc(Number(row.distanceMetersExact)))
      : 0;
    return Math.round((meters / 1000) * 10) / 10;
  }

  public runActivityItemApproveAction(row: InfoCardData, event?: Event): void {
    event?.stopPropagation();
    void this.openInvitationApprovalFlow(row);
  }

  private async openInvitationApprovalFlow(row: InfoCardData): Promise<void> {
    const activeUserId = this.activeUser.id.trim();
    if (!activeUserId) {
      return;
    }
    const dto = this.activityEventDTOForRow(row);
    const loadingDialog = this.eventCheckoutDialogStore.open({
      mode: 'invitation',
      userId: activeUserId,
      record: this.buildCheckoutLoadingRecord(row, activeUserId, dto, 'invitations'),
      loading: true,
      title: 'confirmation.accept.invitation',
      confirmLabel: 'accept',
      busyConfirmLabel: 'accepting',
      failureMessage: 'event.invitation.accept.error',
      onSubmit: () => { throw new Error('event.invitation.accept.error'); }
    });
    if (!loadingDialog) {
      return;
    }
    const loadingDialogId = loadingDialog.id;
    let invitationContext: ActivityContracts.EventInvitationContextDTO | null;
    try {
      invitationContext = await this.eventsService.loadInvitationContext(activeUserId, row.id);
    } catch {
      invitationContext = null;
    }
    if (!this.isCurrentCheckout(loadingDialogId, activeUserId)) {
      return;
    }
    if (!invitationContext?.record) {
      this.eventCheckoutDialogStore.close();
      this.dialogStore.openInfo(this.host.i18nService.translate('event.invitation.accept.error'));
      this.cdr.markForCheck();
      return;
    }
    const record = invitationContext.record;
    const requiresAdminApproval = this.resolveInvitationRequiresAdminApprovalFromMembers(
      activeUserId, invitationContext.members,
      record.creatorUserId ?? dto?.creatorUserId ?? row.ownerId ?? row.ownerUserId
    );
    const accept = (selection: ActivityContracts.EventCheckoutSelection | null) =>
      this.submitActivityCheckout(row, activeUserId, selection, { requiresAdminApproval });
    if (this.shouldUseCheckoutFlow(record)) {
      this.eventCheckoutDialogStore.update(loadingDialogId, {
        mode: 'invitation',
        userId: activeUserId,
        record,
        invitationContext,
        requiresApprovalBeforePayment: requiresAdminApproval,
        title: 'confirmation.accept.invitation',
        subtitle: record.timeframe,
        confirmLabel: 'accept',
        busyConfirmLabel: 'accepting',
        failureMessage: 'event.invitation.accept.error',
        onSubmit: accept
      });
      return;
    }
    this.eventCheckoutDialogStore.close();
    this.dialogStore.open({
      title: 'confirmation.accept.invitation',
      message: row.title,
      cancelLabel: 'cancel',
      confirmLabel: 'accept',
      busyConfirmLabel: 'accepting',
      confirmTone: 'accent',
      failureMessage: 'event.invitation.accept.error',
      onConfirm: () => accept(null)
    });
  }

  private buildCheckoutLoadingRecord(
    row: InfoCardData,
    activeUserId: string,
    source: Partial<ActivityEventDetailDTO> | null,
    type: ActivityContracts.ActivityEventRepositoryItemType
  ): ActivityContracts.ActivityEventRecord {
    const title = (source?.title ?? row.title).trim() || 'Event';
    const timeframe = source?.timeframe?.trim() ?? (row.metaRows?.[0]?.trim() || row.description?.trim() || '');
    const startAtIso = (source?.startAtIso ?? row.dateIso ?? '').trim();
    const endAtIso = source?.endAtIso?.trim() ?? startAtIso;
    const creatorName = (source?.creatorName ?? row.description ?? title).trim() || title;
    const avatar = source
      ? source.creatorInitials ?? ''
      : row.mediaStart?.label?.trim() || AppUtils.initialsFromText(row.title);
    const creatorInitials = avatar.trim() || AppUtils.initialsFromText(creatorName);
    const activity = this.chatCountValue(source?.activity ?? row.badgeCount);
    const capacityTotal = this.chatCountValue(source?.capacityTotal ?? source?.capacityMax);
    // apply() normalizes and copies the member lists, policies, slots and sub-events.
    const detail = new ActivityEventDetailDTO().apply({
      id: row.id,
      userId: activeUserId,
      type,
      status: ActivityEventInfoCardConverter.statusCode(source?.status ?? row.status),
      title,
      subtitle: (source?.subtitle ?? row.description ?? '').trim(),
      timeframe,
      activity,
      startAtIso,
      endAtIso,
      distanceKm: Number.isFinite(Number(source?.distanceKm))
        ? Math.max(0, Number(source?.distanceKm))
        : this.activityRowDistanceKm(row),
      imageUrl: `${source?.imageUrl ?? row.imageUrl ?? ''}`.trim(),
      creatorUserId: `${source?.creatorUserId ?? row.ownerId ?? row.ownerUserId ?? ''}`.trim(),
      creatorName,
      creatorInitials,
      creatorGender: source?.creatorGender === 'woman' ? 'woman' : 'man',
      creatorCity: `${source?.creatorCity ?? ''}`.trim(),
      visibility: source?.visibility ?? 'Public',
      blindMode: source?.blindMode ?? 'Open Event',
      sourceLink: `${source?.sourceLink ?? ''}`.trim(),
      location: `${source?.location ?? ''}`.trim(),
      locationCoordinates: source?.locationCoordinates ?? null,
      capacityMin: source?.capacityMin ?? null,
      capacityMax: source?.capacityMax ?? capacityTotal,
      capacityTotal,
      autoInviter: source?.autoInviter === true,
      frequency: source?.frequency ?? 'One-time',
      ticketing: source?.ticketing === true,
      approvalRequired: source?.approvalRequired === true,
      pricing: source?.pricing ?? null,
      policiesEnabled: source?.policiesEnabled === true,
      policies: Array.isArray(source?.policies) ? source.policies : [],
      slotsEnabled: source?.slotsEnabled === true,
      slotTemplates: Array.isArray(source?.slotTemplates) ? source.slotTemplates : [],
      parentEventId: source?.parentEventId ?? null,
      slotTemplateId: source?.slotTemplateId ?? null,
      generated: source?.generated === true,
      eventType: source?.eventType ?? 'main',
      nextSlot: source?.nextSlot,
      upcomingSlots: Array.isArray(source?.upcomingSlots) ? source.upcomingSlots : [],
      acceptedMembers: this.chatCountValue(source?.acceptedMembers),
      pendingMembers: this.chatCountValue(source?.pendingMembers),
      acceptedMemberUserIds: source?.acceptedMemberUserIds,
      pendingMemberUserIds: source?.pendingMemberUserIds,
      invitedMemberUserIds: source?.invitedMemberUserIds,
      pendingRequestMemberUserIds: source?.pendingRequestMemberUserIds,
      pendingReason: source?.pendingReason,
      topics: source?.topics,
      subEventsEnabled: source?.subEventsEnabled ?? true,
      subEventDefinitions: source?.subEventDefinitions,
      subEvents: Array.isArray(source?.subEvents) ? source.subEvents : [],
      mode: source?.mode ?? 'Casual',
      rating: this.chatCountValue(source?.rating),
      boost: this.chatCountValue(source?.boost),
      affinity: this.chatCountValue(source?.affinity)
    });

    return {
      ...detail,
      userId: activeUserId,
      type,
      avatar: avatar.trim(),
      inviter: source?.inviter ?? null,
      unread: activity,
      trashedAtIso: null,
      creatorGender: source?.creatorGender === 'woman' ? 'woman' : 'man',
      adminIds: [...(source?.adminIds ?? [])]
    } as ActivityContracts.ActivityEventRecord;
  }

  public runActivityItemRestoreAction(row: InfoCardData, event?: Event, action?: CardMenuAction | null): void {
    event?.stopPropagation();
    this.dialogStore.open({
      title: 'confirmation.restore.event',
      message: row.title,
      cancelLabel: 'cancel',
      confirmLabel: 'restore',
      busyConfirmLabel: 'restoring',
      confirmTone: 'accent',
      confirmPalette: this.confirmationPaletteForCardAction(action),
      failureMessage: 'event.restore.error',
      onConfirm: this.confirmForViewer(viewerId => this.restoreActivityRow(row, viewerId))
    });
  }

  private runActivityCancellation(row: InfoCardData, action: CardMenuAction): void {
    const organizer = action.id === 'cancelEvent';
    this.dialogStore.open({
      title: organizer ? 'event.cancel.confirm.title' : 'event.cancel.booking.confirm.title',
      message: row.title,
      cancelLabel: 'back',
      confirmLabel: organizer ? 'cancel.event' : 'cancel.booking.refund',
      busyConfirmLabel: 'event.cancel.busy',
      confirmTone: 'danger',
      confirmPalette: 'pink',
      failureMessage: 'event.cancel.failed',
      onConfirm: this.confirmForViewer(async viewerId => {
        const result = await this.eventsService.cancelItem(viewerId, row.id);
        if (viewerId !== this.activeUserId()) return;
        if (!result?.changed) throw new Error('event.cancel.failed');
        if (organizer) {
          const dto = this.activityEventDTOForRow(row);
          if (dto) this.activitiesStore.emitActivityEventSync({ ...dto, cancelled: true, cancellationRefundsPending: true });
        } else {
          this.activitiesStore.emitActivityEventRemoval(row.id);
          this.signalActivityCounterDelta(viewerId, result.counterDelta);
        }
        this.cdr.markForCheck();
      })
    });
  }

  public runActivityItemSecondaryAction(row: InfoCardData, event?: Event, action?: CardMenuAction | null): void {
    event?.stopPropagation();
    const intent = this.secondaryAction(row, action);
    const i18n = this.host.i18nService;
    const labels = intent === 'rejectInvitation' ? {
      title: i18n.translate('confirmation.reject.invitation'),
      confirmLabel: i18n.translate('reject.invitation'),
      busyConfirmLabel: i18n.translate('request.reject.busy'),
      failureMessage: 'Unable to reject invitation.'
    } : intent === 'leaveEvent' ? {
      title: i18n.translate('confirmation.leave.event'),
      confirmLabel: i18n.translate('leave.resource'),
      busyConfirmLabel: 'Leaving...',
      failureMessage: i18n.translate('event.leave.error')
    } : {
      title: 'Delete event?',
      confirmLabel: i18n.translate('delete'),
      busyConfirmLabel: i18n.translate('delete.busy'),
      failureMessage: 'Unable to delete event.'
    };
    this.dialogStore.open({
      ...labels,
      message: row.title,
      cancelLabel: 'cancel',
      confirmTone: 'danger',
      confirmPalette: this.confirmationPaletteForCardAction(action),
      onConfirm: this.confirmForViewer(async viewerId => {
        if (this.secondaryAction(row, action) !== intent) return;
        if (intent !== 'deleteEvent') {
          await this.confirmActivityLeave(row.id, viewerId);
          return;
        }
        const result = await this.eventsService.trashItem(viewerId, row.id);
        if (viewerId !== this.activeUserId()) return;
        if (!result || result.changed === false) {
          throw new Error(result?.reason === 'forbidden'
            ? 'You are not allowed to delete this event.'
            : 'Unable to delete event.');
        }
        this.activitiesStore.emitActivityEventRemoval(row.id);
        this.signalActivityCounterDelta(viewerId, result.counterDelta);
        this.cdr.markForCheck();
      })
    });
  }

  private secondaryAction(row: InfoCardData, action?: CardMenuAction | null) {
    if (action?.id === 'rejectInvitation') return 'rejectInvitation';
    const dto = this.activityEventDTOForRow(row);
    if (this.activityEventListTypeForRow(row, dto) === 'invitations') return 'rejectInvitation';
    return this.isActivityRowAdmin(row, dto) ? 'deleteEvent' : 'leaveEvent';
  }

  private confirmForViewer(action: (viewerId: string) => Promise<void>): () => Promise<void> {
    const viewerId = this.activeUserId();
    return async () => {
      if (viewerId && viewerId === this.activeUserId()) {
        await action(viewerId);
      }
    };
  }

  public runActivityItemPublishAction(row: InfoCardData, event?: Event, action?: CardMenuAction | null): void {
    event?.stopPropagation();
    this.dialogStore.open({
      title: 'event.editor.publish.question',
      message: row.title,
      cancelLabel: 'cancel',
      confirmLabel: 'publish',
      busyConfirmLabel: 'publishing',
      confirmTone: 'accent',
      confirmPalette: this.confirmationPaletteForCardAction(action),
      failureMessage: 'event.editor.publish.failure',
      onConfirm: this.confirmForViewer(viewerId => this.confirmActivityPublish(row, viewerId))
    });
  }

  public runActivityItemUnpublishAction(row: InfoCardData, event?: Event, action?: CardMenuAction | null): void {
    event?.stopPropagation();
    this.dialogStore.open({
      title: 'event.editor.unpublish.question',
      message: row.title,
      cancelLabel: 'cancel',
      confirmLabel: 'unpublish',
      busyConfirmLabel: 'unpublishing',
      confirmTone: 'neutral',
      confirmPalette: this.confirmationPaletteForCardAction(action),
      failureMessage: 'event.editor.unpublish.failure',
      onConfirm: this.confirmForViewer(viewerId => this.confirmActivityUnpublish(row, viewerId))
    });
  }

  public runActivityItemTakeOverAction(row: InfoCardData, event?: Event, action?: CardMenuAction | null): void {
    event?.stopPropagation();
    this.dialogStore.open({
      title: 'event.takeover.confirm.title',
      message: row.title,
      cancelLabel: 'cancel',
      confirmLabel: 'take.over',
      busyConfirmLabel: 'taking.over',
      confirmTone: 'accent',
      confirmPalette: this.confirmationPaletteForCardAction(action),
      failureMessage: 'event.takeover.error',
      onConfirm: this.confirmForViewer(viewerId => this.confirmActivityTakeOver(row, viewerId))
    });
  }

  private async confirmActivityTakeOver(row: InfoCardData, activeUserId: string): Promise<void> {
    await this.eventsService.takeOverItem(activeUserId, row.id);
    if (activeUserId !== this.activeUserId()) return;
    const delta: UserMenuCounterDeltasDto = { event: { pending: -1 } };
    this.signalActivityCounterDelta(activeUserId, delta);
    void this.usersService.patchLocalUserActivityCounterDeltas(activeUserId, delta);
    if (this.activitiesEventScope === 'pending') {
      this.activitiesSmartList?.removeVisibleItemByIdentity(this.activityRowIdentity(row));
    } else {
      this.activitiesSmartList?.patchVisibleItem(
        (item: InfoCardData) => item.id === row.id,
        { status: 'A' }
      );
    }
    this.refreshSectionBadges();
    this.cdr.markForCheck();
  }

  private confirmationPaletteForCardAction(action: CardMenuAction | null | undefined): AppMenuPalette | null {
    switch (action?.tone) {
      case 'accent':
        return 'brown';
      case 'warning':
      case 'share':
        return 'teal';
      case 'review':
        return 'orange';
      case 'destructive':
        return 'danger';
      default:
        return null;
    }
  }

  private async confirmActivityPublish(row: InfoCardData, activeUserId: string): Promise<void> {
    const result = await this.eventsService.publishItem(activeUserId, row.id);
    if (activeUserId !== this.activeUserId()) return;
    if (!result || result.changed === false) {
      throw new Error(result?.reason === 'forbidden'
        ? 'You are not allowed to publish this event.'
        : 'Unable to publish event.');
    }
    const nextActiveIds = new Set(this.activeHostingIds);
    nextActiveIds.add(row.id);
    this.activeHostingIds = nextActiveIds;

    if (this.shouldRemovePublishedRowFromCurrentScope()) {
      this.activitiesSmartList?.removeVisibleItemByIdentity(this.activityRowIdentity(row));
    } else {
      this.patchVisiblePublicationState(row, 'A', {
        cancelled: false, cancellationRefundsPending: false, canCancelForFullRefund: false
      });
    }

    this.signalActivityCounterDelta(activeUserId, result.counterDelta);
    this.refreshSectionBadges();
    this.cdr.markForCheck();
  }

  private async confirmActivityUnpublish(row: InfoCardData, activeUserId: string): Promise<void> {
    const result = await this.eventsService.unpublishItem(activeUserId, row.id);
    if (activeUserId !== this.activeUserId()) return;
    if (!result || result.changed === false) {
      throw new Error(result?.reason === 'forbidden'
        ? 'You are not allowed to unpublish this event.'
        : 'Unable to unpublish event.');
    }
    const nextActiveIds = new Set(this.activeHostingIds);
    nextActiveIds.delete(row.id);
    this.activeHostingIds = nextActiveIds;
    this.patchVisiblePublicationState(row, 'DR');
    this.signalActivityCounterDelta(activeUserId, result.counterDelta);
    this.refreshSectionBadges();
    this.cdr.markForCheck();
  }

  private patchVisiblePublicationState(
    row: InfoCardData, status: ActivityContracts.ActivityEventStatus,
    patch: Partial<ActivityContracts.ActivityEventDTO> = {}
  ): void {
    const source = this.activityEventDTOForRow(row);
    if (source) {
      this.activitiesStore.emitActivityEventSync({
        ...source,
        ...patch,
        status
      });
      return;
    }
    const identity = this.activityRowIdentity(row);
    this.activitiesSmartList?.patchVisibleItem(
      (item: InfoCardData) => this.activityRowIdentity(item) === identity,
      (item: InfoCardData) => ({
        ...item,
        status,
        surfaceTone: status === 'DR' ? 'draft' : 'published',
        mediaEnd: item.mediaEnd
          ? {
            ...item.mediaEnd,
            tone: status === 'DR' ? 'inactive' : item.mediaEnd.tone
          }
          : item.mediaEnd
      })
    );
  }

  private shouldRemovePublishedRowFromCurrentScope(): boolean {
    return this.activitiesEventScope === 'drafts'
      || (this.activitiesEventScope === 'my-events' && this.hostingPublicationFilter === 'drafts');
  }

  leaveEventFromChat(room: ChatDTO, key: string | number): void {
    const ownerId = room.ownerId?.trim();
    const actor = this.activeUserId();
    if (!ownerId || !actor || !room.memberIds.includes(actor)) return;
    const ownerType = chatMemberOwnerType(room.channelType);
    if (!ownerType) return;
    this.dialogStore.open({
      title: `confirmation.leave.${ownerType}.chat`,
      message: room.title,
      confirmLabel: 'leave.resource', cancelLabel: 'cancel',
      confirmPalette: 'red', failureMessage: 'event.leave.error',
      onConfirm: async () => {
        if (actor !== this.activeUserId()) return;
        if (ownerType === 'event') {
          await this.confirmActivityLeave(ownerId, actor);
        } else {
          const members: ActivityContracts.ActivityMemberDTO[] = await this.activityMembersService.applyMemberAction(
            { ownerType, ownerId }, actor, 'remove', null, { eventId: room.eventId, subEventId: room.subEventId }
          );
          if (members.some(member => member.userId === actor && member.status === 'accepted')) {
            throw new Error('Unable to leave activity.');
          }
        }
        if (actor === this.activeUserId()) this.activitiesSmartList?.removeVisibleItemByIdentity(key);
      }
    });
  }

  private async confirmActivityLeave(eventId: string, activeUserId: string): Promise<void> {
    const leaveResult = await this.eventsService.leaveEvent(activeUserId, eventId, {
      removeMembershipOnly: true,
      checkoutState: 'cancelled',
      checkoutResultState: 'deleted'
    });
    if (activeUserId !== this.activeUserId()) return;
    if (!leaveResult
        || (leaveResult.changed === false && leaveResult.reason !== 'already-applied')
        || leaveResult.membershipStatus === 'unchanged') {
      throw new Error('Unable to leave event.');
    }
    if (leaveResult.changed !== false) {
      this.signalActivityCounterDelta(activeUserId, leaveResult.counterDelta);
    }

    if (leaveResult.chatCounters) {
      this.activityStore.signalUserChatCounterSnapshot(activeUserId, leaveResult.chats, leaveResult.chatCounters);
    }
    this.emitActivityLeaveMembersSync(eventId, leaveResult);
    this.eventCheckoutDraftStore.clear(activeUserId, eventId);
    this.cdr.markForCheck();
  }

  private emitActivityLeaveMembersSync(
    eventId: string,
    result: ActivityContracts.EventParticipationActionResultDTO
  ): void {
    const sourceId = (result.sourceId ?? eventId).trim();
    if (!sourceId) {
      return;
    }
    const acceptedMembers = this.nonNegativeInteger(result.acceptedMembers);
    const pendingMembers = this.nonNegativeInteger(result.pendingMembers);
    this.activityStore.emitActivityMembersSync({
      id: sourceId,
      acceptedMembers,
      pendingMembers,
      capacityTotal: Math.max(acceptedMembers, this.nonNegativeInteger(result.capacityTotal)),
      viewerMembershipRemoved: true
    });
  }

  private shouldUseCheckoutFlow(record: {
    upcomingSlots?: ContractTypes.EventSlotOccurrenceDTO[] | null;
    policiesEnabled?: boolean | null;
    policies?: ContractTypes.EventPolicyDTO[] | null;
    subEvents?: ContractTypes.SubEventDTO[] | null;
    pricing?: ContractTypes.PricingConfig | null;
  }): boolean {
    if ((record?.upcomingSlots?.length ?? 0) > 0) {
      return true;
    }
    if (record?.policiesEnabled === true && (record?.policies?.length ?? 0) > 0) {
      return true;
    }
    if ((record?.subEvents ?? []).some((item: ContractTypes.SubEventDTO) => item.optional)) {
      return true;
    }
    return Boolean(record?.pricing?.enabled && (Number(record?.pricing?.basePrice) || 0) > 0);
  }

  private resolveInvitationRequiresAdminApprovalFromMembers(
    activeUserId: string,
    currentMembers: readonly ActivityContracts.ActivityMemberDTO[],
    creatorUserId?: string | null
  ): boolean {
    const activeInviteEntry = currentMembers.find((member: ActivityContracts.ActivityMemberDTO) =>
      member.userId === activeUserId
      && member.status === 'pending'
      && member.requestKind === 'invite'
    ) ?? null;
    return this.invitationRequiresAdminApproval(activeInviteEntry, currentMembers, creatorUserId);
  }

  private invitationRequiresAdminApproval(
    activeInviteEntry: ActivityContracts.ActivityMemberDTO | null,
    currentMembers: readonly ActivityContracts.ActivityMemberDTO[],
    creatorUserId?: string | null
  ): boolean {
    const inviterUserId = `${activeInviteEntry?.invitedByUserId ?? ''}`.trim();
    if (!inviterUserId) {
      return false;
    }
    if (inviterUserId === `${creatorUserId ?? ''}`.trim()) {
      return false;
    }
    const inviterEntry = currentMembers.find(member =>
      member.userId === inviterUserId
      && member.status === 'accepted'
    );
    return inviterEntry?.role !== 'Admin';
  }

  public isActivityIdentityTrashed(type: ActivityContracts.ActivityEventRepositoryItemType, id: string): boolean {
    return this.trashedActivityKeys.has(`${type}:${id}`);
  }

  public isActivityRowTrashed(row: InfoCardData): boolean {
    const dto = this.activityEventDTOForRow(row);
    const status = ActivityEventInfoCardConverter.statusCode(dto?.status ?? row.status);
    if (status === 'T' || status === 'D' || status === 'I') {
      return true;
    }
    return this.isActivityIdentityTrashed(this.activityEventListTypeForRow(row, dto), row.id);
  }

  private async restoreActivityRow(row: InfoCardData, activeUserId: string): Promise<void> {
    const restoreResult = await this.eventsService.restoreItem(activeUserId, row.id);
    if (activeUserId !== this.activeUserId()) return;
    if (!restoreResult || restoreResult.changed === false || restoreResult.membershipStatus === 'unchanged') {
      throw new Error(restoreResult?.reason === 'forbidden'
        ? 'You are not allowed to restore this event.'
        : 'Unable to restore event participation.');
    }
    this.activitiesStore.emitActivityEventRemoval(row.id);
    this.signalActivityCounterDelta(activeUserId, restoreResult.counterDelta);
    this.cdr.markForCheck();
  }

  public onActivityRowClick(row: InfoCardData, event?: Event): void {
    event?.stopPropagation();
    this.openActivityRowInEventModule(row, true);
  }

  public openActivityMembers(row: InfoCardData, event?: Event): void {
    event?.stopPropagation();
    this.memberMenuStore.requestActivitiesNavigation({
      type: 'members',
      ownerId: row.id,
      ownerType: 'event',
      subtitle: row.title,
      canManage: this.isActivityRowAdmin(row)
    });
  }

  public openActivityRowInEventModule(row: InfoCardData, readOnly: boolean): void {
    const dto = this.activityEventDTOForRow(row);
    const type = this.activityEventListTypeForRow(row, dto);
    this.memberMenuStore.requestActivitiesNavigation({
      type: 'eventEditor',
      eventId: row.id,
      target: this.isActivityRowAdmin(row, dto) || type === 'hosting' ? 'hosting' : 'events',
      readOnly: readOnly || type === 'invitations'
    });
  }
}
