import { ExplanationGuideService } from '../../../shared/core/base/services/help/explanation-guide.service';
import { ErrorHandler } from '@angular/core';
import { I18nPipe } from '@fssrepository/myscoutee-components';
import { ChatMessageMenuConverter } from '../../../shared/ui/converters/chat/chat-message-menu.converter';
import {
  UiDateUtils,
  AppMenuComponent,
  AppMenuTriggerComponent,
  PopupComponent,
  SmartListComponent,
  type AppMenuGroup,
  type AppMenuImageStackItem,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuModel,
  type AppMenuPalette,
  type AppMenuTrigger,
  type ListQuery,
  type PageResult,
  type PopupControl,
  type PopupModel,
  type SmartListConfig,
  type SmartListLoadPage,
  DialogStore,
  UiPollCoordinator,
  UiTaskScheduler
} from '@fssrepository/myscoutee-components';
import { CommunityCasesStore } from '../../../shared/ui/context/stores/community/community-cases.store';
import { ContactsService } from '../../../shared/core/base/services/accounts/contacts.service';
import { ActivityInvitePopupStore } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import { ChatShareStore, type ChatShareApplyRequest } from '../../../shared/ui/context/stores/chat/chat-share.store';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Input,
  OnDestroy,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  untracked
} from '@angular/core';
import {
  CommonModule,
  Location
} from '@angular/common';
import {
  FormsModule
} from '@angular/forms';
import {
  MatIconModule
} from '@angular/material/icon';
import {
  from,
  of
} from 'rxjs';

import type * as AppUiTypes from '../../../shared/ui/converters/chat/popup-header.model';
import type * as ContractTypes from '../../../shared/core/contracts';
import {
  AppUtils,
  type AsciiEmojiConversion
} from '../../../shared/core/base/app-utils';
import type {
  EventChatHeaderState,
  EventChatSession
} from '../../../shared/ui/context/stores/activity/activities-popup.store';
import {
  ActivitiesPopupStore,
  eventChatHeaderStateFromChat
} from '../../../shared/ui/context/stores/activity/activities-popup.store';

import { ActivityResourceBuilder, AdminWorkspaceDataService, AssetDefaultsBuilder, ActivityResourcesService, ChatsService, ChatVoiceClipsService, DeploymentConfigurationService, EventsService, I18nService, MediaService, ShareTokensService } from '../../../shared/core';
import type { ChatDTO } from '../../../shared/core/contracts/chat/chat.interface';
import type { ActivityEventRecord } from '../../../shared/core/contracts/common/activity.interface';
import {
  ASSET_TYPES,
  type ActivityMemberOwnerType,
  type AssetType,
  type SubEventResourceFilter
} from '../../../shared/core/common/constants';

import {
  ProfileStore
} from '../../../shared/ui/context/stores/profile/profile.store';

import type * as AppDTOs from '../../../shared/core/contracts';
import * as AppConstants from '../../../shared/core/common/constants';
import { UserProfileStore } from '../../../shared/ui/context/stores/profile/user-profile.store';
import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { AdminWorkspaceStore } from '../../../shared/ui/context/stores/admin/admin-workspace.store';
import { AppRuntimeStore } from '../../../shared/ui/context/stores/app/app-runtime.store';
import {
  ActivityStore,
  type ActivityChatMetricBucketPatch
} from '../../../shared/ui/context/stores/activity/activity.store';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';
import { EventSubeventsPopupStore } from '../../../shared/ui/context/stores/event/event-subevents-popup.store';
import {
  SubEventResourcePopupStore,
  type SubEventResourcePopupPresentationHeader,
  type SubEventResourcePopupRequest
} from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import {
  ActivityChatSingleRowConverter,
  ChatPopupHeaderContextConverter,
  ActivityEventInfoCardMenuConverter,
  type ActivityEventEditorAction,
  type ActivityEventInfoCardMenuSubject
} from '../../../shared/ui/converters';
import { mergeChatReadAvatars } from './chat-message-read-state';
import { ChatCallPopupComponent } from '../../../shared/ui/components/chat-call-popup/chat-call-popup.component';
import { ChatCallService } from '../../../shared/core/base/services/chat/chat-call.service';

interface ChatThreadFilters {
  targetMessageId?: string | null;
  revision?: number;
  sessionKey?: string;
}

interface ChatPollOptionState {
  id: string;
  text: string;
  votes: Array<{
    userId: string;
    name?: string;
    initials: string;
    gender: ContractTypes.ChatUserGender;
    imageUrl?: string | null;
  }>;
}

interface ChatPollState {
  question: string;
  options: ChatPollOptionState[];
}

interface ChatTextSegment {
  id: string;
  text: string;
  url?: string;
}

type SelectedChatActionTone =
  | 'main-event'
  | 'optional'
  | 'group';

type SelectedChatResourceType = 'Members' | AppConstants.AssetType;
type SubEventAssetAssignmentIds = Partial<Record<AssetType, string[]>>;
type SubEventAssetCard = (AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO) & {
  description?: string;
  details?: string;
};
type SubEventAssetCardsByType = Partial<Record<AssetType, SubEventAssetCard[]>>;

type ChatMenuContext =
  | { menu: 'chat-header'; action: 'members'; control: AppUiTypes.PopupHeaderControl }
  | { menu: 'chat-header'; action: 'pins' }
  | { menu: 'chat-header'; action: 'history' }
  | { menu: 'chat-context'; control: AppUiTypes.PopupHeaderControl }
  | { menu: 'composer'; action: 'image' | 'voice' | 'poll' | 'event' | 'asset' | 'recommend' }
  | { menu: 'message-action'; message: ContractTypes.ChatMessageDto; action: 'invite-provider' | 'view' | 'reply' | 'edit' | 'unsend' | 'pin' | 'report' | 'resend' };

interface SelectedChatGroupState {
  id: string;
  label: string;
  source?: string | null;
  accepted?: number;
  pending?: number;
  capacityMin?: number;
  capacityMax?: number;
}

interface SelectedChatNavigationState {
  channelType: ContractTypes.ChatChannelType;
  eventId: string | null;
  eventTarget: ContractTypes.EventEditorTarget;
  eventTitle: string | null;
  eventPendingMembers: number;
  resourceStartAtIso: string | null;
  resourceEndAtIso: string | null;
  subEvent: ContractTypes.SubEventDTO | null;
  group: SelectedChatGroupState | null;
  assetAssignmentIds: SubEventAssetAssignmentIds;
  assetCardsByType: SubEventAssetCardsByType;
  metrics: ContractTypes.ChatMetricsDTO | null;
}

interface ChatOwnerParts {
  ownerId: string;
  eventId: string;
  subEventId: string;
  groupId: string;
}

type ChatThreadPageContext = {
  readReceipt?: ContractTypes.ChatReadReceipt | null;
  notificationUnread?: number | null;
};

type EmojiPickerMenuItemId = `emoji:${string}`;

interface EmojiPickerMenuContext {
  menu: 'emoji-reaction';
  emoji: string;
}

type EventChatViewSession = EventChatSession & {
  item: ChatDTO;
};

interface ChatHeaderPollState {
  sessionKey: string;
  chatId: string;
  revision: number;
}

@Component({
  selector: 'app-event-chat-popup',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatIconModule,
    PopupComponent,
    AppMenuComponent,
    AppMenuTriggerComponent,
    SmartListComponent,
    ChatCallPopupComponent, I18nPipe
  ],
  templateUrl: './event-chat-popup.component.html',
  styleUrl: './event-chat-popup.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EventChatPopupComponent implements OnDestroy {
  private readonly actionErrors = inject(ErrorHandler);
  private readonly cdr = inject(ChangeDetectorRef);
  protected readonly activitiesStore = inject(ActivitiesPopupStore);
  private readonly communityCases = inject(CommunityCasesStore);
  private readonly userProfileStore = inject(UserProfileStore);
  private readonly adminMenuStore = inject(AdminMenuStore);
  private readonly adminWorkspaceStore = inject(AdminWorkspaceStore);
  private readonly adminWorkspaceData = inject(AdminWorkspaceDataService);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly activityStore = inject(ActivityStore);
  protected readonly memberMenuStore = inject(MemberMenuStore);
  protected readonly eventSubeventsStore = inject(EventSubeventsPopupStore);
  protected readonly resourcePopupStore = inject(SubEventResourcePopupStore);
  private readonly chatsService = inject(ChatsService);
  protected readonly calls = inject(ChatCallService);
  private readonly activityResourcesService = inject(ActivityResourcesService);
  private readonly eventsService = inject(EventsService);
  private readonly shareTokensService = inject(ShareTokensService);
  private readonly chatVoiceClipsService = inject(ChatVoiceClipsService);
  private readonly dialogStore = inject(DialogStore);
  private readonly mediaService = inject(MediaService);
  private readonly profileStore = inject(ProfileStore);
  private readonly location = inject(Location);
  private readonly i18n = inject(I18nService);
  private readonly deploymentConfiguration = inject(DeploymentConfigurationService);
  private readonly pollCoordinator = inject(UiPollCoordinator);
  private readonly hostedSessionRef = signal<EventChatSession | null>(null);
  private readonly hostedHeaderRef = signal<EventChatHeaderState | null>(null);
  private closeHostedChatHandler: (() => void) | null = null;

  @Input()
  set chatSession(session: EventChatSession | null | undefined) {
    this.hostedSessionRef.set(session ?? null);
  }

  @Input()
  set chatHeader(header: EventChatHeaderState | null | undefined) {
    this.hostedHeaderRef.set(header ? this.cloneEventChatHeader(header) : null);
  }

  @Input()
  set closeHostedChat(handler: (() => void) | null | undefined) {
    this.closeHostedChatHandler = handler ?? null;
  }

  protected readonly session = computed<EventChatViewSession | null>(() => {
    const hostedSession = this.hostedSessionRef();
    const session = hostedSession ?? this.activitiesStore.eventChatSession();
    const header = hostedSession ? this.hostedHeaderRef() : this.activitiesStore.eventChatHeader();
    if (!session || !header || `${session.request.chatId ?? ''}`.trim() !== `${header.chatId ?? ''}`.trim()) {
      return null;
    }
    return {
      ...session,
      item: this.chatFromHeader(header)
    };
  });
  private readonly chatHeaderPollScheduler = new UiTaskScheduler<ChatHeaderPollState>({
    intervalMs: () => this.session() ? this.chatsService.pollIntervalMs() : 0,
    state: () => {
      const session = this.session();
      return {
        sessionKey: session ? `${session.item.id}:${session.openedAtIso}` : '',
        chatId: `${session?.item.id ?? ''}`.trim(),
        revision: Math.max(1, Math.trunc(Number(session?.item.revision) || 1))
      };
    },
    task: async ({ state, signal }) => this.pollChatHeader(state, signal),
    pollCoordinator: this.pollCoordinator,
    pollPriority: 'foreground'
  });
  protected readonly resourcePopupOutletInputs = computed(() => ({
    parentZIndex: this.currentChatPopupZIndex()
  }));
  protected readonly assetExplorePopupOutletInputs = computed(() => ({
    parentZIndex: this.currentChatPopupZIndex()
  }));
  protected chatInitialLoadPending = false;
  protected readonly chatLoadError = signal<string | null>(null);
  protected messages: ContractTypes.ChatMessageDto[] = [];
  protected draftMessage = '';
  protected chatComposeDetachedSpace = 108;
  protected chatHeaderContext: AppUiTypes.PopupHeaderContext | null = null;
  private selectedChatNavigationState: SelectedChatNavigationState | null = null;
  private resolvedChatEventRecord: ActivityEventRecord | null = null;
  private resolvedChatEventRecordKey = '';
  private resolvedChatResourceState: AppDTOs.ActivitySubEventResourceStateDTO | null = null;
  private resolvedChatResourceStateKey = '';
  private resolvedChatGroupSnapshot: ContractTypes.EventTournamentGroupDTO | null = null;
  private resolvedChatGroupSnapshotKey = '';
  private lastAppliedActivityChatMetricBucketPatchUpdatedMs = 0;
  protected typingIndicators: ContractTypes.ChatTypingIndicator[] = [];
  protected voiceComposerOpen = false;
  protected voiceRecordingState: 'idle' | 'recording' | 'recorded' | 'saving' = 'idle';
  protected voiceRecorderSeconds = 0;
  protected voiceRecorderError = '';
  protected voiceClipDataUrl = '';
  protected voiceClipMimeType = '';
  protected voiceClipSizeBytes = 0;
  protected voiceAttachmentSrcByKey: Record<string, string> = {};
  protected pollComposerOpen = false;
  protected pollQuestionDraft = '';
  protected pollOptionDrafts = ['', ''];
  protected selectedPollOptionByMessageId: Record<string, string> = {};
  protected pollVoteMessageId = '';
  protected pollVoteAttachmentId = '';
  protected selectedMessageId = '';
  protected selectedMessageToolsDown = false;
  protected quickReactionMessageId = '';
  protected quickReactionOpenDown = false;
  protected reactionDetailsMessageId = '';
  protected reactionDetailsFilter = 'all';
  protected pinnedDialogOpen = false;
  protected replyTarget: ContractTypes.ChatMessageDto['replyTo'] = null;
  protected editingMessageId = '';
  protected highlightedMessageId = '';
  protected readonly quickReactionEmojis = ['❤️', '😆', '😮', '😢', '😡', '👍'];
  protected readonly emojiPickerCategories = ChatMessageMenuConverter.emojiCategories;

  private readonly chatHistoryPageSize = 10;
  private readonly chatInitialLoadMessageCount = 15;
  private readonly chatHistoryPreloadOffsetPx = 48;
  private readonly chatTypingIdleMs = 1800;
  private readonly chatTypingRemoteTtlMs = 3200;
  private readonly chatTransientFxMs = 1600;
  private readonly pendingMessageTimeoutMs = 3000;
  private readonly pendingMessageMatchWindowMs = 45000;
  private chatThreadRevision = 0;
  protected chatThreadQuery: Partial<ListQuery<ChatThreadFilters>> = {};
  protected readonly chatThreadSmartListConfig: SmartListConfig<ContractTypes.ChatMessageDto, ChatThreadFilters> = {
    pageSize: this.chatHistoryPageSize,
    mobilePageSizeCap: null,
    initialPageCount: 1,
    initialPageSize: this.chatInitialLoadMessageCount,
    preloadOffsetPx: this.chatHistoryPreloadOffsetPx,
    showStickyHeader: false,
    showFirstGroupMarker: true,
    loadTriggerEdge: 'end',
    mergeStrategy: 'append',
    initialScrollAnchor: 'start',
    listLayout: 'thread',
    listFlow: 'reverse',
    containerClass: ['chat-thread-list', 'chat-thread-list--reverse'],
    groupMarkerClass: 'chat-thread-group-marker',
    headerProgress: {
      enabled: true,
      tone: 'chat',
      state: () => this.runtimeStore.isDataSourceAvailable() ? 'active' : 'inactive'
    },
    emptyLabel: () => this.chatInitialLoadPending ? '' : 'No messages yet',
    emptyDescription: () => this.chatInitialLoadPending ? '' : 'Start the conversation.',
    emptyStickyLabel: '',
    trackBy: (_index, message) => message.id,
    groupBy: message => this.chatDayLabel(new Date(message.sentAtIso))
  };
  protected readonly chatThreadLoadPage: SmartListLoadPage<ContractTypes.ChatMessageDto, ChatThreadFilters> = (
    query: ListQuery<ChatThreadFilters>
  ) => {
    const sessionKey = `${query.filters?.sessionKey ?? ''}`.trim();
    if (!sessionKey) {
      return of(this.emptyChatThreadPage());
    }
    return from(this.loadChatThreadPage(query, sessionKey));
  };

  @ViewChild('chatThreadSmartList')
  private chatThreadSmartList?: SmartListComponent<ContractTypes.ChatMessageDto, ChatThreadFilters>;

  @ViewChild('messageTextarea')
  private messageTextarea?: ElementRef<HTMLTextAreaElement>;

  @ViewChild('imageAttachmentInput')
  private imageAttachmentInput?: ElementRef<HTMLInputElement>;

  @ViewChild('chatComposeBox')
  protected set chatComposeBoxElement(value: ElementRef<HTMLDivElement> | undefined) {
    this.chatComposeBoxRef = value;
    this.observeChatComposeBox();
  }

  private loadedSessionKey: string | null = null;
  private initialChatLoadedSessionKey: string | null = null;
  private chatComposeBoxRef?: ElementRef<HTMLDivElement>;
  private chatComposeResizeObserver: ResizeObserver | null = null;
  private liveChatUnsubscribe: (() => void) | null = null;
  private typingIdleTimer: ReturnType<typeof setTimeout> | null = null;
  private localTypingActive = false;
  private visibleChatThreadTotal = 0;
  private chatThreadKnownTotal = 0;
  private readonly latestVisibleReadMessageIdByReaderId: Record<string, string> = {};
  protected readonly visibleReadReceiptsByMessageId: Record<string, ContractTypes.ChatReadAvatar[]> = {};
  private readonly freshMessageIds = new Set<string>();
  private readonly freshReadKeys = new Set<string>();
  private readonly remoteTypingExpiryByUserId: Record<string, ReturnType<typeof setTimeout> | null> = {};
  private readonly pendingMessageTimeouts = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly loadingVoiceClipKeys = new Set<string>();
  private readonly reactionMutationSequenceByMessageId = new Map<string, number>();
  private readonly pollVoteMutationSequenceByMessageId = new Map<string, number>();
  private readonly queuedReactionByPendingMessageId = new Map<string, string | null>();
  private voiceRecorder: MediaRecorder | null = null;
  private voiceRecorderStream: MediaStream | null = null;
  private voiceRecorderChunks: BlobPart[] = [];
  private voiceRecorderTimer: ReturnType<typeof setInterval> | null = null;
  private chatThreadScrollDismissElement: HTMLElement | null = null;
  private readonly dismissMessageUiOnChatScroll = () => {
    if (!this.selectedMessageId && !this.quickReactionMessageId && !(this.chatThreadSmartList?.menuOpen() ?? false)) {
      return;
    }
    this.closeTransientMessageUi();
    this.cdr.markForCheck();
  };
  private messageLongPressTimer: ReturnType<typeof setTimeout> | null = null;
  private optimisticMessageSequence = 0;
  private headerPollSessionKey: string | null = null;

  protected readonly trackByChatReader = (_index: number, reader: ContractTypes.ChatReadAvatar): string => reader.id;

  private readonly contactsService = inject(ContactsService);
  private readonly contactInviteStore = inject(ActivityInvitePopupStore);
  private contactInviteLoading = false;
  private destroyed = false;
  private readonly chatShare = inject(ChatShareStore);
  private readonly explanationGuide = inject(ExplanationGuideService);
  private unregisterExplanationContext: (() => void) | null = null;
  private registeredExplanationContextKey: string | null = null;

  constructor() {
    let boundCallKey = '';
    effect(() => {
      const chat = this.session()?.item ?? null;
      const key = chat ? `${this.activeUserId()}:${chat.id}` : '';
      if (key === boundCallKey) return;
      boundCallKey = key;
      untracked(() => { void this.calls.bindChat(chat); });
    });
    let loadedCaseChat='';
    effect(() => {
      const chat=this.session()?.item, key=chat?.channelType==='case'?`${this.activeUserId()}:${chat.id}`:'';
      if(key===loadedCaseChat)return;loadedCaseChat=key;
      if(key)untracked(()=>void this.communityCases.loadChatContext(chat!.ownerId??''));
    });
    effect(() => {
      const context = this.communityCases.chatContext();
      const chat = this.session()?.item;
      if (chat?.channelType !== 'case' || !context || context.id !== chat.ownerId) return;
      untracked(() => {
        this.chatHeaderContext = this.buildSelectedChatHeaderContext(chat, this.selectedChatNavigationState);
        this.cdr.markForCheck();
      });
    });
    effect(() => {
      const chat = this.session()?.item ?? null;
      const eventChat = Boolean(chat && (
        chat.serviceContext === 'event'
        || chat.eventId
        || ['mainEvent', 'optionalSubEvent', 'groupSubEvent', 'serviceEvent'].includes(`${chat.channelType ?? ''}`)
      ));
      const contextKey = chat ? (eventChat ? 'event.chat' : 'chats') : null;
      if (contextKey === this.registeredExplanationContextKey) return;
      this.unregisterExplanationContext?.();
      this.unregisterExplanationContext = contextKey
        ? this.explanationGuide.registerContext(contextKey)
        : null;
      this.registeredExplanationContextKey = contextKey;
    });
    effect(() => {
      const request = this.chatShare.applyRequest();
      const session = this.session();
      if (!request || session?.item.id !== request.chat.id) return;
      untracked(() => {
        const taken = this.chatShare.takeRequest(session.item.id);
        if (taken) void this.applyChatShares(taken);
      });
    });
    effect(() => {
      if (!this.shouldHostChatResourcePopup()) {
        return;
      }
      void this.resourcePopupStore.ensureEventResourcePopupLoaded();
    });

    effect(() => {
      if (!this.shouldHostChatResourcePopup() || !this.resourcePopupStore.assetExplorePopupRef()) {
        return;
      }
      void this.resourcePopupStore.ensureEventResourceAssetExploreLoaded();
    });

    effect(() => {
      if (!this.shouldHostChatSupplyContributionsPopup()) {
        return;
      }
      void this.resourcePopupStore.ensureEventSupplyContributionsPopupLoaded();
    });

    effect(() => {
      const patch = this.activityStore.activityChatMetricBucketPatch();
      if (!patch || patch.updatedMs <= this.lastAppliedActivityChatMetricBucketPatchUpdatedMs) {
        return;
      }
      this.lastAppliedActivityChatMetricBucketPatchUpdatedMs = patch.updatedMs;
      this.applySelectedChatMetricBucketPatch(patch);
    });

    effect(() => {
      const request = this.eventSubeventsStore.eventSubeventsListPopup();
      if (!request || request.host !== 'chat' || !this.session()) {
        return;
      }
      void this.eventSubeventsStore.ensureEventSubeventsListPopupLoaded();
    });

    effect(() => {
      const session = this.session();
      const sessionKey = session ? `${session.item.id}:${session.openedAtIso}` : null;
      if (this.headerPollSessionKey !== sessionKey) {
        this.headerPollSessionKey = sessionKey;
        if (sessionKey) {
          this.chatHeaderPollScheduler.restart();
        } else {
          this.chatHeaderPollScheduler.stop({ abort: true });
        }
      }
      if (session && this.loadedSessionKey === sessionKey) {
        this.syncSelectedChatHeader(session.item);
        this.cdr.markForCheck();
        return;
      }
      this.teardownLiveChatUpdates();
      this.loadedSessionKey = sessionKey;
      this.initialChatLoadedSessionKey = null;
      this.chatLoadError.set(null);
      this.draftMessage = '';
      this.closeTransientMessageUi();
      this.replyTarget = null;
      this.editingMessageId = '';
      this.chatThreadSmartList?.closeMenu();
      this.messages = [];
      this.typingIndicators = [];
      this.localTypingActive = false;
      this.clearTypingIdleTimer();
      this.clearRemoteTypingIndicators();
      this.clearTransientMessageState();
      this.clearPendingMessageTimers();
      this.resetVisibleReadReceipts();
      this.chatThreadRevision = 0;
      this.visibleChatThreadTotal = 0;
      this.chatThreadKnownTotal = 0;
      this.syncChatThreadQuery();
      if (!session) {
        this.loadedSessionKey = null;
        this.chatThreadQuery = {};
        this.chatInitialLoadPending = false;
        this.syncSelectedChatHeader(null);
        this.cdr.markForCheck();
        return;
      }
      this.syncSelectedChatHeader(session.item);
      this.chatInitialLoadPending = true;
      this.cdr.markForCheck();
    });
  }

  ngOnDestroy(): void {
    void this.calls.bindChat(null);
    this.destroyed = true;
    this.unregisterExplanationContext?.();
    this.unregisterExplanationContext = null;
    this.registeredExplanationContextKey = null;
    this.chatShare.cancelForChat(this.session()?.item.id ?? '');
    this.chatHeaderPollScheduler.destroy();
    this.clearChatComposeResizeObserver();
    this.clearChatThreadScrollDismissListener();
    this.clearMessageLongPress();
    this.stopLocalTyping();
    this.resetVoiceRecorder();
    this.teardownLiveChatUpdates();
    this.clearPendingMessageTimers();
    this.visibleChatThreadTotal = 0;
    this.chatThreadKnownTotal = 0;
  }

  protected close(): void {
    this.chatShare.cancelForChat(this.session()?.item.id ?? '');
    this.chatHeaderPollScheduler.stop({ abort: true });
    this.headerPollSessionKey = null;
    this.chatThreadSmartList?.closeMenu();
    this.stopLocalTyping();
    this.resetVoiceRecorder();
    this.teardownLiveChatUpdates();
    this.clearPendingMessageTimers();
    this.visibleChatThreadTotal = 0;
    this.chatThreadKnownTotal = 0;
    this.loadedSessionKey = null;
    this.chatThreadQuery = {};
    this.closeTransientMessageUi();
    if (this.hostedSessionRef()) {
      this.closeHostedChatHandler?.();
      return;
    }
    this.resourcePopupStore.closeResourcePopup();
    if (this.isBlockedSupportChat()) {
      this.activitiesStore.closeActivities();
      return;
    }
    this.activitiesStore.closeEventChat();
  }

  protected chatPopupModel(chatSession: EventChatViewSession): PopupModel<ChatMenuContext> {
    const title = this.chatHeaderTitle(chatSession);
    const subtitle = this.selectedChatParentDisplayLabel(chatSession.item, this.selectedChatNavigationState);
    return {
      title,
      headerTitleBadge: this.chatHeaderContext?.titleBadge?.label ?? null,
      headerTitleBadgeTone: this.chatHeaderContext?.titleBadge?.tone ?? 'neutral',
      subtitle: subtitle || undefined,
      ariaLabel: title,
      closeAriaLabel: 'chat.popup.close.aria',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      headerControls: this.chatPopupHeaderControls(),
      toolbarControls: this.chatPopupToolbarControls(),
      onClose: () => this.close(),
      onAction: event => { if (event.action.id === 'chat-call') this.calls.show(); },
      onMenuSelect: event => this.onInlineChatMenuSelect(event.itemSelect)
    };
  }

  protected chatPopupZIndex(chatSession: EventChatViewSession): number {
    const parentZIndex = Number(chatSession.request.parentZIndex);
    return Number.isFinite(parentZIndex) && parentZIndex > 0
      ? Math.trunc(parentZIndex) + 100
      : 2360;
  }

  protected reactionDetailsPopupModel(): PopupModel {
    return {
      title: 'chat.reactions.title',
      ariaLabel: 'chat.reactions.title',
      closeAriaLabel: 'chat.reactions.close.aria',
      closeOnBackdrop: true,
      size: 'small',
      height: 'auto',
      headerTone: 'accent',
      bodyLayout: 'flush',
      backdropTone: 'dim',
      onClose: () => this.closeReactionDetails()
    };
  }

  protected createPollPopupModel(): PopupModel {
    return {
      title: 'chat.poll.create',
      ariaLabel: 'chat.poll.create',
      closeAriaLabel: 'chat.poll.cancel.action',
      closeOnBackdrop: true,
      size: 'small',
      height: 'auto',
      headerTone: 'accent',
      bodyLayout: 'flush',
      backdropTone: 'dim',
      onClose: event => this.closePollComposer(event)
    };
  }

  protected pinnedMessagesPopupModel(): PopupModel {
    return {
      title: 'chat.pins.title',
      ariaLabel: 'chat.pins.title',
      closeAriaLabel: 'chat.pins.close.aria',
      closeOnBackdrop: true,
      size: 'small',
      height: 'auto',
      headerTone: 'accent',
      bodyLayout: 'flush',
      backdropTone: 'dim',
      onClose: () => this.closePinnedMessagesDialog()
    };
  }

  protected pollVotePopupModel(): PopupModel {
    return {
      title: 'chat.poll.vote.action',
      ariaLabel: 'chat.poll.vote.action',
      closeAriaLabel: 'chat.poll.close.aria',
      closeOnBackdrop: true,
      size: 'small',
      height: 'auto',
      headerTone: 'accent',
      bodyLayout: 'flush',
      backdropTone: 'dim',
      onClose: () => this.closePollVoteDialog()
    };
  }

  protected chatDialogZIndex(): number {
    return this.currentChatPopupZIndex() + 10;
  }

  private currentChatPopupZIndex(): number {
    const session = this.session();
    return session ? this.chatPopupZIndex(session) : 2360;
  }

  private chatPopupHeaderControls(): readonly PopupControl<ChatMenuContext>[] {
    const supportHistoryControls = this.isAdminRoleActive() && this.isAppSupportChat()
      ? [this.chatHeaderHistoryControl()]
      : [];
    const controls: PopupControl<ChatMenuContext>[] = [...supportHistoryControls];
    if (this.userProfileStore.datingLite() && !this.isAppSupportChat()) return controls;
    if ((this.isAppSupportChat() && !this.canShareWorkspaceWithSupport())
      || this.session()?.item.channelType === 'groupSupport'
      || this.session()?.item.channelType === 'contact'
      || this.session()?.item.channelType === 'campaign'
      || this.isServiceChat()
      || this.isBlockedSupportChat()) {
      return controls;
    }
    if (this.selectedChatHasSubEventMenu()) {
      return [{
        kind: 'menu',
        id: 'chat-context-menu',
        menuKind: 'select',
        title: this.selectedChatContextMenuTitle(),
        trigger: this.selectedChatContextMenuTrigger(),
        groups: this.selectedChatContextMenuGroupsModel(),
        panelAlign: 'end'
      }, ...controls];
    }
    return [{
      kind: 'menu',
      id: 'chat-context-primary',
      menuKind: 'select',
      trigger: this.selectedChatPrimaryActionTrigger()
    }, ...controls];
  }

  private chatHeaderHistoryControl(): PopupControl<ChatMenuContext> {
    return {
      kind: 'menu',
      id: 'chat-header-history-control',
      menuKind: 'inline',
      items: [this.chatHeaderHistoryMenuItem()]
    };
  }

  private chatPopupToolbarControls(): readonly PopupControl<ChatMenuContext>[] {
    const membersControl = this.isAppSupportChat() || this.isBlockedSupportChat()
      ? null
      : this.chatHeaderMembersControl();
    return [{
      id: 'chat-call', align: 'end', icon: this.calls.available() ? 'call' : 'phone_disabled',
      mirrorIcon: !this.calls.available(),
      palette: this.calls.available() ? 'green' : 'danger', ariaLabel: this.i18n.translate('chat.call.open'),
      disabled: !this.calls.available() || !this.calls.supported() || this.isBlockedSupportChat()
    }, {
      kind: 'menu',
      id: 'chat-header-actions',
      align: 'end',
      menuKind: 'inline',
      items: this.chatHeaderActionMenuItems(membersControl)
    }];
  }

  private selectedChatPrimaryControl(): AppUiTypes.PopupHeaderControl {
    return this.selectedChatContextControl() ?? {
      id: 'fallback-event',
      label: 'view.event',
      visual: { kind: 'icon', icon: 'event' }
    };
  }

  private selectedChatPrimaryActionTrigger(): AppMenuTrigger {
    const control = this.selectedChatPrimaryControl();
    return {
      id: `chat-context-primary-${control.id}`,
      label: control.label,
      icon: this.chatHeaderControlIcon(control),
      palette: this.selectedChatHeaderActionPalette(),
      counter: this.chatHeaderControlBadgeValue(control),
      ariaLabel: this.chatHeaderControlLabel(control),
      layout: 'pill',
      action: 'custom',
      context: { menu: 'chat-context', control } satisfies ChatMenuContext
    };
  }

  private chatFromHeader(header: EventChatHeaderState): ChatDTO {
    const chatId = `${header.chatId ?? ''}`.trim();
    const ownerId = `${header.ownerId ?? ''}`.trim();
    const title = `${header.title ?? ''}`.trim() || 'Chat';
    return {
      id: chatId || ownerId,
      avatar: `${header.avatar ?? ''}`.trim() || AppUtils.initialsFromText(title),
      title,
      lastMessage: `${header.lastMessage ?? ''}`.trim(),
      lastSenderId: `${header.lastSenderId ?? ''}`.trim(),
      memberIds: [...(header.memberIds ?? [])],
      members: (header.members ?? []).map(member => ({ ...member })),
      unread: Math.max(0, Math.trunc(Number(header.unread) || 0)),
      dateIso: header.dateIso ?? undefined,
      contextStartAtIso: header.contextStartAtIso ?? null,
      contextEndAtIso: header.contextEndAtIso ?? null,
      channelType: header.channelType ?? undefined,
      serviceContext: header.serviceContext ?? undefined,
      caseOfferId: header.caseOfferId ?? undefined,
      assetId: `${header.assetId ?? ''}`.trim() || undefined,
      ownerId: ownerId || undefined,
      eventId: `${header.eventId ?? ''}`.trim() || undefined,
      subEventId: `${header.subEventId ?? ''}`.trim() || undefined,
      groupId: `${header.groupId ?? ''}`.trim() || undefined,
      ownerStatus: header.ownerStatus ?? null,
      revision: Math.max(1, Math.trunc(Number(header.revision) || 1)),
      supportCase: header.supportCase ? { ...header.supportCase } : header.supportCase,
      ownerUserId: header.ownerUserId ?? null,
      metrics: ActivitiesPopupStore.cloneEventChatMetrics(header),
      navigationContext: ActivitiesPopupStore.cloneEventChatNavigation(header)
    };
  }

  private cloneEventChatHeader(header: EventChatHeaderState): EventChatHeaderState { return ActivitiesPopupStore.cloneEventChatHeader(header); }

  private patchCurrentEventChatHeader(headerUpdater: (header: EventChatHeaderState) => EventChatHeaderState): void {
    const hostedHeader = this.hostedHeaderRef();
    if (this.hostedSessionRef() && hostedHeader) {
      this.hostedHeaderRef.set(this.cloneEventChatHeader(headerUpdater(this.cloneEventChatHeader(hostedHeader))));
      return;
    }
    this.activitiesStore.patchEventChatHeader(headerUpdater);
  }

  private async pollChatHeader(state: ChatHeaderPollState, signal?: AbortSignal): Promise<void> {
    if (!state.chatId || !state.sessionKey) {
      return;
    }
    const result = await this.chatsService.syncChatHeader(state.chatId, state.revision, signal);
    const current = this.session();
    const currentSessionKey = current ? `${current.item.id}:${current.openedAtIso}` : '';
    if (!current || currentSessionKey !== state.sessionKey || signal?.aborted) {
      return;
    }
    this.activityStore.signalUserChatCounterSnapshot(
      this.userProfileStore.activeUserId(),
      result.chats,
      result.chatCounters
    );
    if (!result.changed) {
      return;
    }
    const refreshedContact = current.item.channelType === 'contact'
      ? await this.chatsService.queryChatById(current.item.id) : null;
    if (this.destroyed || this.session()?.openedAtIso !== current.openedAtIso || signal?.aborted) return;
    const synchronizedChat: ChatDTO = {
      ...current.item,
      ...(refreshedContact ?? {}),
      ownerStatus: result.ownerStatus ?? current.item.ownerStatus ?? null,
      unread: result.unread,
      lastMessage: result.lastMessage,
      lastSenderId: result.lastSenderId ?? '',
      dateIso: result.dateIso ?? undefined,
      contextStartAtIso: result.contextStartAtIso ?? current.item.contextStartAtIso ?? null,
      contextEndAtIso: result.contextEndAtIso ?? current.item.contextEndAtIso ?? null,
      revision: result.revision
    };
    const synchronizedHeader = eventChatHeaderStateFromChat(synchronizedChat);
    this.patchCurrentEventChatHeader(header => ({
      ...header,
      ...synchronizedHeader,
      parentZIndex: header.parentZIndex
    }));
    this.activitiesStore.emitEventChatRowPatch({
      chatId: synchronizedChat.id,
      ownerId: synchronizedChat.ownerId ?? null,
      channelType: synchronizedChat.channelType ?? null,
      unread: synchronizedChat.unread,
      lastMessage: synchronizedChat.lastMessage,
      lastSenderId: synchronizedChat.lastSenderId ?? null,
      dateIso: synchronizedChat.dateIso ?? null,
      ownerStatus: synchronizedChat.ownerStatus ?? null,
      headerRevision: synchronizedChat.revision ?? result.revision
    });
    this.syncSelectedChatHeader(synchronizedChat);
    if (refreshedContact) {
      this.memberMenuStore.syncChatMembers(synchronizedChat.id, this.activeUserId(),
        this.chatMemberEntries(synchronizedChat, current.openedAtIso));
    }
    this.cdr.markForCheck();
  }

  protected chatHeaderTitle(chatSession: EventChatViewSession): string {
    return `${this.chatHeaderContext?.title ?? chatSession.item.title ?? ''}`.trim() || this.i18n.translate('chat');
  }

  protected chatHeaderMembersControl(): AppUiTypes.PopupHeaderControl | null {
    const controls = this.chatHeaderContext?.controls ?? [];
    return controls.find(control => control.id === 'members') ?? null;
  }

  protected selectedChatContextControl(): AppUiTypes.PopupHeaderControl | null {
    const controls = this.chatHeaderContext?.controls ?? [];
    return controls.find(control => control.id === 'chat-context') ?? null;
  }

  protected chatHeaderControlIcon(control: AppUiTypes.PopupHeaderControl): string {
    return control.visual?.kind === 'icon' ? control.visual.icon : 'groups';
  }

  protected chatHeaderControlLabel(control: AppUiTypes.PopupHeaderControl): string {
    return `${control.summary ?? control.label ?? ''}`.trim() || this.i18n.translate('members');
  }

  protected chatHeaderThumbs(control: AppUiTypes.PopupHeaderControl): AppUiTypes.PopupHeaderThumb[] {
    if (control.visual?.kind !== 'thumbStack') {
      return [];
    }
    const maxVisible = Math.max(1, Math.trunc(Number(control.visual.maxVisible) || 4));
    return control.visual.thumbs.slice(0, maxVisible).map(thumb => ({
      ...thumb,
      imageUrl: AppUtils.mediaImageVariantUrl(thumb.imageUrl, 'small') || null
    }));
  }

  protected chatHeaderControlBadgeValue(control: AppUiTypes.PopupHeaderControl): number {
    return Math.max(0, Math.trunc(Number(control.badge?.value) || 0));
  }

  protected chatHeaderActionMenuItems(control: AppUiTypes.PopupHeaderControl | null): readonly AppMenuItem<string, ChatMenuContext>[] {
    return [
      ...(control ? [this.chatHeaderMembersMenuItem(control)] : []),
      this.chatHeaderPinMenuItem()
    ];
  }

  private chatHeaderHistoryMenuItem(): AppMenuItem<string, ChatMenuContext> {
    const historyCount = this.supportHistoryCount();
    return {
      id: 'chat-header-history',
      icon: 'history',
      palette: 'default',
      counter: historyCount > 0 ? { value: historyCount, max: 99 } : null,
      counterTone: 'alert',
      disabled: historyCount === 0,
      ariaLabel: 'moderation.user.history.open.aria',
      context: { menu: 'chat-header', action: 'history' }
    };
  }

  private chatHeaderMembersMenuItem(control: AppUiTypes.PopupHeaderControl): AppMenuItem<string, ChatMenuContext> {
    const badgeValue = this.chatHeaderControlBadgeValue(control);
    const thumbStack = control.visual?.kind === 'thumbStack'
      ? this.chatHeaderThumbs(control).map(thumb => this.chatHeaderThumbStackItem(thumb))
      : [];
    return {
      id: `chat-header-${control.id}`,
      label: control.visual?.kind === 'thumbStack' ? null : this.chatHeaderControlLabel(control),
      icon: control.visual?.kind === 'thumbStack' ? null : this.chatHeaderControlIcon(control),
      layout: control.visual?.kind === 'thumbStack' ? 'image-stack' : 'action',
      palette: 'blue',
      imageStack: thumbStack,
      imageStackMaxVisible: control.visual?.kind === 'thumbStack' ? control.visual.maxVisible : null,
      counter: badgeValue > 0 ? this.chatHeaderControlCounterLabel(badgeValue) : null,
      ariaLabel: this.chatHeaderControlLabel(control),
      context: { menu: 'chat-header', action: 'members', control }
    };
  }

  private chatHeaderPinMenuItem(): AppMenuItem<string, ChatMenuContext> {
    return {
      id: 'chat-header-pins',
      icon: 'push_pin',
      palette: this.pinnedMessages().length > 0 ? 'blue' : 'default',
      active: this.pinnedMessages().length > 0,
      ariaLabel: 'chat.pins.open.aria',
      context: { menu: 'chat-header', action: 'pins' }
    };
  }

  private chatHeaderThumbStackItem(thumb: AppUiTypes.PopupHeaderThumb): AppMenuImageStackItem {
    return {
      id: thumb.id,
      imageUrl: thumb.imageUrl,
      imageAlt: thumb.label || thumb.initials,
      imageFallback: thumb.initials
    };
  }

  private chatHeaderControlCounterLabel(value: number): string {
    const count = Math.max(0, Math.trunc(Number(value) || 0));
    if (count <= 0) {
      return '';
    }
    return count > 99 ? '+99+' : `+${count}`;
  }

  protected openChatHeaderControl(control: AppUiTypes.PopupHeaderControl, event?: Event): void {
    event?.stopPropagation();
    if (control.id !== 'members') {
      return;
    }
    const caseChat = this.session()?.item;
    if (caseChat?.channelType === 'case' && !caseChat.caseOfferId) { void this.communityCases.fromChat(caseChat.ownerId ?? '', 'members'); return; }
    const lookup = control.lookup;
    const ownerId = `${lookup?.id ?? ''}`.trim();
    if (!ownerId) {
      return;
    }
    const session = this.session();
    const members = session ? this.chatMemberEntries(session.item, session.openedAtIso) : [];
    const memberCount = Math.max(0, members.length || session?.item.memberIds?.length || session?.item.members?.length || 0);
    this.memberMenuStore.requestActivitiesNavigation({
      type: 'members',
      ownerId,
      parentZIndex: this.currentChatPopupZIndex(),
      subtitle: this.chatHeaderContext?.title ?? this.session()?.item.title ?? 'Chat',
      viewOnly: true,
      snapshotOnly: caseChat?.channelType === 'case',
      acceptedMembers: memberCount,
      pendingMembers: 0,
      capacityTotal: memberCount,
      members: members.length > 0 ? members : undefined,
      onInvite: session?.item.channelType === 'contact' ? () => { void this.openContactChatInvite(); } : undefined,
      lookup: lookup ? { ...lookup } : undefined
    });
  }

  private async openContactChatInvite(): Promise<void> {
    const session = this.session();
    if (!session || session.item.channelType !== 'contact' || this.contactInviteLoading) return;
    const actorId = this.activeUserId();
    const isCurrent = () => !this.destroyed && this.activeUserId() === actorId && this.session()?.openedAtIso === session.openedAtIso;
    this.contactInviteLoading = true;
    try {
      const { contacts, records } = await this.contactsService.loadChatAccess();
      if (!isCurrent()) return;
      const approvedIds = new Set(records.filter(record => record.status === 'approved').map(record => record.contact.userId));
      const now = new Date().toISOString();
      const candidates: ContractTypes.ActivityMemberDTO[] = contacts
        .filter(contact => approvedIds.has(contact.userId) && contact.userId !== actorId && !this.session()!.item.memberIds.includes(contact.userId))
        .map(contact => ({ id: contact.id, userId: contact.userId, name: contact.name, initials: contact.initials,
          gender: contact.gender, city: contact.city, avatarUrl: contact.avatarUrl, role: 'Member', status: 'pending',
          statusText: '', requestKind: 'invite', pendingSource: null, invitedByActiveUser: true,
          metAtIso: now, actionAtIso: now, metWhere: '' }));
      this.contactInviteStore.openActivityInvitePopup({
        ownerId: session.item.id, title: session.item.title, parentZIndex: this.currentChatPopupZIndex() + 100, initialCandidates: candidates, initialSelection: [],
        closeOwnerPopupOnClose: false,
        onApply: async selected => {
          if (!isCurrent()) throw new Error('Chat unavailable');
          const chat = await this.chatsService.addContactChatMembers(session.item.id, selected.map(member => member.userId));
          if (!isCurrent()) return;
          this.patchCurrentEventChatHeader(header => ({ ...header, ...eventChatHeaderStateFromChat(chat), parentZIndex: header.parentZIndex }));
          this.syncSelectedChatHeader(chat);
          this.memberMenuStore.syncChatMembers(chat.id, actorId, this.chatMemberEntries(chat, session.openedAtIso));
          this.cdr.markForCheck();
        }
      });
      await this.contactInviteStore.ensureAssetMemberPickerPopupLoaded();
    } catch {
      if (isCurrent()) this.dialogStore.openInfo(this.i18n.translate('chat.contacts.error'));
    } finally { this.contactInviteLoading = false; }
  }

  private chatMemberEntries(
    chat: Pick<ChatDTO, 'id' | 'memberIds' | 'members'>,
    actionAtIso: string
  ): ContractTypes.ActivityMemberDTO[] {
    const summariesByUserId = new Map(
      (chat.members ?? [])
        .map(member => [`${member.id ?? ''}`.trim(), member] as const)
        .filter(([userId]) => userId.length > 0)
    );
    const userIds = [...new Set([
      ...(chat.memberIds ?? []),
      ...summariesByUserId.keys()
    ].map(userId => `${userId ?? ''}`.trim()).filter(Boolean))];
    const normalizedActionAtIso = `${actionAtIso ?? ''}`.trim() || new Date().toISOString();

    return userIds.map(userId => {
      const summary = summariesByUserId.get(userId);
      const name = `${summary?.name ?? ''}`.trim() || userId;
      return {
        id: `chat:${chat.id}:${userId}`,
        userId,
        name,
        initials: `${summary?.initials ?? ''}`.trim() || AppUtils.initialsFromText(name),
        gender: summary?.gender === 'woman' ? 'woman' : 'man',
        city: '',
        statusText: 'Chat member',
        role: 'Member',
        status: 'accepted',
        pendingSource: null,
        requestKind: null,
        invitedByActiveUser: false,
        metAtIso: normalizedActionAtIso,
        actionAtIso: normalizedActionAtIso,
        metWhere: 'Chat',
        avatarUrl: `${summary?.imageUrl ?? ''}`.trim()
      };
    });
  }

  protected isBlockedSupportChat(): boolean {
    const chat = this.session()?.item;
    return chat?.id.startsWith('c-support-blocked-') === true
      || chat?.supportCase?.status === 'blocked';
  }

  protected isServiceChat(): boolean {
    const chat = this.session()?.item;
    if (chat?.channelType === 'appSupport') {
      return false;
    }
    return chat?.channelType === 'serviceEvent'
      || chat?.channelType === 'supportCase'
      || Boolean(chat?.supportCase);
  }

  protected isAppSupportChat(): boolean {
    return this.session()?.item.channelType === 'appSupport';
  }

  private canShareWorkspaceWithSupport(): boolean {
    return this.isAppSupportChat() && !this.userProfileStore.activeUserIsAdmin();
  }

  protected shouldHostChatResourcePopup(): boolean {
    if (this.hostedSessionRef()) {
      return false;
    }
    const request = this.memberMenuStore.activitiesNavigationRequest();
    return Boolean(this.session())
      && (request?.type === 'chatResource'
        || request?.type === 'assetExplore'
        || this.resourcePopupStore.popupContextRef()?.origin === 'chat'
        || this.shouldHostChatSubEventResourcePopup());
  }

  protected shouldHostChatSupplyContributionsPopup(): boolean {
    return this.shouldHostChatResourcePopup()
      && !this.resourcePopupStore.assetExploreOnlyRef()
      && this.resourcePopupStore.supplyPopupRef() !== null;
  }

  private shouldHostChatSubEventResourcePopup(): boolean {
    if (this.eventSubeventsStore.eventSubeventsListPopup()?.host === 'chat') {
      return false;
    }
    const request = this.resourcePopupStore.subEventResourcePopupRequest();
    if (request && this.isSelectedChatSubEventResourceRequest(request)) {
      return true;
    }
    const context = this.resourcePopupStore.popupContextRef();
    return context?.origin === 'subEventResource'
      && this.isSelectedChatResourceTarget(context.ownerId, context.subEvent.id);
  }

  private isSelectedChatSubEventResourceRequest(request: SubEventResourcePopupRequest): boolean {
    return this.isSelectedChatResourceTarget(request.ownerId, `${request.subEventId ?? ''}`);
  }

  private isSelectedChatResourceTarget(ownerId: string | null | undefined, subEventId: string | null | undefined): boolean {
    const session = this.session();
    const state = this.selectedChatNavigationState;
    const ownerParts = this.chatOwnerParts(session?.item ?? null);
    const selectedOwnerId = `${state?.eventId ?? ownerParts.eventId}`.trim();
    const selectedSubEventId = `${state?.subEvent?.id ?? ownerParts.subEventId}`.trim();
    return !!selectedOwnerId
      && !!selectedSubEventId
      && `${ownerId ?? ''}`.trim() === selectedOwnerId
      && `${subEventId ?? ''}`.trim() === selectedSubEventId;
  }

  protected selectedChatHasSubEventMenu(): boolean {
    const menu = this.selectedChatContextControl()?.menu;
    return Array.isArray(menu?.groups) && menu.groups.some(group => group.controls.length > 0);
  }

  protected selectedChatHeaderActionIcon(): string {
    if (this.isServiceChat()) {
      return 'support_agent';
    }
    return this.chatHeaderControlIcon(this.selectedChatContextControl() ?? {
      id: 'fallback-event',
      label: 'view.event',
      visual: { kind: 'icon', icon: 'event' }
    });
  }

  protected selectedChatHeaderActionLabel(): string {
    if (this.isServiceChat()) {
      return this.i18n.translate('service');
    }
    return this.selectedChatContextControl()?.label ?? this.i18n.translate('view.event');
  }

  protected selectedChatHeaderActionBadgeCount(): number {
    return this.chatHeaderControlBadgeValue(this.selectedChatContextControl() ?? {
      id: 'fallback-event',
      label: 'view.event'
    });
  }

  protected selectedChatContextMenuTitle(): string {
    return this.selectedChatContextControl()?.menu?.title ?? this.session()?.item.title ?? this.i18n.translate('chat');
  }

  protected selectedChatContextMenuTrigger(): AppMenuTrigger {
    return {
      label: this.selectedChatHeaderActionLabel(),
      icon: this.selectedChatHeaderActionIcon(),
      palette: this.selectedChatHeaderActionPalette(),
      counter: this.selectedChatHeaderActionBadgeCount(),
      ariaLabel: 'chat.context.menu.aria',
      layout: 'pill'
    };
  }

  protected selectedChatContextMenuGroupsModel(): readonly AppMenuGroup<string, ChatMenuContext>[] {
    return this.selectedChatContextMenuGroups()
      .map(group => ({
        id: group.id,
        label: group.label,
        items: group.controls.map(control => this.chatContextControlMenuItem(control))
      }))
      .filter(group => group.items.length > 0);
  }

  protected composerMenuTrigger(): AppMenuTrigger {
    return {
      icon: 'add',
      closeIcon: 'close',
      hideLabel: true,
      layout: 'icon',
      palette: 'blue',
      ariaLabel: 'chat.composer.tools.aria'
    };
  }

  protected readonly composerMenuItems = computed(() => this.buildComposerMenuItems());

  private buildComposerMenuItems(): readonly AppMenuItem<string, ChatMenuContext>[] {
    const items: AppMenuItem<string, ChatMenuContext>[] = [
      ...(this.session()?.item.channelType === 'case' ? [{id:'case-recommend',label:'case.action.recommend',icon:'person_add',palette:'violet' as const,surface:'tinted' as const,context:{menu:'composer' as const,action:'recommend' as const}}] : []),
      { id: 'chat-composer-image', label: 'upload.image', icon: 'image', palette: 'sky', surface: 'tinted', context: { menu: 'composer', action: 'image' } },
      { id: 'chat-composer-voice', label: 'chat.voice.send.aria', icon: 'mic', palette: 'violet', surface: 'tinted', context: { menu: 'composer', action: 'voice' } },
      { id: 'chat-composer-poll', label: 'chat.poll.create.aria', icon: 'poll', palette: 'green', surface: 'tinted', context: { menu: 'composer', action: 'poll' } }
    ];
    if (!this.userProfileStore.datingLite()) {
      items.push(
        { id: 'chat-composer-event', label: 'chat.event.share.action', icon: 'event', palette: 'blue', surface: 'tinted', context: { menu: 'composer', action: 'event' } },
        { id: 'chat-composer-asset', label: 'share.asset.label', icon: 'inventory_2', palette: 'brown', surface: 'tinted', context: { menu: 'composer', action: 'asset' } }
      );
    }
    return items;
  }

  protected onInlineChatMenuSelect(event: AppMenuItemSelectEvent<string, ChatMenuContext>): void {
    const context = event.context;
    if (!context) {
      return;
    }
    if (context.menu === 'chat-header') {
      if (context.action === 'members') {
        this.openChatHeaderControl(context.control, event.sourceEvent);
        return;
      }
      if (context.action === 'history') {
        void this.openSupportUserHistory(event.sourceEvent);
        return;
      }
      this.openPinnedMessagesDialog(event.sourceEvent);
      return;
    }
    if (context.menu === 'chat-context') {
      this.openSelectedChatMenuControl(context.control, event.sourceEvent);
      return;
    }
    if (context.menu === 'composer') {
      switch (context.action) {
        case 'recommend': {
          const chat=this.session()?.item;if(chat?.channelType==='case')void this.communityCases.fromChat(chat.ownerId ?? '', 'recommend', attachment=>{if(this.session()?.item.id===chat.id)this.sendLocalAttachmentMessage(attachment,'');});
          break;
        }
        case 'image':
          this.openImageAttachmentPicker(event.sourceEvent);
          break;
        case 'voice':
          this.openVoiceComposer(event.sourceEvent);
          break;
        case 'poll':
          this.openPollComposer(event.sourceEvent);
          break;
        case 'event':
          this.shareCurrentEvent(event.sourceEvent);
          break;
        case 'asset':
          this.shareFirstAvailableAsset(event.sourceEvent);
          break;
      }
    }
  }

  private async openSupportUserHistory(event?: Event): Promise<void> {
    event?.preventDefault();
    event?.stopPropagation();
    const targetUserId = this.supportHistoryTargetUserId();
    if (!targetUserId) {
      return;
    }
    let dashboard = this.adminWorkspaceStore.dashboard();
    let user = [
      ...(dashboard?.reportedUsers ?? []),
      ...(dashboard?.blockedUsers ?? [])
    ].find(candidate => candidate.userId === targetUserId) ?? null;
    if (!user) {
      const adminUserId = `${this.userProfileStore.activeAdminUser()?.id ?? ''}`.trim();
      if (!adminUserId) {
        return;
      }
      try {
        dashboard = this.adminWorkspaceStore.applyDashboard(
          await this.adminWorkspaceData.loadDashboard(adminUserId)
        );
        user = [
          ...(dashboard.reportedUsers ?? []),
          ...(dashboard.blockedUsers ?? [])
        ].find(candidate => candidate.userId === targetUserId) ?? null;
      } catch {
        this.dialogStore.openInfo('The moderation history could not be loaded. Please try again.', {
          title: 'moderation.user.history.error.title'
        });
        return;
      }
    }
    if (user) {
      this.adminMenuStore.openReports(user);
      return;
    }
  }

  private supportHistoryCount(): number {
    return Math.max(0, Math.trunc(Number(this.supportHistoryUser()?.reportCount) || 0));
  }

  private supportHistoryUser(): ContractTypes.AdminReportedUserDto | null {
    const targetUserId = this.supportHistoryTargetUserId();
    const dashboard = this.adminWorkspaceStore.dashboard();
    if (!targetUserId || !dashboard) {
      return null;
    }
    return [
      ...(dashboard.reportedUsers ?? []),
      ...(dashboard.blockedUsers ?? [])
    ].find(candidate => candidate.userId === targetUserId) ?? null;
  }

  private supportHistoryTargetUserId(): string {
    const chat = this.session()?.item;
    const activeUserId = this.activeUserId();
    return (chat?.memberIds ?? [])
      .map(userId => `${userId ?? ''}`.trim())
      .find(userId => userId && userId !== activeUserId) ?? '';
  }

  protected messageActionMenuIdFor(message: ContractTypes.ChatMessageDto): string {
    return `chat-message-action:${message.id}`;
  }

  protected messageActionMenuTrigger(message: ContractTypes.ChatMessageDto): AppMenuTrigger {
    return {
      icon: 'more_vert',
      closeIcon: 'close',
      hideLabel: true,
      layout: 'icon',
      palette: message.mine ? 'blue' : 'default',
      ariaLabel: 'chat.message.actions.aria'
    };
  }

  protected messageActionMenuItems(message: ContractTypes.ChatMessageDto): readonly AppMenuItem<string, ChatMenuContext>[] {
    const items: AppMenuItem<string, ChatMenuContext>[] = [];
    if(this.session()?.item.channelType==='case' && (message.attachments??[]).some(a=>this.communityCases.canInviteRecommendation(a)))items.push({
      id:`chat-invite-provider-${message.id}`,label:'case.action.invite-provider',icon:'person_add',palette:'violet',surface:'tinted',
      context:{menu:'message-action',message,action:'invite-provider'}});
    if (this.messageHasViewableAttachment(message)) {
      items.push({
        id: `chat-message-view-${message.id}`,
        label: 'View',
        icon: 'visibility',
        context: { menu: 'message-action', message, action: 'view' }
      });
    }
    items.push(...ChatMessageMenuConverter.items(message));
    if (this.canReportMessage(message)) {
      items.push({
        id: `chat-message-report-${message.id}`,
        label: 'Report',
        icon: 'flag',
        palette: 'danger',
        surface: 'tinted',
        context: { menu: 'message-action', message, action: 'report' }
      });
    }
    return items;
  }

  protected onDispatchedChatMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const emojiContext = event.context as EmojiPickerMenuContext | undefined;
    if (emojiContext?.menu === 'emoji-reaction') {
      const message = this.messages.find(item => item.id === this.quickReactionMessageId);
      if (message) {
        this.toggleReaction(message, emojiContext.emoji, event.sourceEvent);
      } else {
        this.closeTransientMessageUi();
      }
      return;
    }
    const context = event.context as ChatMenuContext | undefined;
    if (context?.menu !== 'message-action') {
      return;
    }
    switch (context.action) {
      case 'invite-provider': {
        const attachment=context.message.attachments?.find(a=>this.communityCases.canInviteRecommendation(a));
        if(attachment)void this.communityCases.inviteRecommendation(attachment);
        break;
      }
      case 'view':
        this.viewSharedMessage(context.message, event.sourceEvent);
        break;
      case 'reply':
        this.setReplyTarget(context.message, event.sourceEvent);
        break;
      case 'edit':
        this.beginEditMessage(context.message, event.sourceEvent);
        break;
      case 'unsend':
        this.unsendMessage(context.message, event.sourceEvent);
        break;
      case 'pin':
        this.togglePinMessage(context.message, event.sourceEvent);
        break;
      case 'resend':
        this.resendMessage(context.message, event.sourceEvent);
        break;
      case 'report':
        this.reportMessage(context.message, event.sourceEvent);
        break;
    }
  }

  protected isMobileView(): boolean {
    if (typeof window === 'undefined') {
      return false;
    }
    return window.matchMedia('(max-width: 760px)').matches;
  }

  protected openSelectedChatEvent(event?: Event): void {
    this.openSelectedChatSubeventsPopup(event);
  }

  protected openSelectedChatPrimaryContext(event?: Event): void {
    const caseChat = this.session()?.item;
    if (caseChat?.channelType === 'case') { event?.stopPropagation(); void this.communityCases.openReference(caseChat.ownerId ?? '', false); return; }
    if (this.isServiceChat()) {
      event?.stopPropagation();
      return;
    }
    const channelType = this.selectedChatNavigationState?.channelType;
    if (channelType === 'groupSubEvent') {
      this.openSelectedChatGroup(event);
      return;
    }
    if (channelType === 'optionalSubEvent') {
      this.openSelectedChatSubEvent(event);
      return;
    }
    this.openSelectedChatEvent(event);
  }

  protected openSelectedChatSubEvent(event?: Event): void {
    this.openSelectedChatSubeventsPopup(event);
  }

  protected openSelectedChatGroup(event?: Event): void {
    event?.stopPropagation();
    this.openSelectedChatSubEvent();
  }

  private openSelectedChatSubeventsPopup(event?: Event): void {
    event?.stopPropagation();
    this.chatThreadSmartList?.closeMenu();
    const session = this.session();
    const state = this.selectedChatNavigationState;
    const eventId = `${state?.eventId ?? this.chatOwnerParts(session?.item ?? null).eventId}`.trim();
    if (!eventId) {
      return;
    }
    const record = this.selectedChatEventRecord(eventId);
    this.eventSubeventsStore.openEventSubeventsListPopup({
      eventId,
      host: 'chat',
      target: this.selectedChatEventEditorTarget(record, state),
      title: record?.title ?? state?.eventTitle ?? session?.item.title ?? null,
      timeframe: record?.timeframe ?? null,
      startAtIso: record?.startAtIso ?? null,
      endAtIso: record?.endAtIso ?? null,
      mode: record?.mode ?? null,
      acceptedMembers: state?.metrics?.members?.accepted ?? record?.acceptedMembers,
      pendingMembers: state?.metrics?.members?.pending
        ?? state?.eventPendingMembers
        ?? record?.pendingMembers,
      capacityTotal: state?.metrics?.members?.capacityMax ?? record?.capacityTotal,
      resourceOwnerUserId: record?.creatorUserId ?? null,
      editorAction: this.selectedChatEventEditorAction(record, state)
    });
  }

  protected openSelectedChatSubEventResource(
    type: SubEventResourceFilter,
    event?: Event,
    openExplore = false,
    assetViewId?: string
  ): void {
    event?.stopPropagation();
    const session = this.session();
    const state = this.selectedChatNavigationState;
    if (!session || !state?.subEvent) {
      return;
    }
    const popupHeader = this.selectedChatResourcePopupHeader(session, state);
    this.chatThreadSmartList?.closeMenu();
    if (type === 'Members' && !openExplore && !assetViewId) {
      this.openSelectedChatMembers(session, state);
      return;
    }
    if (!openExplore && !assetViewId) {
      const ownerId = `${state.eventId ?? this.chatOwnerParts(session.item).eventId}`.trim();
      const subEventId = `${state.subEvent.id ?? ''}`.trim();
      if (!ownerId || !subEventId) {
        return;
      }
      this.resourcePopupStore.requestSubEventResourcePopup({
        type,
        ownerId,
        runtimeKind: state.subEvent.runtimeKind,
        eventId: `${state.subEvent.eventId ?? state.eventId ?? ownerId}`.trim() || ownerId,
        parentTitle: `${state.eventTitle ?? session.item.title ?? ''}`.trim() || session.item.title,
        subEventId,
        popupHeader,
        subEventHeader: {
          name: state.subEvent.name,
          title: state.subEvent.name,
          description: state.subEvent.description,
          location: state.subEvent.location,
          startAt: state.subEvent.startAt,
          endAt: state.subEvent.endAt
        },
        group: this.selectedChatResourceRequestGroup(type)
      });
      return;
    }
    this.memberMenuStore.requestActivitiesNavigation({
      type: 'chatResource',
      ownerId: state.eventId ?? this.chatOwnerParts(session.item).eventId,
      item: session.item,
      resourceType: type,
      subEvent: state.subEvent,
      popupHeader,
      assetAssignmentIds: state.assetAssignmentIds,
      assetCardsByType: state.assetCardsByType,
      openExplore,
      assetViewId,
      group: state.group
        ? {
            id: state.group.id,
            groupLabel: state.group.label
          }
        : null
      });
  }

  private selectedChatResourcePopupHeader(
    session: EventChatViewSession,
    state: SelectedChatNavigationState
  ): SubEventResourcePopupPresentationHeader {
    const eventTitle = `${state.eventTitle ?? session.item.title ?? ''}`.trim();
    const subEventTitle = `${state.subEvent?.name ?? ''}`.trim();
    return {
      title: this.joinDistinctHeaderLabels([eventTitle, subEventTitle]) || eventTitle || 'Event',
      subtitle: this.resourcePopupDateRangeLabel(state.subEvent?.startAt, state.subEvent?.endAt) || null
    };
  }

  private resourcePopupDateRangeLabel(
    startAtIso: string | null | undefined,
    endAtIso: string | null | undefined
  ): string {
    return UiDateUtils.dateTimeRangeLabel(startAtIso, endAtIso, '');
  }

  private joinDistinctHeaderLabels(parts: readonly string[]): string {
    const seen = new Set<string>();
    const labels: string[] = [];
    for (const part of parts) {
      const value = `${part ?? ''}`.trim();
      const key = value.toLocaleLowerCase();
      if (!value || seen.has(key)) {
        continue;
      }
      seen.add(key);
      labels.push(value);
    }
    return labels.join(' - ');
  }

  private openSelectedChatMembers(
    session: EventChatViewSession,
    state: SelectedChatNavigationState
  ): void {
    const ownerId = `${session.item.ownerId ?? ''}`.trim();
    if (!ownerId) {
      return;
    }
    const canManage = this.canEditSelectedChatEvent(
      this.selectedChatEventRecord(`${state.eventId ?? ''}`),
      state
    );
    const summary = this.selectedChatMembersSummary(state);
    const ownerType = this.selectedChatMembersOwnerType(state);
    const parentOwnerId = ownerType === 'event' ? '' : `${state.eventId ?? ''}`.trim();
    this.memberMenuStore.requestActivitiesNavigation({
      type: 'members',
      ownerId,
      ownerType,
      parentOwnerId: parentOwnerId || undefined,
      parentOwnerType: parentOwnerId ? 'event' : undefined,
      eventId: parentOwnerId || undefined,
      subEventId: `${state.subEvent?.id ?? ''}`.trim() || undefined,
      subtitle: this.selectedChatMembersSubtitle(session, state),
      canManage,
      viewOnly: state.channelType === 'groupSubEvent' ? !canManage : undefined,
      acceptedMembers: summary.acceptedMembers,
      pendingMembers: summary.pendingMembers,
      capacityTotal: summary.capacityTotal,
      metricIdentity: this.chatMetricIdentity(session.item)
    });
  }

  private selectedChatMembersOwnerType(state: SelectedChatNavigationState): ActivityMemberOwnerType {
    if (state.channelType === 'groupSubEvent') {
      return 'group';
    }
    if (state.channelType === 'optionalSubEvent') {
      return 'subEvent';
    }
    return 'event';
  }

  private selectedChatMembersSubtitle(
    session: EventChatViewSession,
    state: SelectedChatNavigationState
  ): string {
    if (state.channelType === 'groupSubEvent') {
      const groupLabel = this.selectedChatGroupDisplayLabel(session.item, state);
      const subEventName = `${state.subEvent?.name ?? ''}`.trim();
      return [groupLabel, subEventName]
        .filter((part, index, parts) => part && parts.indexOf(part) === index)
        .join(' · ')
        || this.i18n.translate('members');
    }
    return `${state.subEvent?.name ?? state.eventTitle ?? session.item.title ?? ''}`.trim() || this.i18n.translate('members');
  }

  private selectedChatMembersSummary(state: SelectedChatNavigationState): {
    acceptedMembers: number;
    pendingMembers: number;
    capacityTotal: number;
  } {
    const bucket = state.metrics?.members ?? null;
    const acceptedMembers = this.chatCountValue(
      bucket?.accepted ?? state.group?.accepted ?? state.subEvent?.membersAccepted
    );
    const pendingMembers = this.chatCountValue(
      bucket?.pending ?? state.group?.pending ?? state.subEvent?.membersPending
    );
    const capacityTotal = Math.max(
      acceptedMembers,
      this.chatCountValue(
        bucket?.capacityMax ?? state.group?.capacityMax ?? state.subEvent?.capacityMax
      )
    );
    return {
      acceptedMembers,
      pendingMembers,
      capacityTotal
    };
  }

  private selectedChatResourceRequestGroup(type: SubEventResourceFilter): SubEventResourcePopupRequest['group'] {
    const state = this.selectedChatNavigationState;
    const group = state?.group;
    if (!state || !group) {
      return null;
    }
    return {
      id: group.id,
      groupLabel: group.label,
      source: group.source ?? null,
      accepted: group.accepted,
      pending: group.pending,
      capacityMin: group.capacityMin,
      capacityMax: group.capacityMax,
      canManage: type === 'Members'
        ? this.canEditSelectedChatEvent(this.selectedChatEventRecord(`${state.eventId ?? ''}`), state)
        : undefined
    };
  }

  protected selectedChatContextMenuGroups(): AppUiTypes.PopupHeaderControlGroup[] {
    return this.selectedChatContextControl()?.menu?.groups
      ?.map(group => ({
        ...group,
        controls: group.controls.map(control => ({ ...control }))
      }))
      ?? [];
  }

  protected selectedChatMenuControlIcon(control: AppUiTypes.PopupHeaderControl): string {
    return this.chatHeaderControlIcon(control);
  }

  protected selectedChatMenuControlBadgeCount(control: AppUiTypes.PopupHeaderControl): number {
    return this.chatHeaderControlBadgeValue(control);
  }

  protected openSelectedChatMenuControl(control: AppUiTypes.PopupHeaderControl, event?: Event): void {
    event?.stopPropagation();
    if (control.id === 'app-support-share-workspace') {
      void this.shareCurrentWorkspaceWithSupport();
      return;
    }
    const resourceType = this.popupControlResourceType(control);
    if (resourceType) {
      this.openSelectedChatSubEventResource(resourceType, event);
      return;
    }
    this.openSelectedChatPrimaryContext(event);
  }

  protected onDraftMessageChange(value: string): void {
    this.draftMessage = value;
    this.resizeComposerTextarea();
    const session = this.session();
    if (!session || this.chatInitialLoadPending) {
      return;
    }
    const hasText = value.trim().length > 0;
    if (!hasText) {
      this.stopLocalTyping();
      return;
    }
    if (!this.localTypingActive) {
      this.localTypingActive = true;
      void this.chatsService.sendChatTyping(session.item, true);
    }
    this.clearTypingIdleTimer();
    this.typingIdleTimer = setTimeout(() => {
      this.stopLocalTyping();
    }, this.chatTypingIdleMs);
  }

  protected typingIndicatorLabel(): string {
    if (this.typingIndicators.length === 0) {
      return '';
    }
    if (this.typingIndicators.length === 1) {
      return `${this.typingIndicators[0].userName || this.typingIndicators[0].userInitials} is typing`;
    }
    return 'Several people are typing';
  }

  protected isFreshMessage(messageId: string): boolean {
    return this.freshMessageIds.has(messageId);
  }

  protected isFreshRead(messageId: string, readerId: string): boolean {
    return this.freshReadKeys.has(`${messageId}:${readerId}`);
  }

  protected onComposerKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' || event.shiftKey || this.isMobileInputMode()) {
      return;
    }
    event.preventDefault();
    void this.sendMessage().catch(error => this.actionErrors.handleError(error));
  }

  protected resizeComposerTextarea(): void {
    const textarea = this.messageTextarea?.nativeElement;
    if (!textarea) {
      return;
    }
    textarea.style.height = 'auto';
    const lineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight) || 20;
    textarea.style.height = `${Math.min(textarea.scrollHeight, Math.round(lineHeight * 6))}px`;
  }

  protected composerEmojiSuggestions(): readonly AsciiEmojiConversion[] {
    if (this.chatInitialLoadPending || this.voiceComposerOpen || this.pollComposerOpen) {
      return [];
    }
    return AppUtils.asciiEmojiSuggestionsForToken(
      AppUtils.trailingAsciiEmojiToken(this.draftMessage),
      6
    );
  }

  protected applyComposerEmojiSuggestion(suggestion: AsciiEmojiConversion, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.onDraftMessageChange(
      AppUtils.replaceTrailingAsciiEmojiToken(this.draftMessage, suggestion.emoji)
    );
    this.focusComposerSoon();
    this.resizeComposerTextareaSoon();
  }

  protected openImageAttachmentPicker(event?: Event): void {
    event?.stopPropagation();
    this.imageAttachmentInput?.nativeElement.click();
  }

  protected openVoiceComposer(event?: Event): void {
    event?.stopPropagation();
    this.pollComposerOpen = false;
    this.voiceComposerOpen = true;
    this.voiceRecorderError = '';
  }

  protected openPollComposer(event?: Event): void {
    event?.stopPropagation();
    this.resetVoiceRecorder();
    this.pollComposerOpen = true;
    if (this.pollOptionDrafts.length < 2) {
      this.pollOptionDrafts = ['', ''];
    }
  }

  protected closePollComposer(event?: Event): void {
    event?.stopPropagation();
    this.pollComposerOpen = false;
    this.pollQuestionDraft = '';
    this.pollOptionDrafts = ['', ''];
  }

  protected addPollOption(event?: Event): void {
    event?.stopPropagation();
    if (this.pollOptionDrafts.length >= 6) {
      return;
    }
    this.pollOptionDrafts = [...this.pollOptionDrafts, ''];
  }

  protected removePollOption(index: number, event?: Event): void {
    event?.stopPropagation();
    if (this.pollOptionDrafts.length <= 2) {
      this.pollOptionDrafts = this.pollOptionDrafts.map((value, valueIndex) => valueIndex === index ? '' : value);
      return;
    }
    this.pollOptionDrafts = this.pollOptionDrafts.filter((_value, valueIndex) => valueIndex !== index);
  }

  protected pollDraftOptionTrack(index: number): number {
    return index;
  }

  protected canCreatePoll(): boolean {
    return this.pollQuestionDraft.trim().length > 0
      && this.pollOptionDrafts.filter(option => option.trim().length > 0).length >= 2
      && !this.chatInitialLoadPending;
  }

  protected sendPoll(event?: Event): void {
    event?.stopPropagation();
    if (!this.canCreatePoll()) {
      return;
    }
    const question = this.pollQuestionDraft.trim();
    const options = this.pollOptionDrafts
      .map(option => option.trim())
      .filter(Boolean)
      .slice(0, 6);
    this.closePollComposer();
    const pollId = `poll:${this.activeUserId() || 'self'}:${Date.now()}`;
    const pollState: ChatPollState = {
      question,
      options: options.map((option, index) => ({
          id: `${pollId}:option:${index + 1}`,
          text: option,
          votes: []
        }))
    };
    this.sendLocalAttachmentMessage({
      id: pollId,
      type: 'poll',
      title: pollState.question,
      description: this.serializePollState(pollState)
    }, '');
  }

  protected async startVoiceRecording(event?: Event): Promise<void> {
    event?.stopPropagation();
    if (this.voiceRecordingState === 'recording' || this.voiceRecordingState === 'saving') {
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      this.voiceRecorderError = 'Voice recording is not available on this device.';
      return;
    }
    this.resetVoiceRecorder({ keepOpen: true });
    this.voiceComposerOpen = true;
    this.voiceRecordingState = 'recording';
    this.voiceRecorderError = '';
    this.cdr.markForCheck();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream, this.preferredVoiceRecorderOptions());
      this.voiceRecorderStream = stream;
      this.voiceRecorder = recorder;
      this.voiceClipMimeType = recorder.mimeType || 'audio/webm';
      recorder.ondataavailable = dataEvent => {
        if (dataEvent.data.size > 0) {
          this.voiceRecorderChunks.push(dataEvent.data);
        }
      };
      recorder.onstop = () => {
        void this.finalizeVoiceRecording();
      };
      recorder.start();
      this.voiceRecorderTimer = setInterval(() => {
        this.voiceRecorderSeconds += 1;
        this.cdr.markForCheck();
      }, 1000);
    } catch {
      this.voiceRecorderError = 'Microphone access was blocked.';
      this.resetVoiceRecorder({ keepOpen: true, keepError: true });
      this.cdr.markForCheck();
    }
  }

  protected stopVoiceRecording(event?: Event): void {
    event?.stopPropagation();
    if (this.voiceRecorder?.state === 'recording') {
      this.voiceRecorder.stop();
      return;
    }
    this.resetVoiceRecorder({ keepOpen: true });
  }

  protected discardVoiceRecording(event?: Event): void {
    event?.stopPropagation();
    this.resetVoiceRecorder();
  }

  protected canSendVoiceClip(): boolean {
    return this.voiceRecordingState === 'recorded' && !!this.voiceClipDataUrl && !this.chatInitialLoadPending;
  }

  protected async sendVoiceClip(event?: Event): Promise<void> {
    event?.stopPropagation();
    if (!this.canSendVoiceClip()) {
      return;
    }
    this.voiceRecordingState = 'saving';
    this.voiceRecorderError = '';
    this.cdr.markForCheck();
    const voiceKey = `voice:${this.activeUserId() || 'self'}:${Date.now()}`;
    const voiceUrl = await this.persistVoiceClipByConfiguredMode(voiceKey);
    if (!voiceUrl) {
      this.voiceRecordingState = 'recorded';
      this.cdr.markForCheck();
      return;
    }
    this.sendLocalAttachmentMessage({
      id: voiceKey,
      type: 'voice',
      title: 'Voice clip',
      subtitle: this.formatVoiceDuration(this.voiceRecorderSeconds),
      url: voiceUrl,
      mimeType: this.voiceClipMimeType || null,
      sizeBytes: this.voiceClipSizeBytes || null
    }, '');
    this.resetVoiceRecorder();
  }

  protected voiceAttachmentAudioSrc(attachment: ContractTypes.ChatMessageAttachment): string {
    const url = `${attachment.url ?? attachment.previewUrl ?? ''}`.trim();
    if (!this.chatVoiceClipsService.isVoiceClipUrl(url)) {
      return url;
    }
    const cached = this.voiceAttachmentSrcByKey[url];
    if (cached) {
      return cached;
    }
    if (!this.loadingVoiceClipKeys.has(url)) {
      this.loadingVoiceClipKeys.add(url);
      void this.chatVoiceClipsService.loadVoiceClipByUrl(url)
        .then(clip => {
          if (clip?.dataUrl) {
            this.voiceAttachmentSrcByKey[url] = clip.dataUrl;
          }
        })
        .finally(() => {
          this.loadingVoiceClipKeys.delete(url);
          this.cdr.markForCheck();
        });
    }
    return '';
  }

  protected pollState(attachment: ContractTypes.ChatMessageAttachment): ChatPollState {
    return this.parsePollState(attachment);
  }

  protected pollTotalVotes(poll: ChatPollState): number {
    return poll.options.reduce((total, option) => total + option.votes.length, 0);
  }

  protected pollOptionPercent(poll: ChatPollState, option: ChatPollOptionState): number {
    const memberTotal = Math.max(0, this.session()?.item.memberIds?.length ?? 0);
    const total = Math.max(memberTotal, this.pollTotalVotes(poll), 1);
    return total > 0 ? Math.round((option.votes.length / total) * 100) : 0;
  }

  protected selectedPollOptionId(message: ContractTypes.ChatMessageDto, attachment: ContractTypes.ChatMessageAttachment): string {
    const messageId = `${message.id ?? ''}`.trim();
    return messageId ? this.selectedPollOptionByMessageId[messageId] || this.pollOwnVoteOptionId(attachment) : '';
  }

  protected openPollVoteDialog(message: ContractTypes.ChatMessageDto, attachment: ContractTypes.ChatMessageAttachment, event?: Event): void {
    event?.stopPropagation();
    const messageId = `${message.id ?? ''}`.trim();
    const attachmentId = `${attachment.id ?? ''}`.trim();
    if (!messageId || !attachmentId) {
      return;
    }
    this.pollVoteMessageId = messageId;
    this.pollVoteAttachmentId = attachmentId;
    this.selectedPollOptionByMessageId = {
      ...this.selectedPollOptionByMessageId,
      [messageId]: this.selectedPollOptionId({ ...message, id: messageId }, { ...attachment, id: attachmentId })
    };
  }

  protected closePollVoteDialog(): void {
    this.pollVoteMessageId = '';
    this.pollVoteAttachmentId = '';
  }

  protected pollVoteDialogContext(): {
    message: ContractTypes.ChatMessageDto;
    attachment: ContractTypes.ChatMessageAttachment;
    poll: ChatPollState;
  } | null {
    const message = this.messages.find(item => item.id === this.pollVoteMessageId) ?? null;
    const attachment = message?.attachments?.find(item => item.id === this.pollVoteAttachmentId && item.type === 'poll') ?? null;
    return message && attachment
      ? {
          message,
          attachment,
          poll: this.parsePollState(attachment)
        }
      : null;
  }

  protected selectPollOption(
    message: ContractTypes.ChatMessageDto,
    _attachment: ContractTypes.ChatMessageAttachment,
    option: ChatPollOptionState,
    event?: Event
  ): void {
    event?.stopPropagation();
    const messageId = `${message.id ?? ''}`.trim();
    const optionId = `${option.id ?? ''}`.trim();
    if (!messageId || !optionId) {
      return;
    }
    this.selectedPollOptionByMessageId = {
      ...this.selectedPollOptionByMessageId,
      [messageId]: optionId
    };
  }

  protected canSubmitPollVote(message: ContractTypes.ChatMessageDto, attachment: ContractTypes.ChatMessageAttachment): boolean {
    const messageId = `${message.id ?? ''}`.trim();
    if (!messageId) {
      return false;
    }
    const selectedOptionId = this.selectedPollOptionByMessageId[messageId] || '';
    return !!selectedOptionId && selectedOptionId !== this.pollOwnVoteOptionId(attachment);
  }

  protected pollVoteActionMenuItems(
    message: ContractTypes.ChatMessageDto,
    attachment: ContractTypes.ChatMessageAttachment
  ): readonly AppMenuItem<string>[] {
    return [
      {
        id: 'poll-vote-cancel',
        label: 'cancel',
        layout: 'action',
        palette: 'slate',
        ariaLabel: 'chat.poll.vote.cancel.action'
      },
      {
        id: 'poll-vote-submit',
        label: 'chat.poll.vote.submit.action',
        layout: 'action',
        palette: 'blue',
        disabled: !this.canSubmitPollVote(message, attachment),
        ariaLabel: 'chat.poll.vote.submit.action'
      }
    ];
  }

  protected onPollVoteActionSelect(
    message: ContractTypes.ChatMessageDto,
    attachment: ContractTypes.ChatMessageAttachment,
    event: AppMenuItemSelectEvent<string>
  ): void {
    if (event.id === 'poll-vote-cancel') {
      this.closePollVoteDialog();
      return;
    }
    if (event.id === 'poll-vote-submit') {
      this.submitPollVote(message, attachment, event.sourceEvent);
    }
  }

  protected submitPollVote(
    message: ContractTypes.ChatMessageDto,
    attachment: ContractTypes.ChatMessageAttachment,
    event?: Event
  ): void {
    event?.stopPropagation();
    const messageId = `${message.id ?? ''}`.trim();
    if (!messageId) {
      this.closePollVoteDialog();
      return;
    }
    const selectedOptionId = this.selectedPollOptionByMessageId[messageId] || '';
    if (!selectedOptionId) {
      return;
    }
    const activeUserId = this.activeUserId() || 'self';
    const presentation = this.resolveOptimisticSenderPresentation(activeUserId);
    const currentMessage = this.messages.find(item => item.id === messageId) ?? { ...message, id: messageId };
    const poll = this.parsePollState(attachment);
    const nextPoll: ChatPollState = {
      ...poll,
      options: poll.options.map(option => ({
        ...option,
        votes: [
          ...option.votes.filter(vote => vote.userId !== activeUserId),
          ...(option.id === selectedOptionId
            ? [{
                userId: activeUserId,
                initials: presentation.senderAvatar.initials,
                gender: presentation.senderAvatar.gender,
                imageUrl: presentation.senderAvatar.imageUrl ?? null
              }]
            : [])
        ]
      }))
    };
    const nextAttachment: ContractTypes.ChatMessageAttachment = {
      ...attachment,
      title: nextPoll.question,
      description: this.serializePollState(nextPoll)
    };
    const nextAttachments = (currentMessage.attachments ?? []).map(item => item.id === attachment.id ? nextAttachment : { ...item });
    const optimisticMessage: ContractTypes.ChatMessageDto = {
      ...currentMessage,
      attachments: nextAttachments,
      deliveryState: 'pending'
    };
    this.replaceExistingChatMessage(optimisticMessage);
    this.schedulePendingMessageTimeout(messageId);
    this.closePollVoteDialog();
    this.cdr.markForCheck();
    const session = this.session();
    if (!session) {
      return;
    }
    const mutationSequence = (this.pollVoteMutationSequenceByMessageId.get(messageId) ?? 0) + 1;
    this.pollVoteMutationSequenceByMessageId.set(messageId, mutationSequence);
    void this.chatsService.updateChatMessage(session.item, messageId, { attachments: nextAttachments })
      .then(updated => {
        if (this.pollVoteMutationSequenceByMessageId.get(messageId) !== mutationSequence) {
          return;
        }
        if (updated) {
          this.clearPendingMessageTimeout(messageId);
          this.clearPendingMessageState(messageId);
        }
        this.pollVoteMutationSequenceByMessageId.delete(messageId);
      })
      .catch(() => {
        if (this.pollVoteMutationSequenceByMessageId.get(messageId) === mutationSequence) {
          this.pollVoteMutationSequenceByMessageId.delete(messageId);
        }
      });
  }

  protected onImageAttachmentSelected(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0] ?? null;
    if (input) {
      input.value = '';
    }
    if (!file || !file.type.startsWith('image/')) {
      return;
    }
    void this.sendLocalImageAttachment(file);
  }

  protected shareCurrentEvent(event?: Event): void {
    event?.stopPropagation();
    void this.openChatSharePicker('event');
  }

  protected shareFirstAvailableAsset(event?: Event): void {
    event?.stopPropagation();
    void this.openChatSharePicker('asset');
  }

  private async openChatSharePicker(kind: 'event' | 'asset'): Promise<void> {
    const session = this.session();
    if (!session || this.chatInitialLoadPending || this.chatShare.busy()) return;
    try {
      const chat = await this.ensureServiceChatBeforeFirstMessage(session.item);
      if (this.destroyed || this.session()?.openedAtIso !== session.openedAtIso) return;
      this.chatShare.open(chat, kind, this.currentChatPopupZIndex());
      if (kind === 'event') {
        this.memberMenuStore.requestActivitiesNavigation({ type: 'eventExplore', stacked: true });
        return;
      }
      const state = this.selectedChatNavigationState;
      const resourceType = this.firstAvailableAssetType() ?? AppConstants.ASSET_TYPE_TRANSPORT;
      if (state?.subEvent) {
        this.openSelectedChatSubEventResource(resourceType, undefined, true);
      } else {
        this.memberMenuStore.requestActivitiesNavigation({ type: 'assetExplore', assetType: resourceType,
          startAtIso: state?.resourceStartAtIso ?? undefined, endAtIso: state?.resourceEndAtIso ?? undefined });
      }
    } catch {
      this.dialogStore.openInfo(this.i18n.translate('chat.share.failed'), { title: this.i18n.translate('chat.share.title') });
    }
  }

  private async applyChatShares(request: ChatShareApplyRequest): Promise<void> {
    const actor = this.activeUserId();
    const requireCurrent = () => {
      if (this.destroyed || this.activeUserId() !== actor || this.session()?.item.id !== request.chat.id
          || this.chatShare.session()?.id !== request.id) throw new Error('Share session changed');
    };
    try {
      for (const messageId of request.removals) {
        requireCurrent();
        const message = await this.chatsService.updateChatMessage(request.chat, messageId, { deleted: true });
        if (!message) throw new Error('Share removal failed');
        this.chatShare.removed(request, messageId);
        if (this.session()?.item.id === request.chat.id) this.replaceExistingChatMessage(message);
      }
      for (const item of request.additions) {
        requireCurrent();
        const token = await this.shareTokensService.createToken({ kind: item.kind, entityId: item.entityId,
          assetType: item.assetType, ownerUserId: item.ownerUserId });
        const attachment = await this.resolveShareAttachmentFromText(token);
        if (!attachment) throw new Error('Share token unavailable');
        requireCurrent();
        const message = await this.sendPersistedChatMessageWithAttachments(request.chat, '', [attachment],
          `share:${request.id}:${item.kind}:${item.entityId}`);
        if (!message) throw new Error('Share delivery failed');
        this.chatShare.added(request, item, message);
        if (this.session()?.item.id === request.chat.id) this.mergeIncomingChatMessage(message);
      }
      this.chatShare.finish(request, true);
    } catch {
      this.chatShare.finish(request, false);
    }
    this.cdr.markForCheck();
  }

  private async shareCurrentWorkspaceWithSupport(): Promise<void> {
    const session = this.session();
    const activeUserId = this.activeUserId();
    if (!session || !this.canShareWorkspaceWithSupport() || !activeUserId) {
      return;
    }
    const targetUrl = this.location.path(true) || '/';
    const token = await this.shareTokensService.createToken({
      kind: 'adminHelp',
      entityId: targetUrl,
      ownerUserId: activeUserId
    });
    if (!token) {
      this.dialogStore.openInfo(this.i18n.translate(
        'event.chat.support.token.unavailable'
      ), {
        title: this.i18n.translate('app.support')
      });
      return;
    }
    this.sendLocalAttachmentMessage({
      id: `adminHelp:${activeUserId}:${Date.now()}`,
      type: 'link',
      entityId: token,
      ownerUserId: activeUserId,
      title: this.i18n.translate('event.chat.support.shared.workspace'),
      subtitle: this.i18n.translate('event.chat.support.session.subtitle'),
      description: this.i18n.translate('event.chat.support.token.description'),
      url: this.location.prepareExternalUrl(`/admin/help/${encodeURIComponent(token)}`),
      previewUrl: null
    }, this.i18n.translate('event.chat.support.shared.message'));
  }

  protected chatAttachmentIcon(attachment: ContractTypes.ChatMessageAttachment): string {
    switch (attachment.type) {
      case 'service':
        return 'home_repair_service';
      case 'event':
        return 'event';
      case 'asset':
        return 'inventory_2';
      case 'link':
        return 'link';
      case 'poll':
        return 'poll';
      default:
        return 'attachment';
    }
  }

  protected chatAttachmentTypeLabel(attachment: ContractTypes.ChatMessageAttachment): string {
    switch (attachment.type) {
      case 'service':
        return this.i18n.translate('service.view');
      case 'event':
        return this.i18n.translate('event');
      case 'asset':
        return this.i18n.translate('asset');
      case 'link':
        return 'Link';
      case 'poll':
        return 'Poll';
      default:
        return 'Attachment';
    }
  }

  protected isAttachmentUnavailable(attachment: ContractTypes.ChatMessageAttachment): boolean {
    return `${attachment.status ?? ''}`.trim().toLowerCase() === 'unavailable';
  }

  protected unavailableAttachmentLabel(attachment: ContractTypes.ChatMessageAttachment): string {
    const reason = `${attachment.unavailableReason ?? ''}`.trim().toLowerCase();
    const typeLabel = this.chatAttachmentTypeLabel(attachment).toLowerCase();
    switch (reason) {
      case 'trashed':
        return `${this.capitalize(typeLabel)} deleted`;
      case 'blocked':
      case 'deleted':
      case 'inactive':
        return `${this.capitalize(typeLabel)} unavailable`;
      default:
        return `${this.capitalize(typeLabel)} unavailable`;
    }
  }

  protected openChatAttachment(attachment: ContractTypes.ChatMessageAttachment, event?: Event): void {
    event?.stopPropagation();
    if (this.isAttachmentUnavailable(attachment)) {
      this.dialogStore.openInfo(this.unavailableAttachmentLabel(attachment), {
        title: attachment.title || this.chatAttachmentTypeLabel(attachment)
      });
      return;
    }
    if (this.isInternalHelpUrl(`${attachment.url ?? ''}`)) {
      this.openExternalAttachmentUrl(attachment);
      return;
    }
    if (attachment.type === 'service') { void this.communityCases.offerings.openReference(attachment.entityId??''); return; }
    if (attachment.type === 'event') {
      const attachmentEventId = `${attachment.entityId ?? ''}`.trim();
      const contextEventId = `${this.selectedChatNavigationState?.eventId ?? this.selectedChatOwnerParts().eventId}`.trim();
      if (!attachmentEventId || attachmentEventId === contextEventId) {
        this.openSelectedChatEvent();
        return;
      }
      void this.openSharedEventAttachment(attachment);
      return;
    }
    if (attachment.type === 'asset') {
      this.openSharedAssetAttachment(attachment);
      return;
    }
    this.openExternalAttachmentUrl(attachment);
  }

  protected selectMessage(message: ContractTypes.ChatMessageDto, event?: Event): void {
    event?.stopPropagation();
    const messageId = `${message.id ?? ''}`.trim();
    if (!messageId) {
      this.closeTransientMessageUi();
      return;
    }
    this.bindChatThreadScrollDismissListener();
    if (message.deletedAtIso) {
      this.closeTransientMessageUi();
      return;
    }
    this.selectedMessageId = this.selectedMessageId === messageId ? '' : messageId;
    this.selectedMessageToolsDown = this.selectedMessageId ? this.shouldOpenMessageToolsDown(event) : false;
    this.chatThreadSmartList?.closeMenu();
    this.quickReactionMessageId = '';
    this.quickReactionOpenDown = false;
  }

  protected startMessageLongPress(message: ContractTypes.ChatMessageDto): void {
    const messageId = `${message.id ?? ''}`.trim();
    if (!messageId || message.deletedAtIso) {
      return;
    }
    this.clearMessageLongPress();
    this.messageLongPressTimer = setTimeout(() => {
      this.selectedMessageId = messageId;
      this.selectedMessageToolsDown = this.shouldOpenMessageToolsDown();
      this.quickReactionMessageId = '';
      this.quickReactionOpenDown = false;
      this.chatThreadSmartList?.closeMenu();
      this.cdr.markForCheck();
    }, 420);
  }

  protected clearMessageLongPress(): void {
    if (!this.messageLongPressTimer) {
      return;
    }
    clearTimeout(this.messageLongPressTimer);
    this.messageLongPressTimer = null;
  }

  protected toggleQuickReactions(message: ContractTypes.ChatMessageDto, event?: Event): void {
    event?.stopPropagation();
    const messageId = `${message.id ?? ''}`.trim();
    if (!messageId) {
      this.closeTransientMessageUi();
      return;
    }
    this.bindChatThreadScrollDismissListener();
    const wasOpen = this.quickReactionMessageId === messageId;
    this.selectedMessageId = messageId;
    this.chatThreadSmartList?.closeMenu();
    this.quickReactionOpenDown = this.shouldOpenQuickReactionsDown(event);
    this.quickReactionMessageId = wasOpen ? '' : messageId;
    if (wasOpen) {
      this.blurEventTarget(event);
    }
  }

  protected emojiPickerMenuTrigger(): AppMenuTrigger {
    return {
      id: 'emoji-picker',
      icon: 'add',
      closeIcon: 'close',
      ariaLabel: 'chat.emoji.search',
      layout: 'icon',
      hideLabel: true,
      palette: 'blue'
    };
  }

  protected emojiPickerMenuModel(): AppMenuModel<EmojiPickerMenuItemId, EmojiPickerMenuContext> {
    return {
      layout: 'tabs',
      density: 'compact',
      groups: this.emojiPickerCategories.map(category => ({
        id: category.key,
        label: category.label,
        icon: category.icon,
        palette: this.emojiPickerCategoryPalette(category.key),
        items: category.emojis.map(emoji => ({
          id: `emoji:${emoji}`,
          label: emoji,
          detail: category.label,
          icon: emoji,
          iconKind: 'text',
          layout: 'icon',
          ariaLabel: `React with ${emoji}`,
          value: emoji,
          closeOnSelect: true,
          context: {
            menu: 'emoji-reaction',
            emoji
          }
        }))
      }))
    };
  }

  private emojiPickerCategoryPalette(categoryKey: string): AppMenuPalette {
    switch (categoryKey) {
      case 'smileys':
        return 'amber';
      case 'animals':
        return 'green';
      case 'food':
        return 'orange';
      case 'activity':
        return 'violet';
      case 'travel':
        return 'sky';
      case 'objects':
        return 'slate';
      case 'symbols':
        return 'purple';
      case 'flags':
        return 'red';
      default:
        return 'blue';
    }
  }

  protected onEmojiPickerMenuSelect(
    message: ContractTypes.ChatMessageDto,
    event: AppMenuItemSelectEvent<EmojiPickerMenuItemId, EmojiPickerMenuContext>
  ): void {
    const emoji = `${event.context?.emoji ?? event.value ?? ''}`.trim();
    if (!emoji) {
      return;
    }
    this.toggleReaction(message, emoji, event.sourceEvent);
  }

  protected toggleReaction(message: ContractTypes.ChatMessageDto, emoji: string, event?: Event): void {
    event?.stopPropagation();
    const messageId = `${message.id ?? ''}`.trim();
    if (!messageId) {
      this.closeTransientMessageUi();
      return;
    }
    const activeUserId = this.activeUserId() || 'self';
    const presentation = this.resolveOptimisticSenderPresentation(activeUserId);
    const currentMessage = this.messages.find(item => item.id === messageId) ?? { ...message, id: messageId };
    const withoutMine = (currentMessage.reactions ?? []).filter(reaction => !this.isOwnReaction(reaction, activeUserId, presentation));
    const sameReaction = (currentMessage.reactions ?? []).some(reaction =>
      this.isOwnReaction(reaction, activeUserId, presentation) && reaction.emoji === emoji
    );
    const reactionEmoji = sameReaction ? null : emoji;
    const optimisticMessage: ContractTypes.ChatMessageDto = {
      ...currentMessage,
      deliveryState: 'pending',
      reactions: reactionEmoji ? [
        ...withoutMine,
        {
          emoji: reactionEmoji,
          userId: activeUserId,
          userName: presentation.sender,
          userInitials: presentation.senderAvatar.initials,
          userGender: presentation.senderAvatar.gender,
          reactedAtIso: new Date().toISOString()
        }
      ] : withoutMine
    };
    const queueUntilStored = this.isPendingOutgoingChatMessage(currentMessage);
    this.replaceExistingChatMessage(optimisticMessage);
    this.closeTransientMessageUi();
    this.cdr.markForCheck();
    if (queueUntilStored) {
      this.queuedReactionByPendingMessageId.set(messageId, reactionEmoji);
      return;
    }
    this.schedulePendingMessageTimeout(messageId);
    const session = this.session();
    if (session) {
      const mutationSequence = (this.reactionMutationSequenceByMessageId.get(messageId) ?? 0) + 1;
      this.reactionMutationSequenceByMessageId.set(messageId, mutationSequence);
      void this.chatsService.updateChatMessage(session.item, messageId, { reactionEmoji })
        .then(updated => {
          if (this.reactionMutationSequenceByMessageId.get(messageId) !== mutationSequence) {
            return;
          }
          if (updated) {
            this.clearPendingMessageTimeout(messageId);
            this.clearPendingMessageState(messageId);
          }
          this.reactionMutationSequenceByMessageId.delete(messageId);
        })
        .catch(() => {
          if (this.reactionMutationSequenceByMessageId.get(messageId) === mutationSequence) {
            this.reactionMutationSequenceByMessageId.delete(messageId);
          }
        });
    }
  }

  protected reactionSummary(message: ContractTypes.ChatMessageDto): Array<{ emoji: string; count: number }> {
    const counts = new Map<string, number>();
    for (const reaction of message.reactions ?? []) {
      counts.set(reaction.emoji, (counts.get(reaction.emoji) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([emoji, count]) => ({ emoji, count }));
  }

  private isOwnReaction(
    reaction: ContractTypes.ChatMessageReaction,
    activeUserId: string,
    presentation: Pick<ContractTypes.ChatMessageDto, 'sender' | 'senderAvatar'>
  ): boolean {
    const reactionUserId = `${reaction.userId ?? ''}`.trim();
    const knownOwnIds = new Set([
      `${activeUserId ?? ''}`.trim(),
      `${presentation.senderAvatar.id ?? ''}`.trim(),
      `${this.userProfileStore.activeUserProfile()?.id ?? ''}`.trim(),
      'self',
      'me'
    ].filter(Boolean));
    if (knownOwnIds.has(reactionUserId)) {
      return true;
    }
    const reactionName = `${reaction.userName ?? ''}`.trim().toLowerCase();
    return reactionName === 'you';
  }

  protected openReactionDetails(message: ContractTypes.ChatMessageDto, event?: Event): void {
    event?.stopPropagation();
    if ((message.reactions?.length ?? 0) === 0) {
      this.reactionDetailsMessageId = '';
      return;
    }
    this.reactionDetailsMessageId = `${message.id ?? ''}`.trim();
    this.reactionDetailsFilter = 'all';
  }

  protected closeReactionDetails(): void {
    this.reactionDetailsMessageId = '';
  }

  protected reactionDetailsMessage(): ContractTypes.ChatMessageDto | null {
    const messageId = `${this.reactionDetailsMessageId ?? ''}`.trim();
    if (!messageId) {
      return null;
    }
    const message = this.messages.find(item => item.id === messageId) ?? null;
    return message && (message.reactions?.length ?? 0) > 0 ? message : null;
  }

  protected reactionDetailsRows(message: ContractTypes.ChatMessageDto): ContractTypes.ChatMessageReaction[] {
    return this.reactionDetailsFilter === 'all'
      ? (message.reactions ?? [])
      : (message.reactions ?? []).filter(reaction => reaction.emoji === this.reactionDetailsFilter);
  }

  protected setReplyTarget(message: ContractTypes.ChatMessageDto, event?: Event): void {
    event?.stopPropagation();
    if (message.deletedAtIso) {
      return;
    }
    this.replyTarget = {
      id: message.id,
      sender: message.mine ? 'yourself' : message.sender,
      text: this.replyReferenceText(message)
    };
    this.closeTransientMessageUi();
    this.focusComposerSoon();
  }

  protected replyPreviewText(replyTo: ContractTypes.ChatMessageDto['replyTo']): string {
    const preview = this.replyPreviewParts(replyTo);
    return preview.meta ? `${preview.title} · ${preview.meta}` : preview.title;
  }

  protected replyPreviewParts(replyTo: ContractTypes.ChatMessageDto['replyTo']): { title: string; meta: string } {
    const sourceMessage = this.messages.find(message => message.id === `${replyTo?.id ?? ''}`.trim());
    const sourceAttachment = sourceMessage?.attachments?.[0];
    if (sourceAttachment?.type === 'event') {
      return this.attachmentReferenceParts(sourceAttachment, 'Event');
    }
    if (sourceAttachment?.type === 'asset') {
      return this.attachmentReferenceParts(sourceAttachment, 'Asset');
    }
    if (sourceAttachment?.type === 'image') {
      return { title: 'Image', meta: '' };
    }
    const text = `${replyTo?.text ?? ''}`.trim();
    return { title: text === 'Sent an image' ? 'Image' : text || 'Message', meta: '' };
  }

  protected jumpToReplySource(message: ContractTypes.ChatMessageDto, event?: Event): void {
    event?.stopPropagation();
    const targetId = `${message.replyTo?.id ?? ''}`.trim();
    if (!targetId) {
      return;
    }
    if (!this.ensureChatThreadMessageVisible(targetId)) {
      return;
    }
    this.selectedMessageId = '';
    this.highlightedMessageId = targetId;
    this.chatThreadSmartList?.closeMenu();
    this.quickReactionMessageId = '';
    this.cdr.markForCheck();
    this.scheduleChatThreadScrollToMessage(targetId);
    setTimeout(() => {
      if (this.highlightedMessageId === targetId) {
        this.highlightedMessageId = '';
        this.cdr.markForCheck();
      }
    }, 1200);
  }

  protected clearReplyTarget(): void {
    this.replyTarget = null;
  }

  protected beginEditMessage(message: ContractTypes.ChatMessageDto, event?: Event): void {
    event?.stopPropagation();
    if (!message.mine || message.deletedAtIso) {
      return;
    }
    this.editingMessageId = message.id;
    this.draftMessage = message.text;
    this.closeTransientMessageUi({ keepEditing: true });
    this.focusComposerSoon();
    this.resizeComposerTextareaSoon();
  }

  protected cancelEditing(): void {
    this.editingMessageId = '';
    this.draftMessage = '';
    this.resizeComposerTextareaSoon();
  }

  protected unsendMessage(message: ContractTypes.ChatMessageDto, event?: Event): void {
    event?.stopPropagation();
    if (!message.mine) {
      return;
    }
    this.replaceExistingChatMessage({
      ...message,
      text: '',
      deliveryState: 'pending',
      deletedAtIso: new Date().toISOString(),
      deletedByUserId: this.activeUserId() || 'self',
      deletedByName: 'You',
      reactions: [],
      readBy: []
    });
    this.schedulePendingMessageTimeout(message.id);
    this.closeTransientMessageUi();
    this.cdr.markForCheck();
    const session = this.session();
    if (session) {
      void this.chatsService.updateChatMessage(session.item, message.id, { deleted: true })
        .then(updated => {
          if (updated) {
            this.clearPendingMessageTimeout(message.id);
            this.clearPendingMessageState(message.id);
          }
        })
        .catch(() => {
          return;
        });
    }
  }

  protected resendMessage(message: ContractTypes.ChatMessageDto, event?: Event): void {
    event?.stopPropagation();
    if (!message.mine || message.deliveryState !== 'timed-out') {
      return;
    }
    const session = this.session();
    if (!session) {
      return;
    }
    const messageId = `${message.id ?? ''}`.trim();
    const clientId = `${message.clientId ?? messageId}`.trim();
    if (!messageId || !clientId) {
      return;
    }

    const sessionKey = `${session.item.id}:${session.openedAtIso}`;
    const sentAt = new Date();
    const retriedMessage: ContractTypes.ChatMessageDto = {
      ...message,
      clientId,
      deliveryState: 'pending',
      sentAtIso: sentAt.toISOString(),
      time: sentAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
      readBy: []
    };
    this.clearPendingMessageTimeout(messageId);
    this.replaceExistingChatMessage(retriedMessage);
    this.schedulePendingMessageTimeout(messageId);
    this.closeTransientMessageUi();

    void this.sendPersistedChatMessageWithAttachments(
      session.item,
      retriedMessage.text,
      (retriedMessage.attachments ?? []).map(attachment => ({ ...attachment })),
      clientId,
      retriedMessage.replyTo
    )
      .then(persistedMessage => {
        if (this.loadedSessionKey !== sessionKey) {
          return;
        }
        if (persistedMessage) {
          this.confirmPendingChatMessage(messageId, persistedMessage);
        }
      })
      .catch(() => {
        if (this.loadedSessionKey === sessionKey) {
          this.cdr.markForCheck();
        }
      });
  }

  protected deletedMessageLabel(message: ContractTypes.ChatMessageDto): string {
    if (message.deliveryState === 'pending') {
      return 'Deleting message';
    }
    return message.mine || message.deletedByName === 'You'
      ? 'You deleted this message'
      : `${message.deletedByName || message.sender} deleted this message`;
  }

  protected togglePinMessage(message: ContractTypes.ChatMessageDto, event?: Event): void {
    event?.stopPropagation();
    const activeUserId = this.activeUserId() || 'self';
    const pinned = !message.pinnedAtIso;
    this.replaceExistingChatMessage({
      ...message,
      deliveryState: 'pending',
      pinnedAtIso: pinned ? new Date().toISOString() : null,
      pinnedByUserId: pinned ? activeUserId : null
    });
    this.schedulePendingMessageTimeout(message.id);
    this.closeTransientMessageUi();
    this.cdr.markForCheck();
    const session = this.session();
    if (session) {
      void this.chatsService.updateChatMessage(session.item, message.id, { pinned })
        .then(updated => {
          if (updated) {
            this.clearPendingMessageTimeout(message.id);
            this.clearPendingMessageState(message.id);
          }
        })
        .catch(() => {
          return;
        });
    }
  }

  protected pinnedMessages(): ContractTypes.ChatMessageDto[] {
    return this.messages
      .filter(message => !!message.pinnedAtIso)
      .sort((first, second) => UiDateUtils.toSortableDate(second.pinnedAtIso ?? '') - UiDateUtils.toSortableDate(first.pinnedAtIso ?? ''));
  }

  protected openPinnedMessagesDialog(event?: Event): void {
    event?.stopPropagation();
    this.pinnedDialogOpen = true;
  }

  protected closePinnedMessagesDialog(): void {
    this.pinnedDialogOpen = false;
  }

  protected selectPinnedMessage(message: ContractTypes.ChatMessageDto): void {
    this.selectedMessageId = message.id;
    this.selectedMessageToolsDown = false;
    this.highlightedMessageId = message.id;
    this.closePinnedMessagesDialog();
    this.scheduleChatThreadScrollToMessage(message.id);
    setTimeout(() => {
      if (this.highlightedMessageId === message.id) {
        this.highlightedMessageId = '';
        this.cdr.markForCheck();
      }
    }, 1200);
  }

  protected reportMessage(message: ContractTypes.ChatMessageDto, event?: Event): void {
    event?.stopPropagation();
    this.chatThreadSmartList?.closeMenu();
    if (!this.canReportMessage(message)) {
      return;
    }
    const session = this.session();
    const target = this.resolveChatReportTarget(message);
    const eventId = `${this.chatOwnerParts(session?.item ?? null).eventId}`.trim();
    if (!target || !eventId) {
      return;
    }
    const attachment = this.resolveViewableMessageAttachment(message);
    this.profileStore.openReportUserPopup({
      targetUserId: target.userId,
      targetName: target.name,
      eventId,
      eventTitle: session?.item.title ?? null,
      eventTimeframe: session?.item.dateIso ?? null,
      ownerType: 'event',
      sourceType: 'chat',
      sourceId: message.id,
      sourceText: message.text?.trim() || this.chatAttachmentSummary(message),
      chatId: session?.item.id ?? null,
      messageId: message.id,
      assetId: attachment?.type === 'asset' ? (attachment.entityId ?? attachment.id) : null,
      assetType: attachment?.type === 'asset' ? (attachment.assetType ?? null) : null
    });
  }

  protected canReportMessage(message: ContractTypes.ChatMessageDto): boolean {
    if (this.isAdminRoleActive() || message.mine) {
      return false;
    }
    return this.resolveChatReportTarget(message) !== null;
  }

  private isAdminRoleActive(): boolean {
    const hostTier = `${this.userProfileStore.activeUserProfile()?.hostTier ?? ''}`.trim().toLowerCase();
    if (hostTier === 'admin') {
      return true;
    }
    const activeUserId = this.activeUserId();
    return activeUserId === 'admin' || activeUserId.startsWith('admin-');
  }

  private resolveChatReportTarget(message: ContractTypes.ChatMessageDto): { userId: string; name: string } | null {
    if (message.mine) {
      return null;
    }
    const activeUserId = this.activeUserId();
    const messageSenderId = `${message.senderAvatar?.id ?? ''}`.trim();
    if (messageSenderId && messageSenderId !== activeUserId) {
      return {
        userId: messageSenderId,
        name: `${message.sender ?? ''}`.trim() || 'Chat member'
      };
    }
    return null;
  }

  protected messageHasViewableAttachment(message: ContractTypes.ChatMessageDto): boolean {
    return this.resolveViewableMessageAttachment(message) !== null;
  }

  protected viewSharedMessage(message: ContractTypes.ChatMessageDto, event?: Event): void {
    event?.stopPropagation();
    const attachment = this.resolveViewableMessageAttachment(message);
    if (!attachment) {
      return;
    }
    this.closeTransientMessageUi();
    this.openChatAttachment(attachment, event);
  }

  protected chatTextSegments(text: string): ChatTextSegment[] {
    const value = `${text ?? ''}`;
    const urlPattern = /(https?:\/\/[^\s<]+|www\.[^\s<]+)/gi;
    const segments: ChatTextSegment[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = urlPattern.exec(value)) !== null) {
      if (match.index > lastIndex) {
        segments.push({
          id: `text:${lastIndex}`,
          text: value.slice(lastIndex, match.index)
        });
      }
      const rawUrl = AppUtils.trimEndCharacters(match[0], "),.;!?");
      const trailing = match[0].slice(rawUrl.length);
      segments.push({
        id: `link:${match.index}`,
        text: rawUrl,
        url: rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`
      });
      if (trailing) {
        segments.push({
          id: `text:${match.index + rawUrl.length}`,
          text: trailing
        });
      }
      lastIndex = match.index + match[0].length;
    }
    if (lastIndex < value.length) {
      segments.push({
        id: `text:${lastIndex}`,
        text: value.slice(lastIndex)
      });
    }
    return segments.length > 0 ? segments : [{ id: 'text:0', text: value }];
  }

  protected openChatTextLink(url: string, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    const safeUrl = `${url ?? ''}`.trim();
    if (!safeUrl) {
      return;
    }
    this.confirmExternalLink(safeUrl);
  }

  protected async sendMessage(): Promise<void> {
    const text = AppUtils.convertAsciiEmojis(this.draftMessage.trim());
    const session = this.session();
    if (!session || !text) {
      return;
    }
    if (this.editingMessageId) {
      this.commitEditMessage(text);
      return;
    }
    const sharedAttachment = await this.resolveShareAttachmentFromText(text);
    if (sharedAttachment) {
      this.sendLocalAttachmentMessage(sharedAttachment, '');
      return;
    }
    const sessionKey = `${session.item.id}:${session.openedAtIso}`;
    const optimisticMessage = this.buildOptimisticChatMessage(text);
    this.draftMessage = '';
    this.replyTarget = null;
    this.resizeComposerTextareaSoon();
    this.stopLocalTyping();
    this.mergeIncomingChatMessage(optimisticMessage);
    this.schedulePendingMessageTimeout(optimisticMessage.id);
    this.cdr.markForCheck();
    void this.sendPersistedChatMessageWithAttachments(
      session.item,
      text,
      [],
      optimisticMessage.clientId,
      optimisticMessage.replyTo
    )
      .then(message => {
        if (this.loadedSessionKey !== sessionKey) {
          return;
        }
        if (message) {
          this.confirmPendingChatMessage(optimisticMessage.id, message);
        }
      })
      .catch(() => {
        if (this.loadedSessionKey !== sessionKey) {
          return;
        }
        this.cdr.markForCheck();
      });
  }

  private async sendPersistedChatMessageWithAttachments(
    chat: ChatDTO,
    text: string,
    attachments: readonly ContractTypes.ChatMessageAttachment[],
    clientId?: string,
    replyTo?: ContractTypes.ChatMessageDto['replyTo']
  ): Promise<ContractTypes.ChatMessageDto | null> {
    const persistedChat = await this.ensureServiceChatBeforeFirstMessage(chat);
    return this.chatsService.sendChatMessageWithAttachments(
      persistedChat,
      text,
      attachments,
      clientId,
      replyTo
    );
  }

  private async ensureServiceChatBeforeFirstMessage(chat: ChatDTO): Promise<ChatDTO> {
    if (chat.serviceContext !== 'event' && chat.serviceContext !== 'asset') {
      return chat;
    }
    const activeUserId = this.activeUserId().trim();
    const targetUserId = (chat.memberIds ?? [])
      .map(memberId => `${memberId ?? ''}`.trim())
      .find(memberId => memberId && memberId !== activeUserId) ?? '';
    const eventId = `${chat.eventId ?? (chat.serviceContext === 'event' ? chat.ownerId : '') ?? ''}`.trim();
    const assetId = `${chat.assetId ?? (chat.serviceContext === 'asset' ? chat.ownerId : '') ?? ''}`.trim();
    const subEventId = `${chat.subEventId ?? ''}`.trim();
    if (!activeUserId || !targetUserId || !eventId || (chat.serviceContext === 'asset' && (!assetId || !subEventId))) {
      throw new Error('Service chat context is incomplete.');
    }
    const persisted = await this.chatsService.ensureServiceChat({
      serviceContext: chat.serviceContext,
      eventId,
      subEventId: subEventId || null,
      assetId: assetId || null,
      targetUserId,
      title: chat.title,
      lastMessage: chat.lastMessage,
      avatarSource: chat.avatar
    });
    if (!persisted) {
      throw new Error('The service chat could not be created.');
    }
    const merged: ChatDTO = {
      ...persisted,
      serviceContext: chat.serviceContext,
      assetId: assetId || undefined,
      eventId: eventId || persisted.eventId,
      subEventId: subEventId || persisted.subEventId
    };
    this.patchCurrentEventChatHeader(() => eventChatHeaderStateFromChat(merged));
    return merged;
  }

  private async sendLocalImageAttachment(file: File): Promise<void> {
    const session = this.session();
    if (!session || this.chatInitialLoadPending) {
      return;
    }
    const previewUrl = await this.readFileAsDataUrl(file);
    const sentAt = new Date();
    const activeUserId = this.activeUserId();
    const senderPresentation = this.resolveOptimisticSenderPresentation(activeUserId);
    const clientId = `pending:image:${activeUserId || 'self'}:${sentAt.getTime()}:${++this.optimisticMessageSequence}`;
    const attachmentId = `${clientId}:image`;
    const imageAttachment: ContractTypes.ChatMessageAttachment = {
      id: attachmentId,
      type: 'image',
      title: file.name || 'Image',
      previewUrl,
      mimeType: file.type || null,
      sizeBytes: file.size
    };
    const imageMessage: ContractTypes.ChatMessageDto = {
      id: clientId,
      clientId,
      sender: senderPresentation.sender,
      senderAvatar: senderPresentation.senderAvatar,
      text: AppUtils.convertAsciiEmojis(this.draftMessage.trim()),
      time: sentAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
      sentAtIso: sentAt.toISOString(),
      mine: true,
      readBy: [],
      deliveryState: 'pending',
      replyTo: this.replyTarget ? { ...this.replyTarget } : null,
      attachments: [{ ...imageAttachment }]
    };
    const caption = AppUtils.convertAsciiEmojis(this.draftMessage.trim());
    const sessionKey = `${session.item.id}:${session.openedAtIso}`;
    this.draftMessage = '';
    this.replyTarget = null;
    this.resizeComposerTextareaSoon();
    this.stopLocalTyping();
    this.mergeIncomingChatMessage(imageMessage);
    this.schedulePendingMessageTimeout(imageMessage.id);
    this.cdr.markForCheck();
    try {
      const persistedAttachment = await this.resolvePersistableImageAttachment(session.item, imageAttachment, file);
      const persistedMessage = await this.sendPersistedChatMessageWithAttachments(
        session.item,
        caption,
        [persistedAttachment],
        imageMessage.clientId,
        imageMessage.replyTo
      );
      if (this.loadedSessionKey !== sessionKey) {
        return;
      }
      if (persistedMessage) {
        this.confirmPendingChatMessage(imageMessage.id, persistedMessage);
        return;
      }
      this.cdr.markForCheck();
    } catch {
      if (this.loadedSessionKey !== sessionKey) {
        return;
      }
      this.markPendingMessageTimedOut(imageMessage.id);
      this.cdr.markForCheck();
    }
  }

  private sendLocalAttachmentMessage(attachment: ContractTypes.ChatMessageAttachment, captionOverride?: string): void {
    const session = this.session();
    if (!session || this.chatInitialLoadPending) {
      return;
    }
    const caption = AppUtils.convertAsciiEmojis(captionOverride ?? this.draftMessage.trim());
    const optimisticMessage = {
      ...this.buildOptimisticChatMessage(caption),
      attachments: [{ ...attachment }]
    } satisfies ContractTypes.ChatMessageDto;
    const sessionKey = `${session.item.id}:${session.openedAtIso}`;
    this.draftMessage = '';
    this.replyTarget = null;
    this.resizeComposerTextareaSoon();
    this.stopLocalTyping();
    this.mergeIncomingChatMessage(optimisticMessage);
    this.schedulePendingMessageTimeout(optimisticMessage.id);
    this.cdr.markForCheck();
    void this.sendPersistedChatMessageWithAttachments(
      session.item,
      caption,
      [{ ...attachment }],
      optimisticMessage.clientId,
      optimisticMessage.replyTo
    )
      .then(message => {
        if (this.loadedSessionKey !== sessionKey) {
          return;
        }
        if (message) {
          this.confirmPendingChatMessage(optimisticMessage.id, message);
          return;
        }
        this.cdr.markForCheck();
      })
      .catch(() => {
        if (this.loadedSessionKey !== sessionKey) {
          return;
        }
        this.cdr.markForCheck();
      });
  }

  private async resolveShareAttachmentFromText(text: string): Promise<ContractTypes.ChatMessageAttachment | null> {
    const token = this.parseShareToken(text);
    if (!token) {
      return null;
    }
    const resolved = await this.shareTokensService.resolveToken(token, this.userProfileStore.activeUserId());
    if (!resolved) {
      this.dialogStore.openInfo('This share token is expired or no longer available.', {
        title: 'invite.external.title'
      });
      return null;
    }
    if (resolved.kind === 'adminHelp') {
      return {
        id: `adminHelp:${resolved.ownerUserId ?? 'user'}:${Date.now()}`,
        type: 'link',
        entityId: token,
        ownerUserId: resolved.ownerUserId ?? null,
        title: resolved.title || 'Open shared help view',
        subtitle: resolved.subtitle ?? null,
        description: null,
        url: this.location.prepareExternalUrl(`/admin/help/${encodeURIComponent(token)}`),
        previewUrl: resolved.imageUrl ?? null
      };
    }
    return {
      id: `${resolved.kind}:${resolved.entityId}:${Date.now()}`,
      type: resolved.kind,
      entityId: resolved.entityId,
      assetType: resolved.kind === 'asset' ? (resolved.assetType ?? null) : null,
      ownerUserId: resolved.kind === 'asset' ? (resolved.ownerUserId ?? null) : null,
      title: resolved.title,
      subtitle: resolved.subtitle ?? null,
      description: resolved.description ?? null,
      url: resolved.url ?? null,
      previewUrl: resolved.imageUrl ?? null
    };
  }

  private parseShareToken(text: string): string | null {
    const normalized = `${text ?? ''}`.trim();
    return normalized.match(/^myscoutee:token:[A-Za-z0-9-]+$/) ? normalized : null;
  }

  private findSharedAssetResourceType(
    attachment: ContractTypes.ChatMessageAttachment
  ): AssetType | null {
    const assetId = `${attachment.entityId ?? ''}`.trim();
    const state = this.selectedChatNavigationState;
    if (!assetId || !state?.subEvent) {
      return null;
    }
    return ASSET_TYPES.find(type => state.assetCardsByType[type]?.some(card => {
      const sourceAssetId = 'sourceAssetId' in card
        ? `${card.sourceAssetId ?? ''}`.trim()
        : '';
      return card.id === assetId || sourceAssetId === assetId;
    })) ?? null;
  }

  private openSharedAssetAttachment(attachment: ContractTypes.ChatMessageAttachment): void {
    const resourceType = this.findSharedAssetResourceType(attachment);
    if (resourceType) {
      this.openSelectedChatSubEventResource(
        resourceType,
        undefined,
        false,
        `${attachment.entityId ?? ''}`.trim() || undefined
      );
      return;
    }
    this.memberMenuStore.requestActivitiesNavigation({
      type: 'assetExplore',
      assetType: this.normalizeAttachmentAssetType(attachment.assetType) ?? AppConstants.ASSET_TYPE_TRANSPORT,
      assetId: `${attachment.entityId ?? ''}`.trim() || undefined,
      viewOnly: true,
      fallbackAsset: this.assetAttachmentToViewCard(attachment)
    });
  }

  private assetAttachmentToViewCard(attachment: ContractTypes.ChatMessageAttachment): AppDTOs.AssetDTO | undefined {
    const assetId = `${attachment.entityId ?? ''}`.trim();
    const assetType = this.normalizeAttachmentAssetType(attachment.assetType) ?? AppConstants.ASSET_TYPE_TRANSPORT;
    if (!assetId) {
      return undefined;
    }
    const subtitle = `${attachment.subtitle ?? ''}`.trim();
    const subtitleParts = subtitle.split(/(?<=\s)-(?=\s)/).map(part => part.trim()).filter(Boolean);
    return {
      id: assetId,
      type: assetType,
      title: `${attachment.title ?? ''}`.trim() || 'Shared asset',
      subtitle: subtitleParts.length > 1 ? subtitleParts.slice(1).join(' - ') : subtitle,
      category: undefined,
      city: subtitleParts.length > 1 ? subtitleParts[subtitleParts.length - 1] : '',
      capacityTotal: 1,
      quantity: 1,
      description: `${attachment.description ?? ''}`.trim(),
      imageUrl: `${attachment.previewUrl ?? ''}`.trim(),
      visibility: 'Public',
      ownerUserId: `${attachment.ownerUserId ?? ''}`.trim() || undefined,
      requests: []
    };
  }

  private normalizeAttachmentAssetType(value: unknown): AppConstants.AssetType | null {
    return AppConstants.isAssetType(value) ? value : null;
  }

  private openExternalAttachmentUrl(attachment: ContractTypes.ChatMessageAttachment): void {
    const url = `${attachment.url ?? ''}`.trim();
    if (!url) {
      this.dialogStore.openInfo('This shared item is not available from the current chat context.', {
        title: attachment.title || 'Shared item'
      });
      return;
    }
    if (this.isInternalHelpUrl(url)) {
      if (typeof window !== 'undefined') {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
      return;
    }
    this.confirmExternalLink(url);
  }

  private isInternalHelpUrl(url: string): boolean {
    const normalized = `${url ?? ''}`.trim();
    if (normalized.startsWith('/admin/help/')) {
      return true;
    }
    if (typeof document === 'undefined') {
      return false;
    }
    try {
      const parsed = new URL(normalized, document.baseURI);
      const basePath = new URL(document.baseURI).pathname.replace(/\/$/, '');
      const baseHelpPath = `${basePath}/admin/help/`.replace(/\/{2,}/g, '/');
      return parsed.origin === window.location.origin
        && (parsed.pathname.startsWith('/admin/help/') || parsed.pathname.startsWith(baseHelpPath));
    } catch {
      return false;
    }
  }

  private confirmExternalLink(url: string): void {
    this.dialogStore.open({
      title: this.i18n.translate('event.chat.external.link.title'),
      message: this.i18n.translateParams(
        'event.chat.external.link.message',
        {
          productName:
            this.deploymentConfiguration.branding().productName
        }
      ),
      confirmLabel: this.i18n.translate('continue'),
      cancelLabel: this.i18n.translate('cancel'),
      confirmTone: 'accent',
      onConfirm: () => {
        if (typeof window !== 'undefined') {
          window.open(url, '_blank', 'noopener,noreferrer');
        }
      }
    });
  }

  private async openSharedEventAttachment(attachment: ContractTypes.ChatMessageAttachment): Promise<void> {
    const eventId = `${attachment.entityId ?? ''}`.trim();
    if (!eventId) {
      this.dialogStore.openInfo('This event is not available anymore.', {
        title: attachment.title || 'Shared event'
      });
      return;
    }
    const eventRecord = await this.eventsService.queryKnownRecordById(this.activeUserId(), eventId);
    if (!eventRecord) {
      this.dialogStore.openInfo('This event is not available anymore.', {
        title: attachment.title || 'Shared event'
      });
      return;
    }
    this.memberMenuStore.requestActivitiesNavigation({
      type: 'eventEditor',
      eventId: eventRecord.id,
      target: this.eventEditorTargetForRecord(eventRecord),
      readOnly: true
    });
  }

  private resolveViewableMessageAttachment(message: ContractTypes.ChatMessageDto): ContractTypes.ChatMessageAttachment | null {
    if (message.deletedAtIso) {
      return null;
    }
    return (message.attachments ?? []).find(attachment =>
      (attachment.type === 'event' || attachment.type === 'asset' || attachment.type === 'service' || attachment.type === 'link')
        && !this.isAttachmentUnavailable(attachment)
    ) ?? null;
  }

  private async resolvePersistableImageAttachment(
    chat: ChatDTO,
    attachment: ContractTypes.ChatMessageAttachment,
    file: File
  ): Promise<ContractTypes.ChatMessageAttachment> {
    const upload = await this.mediaService.uploadImage(
      this.activeUserId() || 'chat',
      `${chat.id || 'chat'}-${Date.now()}`,
      file
    );
    if (!upload.uploaded || !upload.imageUrl) {
      throw new Error('Unable to upload chat image.');
    }
    const mediaUrl = upload.imageSet?.largeUrl ?? upload.imageUrl;
    const previewUrl = upload.imageSet?.mediumUrl ?? upload.imageUrl;
    return {
      ...attachment,
      url: mediaUrl,
      previewUrl
    };
  }

  private async persistVoiceClipByConfiguredMode(voiceKey: string): Promise<string | null> {
    const mimeType = this.voiceClipMimeType || 'audio/webm';
    const session = this.session();
    const ownerId = `${session?.item.id ?? this.activeUserId() ?? 'chat'}`.trim();
    const extension = mimeType.includes('mp4') || mimeType.includes('aac') ? 'm4a' : mimeType.includes('ogg') ? 'ogg' : 'webm';
    const file = this.dataUrlToFile(this.voiceClipDataUrl, `${voiceKey.replace(/[^a-zA-Z0-9._-]+/g, '-')}.${extension}`, mimeType);
    const upload = await this.mediaService.uploadAudio(ownerId || 'chat', voiceKey, file, {
      dataUrl: this.voiceClipDataUrl,
      durationSeconds: this.voiceRecorderSeconds,
      sizeBytes: this.voiceClipSizeBytes
    });
    if (upload.uploaded && upload.audioUrl) {
      if (this.chatVoiceClipsService.isVoiceClipUrl(upload.audioUrl)) {
        this.voiceAttachmentSrcByKey[upload.audioUrl] = this.voiceClipDataUrl;
      }
      return upload.audioUrl;
    }
    this.voiceRecorderError = 'Voice upload failed.';
    return null;
  }

  private parsePollState(attachment: ContractTypes.ChatMessageAttachment): ChatPollState {
    const fallbackOptions = `${attachment.subtitle ?? ''}`
      .split('\n')
      .map(option => option.trim())
      .filter(Boolean);
    try {
      const parsed = JSON.parse(`${attachment.description ?? ''}`);
      const question = `${parsed?.question ?? attachment.title ?? ''}`.trim();
      const options = Array.isArray(parsed?.options)
        ? parsed.options
            .map((option: unknown, index: number): ChatPollOptionState | null => {
              const value = option as Partial<ChatPollOptionState>;
              const text = `${value.text ?? ''}`.trim();
              if (!text) {
                return null;
              }
              return {
                id: `${value.id ?? `${attachment.id}:option:${index + 1}`}`,
                text,
                votes: Array.isArray(value.votes)
                  ? value.votes
                      .map((vote: unknown): ChatPollOptionState['votes'][number] | null => {
                        const voteValue = vote as {
                          userId?: unknown;
                          name?: unknown;
                          initials?: unknown;
                          gender?: unknown;
                          imageUrl?: unknown;
                        };
                        const userId = `${voteValue.userId ?? ''}`.trim();
                        if (!userId) {
                          return null;
                        }
                        return {
                          userId,
                          name: `${voteValue.name ?? ''}`.trim() || undefined,
                          initials: `${voteValue.initials ?? 'ME'}`.trim() || 'ME',
                          gender: this.normalizeChatUserGender(voteValue.gender),
                          imageUrl: `${voteValue.imageUrl ?? ''}`.trim() || null
                        };
                      })
                      .filter((vote: ChatPollOptionState['votes'][number] | null): vote is ChatPollOptionState['votes'][number] => vote !== null)
                  : []
              };
            })
            .filter((option: ChatPollOptionState | null): option is ChatPollOptionState => option !== null)
        : [];
      if (question && options.length > 0) {
        return { question, options };
      }
    } catch {
      // Older poll data may not be JSON; fall through to the attachment fields.
    }
    return {
      question: `${attachment.title ?? 'Poll'}`.trim() || 'Poll',
      options: fallbackOptions.map((option, index) => ({
        id: `${attachment.id}:option:${index + 1}`,
        text: option,
        votes: []
      }))
    };
  }

  private serializePollState(poll: ChatPollState): string {
    return JSON.stringify({
      question: poll.question,
      options: poll.options.map(option => ({
        id: option.id,
        text: option.text,
        votes: option.votes.map(vote => ({
          userId: vote.userId,
          name: vote.name,
          initials: vote.initials,
          gender: vote.gender,
          imageUrl: vote.imageUrl ?? null
        }))
      }))
    });
  }

  private normalizeChatUserGender(value: unknown): ContractTypes.ChatUserGender {
    const normalized = `${value ?? ''}`.trim().toLowerCase();
    if (normalized === 'deleted' || normalized === 'du') {
      return 'deleted';
    }
    return normalized === 'woman' || normalized.startsWith('w') || normalized.startsWith('f') ? 'woman' : 'man';
  }

  protected pollOwnVoteOptionId(attachment: ContractTypes.ChatMessageAttachment): string {
    const activeUserId = this.activeUserId() || 'self';
    const poll = this.parsePollState(attachment);
    return poll.options.find(option => option.votes.some(vote => vote.userId === activeUserId))?.id ?? '';
  }

  private dataUrlToFile(dataUrl: string, filename: string, mimeType: string): File {
    const [meta, encoded] = dataUrl.split(',', 2);
    const resolvedMimeType = (meta.match(/^data:([^;]+);base64$/)?.[1] ?? mimeType).trim();
    const binary = atob(encoded ?? '');
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new File([bytes], filename, { type: resolvedMimeType });
  }

  private readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(`${reader.result ?? ''}`);
      reader.onerror = () => reject(reader.error ?? new Error('Unable to read image.'));
      reader.readAsDataURL(file);
    });
  }

  private commitEditMessage(text: string): void {
    const convertedText = AppUtils.convertAsciiEmojis(text.trim());
    const editingMessageId = this.editingMessageId;
    if (!editingMessageId || !convertedText) {
      return;
    }
    const session = this.session();
    this.messages = this.messages.map(message => message.id === editingMessageId
      ? {
          ...message,
          text: convertedText,
          editedAtIso: new Date().toISOString(),
          deliveryState: 'pending'
        }
      : message);
    this.draftMessage = '';
    this.editingMessageId = '';
    this.resizeComposerTextareaSoon();
    this.refreshVisibleChatThreadSurface();
    this.cdr.markForCheck();
    this.schedulePendingMessageTimeout(editingMessageId);
    if (session) {
      void this.chatsService.updateChatMessage(session.item, editingMessageId, { text: convertedText })
        .then(updated => {
          if (updated) {
            this.clearPendingMessageTimeout(editingMessageId);
            this.clearPendingMessageState(editingMessageId);
          }
        })
        .catch(() => {
          return;
        });
    }
  }

  private async loadChatThreadPage(
    query: ListQuery<ChatThreadFilters>,
    sessionKey: string
  ): Promise<PageResult<ContractTypes.ChatMessageDto>> {
    if (query.page === 0 && this.initialChatLoadedSessionKey !== sessionKey) {
      return this.loadInitialChatThreadPage(query, sessionKey);
    }
    const session = this.session();
    if (!session || this.loadedSessionKey !== sessionKey) {
      return this.emptyChatThreadPage();
    }

    try {
      const messagesPage = await this.chatsService.loadChatMessagesResult(session.item, query);
      if (this.loadedSessionKey !== sessionKey) {
        return this.emptyChatThreadPage();
      }
      const result = this.applyChatThreadMessagesPage(messagesPage);
      this.rebuildVisibleReadReceipts();
      this.applyLoadedChatReadReceipt(session.item, messagesPage);
      return result;
    } catch {
      return this.emptyChatThreadPage();
    }
  }

  private async loadInitialChatThreadPage(
    query: ListQuery<ChatThreadFilters>,
    sessionKey: string
  ): Promise<PageResult<ContractTypes.ChatMessageDto>> {
    const session = this.session();
    if (!session || this.loadedSessionKey !== sessionKey) {
      return this.emptyChatThreadPage();
    }
    this.chatInitialLoadPending = true;
    this.chatLoadError.set(null);
    this.cdr.markForCheck();
    try {
      const chat = session.request.serviceChat
        ? await this.chatsService.ensureServiceChat(session.request.serviceChat)
        : session.item;
      if (this.loadedSessionKey !== sessionKey || this.destroyed) return this.emptyChatThreadPage();
      if (!chat) throw new Error('Chat unavailable');
      if (session.request.serviceChat) {
        this.patchCurrentEventChatHeader(header => ({ ...header, ...eventChatHeaderStateFromChat(chat), parentZIndex: header.parentZIndex }));
      }
      const messagesPage = await this.chatsService.loadChatMessagesResult(chat, query);
      if (this.loadedSessionKey !== sessionKey) {
        return this.emptyChatThreadPage();
      }
      const result = this.applyChatThreadMessagesPage(messagesPage, { replace: true });
      this.rebuildVisibleReadReceipts();
      this.syncEventChatSummaryFromLatestMessage();
      this.initialChatLoadedSessionKey = sessionKey;
      const targetMessageId = session.request.targetMessageId;
      if (targetMessageId) {
        this.highlightedMessageId = targetMessageId;
        this.scheduleChatThreadScrollToMessage(targetMessageId);
      }
      this.applyLoadedChatReadReceipt(chat, messagesPage);
      await this.startLiveChatUpdates(chat, sessionKey);
      return result;
    } catch (error) {
      if (this.loadedSessionKey !== sessionKey) {
        return this.emptyChatThreadPage();
      }
      this.chatLoadError.set('chat.load.failed');
      throw error;
    } finally {
      if (this.loadedSessionKey === sessionKey) {
        this.chatInitialLoadPending = false;
        this.cdr.markForCheck();
      }
    }
  }

  private applyChatThreadMessagesPage(
    page: PageResult<ContractTypes.ChatMessageDto, ChatThreadPageContext>,
    options: { replace?: boolean } = {}
  ): PageResult<ContractTypes.ChatMessageDto> {
    const items = this.normalizeChatMessages(page.items)
      .sort((first, second) =>
        UiDateUtils.toSortableDate(second.sentAtIso) - UiDateUtils.toSortableDate(first.sentAtIso)
      );
    this.messages = this.deduplicateChatMessages(options.replace === true
      ? items
      : [...this.messages, ...items]
    ).sort((first, second) =>
      UiDateUtils.toSortableDate(second.sentAtIso) - UiDateUtils.toSortableDate(first.sentAtIso)
    );
    this.visibleChatThreadTotal = this.messages.length;
    const pageTotal = Math.trunc(Number(page.total) || 0);
    this.chatThreadKnownTotal = options.replace === true
      ? Math.max(this.messages.length, pageTotal)
      : Math.max(this.chatThreadKnownTotal, this.messages.length, pageTotal);
    return {
      items,
      total: this.chatThreadKnownTotal,
      nextCursor: page.nextCursor ?? null,
      context: this.chatHeaderContext ?? undefined
    };
  }

  private emptyChatThreadPage(): PageResult<ContractTypes.ChatMessageDto> {
    return {
      items: [],
      total: this.chatThreadVisibleTotal(),
      nextCursor: null,
      context: this.chatHeaderContext ?? undefined
    };
  }

  private chatThreadVisibleTotal(): number {
    return Math.max(this.chatThreadKnownTotal, this.messages.length);
  }

  private syncChatThreadQuery(): void {
    if (!this.loadedSessionKey) {
      this.chatThreadQuery = {};
      return;
    }
    this.chatThreadQuery = {
      filters: {
        revision: this.chatThreadRevision,
        sessionKey: this.loadedSessionKey,
        targetMessageId: this.session()?.request.targetMessageId
      }
    };
  }

  private async startLiveChatUpdates(chat: ChatDTO, sessionKey: string): Promise<void> {
    if (this.loadedSessionKey !== sessionKey || this.liveChatUnsubscribe) {
      return;
    }
    this.liveChatUnsubscribe = await this.chatsService.watchChatEvents(chat, event => {
      if (this.loadedSessionKey !== sessionKey) {
        return;
      }
      this.handleLiveChatEvent(chat, event);
    });
  }

  private teardownLiveChatUpdates(): void {
    this.liveChatUnsubscribe?.();
    this.liveChatUnsubscribe = null;
    this.clearRemoteTypingIndicators();
  }

  private buildOptimisticChatMessage(text: string): ContractTypes.ChatMessageDto {
    const sentAt = new Date();
    const activeUserId = this.activeUserId();
    const senderPresentation = this.resolveOptimisticSenderPresentation(activeUserId);
    const clientId = `pending:${activeUserId || 'self'}:${sentAt.getTime()}:${++this.optimisticMessageSequence}`;

    return {
      id: clientId,
      clientId,
      sender: senderPresentation.sender,
      senderAvatar: senderPresentation.senderAvatar,
      text,
      time: sentAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
      sentAtIso: sentAt.toISOString(),
      mine: true,
      readBy: [],
      deliveryState: 'pending',
      replyTo: this.replyTarget
        ? { ...this.replyTarget }
        : null
    } satisfies ContractTypes.ChatMessageDto;
  }

  private isPendingOutgoingChatMessage(message: ContractTypes.ChatMessageDto): boolean {
    const messageId = `${message.id ?? ''}`.trim();
    const clientId = `${message.clientId ?? ''}`.trim();
    return message.deliveryState === 'pending'
      && !!messageId
      && messageId === clientId
      && messageId.startsWith('pending:');
  }

  private confirmPendingChatMessage(pendingMessageId: string, message: ContractTypes.ChatMessageDto): void {
    if (this.replacePendingMessage(pendingMessageId, message, true)) {
      return;
    }
    this.mergeIncomingChatMessage(message);
  }

  private mergeIncomingChatMessage(message: ContractTypes.ChatMessageDto): void {
    const normalizedMessage = this.normalizeChatMessage(message);
    const shouldStickToEnd = normalizedMessage.mine || this.isChatThreadNearEnd();
    if (this.confirmPendingStoredMessageEcho(normalizedMessage)) {
      return;
    }
    const matchedPendingId = this.matchPendingMessageId(normalizedMessage);
    if (matchedPendingId) {
      this.replacePendingMessage(matchedPendingId, normalizedMessage, shouldStickToEnd);
      return;
    }
    if (this.messages.some(existingMessage => this.isSameChatMessage(existingMessage, normalizedMessage))) {
      this.replaceExistingChatMessage(normalizedMessage);
      return;
    }
    this.flagFreshMessage(normalizedMessage.id);
    this.messages = this.deduplicateChatMessages([...this.messages, normalizedMessage])
      .sort((first, second) => UiDateUtils.toSortableDate(second.sentAtIso) - UiDateUtils.toSortableDate(first.sentAtIso));
    this.rebuildVisibleReadReceipts();
    this.syncEventChatSummaryFromMessage(normalizedMessage);

    this.addMessageToVisibleThreadBottom(normalizedMessage.id, shouldStickToEnd);

    this.cdr.markForCheck();
  }

  private replaceExistingChatMessage(message: ContractTypes.ChatMessageDto): void {
    const normalizedMessage = this.normalizeChatMessage(message);
    let changed = false;
    this.messages = this.messages.map(existingMessage => {
      if (!this.isSameChatMessage(existingMessage, normalizedMessage)) {
        return existingMessage;
      }
      changed = true;
      const existingMessageId = `${existingMessage.id ?? ''}`.trim();
      const normalizedMessageId = `${normalizedMessage.id ?? ''}`.trim();
      const replacement = existingMessageId && normalizedMessageId && existingMessageId !== normalizedMessageId
        ? { ...normalizedMessage, id: existingMessageId }
        : normalizedMessage;
      return {
        ...replacement,
        readBy: mergeChatReadAvatars(existingMessage.readBy, normalizedMessage.readBy)
      };
    });
    if (!changed) {
      return;
    }
    this.messages = this.deduplicateChatMessages(this.messages)
      .sort((first, second) => UiDateUtils.toSortableDate(second.sentAtIso) - UiDateUtils.toSortableDate(first.sentAtIso));
    this.rebuildVisibleReadReceipts();
    this.syncEventChatSummaryFromMessage(normalizedMessage);
    this.refreshVisibleChatThreadSurface();
    this.cdr.markForCheck();
  }

  private confirmPendingStoredMessageEcho(message: ContractTypes.ChatMessageDto): boolean {
    const messageId = `${message.id ?? ''}`.trim();
    if (!messageId) {
      return false;
    }
    const existing = this.messages.find(item => item.id === messageId);
    if (!existing || existing.deliveryState !== 'pending') {
      return false;
    }
    this.clearPendingMessageTimeout(messageId);
    this.clearPendingMessageState(messageId);
    this.syncEventChatSummaryFromMessage(existing);
    return true;
  }

  private isSameChatMessage(
    first: ContractTypes.ChatMessageDto,
    second: ContractTypes.ChatMessageDto
  ): boolean {
    const firstId = `${first.id ?? ''}`.trim();
    const secondId = `${second.id ?? ''}`.trim();
    if (firstId && secondId && firstId === secondId) {
      return true;
    }

    const firstClientId = `${first.clientId ?? ''}`.trim();
    const secondClientId = `${second.clientId ?? ''}`.trim();
    if (firstClientId && secondClientId && firstClientId === secondClientId) {
      return true;
    }

    const firstSentAtIso = `${first.sentAtIso ?? ''}`.trim();
    const secondSentAtIso = `${second.sentAtIso ?? ''}`.trim();
    if (!firstSentAtIso || firstSentAtIso !== secondSentAtIso) {
      return false;
    }

    return `${first.senderAvatar?.id ?? ''}`.trim() === `${second.senderAvatar?.id ?? ''}`.trim()
      && `${first.text ?? ''}`.trim() === `${second.text ?? ''}`.trim()
      && this.chatMessageAttachmentIdentity(first) === this.chatMessageAttachmentIdentity(second);
  }

  private deduplicateChatMessages(messages: readonly ContractTypes.ChatMessageDto[]): ContractTypes.ChatMessageDto[] {
    const deduped: ContractTypes.ChatMessageDto[] = [];
    const indexByKey = new Map<string, number>();
    for (const message of messages) {
      const keys = this.chatMessageIdentityKeys(message);
      const existingIndex = keys
        .map(key => indexByKey.get(key))
        .find((index): index is number => typeof index === 'number');
      if (existingIndex === undefined) {
        const nextIndex = deduped.length;
        deduped.push(message);
        keys.forEach(key => indexByKey.set(key, nextIndex));
        continue;
      }
      deduped[existingIndex] = this.mergeDuplicateChatMessages(deduped[existingIndex], message);
      this.chatMessageIdentityKeys(deduped[existingIndex]).forEach(key => indexByKey.set(key, existingIndex));
    }
    return deduped;
  }

  private chatMessageIdentityKeys(message: ContractTypes.ChatMessageDto): string[] {
    const id = `${message.id ?? ''}`.trim();
    const clientId = `${message.clientId ?? ''}`.trim();
    return [
      id ? `id:${id}` : '',
      clientId ? `client:${clientId}` : ''
    ].filter(Boolean);
  }

  private mergeDuplicateChatMessages(
    existing: ContractTypes.ChatMessageDto,
    candidate: ContractTypes.ChatMessageDto
  ): ContractTypes.ChatMessageDto {
    const existingPending = existing.deliveryState === 'pending' || existing.deliveryState === 'timed-out';
    const candidatePending = candidate.deliveryState === 'pending' || candidate.deliveryState === 'timed-out';
    const preferred = candidatePending && !existingPending ? existing : candidate;
    const fallback = preferred === existing ? candidate : existing;
    const preferredReactions = preferred.reactions ?? [];
    const fallbackReactions = fallback.reactions ?? [];
    return {
      ...preferred,
      clientId: preferred.clientId || fallback.clientId,
      reactions: preferredReactions.length >= fallbackReactions.length ? preferredReactions : fallbackReactions,
      readBy: mergeChatReadAvatars(existing.readBy, candidate.readBy)
    };
  }

  private chatMessageAttachmentIdentity(message: ContractTypes.ChatMessageDto): string {
    return (message.attachments ?? [])
      .map(attachment => [
        `${attachment.id ?? ''}`.trim(),
        `${attachment.type ?? ''}`.trim(),
        `${attachment.title ?? ''}`.trim()
      ].join(':'))
      .join(',');
  }

  private handleLiveChatEvent(chat: ChatDTO, event: ContractTypes.ChatLiveEvent): void {
    if (event.type === 'reconnected') {
      this.clearRemoteTypingIndicators();
      void this.resyncChatThreadFromServer(chat);
      return;
    }
    if (event.type === 'typing') {
      this.applyTypingIndicator(event.typing);
      return;
    }
    if (event.type === 'read') {
      this.applyReadReceipt(event.read);
      return;
    }
    if (event.type === 'error') {
      this.markPendingMessageTimedOut(`${event.messageId ?? event.clientId ?? ''}`.trim());
      return;
    }
    if (event.type === 'ack') {
      if (event.message) {
        this.mergeIncomingChatMessage(event.message);
      }
      return;
    }

    if (event.type !== 'message') return;
    this.mergeIncomingChatMessage(event.message);
    if (!event.message.mine) {
      void this.markChatMessagesAsRead(chat, [event.message.id]);
    }
  }

  private applyTypingIndicator(indicator: ContractTypes.ChatTypingIndicator): void {
    const activeUserId = this.activeUserId();
    if (!indicator.userId || indicator.userId === activeUserId) {
      return;
    }
    const nextIndicators = this.typingIndicators.filter(item => item.userId !== indicator.userId);
    if (indicator.typing) {
      nextIndicators.push({ ...indicator });
      this.refreshRemoteTypingExpiry(indicator.userId);
    } else {
      this.clearRemoteTypingExpiry(indicator.userId);
    }
    this.typingIndicators = nextIndicators;
    this.cdr.markForCheck();
  }

  private applyReadReceipt(read: ContractTypes.ChatReadReceipt): void {
    if (!read.userId || read.userId === this.activeUserId()) {
      return;
    }
    const loadedMessageIds = new Set(this.messages.map(message => message.id));
    const matchedMessageIds = new Set((read.messageIds ?? []).filter(messageId => loadedMessageIds.has(messageId)));
    if (matchedMessageIds.size === 0) {
      return;
    }

    let changed = false;
    this.messages = this.messages.map(message => {
      if (!message.mine || !matchedMessageIds.has(message.id)) {
        return message;
      }
      if ((message.readBy ?? []).some(reader => reader.id === read.userId)) {
        return message;
      }
      changed = true;
      return {
        ...message,
        readBy: [
          ...(message.readBy ?? []),
          {
            id: read.userId,
            initials: read.userInitials,
            gender: read.userGender,
            imageUrl: read.userImageUrl ?? null
          }
        ]
      };
    });

    if (!changed) {
      return;
    }
    this.rebuildVisibleReadReceipts();
    const lastVisibleMessageId = this.latestVisibleReadMessageIdByReaderId[read.userId];
    if (lastVisibleMessageId) {
      this.flagFreshRead(lastVisibleMessageId, read.userId);
    }

    this.cdr.markForCheck();
  }

  private rebuildVisibleReadReceipts(): void {
    for (const key of Object.keys(this.latestVisibleReadMessageIdByReaderId)) {
      delete this.latestVisibleReadMessageIdByReaderId[key];
    }
    for (const key of Object.keys(this.visibleReadReceiptsByMessageId)) {
      delete this.visibleReadReceiptsByMessageId[key];
    }
    for (let index = this.messages.length - 1; index >= 0; index -= 1) {
      const message = this.messages[index];
      if (!message.mine) {
        continue;
      }
      for (const reader of message.readBy ?? []) {
        if (!reader.id) {
          continue;
        }
        this.latestVisibleReadMessageIdByReaderId[reader.id] = message.id;
      }
    }
    for (const message of this.messages) {
      if (!message.mine || (message.readBy?.length ?? 0) === 0) {
        continue;
      }
      const visibleReaders = (message.readBy ?? []).filter(reader => this.latestVisibleReadMessageIdByReaderId[reader.id] === message.id);
      if (visibleReaders.length > 0) {
        this.visibleReadReceiptsByMessageId[message.id] = visibleReaders;
      }
    }
  }

  private resetVisibleReadReceipts(): void {
    for (const key of Object.keys(this.latestVisibleReadMessageIdByReaderId)) {
      delete this.latestVisibleReadMessageIdByReaderId[key];
    }
    for (const key of Object.keys(this.visibleReadReceiptsByMessageId)) {
      delete this.visibleReadReceiptsByMessageId[key];
    }
  }

  private matchPendingMessageId(message: ContractTypes.ChatMessageDto): string | null {
    if (!message.mine) {
      return null;
    }
    const normalizedClientId = `${message.clientId ?? ''}`.trim();
    if (normalizedClientId) {
      const exactPendingMatch = this.messages.find(pendingMessage =>
        pendingMessage.mine
        && (pendingMessage.deliveryState === 'pending' || pendingMessage.deliveryState === 'timed-out')
        && `${pendingMessage.clientId ?? ''}`.trim() === normalizedClientId
      );
      if (exactPendingMatch) {
        return exactPendingMatch.id;
      }
    }
    let matchedId: string | null = null;
    let matchedDiff = Number.POSITIVE_INFINITY;
    const messageSentAtMs = UiDateUtils.toSortableDate(message.sentAtIso);

    for (const pendingMessage of this.messages) {
      if (
        !pendingMessage.mine
        || (pendingMessage.deliveryState !== 'pending' && pendingMessage.deliveryState !== 'timed-out')
        || pendingMessage.text !== message.text
      ) {
        continue;
      }
      const diffMs = Math.abs(UiDateUtils.toSortableDate(pendingMessage.sentAtIso) - messageSentAtMs);
      if (diffMs > this.pendingMessageMatchWindowMs || diffMs >= matchedDiff) {
        continue;
      }
      matchedId = pendingMessage.id;
      matchedDiff = diffMs;
    }

    return matchedId;
  }

  private replacePendingMessage(
    pendingMessageId: string,
    message: ContractTypes.ChatMessageDto,
    stickToEnd: boolean
  ): boolean {
    const pendingIndex = this.messages.findIndex(existingMessage => existingMessage.id === pendingMessageId);
    if (pendingIndex < 0) {
      return false;
    }

    this.clearPendingMessageTimeout(pendingMessageId);
    const pendingMessage = this.messages[pendingIndex];
    const pendingClientId = pendingMessage?.clientId;
    const hasQueuedReaction = this.queuedReactionByPendingMessageId.has(pendingMessageId);
    const queuedReactionEmoji = hasQueuedReaction
      ? (this.queuedReactionByPendingMessageId.get(pendingMessageId) ?? null)
      : null;
    const resolvedMessage = this.normalizeChatMessage(message);
    const normalizedMessage = resolvedMessage.mine
      ? {
          ...resolvedMessage,
          sender: pendingMessage?.sender ?? resolvedMessage.sender,
          senderAvatar: pendingMessage?.senderAvatar ?? resolvedMessage.senderAvatar
        }
      : resolvedMessage;
    const nextMessage: ContractTypes.ChatMessageDto = {
      ...normalizedMessage,
      id: `${normalizedMessage.id ?? ''}`.trim() || pendingMessageId,
      clientId: pendingClientId || normalizedMessage.clientId,
      reactions: hasQueuedReaction ? (pendingMessage?.reactions ?? []) : normalizedMessage.reactions,
      readBy: mergeChatReadAvatars(pendingMessage?.readBy, normalizedMessage.readBy),
      deliveryState: hasQueuedReaction ? 'pending' : normalizedMessage.deliveryState
    };
    let nextMessages = [...this.messages];
    const duplicateIndex = nextMessages.findIndex((existingMessage, index) => index !== pendingIndex && existingMessage.id === nextMessage.id);
    if (duplicateIndex >= 0) {
      nextMessages[duplicateIndex] = {
        ...nextMessage,
        readBy: mergeChatReadAvatars(nextMessages[duplicateIndex].readBy, nextMessage.readBy)
      };
      nextMessages = nextMessages.filter((_existingMessage, index) => index !== pendingIndex);
    } else {
      nextMessages[pendingIndex] = nextMessage;
    }

    this.messages = this.deduplicateChatMessages(nextMessages)
      .sort((first, second) => UiDateUtils.toSortableDate(second.sentAtIso) - UiDateUtils.toSortableDate(first.sentAtIso));
    this.rebuildVisibleReadReceipts();
    this.syncEventChatSummaryFromMessage(nextMessage);

    this.addMessageToVisibleThreadBottom(nextMessage.id, stickToEnd);

    this.cdr.markForCheck();
    if (hasQueuedReaction) {
      this.flushQueuedReactionForStoredMessage(pendingMessageId, nextMessage.id, queuedReactionEmoji);
    }
    return true;
  }

  private flushQueuedReactionForStoredMessage(
    pendingMessageId: string,
    storedMessageId: string,
    reactionEmoji: string | null
  ): void {
    this.queuedReactionByPendingMessageId.delete(pendingMessageId);
    const normalizedStoredMessageId = `${storedMessageId ?? ''}`.trim();
    if (!normalizedStoredMessageId) {
      return;
    }
    const session = this.session();
    if (!session) {
      this.clearPendingMessageState(normalizedStoredMessageId);
      return;
    }
    this.schedulePendingMessageTimeout(normalizedStoredMessageId);
    const mutationSequence = (this.reactionMutationSequenceByMessageId.get(normalizedStoredMessageId) ?? 0) + 1;
    this.reactionMutationSequenceByMessageId.set(normalizedStoredMessageId, mutationSequence);
    void this.chatsService.updateChatMessage(session.item, normalizedStoredMessageId, { reactionEmoji })
      .then(updated => {
        if (this.reactionMutationSequenceByMessageId.get(normalizedStoredMessageId) !== mutationSequence) {
          return;
        }
        if (updated) {
          this.clearPendingMessageTimeout(normalizedStoredMessageId);
          this.clearPendingMessageState(normalizedStoredMessageId);
        }
        this.reactionMutationSequenceByMessageId.delete(normalizedStoredMessageId);
      })
      .catch(() => {
        if (this.reactionMutationSequenceByMessageId.get(normalizedStoredMessageId) === mutationSequence) {
          this.reactionMutationSequenceByMessageId.delete(normalizedStoredMessageId);
        }
      });
  }

  private async resyncChatThreadFromServer(chat: ChatDTO): Promise<void> {
    const sessionKey = this.loadedSessionKey;
    if (!sessionKey) {
      return;
    }
    const shouldStickToEnd = this.isChatThreadNearEnd();

    try {
      const snapshot = await this.chatsService.loadChatMessagesResult(chat, {
        page: 0,
        pageSize: this.chatInitialLoadMessageCount,
        filters: { targetMessageId: this.session()?.request.targetMessageId }
      });
      if (this.loadedSessionKey !== sessionKey) {
        return;
      }
      
      // FIX: Instead of replacing everything, we merge and sort
      // This preserves the "history" the user has already loaded in the UI
      const mergedMessages = this.mergeServerSnapshotWithPendingMessages(snapshot.items);
    
      this.messages = mergedMessages
        .sort((first, second) => UiDateUtils.toSortableDate(second.sentAtIso) - UiDateUtils.toSortableDate(first.sentAtIso));

      this.rebuildVisibleReadReceipts();
      this.syncEventChatSummaryFromLatestMessage();

      if (shouldStickToEnd) {
        this.scheduleChatThreadScrollToEnd();
      }

      this.refreshVisibleChatThreadSurface();
      this.cdr.markForCheck();
    } catch {
      // Keep the current optimistic/live state if the reconnect snapshot fails.
    }
  }

  private mergeServerSnapshotWithPendingMessages(
    snapshot: readonly ContractTypes.ChatMessageDto[]
  ): ContractTypes.ChatMessageDto[] {
    const matchedPendingIds = new Set<string>();
    const snapshotMessages = snapshot.map(message => {
      const liveMessage = this.messages.find(existingMessage => this.isSameChatMessage(existingMessage, message));
      const messageWithLiveReadState = {
        ...message,
        readBy: mergeChatReadAvatars(liveMessage?.readBy, message.readBy)
      };
      const pendingId = this.matchPendingMessageId(messageWithLiveReadState);
      if (!pendingId) {
        return messageWithLiveReadState;
      }
      matchedPendingIds.add(pendingId);
      this.clearPendingMessageTimeout(pendingId);
      const pendingMessage = this.messages.find(existingMessage => existingMessage.id === pendingId);
      return this.normalizeChatMessage({
        ...messageWithLiveReadState,
        clientId: pendingMessage?.clientId,
        readBy: mergeChatReadAvatars(pendingMessage?.readBy, messageWithLiveReadState.readBy)
      });
    });
    const unresolvedPendingMessages = this.messages.filter(message =>
      (message.deliveryState === 'pending' || message.deliveryState === 'timed-out')
      && !matchedPendingIds.has(message.id)
    );

    return [...this.normalizeChatMessages(snapshotMessages), ...unresolvedPendingMessages];
  }

  private schedulePendingMessageTimeout(messageId: string): void {
    this.clearPendingMessageTimeout(messageId);
    this.pendingMessageTimeouts.set(messageId, setTimeout(() => {
      this.pendingMessageTimeouts.delete(messageId);
      this.markPendingMessageTimedOut(messageId);
    }, this.pendingMessageTimeoutMs));
  }

  private clearPendingMessageTimeout(messageId: string): void {
    const timer = this.pendingMessageTimeouts.get(messageId);
    if (!timer) {
      return;
    }
    clearTimeout(timer);
    this.pendingMessageTimeouts.delete(messageId);
  }

  private clearPendingMessageTimers(): void {
    for (const timer of this.pendingMessageTimeouts.values()) {
      clearTimeout(timer);
    }
    this.pendingMessageTimeouts.clear();
  }

  private markPendingMessageTimedOut(messageId: string): void {
    const pendingIndex = this.messages.findIndex(message => message.id === messageId && message.deliveryState === 'pending');
    if (pendingIndex < 0) {
      return;
    }
    const nextMessages = [...this.messages];
    nextMessages[pendingIndex] = {
      ...nextMessages[pendingIndex],
      deliveryState: 'timed-out'
    };
    this.messages = nextMessages;
    
    this.refreshVisibleChatThreadSurface();

    this.cdr.markForCheck();
  }

  private clearPendingMessageState(messageId: string): void {
    const normalizedMessageId = `${messageId ?? ''}`.trim();
    if (!normalizedMessageId) {
      return;
    }
    let changed = false;
    this.messages = this.messages.map(message => {
      if (message.id !== normalizedMessageId || message.deliveryState !== 'pending') {
        return message;
      }
      changed = true;
      return {
        ...message,
        deliveryState: undefined
      };
    });
    if (!changed) {
      return;
    }
    this.refreshVisibleChatThreadSurface();
    this.cdr.markForCheck();
  }

  private refreshVisibleChatThreadSurface(): void {
    const previousTotal = this.visibleChatThreadTotal;
    const nextTotal = this.messages.length;
    this.visibleChatThreadTotal = nextTotal;
    if (this.chatThreadKnownTotal > previousTotal && nextTotal > previousTotal) {
      this.chatThreadKnownTotal += nextTotal - previousTotal;
    }
    const visibleTotal = this.chatThreadVisibleTotal();
    const smartList = this.chatThreadSmartList;
    if (!smartList) {
      this.chatThreadRevision++;
      this.syncChatThreadQuery();
      return;
    }

    const latestMessageById = new Map(this.messages.map(message => [message.id, message] as const));
    const currentVisibleItems = smartList.itemsSnapshot()
      .map(message => latestMessageById.get(message.id) ?? message)
      .filter(message => latestMessageById.has(message.id));
    if (currentVisibleItems.length === 0) {
      const nextVisibleCount = Math.min(nextTotal, this.chatInitialLoadMessageCount);
      if (nextVisibleCount === 0) {
        smartList.replaceVisibleItems([], { total: 0 });
        return;
      }
      smartList.replaceVisibleItems(
        this.messages.slice(0, nextVisibleCount),
        { total: visibleTotal }
      );
      return;
    }

    const addedCount = Math.max(0, nextTotal - previousTotal);
    const visibleMessageIds = new Set(currentVisibleItems.map(message => message.id));
    const addedBottomItems = addedCount > 0
      ? this.messages.filter(message => !visibleMessageIds.has(message.id)).slice(0, addedCount)
      : [];
    const nextVisibleItems = addedBottomItems.length > 0
      ? [...addedBottomItems, ...currentVisibleItems]
      : currentVisibleItems;
    if (nextVisibleItems.length === 0) {
      smartList.replaceVisibleItems([], { total: 0 });
      return;
    }
    smartList.replaceVisibleItems(
      nextVisibleItems,
      { total: visibleTotal }
    );
  }

  private addMessageToVisibleThreadBottom(messageId: string, stickToEnd: boolean): void {
    const normalizedMessageId = `${messageId ?? ''}`.trim();
    const smartList = this.chatThreadSmartList;
    if (!smartList) {
      this.chatThreadRevision++;
      this.syncChatThreadQuery();
      return;
    }

    const latestMessageById = new Map(this.messages.map(message => [message.id, message] as const));
    const currentVisibleItems = smartList.itemsSnapshot()
      .map(message => latestMessageById.get(message.id) ?? message)
      .filter(message => latestMessageById.has(message.id));
    const bottomMessage = normalizedMessageId ? latestMessageById.get(normalizedMessageId) : null;
    const nextVisibleItems = bottomMessage && !currentVisibleItems.some(message => message.id === bottomMessage.id)
      ? [bottomMessage, ...currentVisibleItems]
      : currentVisibleItems;

    smartList.replaceVisibleItems(nextVisibleItems, {
      total: this.chatThreadVisibleTotal()
    });
    this.visibleChatThreadTotal = this.messages.length;

    if (stickToEnd) {
      this.scheduleChatThreadScrollToEnd();
    }
  }

  private flagFreshMessage(messageId: string): void {
    if (!messageId) {
      return;
    }
    this.freshMessageIds.add(messageId);
    setTimeout(() => {
      this.freshMessageIds.delete(messageId);
      this.cdr.markForCheck();
    }, this.chatTransientFxMs);
  }

  private flagFreshRead(messageId: string, readerId: string): void {
    const key = `${messageId}:${readerId}`;
    this.freshReadKeys.add(key);
    setTimeout(() => {
      this.freshReadKeys.delete(key);
      this.cdr.markForCheck();
    }, this.chatTransientFxMs);
  }

  private clearTransientMessageState(): void {
    this.freshMessageIds.clear();
    this.freshReadKeys.clear();
  }

  private activeUserId(): string {
    return this.session()?.item.ownerUserId?.trim() || this.userProfileStore.activeUserId().trim();
  }

  private applyLoadedChatReadReceipt(
    chat: ChatDTO,
    page: PageResult<ContractTypes.ChatMessageDto, ChatThreadPageContext>
  ): void {
    const read = page.context?.readReceipt ?? null;
    if (read) {
      this.applyOwnReadReceiptToActivityRow(chat, read);
    }
  }

  private async markChatMessagesAsRead(chat: ChatDTO, messageIds: readonly string[]): Promise<void> {
    const read = await this.chatsService.markChatRead(chat, messageIds).catch(() => null);
    if (read) {
      this.applyOwnReadReceiptToActivityRow(chat, read);
    }
  }

  private syncEventChatSummaryFromLatestMessage(): void {
    const latestMessage = this.messages[0];
    if (!latestMessage) {
      return;
    }
    this.syncEventChatSummaryFromMessage(latestMessage);
  }

  private syncEventChatSummaryFromMessage(message: ContractTypes.ChatMessageDto): void {
    const session = this.session();
    if (!session) {
      return;
    }
    if (message.deliveryState === 'pending' || message.deliveryState === 'timed-out') {
      return;
    }
    const nextLastMessage = `${message.text ?? ''}`.trim() || this.chatAttachmentSummary(message);
    const nextDateIso = `${message.sentAtIso ?? ''}`.trim();
    const nextLastSenderId = this.resolveChatMessageSenderId(message, session.item.lastSenderId);
    if (!nextLastMessage && !nextDateIso && !nextLastSenderId) {
      return;
    }
    this.activitiesStore.emitEventChatRowPatch({
      chatId: session.item.id,
      ownerId: session.item.ownerId ?? null,
      channelType: session.item.channelType ?? null,
      lastMessage: nextLastMessage || undefined,
      lastSenderId: nextLastSenderId || undefined,
      dateIso: nextDateIso || undefined
    });
  }

  private applyOwnReadReceiptToActivityRow(
    chat: ChatDTO,
    read: ContractTypes.ChatReadReceipt
  ): void {
    const activeUserId = this.activeUserId();
    if (!read.userId || read.userId !== activeUserId) {
      return;
    }
    if (read.unread === undefined || read.unread === null) {
      return;
    }
    const previousUnread = this.currentChatUnread(chat);
    const nextUnread = this.normalizeUnreadCounter(read.unread);
    const unreadDelta = nextUnread - previousUnread;
    this.activitiesStore.emitEventChatRowPatch({
      chatId: chat.id,
      ownerId: chat.ownerId ?? null,
      channelType: chat.channelType ?? null,
      unread: nextUnread,
      unreadDelta
    });
    this.patchCurrentEventChatHeader(header =>
      `${header.chatId ?? ''}`.trim() === `${chat.id ?? ''}`.trim()
        ? { ...header, unread: nextUnread }
        : header
    );
  }

  private currentChatUnread(chat: ChatDTO): number {
    const normalizedChatId = `${chat.id ?? ''}`.trim();
    const sessionItem = this.session()?.item ?? null;
    if (normalizedChatId && `${sessionItem?.id ?? ''}`.trim() === normalizedChatId) {
      return this.normalizeUnreadCounter(sessionItem?.unread);
    }
    return this.normalizeUnreadCounter(chat.unread);
  }

  private normalizeUnreadCounter(value: unknown): number {
    const count = Number(value);
    return Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  }

  private resolveChatMessageSenderId(
    message: ContractTypes.ChatMessageDto,
    fallbackSenderId: string
  ): string {
    if (message.mine) {
      return this.activeUserId() || fallbackSenderId;
    }
    const senderId = `${message.senderAvatar?.id ?? ''}`.trim();
    return senderId || fallbackSenderId;
  }

  private normalizeChatMessages(
    messages: readonly ContractTypes.ChatMessageDto[]
  ): ContractTypes.ChatMessageDto[] {
    return messages.map((message, index) => this.normalizeChatMessage(message, index));
  }

  private normalizeChatMessage(
    message: ContractTypes.ChatMessageDto,
    fallbackIndex: number | null = null
  ): ContractTypes.ChatMessageDto {
    const normalizedMessage = this.withResolvedChatMessageId(message, fallbackIndex);
    if (normalizedMessage.deletedAtIso) {
      return {
        ...normalizedMessage,
        text: '',
        readBy: [],
        reactions: [],
        attachments: [],
        replyTo: null,
        editedAtIso: null,
        pinnedAtIso: null,
        pinnedByUserId: null
      };
    }
    if (!normalizedMessage.mine) {
      return normalizedMessage;
    }
    const senderPresentation = this.resolveOptimisticSenderPresentation(normalizedMessage.senderAvatar?.id || this.activeUserId());
    const senderAvatar = normalizedMessage.senderAvatar;
    return {
      ...normalizedMessage,
      sender: senderPresentation.sender,
      senderAvatar: {
        id: `${senderAvatar?.id ?? ''}`.trim() || senderPresentation.senderAvatar.id,
        initials: `${senderAvatar?.initials ?? ''}`.trim() || senderPresentation.senderAvatar.initials,
        gender: senderAvatar?.gender ?? senderPresentation.senderAvatar.gender,
        imageUrl: senderAvatar?.imageUrl ?? senderPresentation.senderAvatar.imageUrl ?? null
      }
    };
  }

  private withResolvedChatMessageId(
    message: ContractTypes.ChatMessageDto,
    _fallbackIndex: number | null
  ): ContractTypes.ChatMessageDto {
    const messageId = `${message.id ?? ''}`.trim();
    if (messageId) {
      return messageId === message.id ? message : { ...message, id: messageId };
    }
    const attachmentKey = (message.attachments ?? [])
      .map(attachment => [
        `${attachment.id ?? ''}`.trim(),
        `${attachment.type ?? ''}`.trim(),
        `${attachment.title ?? ''}`.trim()
      ].join(':'))
      .join(',');
    const seed = [
      `${this.session()?.item.id ?? ''}`.trim(),
      `${message.senderAvatar?.id ?? ''}`.trim(),
      `${message.sentAtIso ?? ''}`.trim(),
      `${message.text ?? ''}`.trim(),
      attachmentKey
    ].join('|');
    return {
      ...message,
      id: `chat-message:${AppUtils.hashText(seed)}`
    };
  }

  protected chatAttachmentSummary(message: ContractTypes.ChatMessageDto): string {
    const firstAttachment = message.attachments?.[0];
    if (!firstAttachment) {
      return '';
    }
    switch (firstAttachment.type) {
      case 'image':
        return 'Sent an image';
      case 'event':
        return this.attachmentReferenceLabel(firstAttachment, 'Event');
      case 'asset':
        return this.attachmentReferenceLabel(firstAttachment, 'Asset');
      case 'poll':
        return 'Created a poll';
      case 'voice':
        return 'Sent a voice clip';
      default:
        return firstAttachment.title || 'Shared a link';
    }
  }

  private resolveOptimisticSenderPresentation(
    activeUserId: string
  ): Pick<ContractTypes.ChatMessageDto, 'sender' | 'senderAvatar'> {
    const activeUser = this.userProfileStore.activeUserProfile() ?? (activeUserId ? this.userProfileStore.getUserProfile(activeUserId) : null);
    const initials = activeUser?.initials?.trim()
      || AppUtils.initialsFromText(activeUser?.name ?? 'Me');
    return {
      sender: 'You',
      senderAvatar: {
        id: activeUser?.id?.trim() || activeUserId || 'self',
        initials: initials || 'ME',
        gender: activeUser?.gender ?? 'man',
        imageUrl: AppUtils.mediaImageVariantUrl(activeUser?.images?.map(image => image.trim()).find(Boolean), 'small') || null
      }
    };
  }

  private refreshRemoteTypingExpiry(userId: string): void {
    this.clearRemoteTypingExpiry(userId);
    this.remoteTypingExpiryByUserId[userId] = setTimeout(() => {
      this.typingIndicators = this.typingIndicators.filter(item => item.userId !== userId);
      this.remoteTypingExpiryByUserId[userId] = null;
      this.cdr.markForCheck();
    }, this.chatTypingRemoteTtlMs);
  }

  private clearRemoteTypingExpiry(userId: string): void {
    const existing = this.remoteTypingExpiryByUserId[userId];
    if (!existing) {
      return;
    }
    clearTimeout(existing);
    this.remoteTypingExpiryByUserId[userId] = null;
  }

  private clearRemoteTypingIndicators(): void {
    for (const [userId, timer] of Object.entries(this.remoteTypingExpiryByUserId)) {
      if (timer) {
        clearTimeout(timer);
      }
      this.remoteTypingExpiryByUserId[userId] = null;
    }
    this.typingIndicators = [];
  }

  private clearTypingIdleTimer(): void {
    if (!this.typingIdleTimer) {
      return;
    }
    clearTimeout(this.typingIdleTimer);
    this.typingIdleTimer = null;
  }

  private stopLocalTyping(): void {
    this.clearTypingIdleTimer();
    if (!this.localTypingActive) {
      return;
    }
    this.localTypingActive = false;
    const session = this.session();
    if (session) {
      void this.chatsService.sendChatTyping(session.item, false);
    }
  }

  private closeTransientMessageUi(options: { keepEditing?: boolean } = {}): void {
    this.chatThreadSmartList?.closeMenu();
    if (this.voiceComposerOpen) {
      this.resetVoiceRecorder();
    }
    if (this.pollComposerOpen) {
      this.closePollComposer();
    }
    this.selectedMessageId = '';
    this.selectedMessageToolsDown = false;
    this.quickReactionMessageId = '';
    this.quickReactionOpenDown = false;
    this.reactionDetailsMessageId = '';
    this.closePollVoteDialog();
    if (!options.keepEditing) {
      this.editingMessageId = '';
    }
  }

  private blurEventTarget(event?: Event): void {
    const target = event?.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : event?.target instanceof HTMLElement
        ? event.target
        : null;
    target?.blur();
  }

  private async finalizeVoiceRecording(): Promise<void> {
    this.clearVoiceRecorderTimer();
    this.stopVoiceRecorderStream();
    const blob = new Blob(this.voiceRecorderChunks, { type: this.voiceClipMimeType || 'audio/webm' });
    this.voiceClipSizeBytes = blob.size;
    this.voiceClipDataUrl = blob.size > 0 ? await this.blobToDataUrl(blob) : '';
    this.voiceRecordingState = this.voiceClipDataUrl ? 'recorded' : 'idle';
    this.voiceRecorder = null;
    this.voiceRecorderChunks = [];
    if (!this.voiceClipDataUrl) {
      this.voiceRecorderError = 'No audio was recorded.';
    }
    this.cdr.markForCheck();
  }

  private resetVoiceRecorder(options: { keepOpen?: boolean; keepError?: boolean } = {}): void {
    this.clearVoiceRecorderTimer();
    const recorder = this.voiceRecorder;
    this.voiceRecorder = null;
    if (recorder?.state === 'recording') {
      recorder.onstop = null;
      recorder.stop();
    }
    this.stopVoiceRecorderStream();
    this.voiceRecorderChunks = [];
    this.voiceRecordingState = 'idle';
    this.voiceRecorderSeconds = 0;
    if (!options.keepError) {
      this.voiceRecorderError = '';
    }
    this.voiceClipDataUrl = '';
    this.voiceClipMimeType = '';
    this.voiceClipSizeBytes = 0;
    this.voiceComposerOpen = options.keepOpen === true;
  }

  private clearVoiceRecorderTimer(): void {
    if (!this.voiceRecorderTimer) {
      return;
    }
    clearInterval(this.voiceRecorderTimer);
    this.voiceRecorderTimer = null;
  }

  private stopVoiceRecorderStream(): void {
    this.voiceRecorderStream?.getTracks().forEach(track => track.stop());
    this.voiceRecorderStream = null;
  }

  private preferredVoiceRecorderOptions(): MediaRecorderOptions | undefined {
    const candidates = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
    const mimeType = candidates.find(candidate => {
      try {
        return MediaRecorder.isTypeSupported(candidate);
      } catch {
        return false;
      }
    });
    return mimeType ? { mimeType } : undefined;
  }

  private blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(`${reader.result ?? ''}`);
      reader.onerror = () => reject(reader.error ?? new Error('Unable to read voice clip.'));
      reader.readAsDataURL(blob);
    });
  }

  protected formatVoiceDuration(seconds: number): string {
    const safeSeconds = Math.max(0, Math.floor(seconds));
    const minutes = Math.floor(safeSeconds / 60);
    const remainder = safeSeconds % 60;
    return `${minutes}:${remainder.toString().padStart(2, '0')}`;
  }

  private bindChatThreadScrollDismissListener(): void {
    const scrollElement = this.chatThreadSmartList?.scrollElement() ?? null;
    if (!scrollElement || scrollElement === this.chatThreadScrollDismissElement) {
      return;
    }
    this.clearChatThreadScrollDismissListener();
    this.chatThreadScrollDismissElement = scrollElement;
    scrollElement.addEventListener('scroll', this.dismissMessageUiOnChatScroll, { passive: true });
  }

  private clearChatThreadScrollDismissListener(): void {
    this.chatThreadScrollDismissElement?.removeEventListener('scroll', this.dismissMessageUiOnChatScroll);
    this.chatThreadScrollDismissElement = null;
  }

  private isMobileInputMode(): boolean {
    if (typeof window === 'undefined') {
      return false;
    }
    return window.matchMedia('(hover: none), (pointer: coarse), (max-width: 760px)').matches;
  }

  private focusComposerSoon(): void {
    setTimeout(() => {
      this.messageTextarea?.nativeElement.focus();
    }, 0);
  }

  private resizeComposerTextareaSoon(): void {
    setTimeout(() => this.resizeComposerTextarea(), 0);
  }

  private chatDayLabel(value: Date): string {
    if (Number.isNaN(value.getTime())) {
      return 'Unknown day';
    }
    const day = UiDateUtils.dateOnly(value);
    const current = UiDateUtils.dateOnly(new Date());
    if (UiDateUtils.toIsoDate(day) === UiDateUtils.toIsoDate(current)) {
      return 'Today';
    }
    const yesterday = UiDateUtils.addDays(current, -1);
    if (UiDateUtils.toIsoDate(day) === UiDateUtils.toIsoDate(yesterday)) {
      return 'Yesterday';
    }
    return day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  }

  private syncSelectedChatHeader(chat: ChatDTO | null): void {
    if (!chat) {
      this.chatHeaderContext = null;
      this.selectedChatNavigationState = null;
      this.resolvedChatEventRecord = null;
      this.resolvedChatEventRecordKey = '';
      this.resolvedChatResourceState = null;
      this.resolvedChatResourceStateKey = '';
      this.resolvedChatGroupSnapshot = null;
      this.resolvedChatGroupSnapshotKey = '';
      return;
    }
    this.selectedChatNavigationState = this.buildSelectedChatNavigationState(chat);
    this.chatHeaderContext = this.buildSelectedChatHeaderContext(
      chat,
      this.selectedChatNavigationState
    );
  }

  private buildSelectedChatHeaderContext(
    chat: ChatDTO,
    state: SelectedChatNavigationState | null,
    loadedContext: AppUiTypes.PopupHeaderContext | null = null
  ): AppUiTypes.PopupHeaderContext {
    const baseContext = loadedContext
      ? this.clonePopupHeaderContext(loadedContext)
      : ChatPopupHeaderContextConverter.convert(chat, { includeThumbs: true });
    const controls = [...(baseContext.controls ?? []).map(control => ({ ...control }))];
    if (chat.channelType === 'appSupport') {
      if (this.canShareWorkspaceWithSupport()) {
        controls.push(this.buildAppSupportChatContextControl());
      }
    } else if (!this.isServiceChat() && !this.isBlockedSupportChat()) {
      controls.push(this.buildSelectedChatContextControl(chat, state));
    }
    return {
      ...baseContext,
      title: state?.channelType === 'groupSubEvent'
        ? this.selectedChatGroupDisplayLabel(chat, state)
        : baseContext.title,
      controls
    };
  }

  private clonePopupHeaderContext(context: AppUiTypes.PopupHeaderContext): AppUiTypes.PopupHeaderContext {
    return {
      ...context,
      titleBadge: context.titleBadge ? { ...context.titleBadge } : null,
      controls: (context.controls ?? []).map(control => ({
        ...control,
        badge: control.badge ? { ...control.badge } : null,
        lookup: control.lookup ? { ...control.lookup } : null,
        visual: control.visual?.kind === 'thumbStack'
          ? {
              ...control.visual,
              thumbs: control.visual.thumbs.map(thumb => ({ ...thumb }))
            }
          : control.visual
            ? { ...control.visual }
            : null,
        menu: control.menu
          ? {
              ...control.menu,
              groups: control.menu.groups.map(group => ({
                ...group,
                controls: group.controls.map(menuControl => ({
                  ...menuControl,
                  badge: menuControl.badge ? { ...menuControl.badge } : null,
                  lookup: menuControl.lookup ? { ...menuControl.lookup } : null,
                  visual: menuControl.visual ? { ...menuControl.visual } : null
                }))
              }))
            }
          : null
      }))
    };
  }

  private buildSelectedChatContextControl(
    chat: ChatDTO,
    state: SelectedChatNavigationState | null
  ): AppUiTypes.PopupHeaderControl {
    const primaryControl = this.buildSelectedChatPrimaryControl(chat, state);
    const menu = state ? this.buildSelectedChatControlMenu(state, primaryControl) : null;
    return {
      ...primaryControl,
      id: 'chat-context',
      menu
    };
  }

  private buildAppSupportChatContextControl(): AppUiTypes.PopupHeaderControl {
    return {
      id: 'chat-context',
      label: this.i18n.translate('app.support'),
      summary: this.i18n.translate('event.chat.support.share.workspace'),
      visual: { kind: 'icon', icon: 'admin_panel_settings' },
      menu: {
        title: this.i18n.translate('app.support'),
        groups: [{
          id: 'support',
          controls: [{
            id: 'app-support-share-workspace',
            label: this.i18n.translate(
              'event.chat.support.share.workspace'
            ),
            summary: this.i18n.translate(
              'event.chat.support.share.workspace.summary'
            ),
            visual: { kind: 'icon', icon: 'vpn_key' },
            lookup: {
              type: 'adminHelp',
              id: 'current'
            }
          }]
        }]
      }
    };
  }

  private buildSelectedChatPrimaryControl(
    chat: ChatDTO,
    state: SelectedChatNavigationState | null
  ): AppUiTypes.PopupHeaderControl {
    const channelType = state?.channelType ?? this.chatChannelType(chat);
    const label = channelType === 'case' ? 'case.action.view' : channelType === 'groupSubEvent'
      ? this.selectedChatGroupDisplayLabel(chat, state)
      : channelType === 'optionalSubEvent'
        ? (state?.subEvent?.name ?? 'Sub-event')
        : 'View Event';
    const icon = channelType === 'case' ? 'view_kanban' : channelType === 'groupSubEvent'
      ? 'groups'
      : channelType === 'optionalSubEvent'
        ? 'event_available'
        : 'event';
    const badgeValue = this.selectedChatActionBadgeCount(chat, state);
    return {
      id: 'chat-primary',
      label,
      visual: { kind: 'icon', icon },
      badge: badgeValue > 0 ? { value: badgeValue, tone: 'danger' } : null,
      lookup: {
        type: 'chatPrimary',
        id: `${state?.eventId ?? this.chatOwnerParts(chat).eventId ?? chat.id}`.trim()
      }
    };
  }

  private buildSelectedChatControlMenu(
    state: SelectedChatNavigationState,
    primaryControl: AppUiTypes.PopupHeaderControl
  ): AppUiTypes.PopupHeaderControlMenu | null {
    if (!state.subEvent || (state.channelType !== 'optionalSubEvent' && state.channelType !== 'groupSubEvent')) {
      return null;
    }
    const assetControls = AppConstants.ASSET_TYPES
      .map(type => this.buildResourceControl(state.subEvent as ContractTypes.SubEventDTO, state, type));
    return {
      title: primaryControl.label || state.subEvent.name,
      groups: [
        {
          id: 'primary',
          controls: [{ ...primaryControl }]
        },
        {
          id: 'members',
          controls: [this.buildResourceControl(state.subEvent, state, 'Members')]
        },
        {
          id: 'assets',
          label: 'stats.domain.assets',
          controls: assetControls
        }
      ]
    };
  }

  private buildResourceControl(
    subEvent: ContractTypes.SubEventDTO,
    state: SelectedChatNavigationState,
    type: SelectedChatResourceType
  ): AppUiTypes.PopupHeaderControl {
    const metricsBucket = this.chatMetricsBucket(state.metrics, type);
    const pending = metricsBucket
      ? this.chatCountValue(metricsBucket.pending)
      : this.resourcePendingCount(subEvent, state, type);
    return {
      id: `chat-resource-${type.toLowerCase()}`,
      label: this.resourceTypeLabel(type),
      summary: metricsBucket
        ? this.chatMetricsBucketSummary(metricsBucket)
        : this.resourceSummary(subEvent, state, type),
      visual: { kind: 'icon', icon: this.resourceTypeIcon(type) },
      badge: pending > 0 ? { value: pending, tone: 'danger' } : null,
      lookup: {
        type: 'chatResource',
        id: type
      }
    };
  }

  private buildSelectedChatNavigationState(chat: ChatDTO): SelectedChatNavigationState | null {
    const ownerParts = this.chatOwnerParts(chat);
    const navigationContext = chat.navigationContext ?? null;
    const eventId = navigationContext?.eventId ?? ownerParts.eventId;
    const eventRecord = this.resolveSelectedChatEventRecord(chat);
    const rawSubEvent = this.resolveSelectedChatSubEvent(chat, eventRecord);
    const resourceState = rawSubEvent && eventId
      ? this.resolveSelectedChatResourceState(eventId, rawSubEvent.id)
      : null;
    const assetCardsByType = ActivityResourceBuilder.cloneFallbackAssetCardsByType(
      resourceState?.fallbackAssetCardsByType
    );
    const assetCards = this.flattenAssetCards(assetCardsByType);
    const subEvent = rawSubEvent
      ? this.syncSubEventResourceCounts(this.cloneSubEvent(rawSubEvent), resourceState, assetCards)
      : null;
    const metricsSubEvent = subEvent ? this.applyChatMetricsToSubEvent(subEvent, chat.metrics) : null;
    const resourceRange = ActivityResourceBuilder.chatResourceDateRange(chat);
    return {
      channelType: this.chatChannelType(chat),
      eventId: (eventRecord?.id ?? navigationContext?.eventId ?? eventId) || null,
      eventTarget: eventRecord
        ? this.eventEditorTargetForRecord(eventRecord)
        : navigationContext?.eventTarget ?? 'events',
      eventTitle: eventRecord?.title ?? navigationContext?.eventTitle ?? chat.title ?? null,
      eventPendingMembers: this.chatMetricCount(
        navigationContext?.eventPendingMembers ?? eventRecord?.pendingMembers
      ),
      resourceStartAtIso: resourceRange?.startAtIso ?? null,
      resourceEndAtIso: resourceRange?.endAtIso ?? null,
      subEvent: metricsSubEvent,
      group: this.applyChatMetricsToGroup(
        this.resolveSelectedChatGroup(chat, metricsSubEvent, (eventRecord?.id ?? eventId) || null),
        chat.metrics
      ),
      assetAssignmentIds: ActivityResourceBuilder.cloneAssetAssignmentIds(resourceState?.assetAssignmentIds),
      assetCardsByType,
      metrics: chat.metrics ?? null
    };
  }

  private applyChatMetricsToSubEvent(
    subEvent: ContractTypes.SubEventDTO,
    metrics: ContractTypes.ChatMetricsDTO | null | undefined
  ): ContractTypes.SubEventDTO {
    if (!metrics) {
      return subEvent;
    }
    return {
      ...subEvent,
      membersAccepted: metrics.members?.accepted ?? subEvent.membersAccepted,
      membersPending: metrics.members?.pending ?? subEvent.membersPending,
      capacityMin: metrics.members?.capacityMin ?? subEvent.capacityMin,
      capacityMax: metrics.members?.capacityMax ?? subEvent.capacityMax,
      carsAccepted: metrics.transport?.accepted ?? subEvent.carsAccepted,
      carsPending: metrics.transport?.pending ?? subEvent.carsPending,
      carsCapacityMin: metrics.transport?.capacityMin ?? subEvent.carsCapacityMin,
      carsCapacityMax: metrics.transport?.capacityMax ?? subEvent.carsCapacityMax,
      accommodationAccepted: metrics.accommodation?.accepted ?? subEvent.accommodationAccepted,
      accommodationPending: metrics.accommodation?.pending ?? subEvent.accommodationPending,
      accommodationCapacityMin: metrics.accommodation?.capacityMin ?? subEvent.accommodationCapacityMin,
      accommodationCapacityMax: metrics.accommodation?.capacityMax ?? subEvent.accommodationCapacityMax,
      suppliesAccepted: metrics.supplies?.accepted ?? subEvent.suppliesAccepted,
      suppliesPending: metrics.supplies?.pending ?? subEvent.suppliesPending,
      suppliesCapacityMin: metrics.supplies?.capacityMin ?? subEvent.suppliesCapacityMin,
      suppliesCapacityMax: metrics.supplies?.capacityMax ?? subEvent.suppliesCapacityMax,
      groupsCount: metrics.groupsCount ?? subEvent.groupsCount
    };
  }

  private applyChatMetricsToGroup(
    group: SelectedChatGroupState | null,
    metrics: ContractTypes.ChatMetricsDTO | null | undefined
  ): SelectedChatGroupState | null {
    if (!group || !metrics?.members) {
      return group;
    }
    return {
      ...group,
      accepted: metrics.members.accepted,
      pending: metrics.members.pending,
      capacityMin: metrics.members.capacityMin,
      capacityMax: metrics.members.capacityMax
    };
  }

  private selectedChatEventRecord(eventId: string): ActivityEventRecord | null {
    const normalizedEventId = `${eventId ?? ''}`.trim();
    if (!normalizedEventId) {
      return null;
    }
    if (this.resolvedChatEventRecordKey === normalizedEventId) {
      return this.resolvedChatEventRecord;
    }
    return this.eventsService.peekKnownRecordById(this.activeUserId(), normalizedEventId);
  }

  private selectedChatEventEditorTarget(
    record: ActivityEventRecord | null,
    state: SelectedChatNavigationState | null
  ): ContractTypes.EventEditorTarget {
    return record
      ? this.eventEditorTargetForRecord(record)
      : state?.eventTarget ?? 'events';
  }

  private canEditSelectedChatEvent(
    record: ActivityEventRecord | null,
    state: SelectedChatNavigationState | null
  ): boolean {
    return this.selectedChatEventEditorAction(record, state) !== 'view';
  }

  private selectedChatEventEditorAction(
    record: ActivityEventRecord | null,
    state: SelectedChatNavigationState | null
  ): ActivityEventEditorAction {
    const subject = this.selectedChatEventMenuSubject(record, state);
    return ActivityEventInfoCardMenuConverter.eventEditorAction(subject, {
      activeUserId: this.activeUserId()
    });
  }

  private selectedChatEventMenuSubject(
    record: ActivityEventRecord | null,
    state: SelectedChatNavigationState | null
  ): ActivityEventInfoCardMenuSubject | null {
    const eventId = `${record?.id ?? state?.eventId ?? this.selectedChatOwnerParts().eventId}`.trim();
    if (!eventId) {
      return null;
    }
    return {
      menu: 'activity-event-card',
      id: eventId,
      status: record?.status ?? null,
      ownerUserId: record?.creatorUserId ?? null,
      adminIds: [...(record?.adminIds ?? [])],
      acceptedMemberUserIds: [...(record?.acceptedMemberUserIds ?? [])],
      pendingMemberUserIds: [...(record?.pendingMemberUserIds ?? [])],
      invitedMemberUserIds: [...(record?.invitedMemberUserIds ?? [])],
      pendingRequestMemberUserIds: [...(record?.pendingRequestMemberUserIds ?? [])],
      activity: record?.activity ?? 0,
      eventScope: record?.type ?? null
    };
  }

  private eventEditorTargetForRecord(record: Pick<ActivityEventRecord, 'type' | 'creatorUserId' | 'adminIds'>): ContractTypes.EventEditorTarget {
    const activeUserId = this.activeUserId().trim();
    if (
      record.type === 'hosting'
      || (!!activeUserId && record.creatorUserId === activeUserId)
      || (record.adminIds ?? []).includes(activeUserId)
    ) {
      return 'hosting';
    }
    return 'events';
  }

  private chatChannelType(chat: ChatDTO): ContractTypes.ChatChannelType {
    const channelType = `${chat.channelType ?? ''}`.trim();
    if (
      channelType === 'general'
      || channelType === 'contact'
      || channelType === 'groupSupport'
      || channelType === 'mainEvent'
      || channelType === 'optionalSubEvent'
      || channelType === 'groupSubEvent'
      || channelType === 'serviceEvent'
      || channelType === 'appSupport'
      || channelType === 'supportCase'
      || channelType === 'campaign' || channelType === 'case'
    ) {
      return channelType;
    }
    if (chat.serviceContext === 'event' || chat.serviceContext === 'asset' || chat.serviceContext === 'notification') {
      return 'serviceEvent';
    }
    const ownerParts = this.splitChatOwnerId(chat.ownerId);
    if (ownerParts.length >= 3) {
      return 'groupSubEvent';
    }
    if (ownerParts.length === 2) {
      return 'optionalSubEvent';
    }
    return ownerParts.length === 1 ? 'mainEvent' : 'general';
  }

  private chatOwnerParts(chat: ChatDTO | null | undefined): ChatOwnerParts {
    const ownerId = `${chat?.ownerId ?? ''}`.trim();
    if (!chat || !ownerId) {
      return { ownerId, eventId: '', subEventId: '', groupId: '' };
    }
    const channelType = this.chatChannelType(chat);
    const parts = this.splitChatOwnerId(ownerId);
    if (channelType === 'groupSubEvent') {
      return {
        ownerId,
        eventId: `${chat.eventId ?? parts[0] ?? ''}`.trim(),
        subEventId: `${chat.subEventId ?? parts[1] ?? ''}`.trim(),
        groupId: `${chat.groupId ?? parts.slice(2).join(':')}`.trim()
      };
    }
    if (channelType === 'optionalSubEvent') {
      return {
        ownerId,
        eventId: `${chat.eventId ?? parts[0] ?? ''}`.trim(),
        subEventId: `${chat.subEventId ?? parts.slice(1).join(':')}`.trim(),
        groupId: ''
      };
    }
    if (channelType === 'mainEvent' || channelType === 'serviceEvent') {
      return { ownerId, eventId: `${chat.eventId ?? ownerId}`.trim(), subEventId: '', groupId: '' };
    }
    return { ownerId, eventId: '', subEventId: '', groupId: '' };
  }

  private selectedChatOwnerParts(chat: ChatDTO | null | undefined = this.session()?.item ?? null): ChatOwnerParts {
    return this.chatOwnerParts(chat);
  }

  private splitChatOwnerId(ownerId: string | null | undefined): string[] {
    return `${ownerId ?? ''}`
      .split(':')
      .map(part => part.trim())
      .filter(Boolean);
  }

  private resolveSelectedChatEventRecord(chat: ChatDTO): ActivityEventRecord | null {
    const eventId = this.chatOwnerParts(chat).eventId;
    if (!eventId) {
      return null;
    }
    if (this.resolvedChatEventRecordKey === eventId) {
      return this.resolvedChatEventRecord;
    }
    return this.eventsService.peekKnownRecordById(this.activeUserId(), eventId);
  }

  private resolveSelectedChatSubEvent(
    chat: ChatDTO,
    eventRecord: ActivityEventRecord | null
  ): ContractTypes.SubEventDTO | null {
    const subEventId = this.chatOwnerParts(chat).subEventId;
    if (!subEventId) {
      return null;
    }
    return eventRecord?.subEvents?.find(subEvent => subEvent.id === subEventId)
      ?? (chat.navigationContext?.subEvent?.id === subEventId ? chat.navigationContext.subEvent : null);
  }

  private resolveSelectedChatGroup(
    chat: ChatDTO,
    subEvent: ContractTypes.SubEventDTO | null,
    eventId: string | null
  ): SelectedChatGroupState | null {
    const groupId = this.chatOwnerParts(chat).groupId;
    if (!groupId || !subEvent) {
      return null;
    }
    const groupKey = this.selectedChatGroupSnapshotKey(eventId, subEvent.id, groupId);
    const snapshot = groupKey && this.resolvedChatGroupSnapshotKey === groupKey
      ? this.resolvedChatGroupSnapshot
      : null;
    const contextGroup = chat.navigationContext?.group?.id === groupId
      ? chat.navigationContext.group
      : null;
    return {
      id: groupId,
      label: `${snapshot?.name ?? contextGroup?.name ?? groupId}`.trim() || groupId,
      source: snapshot?.source ?? contextGroup?.source ?? null,
      accepted: snapshot
        ? this.chatCountValue(snapshot.membersAccepted)
        : contextGroup ? this.chatCountValue(contextGroup.accepted) : undefined,
      pending: snapshot
        ? this.chatCountValue(snapshot.membersPending)
        : contextGroup ? this.chatCountValue(contextGroup.pending) : undefined,
      capacityMin: snapshot
        ? this.chatCountValue(snapshot.capacityMin)
        : contextGroup ? this.chatCountValue(contextGroup.capacityMin) : undefined,
      capacityMax: snapshot
        ? this.chatCountValue(snapshot.capacityMax)
        : contextGroup ? this.chatCountValue(contextGroup.capacityMax) : undefined
    };
  }

  private selectedChatGroupDisplayLabel(
    chat: ChatDTO,
    state: SelectedChatNavigationState | null
  ): string {
    const groupId = `${state?.group?.id ?? this.chatOwnerParts(chat).groupId}`.trim();
    const configured = `${state?.group?.label ?? ''}`.trim();
    if (configured && !this.isOwnerIdLikeGroupLabel(configured, groupId)) {
      return configured;
    }
    const titleLabel = this.groupLabelFromChatTitle(chat.title, state?.subEvent?.name);
    if (titleLabel) {
      return titleLabel;
    }
    return this.generatedGroupLabelFromId(groupId) || configured || 'Group';
  }

  private selectedChatParentDisplayLabel(
    chat: ChatDTO,
    state: SelectedChatNavigationState | null
  ): string {
    if (state?.channelType !== 'groupSubEvent') {
      return '';
    }
    const navigation = chat.navigationContext ?? null;
    const eventTitle = `${state.eventTitle ?? navigation?.eventTitle ?? ''}`.trim();
    const subEvent = state.subEvent ?? navigation?.subEvent ?? null;
    const subEventName = `${subEvent?.name ?? ''}`.trim();
    const timeframe = UiDateUtils.dateTimeRangeLabel(subEvent?.startAt, subEvent?.endAt, '');
    const parts = [eventTitle, subEventName, timeframe].filter(Boolean);
    return parts.filter((part, index) => (
      parts.findIndex(candidate => candidate.toLocaleLowerCase('en-US') === part.toLocaleLowerCase('en-US')) === index
    )).join(' · ');
  }

  private groupLabelFromChatTitle(
    title: string | null | undefined,
    subEventName: string | null | undefined
  ): string {
    const normalizedTitle = `${title ?? ''}`.trim();
    if (!normalizedTitle) {
      return '';
    }
    const normalizedSubEventName = `${subEventName ?? ''}`.trim().toLocaleLowerCase('en-US');
    const parts = normalizedTitle
      .split(/(?<=\s)[·-](?=\s)/)
      .map(part => part.trim())
      .filter(Boolean);
    if (parts.length > 1) {
      return parts.find(part => part.toLocaleLowerCase('en-US') !== normalizedSubEventName) ?? parts[0] ?? '';
    }
    return normalizedSubEventName && normalizedTitle.toLocaleLowerCase('en-US') === normalizedSubEventName
      ? ''
      : normalizedTitle;
  }

  private isOwnerIdLikeGroupLabel(label: string, groupId: string): boolean {
    const normalizedLabel = label.trim();
    const normalizedGroupId = groupId.trim();
    return Boolean(
      normalizedLabel
      && (
        normalizedLabel === normalizedGroupId
        || normalizedLabel.includes(':')
        || /^[a-z0-9]+(?:[-_][a-z0-9]+){2,}$/i.test(normalizedLabel)
      )
    );
  }

  private generatedGroupLabelFromId(groupId: string): string {
    const match = groupId.trim().match(/(?:^|[-_:])group[-_:]?(\d+)$/i);
    const index = match ? Math.max(1, Math.trunc(Number(match[1]) || 0)) : 0;
    if (!index) {
      return '';
    }
    return `Group ${this.groupIndexLetters(index)}`;
  }

  private groupIndexLetters(index: number): string {
    let value = Math.max(1, Math.trunc(index));
    let label = '';
    while (value > 0) {
      value -= 1;
      label = String.fromCharCode(65 + (value % 26)) + label;
      value = Math.floor(value / 26);
    }
    return label;
  }

  private selectedChatGroupSnapshotKey(
    eventId: string | null | undefined,
    subEventId: string | null | undefined,
    groupId: string | null | undefined
  ): string {
    const normalizedEventId = `${eventId ?? ''}`.trim();
    const normalizedSubEventId = `${subEventId ?? ''}`.trim();
    const normalizedGroupId = `${groupId ?? ''}`.trim();
    return normalizedEventId && normalizedSubEventId && normalizedGroupId
      ? `${normalizedEventId}:${normalizedSubEventId}:${normalizedGroupId}`
      : '';
  }

  private resolveSelectedChatResourceState(
    ownerId: string,
    subEventId: string
  ): AppDTOs.ActivitySubEventResourceStateDTO | null {
    const resourceKey = `${ownerId}:${subEventId}`;
    if (this.resolvedChatResourceStateKey === resourceKey) {
      return ActivityResourceBuilder.cloneState(this.resolvedChatResourceState);
    }
    return ActivityResourceBuilder.cloneState(
      this.activityResourcesService.peekSubEventResourceState(ownerId, subEventId)
    );
  }

  private syncSubEventResourceCounts(
    subEvent: ContractTypes.SubEventDTO,
    state: AppDTOs.ActivitySubEventResourceStateDTO | null,
    assetCards: readonly SubEventAssetCard[]
  ): ContractTypes.SubEventDTO {
    for (const type of AppConstants.ASSET_TYPES) {
      const accepted = ActivityResourceBuilder.resourceAcceptedCount(subEvent, type, state, assetCards);
      const pending = ActivityResourceBuilder.resourcePendingCount(subEvent, type, state, assetCards);
      const bounds = ActivityResourceBuilder.resourceCapacityBounds(subEvent, type, state, assetCards, accepted, pending);
      if (type === AppConstants.ASSET_TYPE_TRANSPORT) {
        subEvent.carsAccepted = accepted;
        subEvent.carsPending = pending;
        subEvent.carsCapacityMin = bounds.capacityMin;
        subEvent.carsCapacityMax = bounds.capacityMax;
      } else if (type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
        subEvent.accommodationAccepted = accepted;
        subEvent.accommodationPending = pending;
        subEvent.accommodationCapacityMin = bounds.capacityMin;
        subEvent.accommodationCapacityMax = bounds.capacityMax;
      } else {
        subEvent.suppliesAccepted = accepted;
        subEvent.suppliesPending = pending;
        subEvent.suppliesCapacityMin = bounds.capacityMin;
        subEvent.suppliesCapacityMax = bounds.capacityMax;
      }
    }
    return subEvent;
  }

  private applySelectedChatMetricBucketPatch(patch: ActivityChatMetricBucketPatch): void {
    const session = this.session();
    const state = this.selectedChatNavigationState;
    if (!session || !state || this.chatMetricIdentity(session.item) !== patch.identity) {
      return;
    }
    const nextMetrics = this.chatMetricsWithBucket(state.metrics, patch);
    this.resolvedChatResourceState = null;
    this.patchCurrentEventChatHeader(header => {
      const headerChat = this.chatFromHeader(header);
      if (this.chatMetricIdentity(headerChat) !== patch.identity) {
        return header;
      }
      return {
        ...header,
        metrics: nextMetrics
      };
    });
    this.selectedChatNavigationState = {
      ...state,
      metrics: nextMetrics,
      subEvent: state.subEvent ? this.applyChatMetricsToSubEvent(state.subEvent, nextMetrics) : state.subEvent,
      group: this.applyChatMetricsToGroup(state.group, nextMetrics)
    };
    this.chatHeaderContext = this.buildSelectedChatHeaderContext(session.item, this.selectedChatNavigationState);
    this.cdr.markForCheck();
  }

  private chatMetricIdentity(chat: ChatDTO): string {
    return ActivityChatSingleRowConverter.smartListKeyForIdentity(
      this.chatChannelType(chat),
      chat.ownerId,
      chat.id
    );
  }

  private chatMetricsWithBucket(
    metrics: ContractTypes.ChatMetricsDTO | null | undefined,
    patch: ActivityChatMetricBucketPatch
  ): ContractTypes.ChatMetricsDTO {
    const next: ContractTypes.ChatMetricsDTO = this.cloneChatMetrics(metrics) ?? {
      members: null,
      transport: null,
      accommodation: null,
      supplies: null,
      groupsCount: null,
      pendingTotal: 0
    };
    next[patch.bucketType] = { ...patch.bucket };
    next.pendingTotal = this.chatMetricPendingTotal(next);
    return next;
  }

  private cloneChatMetrics(
    metrics: ContractTypes.ChatMetricsDTO | null | undefined
  ): ContractTypes.ChatMetricsDTO | null | undefined {
    if (!metrics) {
      return metrics;
    }
    return {
      members: metrics.members ? { ...metrics.members } : null,
      transport: metrics.transport ? { ...metrics.transport } : null,
      accommodation: metrics.accommodation ? { ...metrics.accommodation } : null,
      supplies: metrics.supplies ? { ...metrics.supplies } : null,
      groupsCount: metrics.groupsCount ?? null,
      pendingTotal: this.chatMetricCount(metrics.pendingTotal)
    };
  }

  private chatMetricPendingTotal(metrics: ContractTypes.ChatMetricsDTO): number {
    return this.chatMetricCount(metrics.members?.pending)
      + this.chatMetricCount(metrics.transport?.pending)
      + this.chatMetricCount(metrics.accommodation?.pending)
      + this.chatMetricCount(metrics.supplies?.pending);
  }

  private cloneSubEvent(subEvent: ContractTypes.SubEventDTO): ContractTypes.SubEventDTO {
    return {
      ...subEvent
    };
  }

  private flattenAssetCards(assetCardsByType: SubEventAssetCardsByType): SubEventAssetCard[] {
    return AppConstants.ASSET_TYPES
      .flatMap(type => assetCardsByType[type] ?? []);
  }

  private selectedChatActionToneClass(): SelectedChatActionTone {
    const channelType = this.selectedChatNavigationState?.channelType;
    if (channelType === 'groupSubEvent') {
      return 'group';
    }
    if (channelType === 'optionalSubEvent') {
      return 'optional';
    }
    return 'main-event';
  }

  private selectedChatHeaderActionPalette(): AppMenuPalette {
    const tone = this.selectedChatActionToneClass();
    if (tone === 'group') {
      return 'green';
    }
    if (tone === 'optional') {
      return 'violet';
    }
    return 'blue';
  }

  private chatContextControlMenuItem(control: AppUiTypes.PopupHeaderControl): AppMenuItem<string, ChatMenuContext> {
    const resourceType = this.popupControlResourceType(control);
    const counter = this.selectedChatMenuControlBadgeCount(control);
    return {
      id: `chat-context-${control.id}`,
      label: control.label,
      description: control.summary || undefined,
      icon: this.selectedChatMenuControlIcon(control),
      kind: 'action',
      layout: control.summary ? 'pill' : 'default',
      palette: resourceType ? this.resourceTypePalette(resourceType) : 'default',
      surface: resourceType ? 'tinted' : 'plain',
      counter: counter > 0 ? counter : null,
      context: { menu: 'chat-context', control }
    };
  }

  private selectedChatActionBadgeCount(
    chat: ChatDTO,
    state: SelectedChatNavigationState | null
  ): number {
    if (chat.channelType === 'case') {
      const context = this.communityCases.chatContext();
      return context && context.id === chat.ownerId ? context.boardTasks.length : 0;
    }
    if (state?.subEvent && (state.channelType === 'optionalSubEvent' || state.channelType === 'groupSubEvent')) {
      return this.subEventPendingTotal(state.subEvent);
    }
    if (chat.metrics) {
      return this.chatMetricCount(chat.metrics.pendingTotal);
    }
    const eventPending = Math.max(0, Math.trunc(Number(state?.eventPendingMembers) || 0));
    const eventRecord = this.resolveSelectedChatEventRecord(chat);
    const subEventPending = eventRecord?.subEvents?.reduce((sum, subEvent) => {
      const cloned = this.cloneSubEvent(subEvent);
      const resourceState = this.resolveSelectedChatResourceState(eventRecord.id, cloned.id);
      const cards = this.flattenAssetCards(ActivityResourceBuilder.cloneFallbackAssetCardsByType(
        resourceState?.fallbackAssetCardsByType
      ));
      return sum + this.subEventPendingTotal(this.syncSubEventResourceCounts(cloned, resourceState, cards));
    }, 0) ?? 0;
    return eventPending + subEventPending;
  }

  private subEventPendingTotal(subEvent: ContractTypes.SubEventDTO): number {
    return this.chatCountValue(subEvent.membersPending)
      + this.chatCountValue(subEvent.carsPending)
      + this.chatCountValue(subEvent.accommodationPending)
      + this.chatCountValue(subEvent.suppliesPending);
  }

  private chatCountValue(value: unknown): number {
    return Math.max(0, Math.trunc(Number(value) || 0));
  }

  private chatMetricCount(value: unknown): number {
    return Math.max(0, Math.trunc(Number(value) || 0));
  }

  private chatMetricsBucket(
    metrics: ContractTypes.ChatMetricsDTO | null | undefined,
    type: SelectedChatResourceType
  ): ContractTypes.ChatMetricBucketDTO | null {
    if (!metrics) {
      return null;
    }
    if (type === 'Members') {
      return metrics.members ?? null;
    }
    if (type === AppConstants.ASSET_TYPE_TRANSPORT) {
      return metrics.transport ?? null;
    }
    if (type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return metrics.accommodation ?? null;
    }
    return metrics.supplies ?? null;
  }

  private chatMetricsBucketSummary(bucket: ContractTypes.ChatMetricBucketDTO): string {
    const accepted = this.chatCountValue(bucket.accepted);
    const pending = this.chatCountValue(bucket.pending);
    const min = this.chatCountValue(bucket.capacityMin);
    const max = Math.max(min, this.chatCountValue(bucket.capacityMax), accepted + pending);
    return `${accepted} / ${min} - ${max}`;
  }

  private resourceSummary(
    subEvent: ContractTypes.SubEventDTO,
    state: SelectedChatNavigationState,
    type: SelectedChatResourceType
  ): string {
    if (type === 'Members') {
      const accepted = this.chatCountValue(subEvent.membersAccepted);
      const min = this.chatCountValue(subEvent.capacityMin);
      const max = Math.max(min, this.chatCountValue(subEvent.capacityMax), accepted);
      return `${accepted} / ${min} - ${max}`;
    }
    const accepted = this.resourceAcceptedCount(subEvent, state, type);
    const pending = this.resourcePendingCount(subEvent, state, type);
    const bounds = ActivityResourceBuilder.resourceCapacityBounds(
      subEvent,
      type,
      this.resolveSelectedChatResourceState(`${state.eventId ?? ''}`, subEvent.id),
      this.flattenAssetCards(state.assetCardsByType),
      accepted,
      pending
    );
    return `${accepted} / ${bounds.capacityMin} - ${bounds.capacityMax}`;
  }

  private resourceAcceptedCount(
    subEvent: ContractTypes.SubEventDTO,
    state: SelectedChatNavigationState,
    type: AppConstants.AssetType
  ): number {
    return ActivityResourceBuilder.resourceAcceptedCount(
      subEvent,
      type,
      this.resolveSelectedChatResourceState(`${state.eventId ?? ''}`, subEvent.id),
      this.flattenAssetCards(state.assetCardsByType)
    );
  }

  private resourcePendingCount(
    subEvent: ContractTypes.SubEventDTO,
    state: SelectedChatNavigationState,
    type: SelectedChatResourceType
  ): number {
    if (type === 'Members') {
      return this.chatCountValue(subEvent.membersPending);
    }
    return ActivityResourceBuilder.resourcePendingCount(
      subEvent,
      type,
      this.resolveSelectedChatResourceState(`${state.eventId ?? ''}`, subEvent.id),
      this.flattenAssetCards(state.assetCardsByType)
    );
  }

  private popupControlResourceType(control: AppUiTypes.PopupHeaderControl): SelectedChatResourceType | null {
    if (control.lookup?.type !== 'chatResource') {
      return null;
    }
    const id = `${control.lookup.id ?? ''}`.trim();
    return id === 'Members' || AppConstants.isAssetType(id)
      ? id
      : null;
  }

  private resourceTypePalette(type: SelectedChatResourceType): AppMenuPalette {
    if (type === 'Members') {
      return 'violet';
    }
    if (type === AppConstants.ASSET_TYPE_TRANSPORT) {
      return 'blue';
    }
    if (type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return 'green';
    }
    return 'brown';
  }

  private resourceTypeIcon(type: SelectedChatResourceType): string {
    if (type === 'Members') {
      return 'groups';
    }
    if (type === AppConstants.ASSET_TYPE_TRANSPORT) {
      return 'directions_car';
    }
    if (type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return 'apartment';
    }
    return 'inventory_2';
  }

  private resourceTypeLabel(type: SelectedChatResourceType): string {
    return type === 'Members' ? 'Members' : AssetDefaultsBuilder.assetTypeLabel(type);
  }

  private firstAvailableAssetType(): AppConstants.AssetType | null {
    const state = this.selectedChatNavigationState;
    if (!state) {
      return null;
    }
    return AppConstants.ASSET_TYPES
      .find(type => (state.assetCardsByType[type]?.length ?? 0) > 0)
      ?? null;
  }

  private shouldOpenMessageToolsDown(event?: Event): boolean {
    const target = this.messagePlacementTarget(event);
    const scrollElement = this.chatThreadSmartList?.scrollElement();
    if (!target || !scrollElement) {
      return false;
    }
    const targetRect = target.getBoundingClientRect();
    const scrollRect = scrollElement.getBoundingClientRect();
    return (targetRect.top - scrollRect.top) < 44;
  }

  private shouldOpenQuickReactionsDown(event?: Event): boolean {
    const target = this.messagePlacementTarget(event);
    const scrollElement = this.chatThreadSmartList?.scrollElement();
    if (!target || !scrollElement) {
      return false;
    }
    const targetRect = target.getBoundingClientRect();
    const scrollRect = scrollElement.getBoundingClientRect();
    return (targetRect.top - scrollRect.top) < 92;
  }

  private messagePlacementTarget(event?: Event): HTMLElement | null {
    const rawTarget = event?.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : event?.target instanceof HTMLElement
        ? event.target
        : null;
    if (!rawTarget) {
      return null;
    }
    return rawTarget.closest<HTMLElement>('.chat-bubble')
      ?? rawTarget.closest<HTMLElement>('.chat-message')
      ?? rawTarget;
  }

  private isChatThreadNearEnd(): boolean {
    const scrollElement = this.chatThreadSmartList?.scrollElement();
    if (!scrollElement) {
      return true;
    }
    return Math.abs(scrollElement.scrollTop) <= 72;
  }

  private scheduleChatThreadScrollToEnd(): void {
    const run = () => {
      const scrollElement = this.chatThreadSmartList?.scrollElement();
      if (!scrollElement) {
        return;
      }
      scrollElement.scrollTo({
        top: 0,
        behavior: 'smooth'
      });
    };

    if (typeof globalThis.requestAnimationFrame === 'function') {
      globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(run));
      return;
    }
    setTimeout(run, 0);
  }

  private scheduleChatThreadScrollToMessage(messageId: string): void {
    const normalizedMessageId = `${messageId ?? ''}`.trim();
    if (!normalizedMessageId) {
      return;
    }
    const run = () => {
      const scrollElement = this.chatThreadSmartList?.scrollElement();
      const target = scrollElement?.querySelector<HTMLElement>(`[data-chat-message-id="${CSS.escape(normalizedMessageId)}"]`);
      if (!target) {
        return;
      }
      target.scrollIntoView({
        block: 'center',
        inline: 'nearest',
        behavior: 'smooth'
      });
    };

    if (typeof globalThis.requestAnimationFrame === 'function') {
      globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(run));
      return;
    }
    setTimeout(run, 0);
  }

  private ensureChatThreadMessageVisible(messageId: string): boolean {
    const normalizedMessageId = `${messageId ?? ''}`.trim();
    if (!normalizedMessageId) {
      return false;
    }
    const targetIndex = this.messages.findIndex(message => `${message.id ?? ''}`.trim() === normalizedMessageId);
    if (targetIndex < 0) {
      return false;
    }
    const smartList = this.chatThreadSmartList;
    const visibleCount = smartList?.itemsSnapshot().length ?? 0;
    if (!smartList || targetIndex < visibleCount) {
      return true;
    }
    smartList.replaceVisibleItems(
      this.messages.slice(0, targetIndex + 1),
      { total: this.chatThreadVisibleTotal() }
    );
    return true;
  }

  private replyReferenceText(message: ContractTypes.ChatMessageDto): string {
    if (message.text?.trim()) {
      return message.text.trim();
    }
    const firstAttachment = message.attachments?.[0];
    if (firstAttachment?.type === 'image') {
      return 'Image';
    }
    if (firstAttachment?.type === 'event') {
      return this.attachmentReferenceLabel(firstAttachment, 'Event');
    }
    if (firstAttachment?.type === 'asset') {
      return this.attachmentReferenceLabel(firstAttachment, 'Asset');
    }
    return this.chatAttachmentSummary(message) || 'Message';
  }

  private attachmentReferenceLabel(attachment: ContractTypes.ChatMessageAttachment, fallbackType: string): string {
    const parts = this.attachmentReferenceParts(attachment, fallbackType);
    return [parts.title, parts.meta].filter(Boolean).join(' · ') || fallbackType;
  }

  private attachmentReferenceParts(attachment: ContractTypes.ChatMessageAttachment, fallbackType: string): { title: string; meta: string } {
    const title = `${attachment.title ?? ''}`.trim();
    const subtitle = `${attachment.subtitle ?? ''}`.trim();
    const typeLabel = attachment.type === 'event'
      ? 'Event'
      : attachment.type === 'asset'
        ? 'Asset'
        : fallbackType;
    return {
      title: [typeLabel, title].filter(Boolean).join(' · ') || typeLabel,
      meta: subtitle
    };
  }

  private capitalize(value: string): string {
    const normalized = `${value ?? ''}`.trim();
    return normalized ? normalized.charAt(0).toUpperCase() + normalized.slice(1) : '';
  }

  private observeChatComposeBox(): void {
    this.clearChatComposeResizeObserver();
    this.syncChatComposeDetachedSpace();
    const composeElement = this.chatComposeBoxRef?.nativeElement;
    if (!composeElement || typeof ResizeObserver === 'undefined') {
      return;
    }
    this.chatComposeResizeObserver = new ResizeObserver(() => {
      this.syncChatComposeDetachedSpace();
    });
    this.chatComposeResizeObserver.observe(composeElement);
  }

  private clearChatComposeResizeObserver(): void {
    this.chatComposeResizeObserver?.disconnect();
    this.chatComposeResizeObserver = null;
  }

  private syncChatComposeDetachedSpace(): void {
    const composeElement = this.chatComposeBoxRef?.nativeElement;
    const measuredHeight = composeElement?.getBoundingClientRect().height ?? 0;
    const nextSpace = Math.max(72, Math.ceil(measuredHeight + 16));
    if (nextSpace === this.chatComposeDetachedSpace) {
      return;
    }
    this.chatComposeDetachedSpace = nextSpace;
    this.cdr.markForCheck();
  }
}
