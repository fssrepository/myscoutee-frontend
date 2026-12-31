import { TableStorage } from '@fssrepository/myscoutee-base/app/shared/core/common/table-storage';
import { appendOwnerIds, copyOwnerIdIndex, type OwnerRecordCollection } from '../local/common/record-collection';
import { FEEDBACK_EVALUATIONS_TABLE_NAME } from '../local/source/entity/feedback/feedback.entity';
import { SERVICE_OFFERINGS_TABLE_NAME, SERVICE_PROVIDER_CALENDARS_TABLE_NAME } from '../local/source/entity/community/service-offering.entity';
import { COMMUNITY_ANNOUNCEMENTS_TABLE_NAME } from '../local/source/entity/community/community-announcement.entity';
import { COMMUNITY_CASES_TABLE_NAME, COMMUNITY_TASKS_TABLE_NAME } from '../local/source/entity/community/community-case.entity';
import { CAMPAIGNS_TABLE_NAME } from '../local/source/entity/campaigns/campaign.entity';
import { ratingCriteriaFor } from '../contracts/affinity/rating-snapshot';
import { projectPairRateRecords } from '../base/pair-rate-aggregation';
import { projectCampaignRateRecords } from '../base/campaign-rate-aggregation';
import { COMMUNITY_GROUPS_TABLE_NAME } from '../local/source/entity/groups/community-group.entity';
import { CONTENT_MODERATION_TABLE_NAME, emptyContentModeration } from '../local/source/entity/content/content-moderation.entity';
import { maintainContentModeration } from '../local/source/builders/content/content-moderation.builder';
import { PHOTO_FEED_TABLE_NAME } from '../local/source/entity/content/photo-feed.entity';
import { maintainFollowingState } from '../local/source/builders/accounts/following-state.builder';
import { MINGLE_SESSIONS_TABLE_NAME } from '../local/source/entity/events/mingle.entity';
import { CHAT_MESSAGES_TABLE_NAME, CHATS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import { EVENTS_TABLE_NAME } from '../local/source/entity/events/event.entity';
import { FEEDBACK_STATES_TABLE_NAME } from '../local/source/entity/feedback/feedback.entity';
import { EVENT_TICKETS_TABLE_NAME } from '../local/source/entity/events/event-ticket.entity';
import { HELP_CENTER_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/content/content.entity';
import { IDEA_POSTS_TABLE_NAME } from '../local/source/entity/content/idea-posts.entity';
import { NOTIFICATIONS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/notifications/notification.entity';
import { CONTACTS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/profile.entity';
import { PROFILE_EXPERIENCES_TABLE_NAME } from '../local/source/entity/accounts/workspace-profile.entity';
import { SHARE_TOKENS_TABLE_NAME } from '../local/source/entity/content/sharing.entity';
import {
  USER_FILTER_PREFERENCES_TABLE_NAME,
  USER_RATES_TABLE_NAME,
  USER_RATES_OUTBOX_TABLE_NAME,
  type UserRateOutboxRecord,
  type UserRateRecord
} from '../local/source/entity/affinity/rate.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { ASSET_REQUESTS_TABLE_NAME, ASSETS_TABLE_NAME } from '../local/source/entity/assets/asset.entity';
import {
  ACTIVITY_MEMBERS_TABLE_NAME,
  ACTIVITY_RESOURCES_TABLE_NAME,
  ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME,
  ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME
} from '../local/source/entity/common/activity.entity';
import type { WorkspaceMemorySchema } from '../local/common/workspace-memory.schema';
import { Injectable } from '@angular/core';

import type { ContactMethodDraft, ContactMethodType, StoredContact } from '../contracts/accounts/contact.interface';
import type { AppStorageScope } from '@fssrepository/myscoutee-base/app/shared/core/common/storage-scope';

@Injectable({
  providedIn: 'root'
})
export class WorkspaceMemoryDb extends TableStorage<WorkspaceMemorySchema> {
  protected get schemaKeys() { return WorkspaceMemoryDb.SCHEMA_TABLE_KEYS; }

  protected override restoreStoredState(value: unknown, fallback = this.createEmptyState()): WorkspaceMemorySchema {
    return this.initializeCommunityCounters(this.normalizeState(value, fallback));
  }

  protected override hydrateState(snapshot: WorkspaceMemorySchema): WorkspaceMemorySchema {
    return this.normalizeState(snapshot);
  }

  protected override prepareWrite(next: WorkspaceMemorySchema, previous: WorkspaceMemorySchema): WorkspaceMemorySchema {
    const updated = maintainFollowingState(previous, maintainContentModeration(previous, next));
    return this.normalizeState(updated, undefined, previous);
  }

  private normalizeOwnerIndex<T extends { ownerKey?: string }>(rawIndex: unknown, normalizedById: Record<string, T>, normalizedIds: readonly string[]): Record<string, string[]> {
    const index = copyOwnerIdIndex(rawIndex, key => key.trim() ? key : null, id => Boolean(normalizedById[id]));
    return appendOwnerIds(normalizedById, normalizedIds, index, record => typeof record?.ownerKey === 'string' ? record.ownerKey.trim() : '');
  }

  private static readonly SCHEMA_TABLE_KEYS = [
    FEEDBACK_EVALUATIONS_TABLE_NAME,
    SERVICE_PROVIDER_CALENDARS_TABLE_NAME,
    SERVICE_OFFERINGS_TABLE_NAME,
    COMMUNITY_ANNOUNCEMENTS_TABLE_NAME,
    COMMUNITY_CASES_TABLE_NAME,
    COMMUNITY_TASKS_TABLE_NAME,
    CAMPAIGNS_TABLE_NAME,
    COMMUNITY_GROUPS_TABLE_NAME,
    USERS_TABLE_NAME,
    ASSETS_TABLE_NAME,
    ACTIVITY_MEMBERS_TABLE_NAME,
    ACTIVITY_RESOURCES_TABLE_NAME,
    ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME,
    ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME,
    ASSET_REQUESTS_TABLE_NAME,
    USER_RATES_TABLE_NAME,
    USER_RATES_OUTBOX_TABLE_NAME,
    USER_FILTER_PREFERENCES_TABLE_NAME,
    CHATS_TABLE_NAME,
    CHAT_MESSAGES_TABLE_NAME,
    EVENT_TICKETS_TABLE_NAME,
    FEEDBACK_STATES_TABLE_NAME,
    MINGLE_SESSIONS_TABLE_NAME,
    HELP_CENTER_TABLE_NAME,
    IDEA_POSTS_TABLE_NAME,
    PHOTO_FEED_TABLE_NAME,
    CONTENT_MODERATION_TABLE_NAME,
    NOTIFICATIONS_TABLE_NAME,
    CONTACTS_TABLE_NAME,
    PROFILE_EXPERIENCES_TABLE_NAME,
    SHARE_TOKENS_TABLE_NAME,
    EVENTS_TABLE_NAME
  ] as const;

  protected createEmptyState(): WorkspaceMemorySchema {
    return {
      [ASSETS_TABLE_NAME]: {
        byId: {},
        ids: [],
        idsByOwnerUserId: {}
      },
      [ASSET_REQUESTS_TABLE_NAME]: {
        byId: {},
        ids: [],
        idsByOwnerKey: {}
      },
      [ACTIVITY_MEMBERS_TABLE_NAME]: {
        byId: {},
        ids: [],
        idsByOwnerKey: {}
      },
      [ACTIVITY_RESOURCES_TABLE_NAME]: {
        byId: {},
        ids: [],
        idsByOwnerKey: {}
      },
      [ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]: {
        byId: {},
        ids: [],
        idsByOwnerKey: {}
      },
      [ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]: {
        byId: {},
        ids: [],
        idsByOwnerKey: {}
      },
      [USERS_TABLE_NAME]: {
        byId: {},
        ids: []
      },
      [USER_RATES_TABLE_NAME]: {
        campaignProjection: {},
        byId: {},
        ids: [],
        idsByRelevantUserId: {}
      },
      [USER_RATES_OUTBOX_TABLE_NAME]: {
        byId: {},
        ids: []
      },
      [USER_FILTER_PREFERENCES_TABLE_NAME]: {
        byId: {},
        ids: []
      },
      [CHATS_TABLE_NAME]: {
        byId: {},
        ids: []
      },
      [CHAT_MESSAGES_TABLE_NAME]: {
        byId: {},
        ids: [],
        idsByChatKey: {}
      },
      [MINGLE_SESSIONS_TABLE_NAME]: { byId: {}, ids: [] },
      [FEEDBACK_STATES_TABLE_NAME]: {
        byId: {},
        ids: []
      },
      [EVENT_TICKETS_TABLE_NAME]: {
        byId: {},
        ids: []
      },
      [HELP_CENTER_TABLE_NAME]: {
        seeded: false,
        activeRevisionId: null,
        seededKinds: {},
        activeRevisionIdsByKind: {},
        revisionsById: {},
        revisionIds: [],
        auditById: {},
        auditIds: [],
        guideFieldsById: {},
        guideFieldIds: [],
        privacyConsentsById: {},
        privacyConsentIds: []
      },
      [CONTENT_MODERATION_TABLE_NAME]: emptyContentModeration(),
      [PHOTO_FEED_TABLE_NAME]: { byId: {}, ids: [] },
      [SERVICE_PROVIDER_CALENDARS_TABLE_NAME]: {byId:{},ids:[]},
      [SERVICE_OFFERINGS_TABLE_NAME]: { byId: {}, ids: [] },
      [COMMUNITY_ANNOUNCEMENTS_TABLE_NAME]: { byId: {}, ids: [] },
      [FEEDBACK_EVALUATIONS_TABLE_NAME]: { byId: {}, ids: [] },
      [COMMUNITY_CASES_TABLE_NAME]: { byId: {}, ids: [] },
      [COMMUNITY_TASKS_TABLE_NAME]: { byId: {}, ids: [] },
      [CAMPAIGNS_TABLE_NAME]: { byId: {}, ids: [] },
      [COMMUNITY_GROUPS_TABLE_NAME]: { byId: {}, ids: [] },
      [IDEA_POSTS_TABLE_NAME]: {
        seeded: false,
        byId: {},
        ids: []
      },
      [NOTIFICATIONS_TABLE_NAME]: {
        byId: {},
        ids: [],
        idsByRecipientUserId: {},
        mutedByUserId: {},
        seededUserIds: []
      },
      [CONTACTS_TABLE_NAME]: {
        chatAccessById: {},
        byOwnerUserId: {},
        ownerUserIds: []
      },
      [PROFILE_EXPERIENCES_TABLE_NAME]: {
        byUserId: {},
        userIds: []
      },
      [SHARE_TOKENS_TABLE_NAME]: {
        byToken: {},
        tokens: []
      },
      [EVENTS_TABLE_NAME]: {
        byId: {},
        ids: []
      }
    };
  }

  protected override indexedDbEntryForPersistence(key: string, value: unknown): unknown {
    const entry = key === EVENTS_TABLE_NAME
      ? this.eventsTableForPersistence(value as WorkspaceMemorySchema[typeof EVENTS_TABLE_NAME])
      : value;
    return this.indexedDbPlainValue(entry);
  }

  protected shouldPersistIndexedDbTable(key: string, value: unknown): boolean {
    if (!value || typeof value !== 'object') {
      return false;
    }
    const table = value as Record<string, unknown>;
    if (key === HELP_CENTER_TABLE_NAME) {
      return Boolean(
        `${table['activeRevisionId'] ?? ''}`.trim()
        || this.hasEntries(table['revisionIds'])
        || this.hasEntries(table['auditIds'])
        || this.hasEntries(table['privacyConsentIds'])
      );
    }
    if (key === CONTACTS_TABLE_NAME) {
      return this.hasEntries(table['ownerUserIds']) || Object.keys((table['chatAccessById'] ?? {}) as object).length > 0;
    }
    if (key === PROFILE_EXPERIENCES_TABLE_NAME) {
      return this.hasEntries(table['userIds']);
    }
    if (key === SHARE_TOKENS_TABLE_NAME) {
      return this.hasEntries(table['tokens']);
    }
    if ('ids' in table) {
      return this.hasEntries(table['ids']);
    }
    return Object.keys(table).length > 0;
  }

  protected stateForLocalStoragePersistence(state: WorkspaceMemorySchema): Partial<WorkspaceMemorySchema> {
    return {
      [USER_RATES_OUTBOX_TABLE_NAME]: state[USER_RATES_OUTBOX_TABLE_NAME]
    };
  }

  private eventsTableForPersistence(
    table: WorkspaceMemorySchema[typeof EVENTS_TABLE_NAME]
  ): WorkspaceMemorySchema[typeof EVENTS_TABLE_NAME] {
    const byId: WorkspaceMemorySchema[typeof EVENTS_TABLE_NAME]['byId'] = {};
    for (const [id, record] of Object.entries(table?.byId ?? {})) {
      const next = { ...(record as unknown as Record<string, unknown>) };
      delete next['acceptedMemberUserIds'];
      delete next['pendingMemberUserIds'];
      byId[id] = next as unknown as WorkspaceMemorySchema[typeof EVENTS_TABLE_NAME]['byId'][string];
    }
    return {
      byId,
      ids: Array.isArray(table?.ids) ? [...table.ids] : []
    };
  }

  /** Storage upgrade only. Ordinary writes maintain these counters in the member repository. */
  private initializeCommunityCounters(state: WorkspaceMemorySchema): WorkspaceMemorySchema {
    const groups = state[COMMUNITY_GROUPS_TABLE_NAME];
    const pending = new Map<string, number>();
    const ids = groups.ids.filter(id => {
      const group = groups.byId[id];
      if (!group) return false;
      if (group.pendingMembers === undefined) pending.set(id, 0);
      return true;
    });
    if (!pending.size && ids.length === groups.ids.length) return state;
    if (pending.size) {
      for (const member of Object.values(state[ACTIVITY_MEMBERS_TABLE_NAME].byId)) {
        if (member.ownerType === 'community' && member.status === 'pending' && pending.has(member.ownerId)) {
          pending.set(member.ownerId, pending.get(member.ownerId)! + 1);
        }
      }
    }
    const byId = { ...groups.byId };
    pending.forEach((pendingMembers, id) => { byId[id] = { ...byId[id], pendingMembers }; });
    return { ...state, [COMMUNITY_GROUPS_TABLE_NAME]: { byId, ids } };
  }

  protected normalizeState(
    value: unknown, fallback = this.createEmptyState(), previous?: WorkspaceMemorySchema
  ): WorkspaceMemorySchema {
    const source = (value && typeof value === 'object') ? value as Partial<WorkspaceMemorySchema> : {};
    const usersSource = source[USERS_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof USERS_TABLE_NAME]> | undefined;
    const assetsSource = source[ASSETS_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof ASSETS_TABLE_NAME]> | undefined;
    const assetRequestsSource = source[ASSET_REQUESTS_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof ASSET_REQUESTS_TABLE_NAME]> | undefined;
    const activityMembersSource = source[ACTIVITY_MEMBERS_TABLE_NAME];
    const activityResourcesSource = source[ACTIVITY_RESOURCES_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof ACTIVITY_RESOURCES_TABLE_NAME]> | undefined;
    const activitySubEventGroupsSource = source[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]> | undefined;
    const activitySubEventStageRuntimeSource = source[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]> | undefined;
    const ratesSource = source[USER_RATES_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof USER_RATES_TABLE_NAME]> | undefined;
    const outboxSource = source[USER_RATES_OUTBOX_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof USER_RATES_OUTBOX_TABLE_NAME]> | undefined;
    const filterPreferencesSource = source[USER_FILTER_PREFERENCES_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof USER_FILTER_PREFERENCES_TABLE_NAME]> | undefined;
    const chatsSource = source[CHATS_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof CHATS_TABLE_NAME]> | undefined;
    const chatMessagesSource = source[CHAT_MESSAGES_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof CHAT_MESSAGES_TABLE_NAME]> | undefined;
    const mingleSource = source[MINGLE_SESSIONS_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof MINGLE_SESSIONS_TABLE_NAME]> | undefined;
    const feedbackSource = source[FEEDBACK_STATES_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof FEEDBACK_STATES_TABLE_NAME]> | undefined;
    const eventTicketsSource = source[EVENT_TICKETS_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof EVENT_TICKETS_TABLE_NAME]> | undefined;
    const helpCenterSource = source[HELP_CENTER_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof HELP_CENTER_TABLE_NAME]> | undefined;
    const calendarsSource = source[SERVICE_PROVIDER_CALENDARS_TABLE_NAME] as WorkspaceMemorySchema[typeof SERVICE_PROVIDER_CALENDARS_TABLE_NAME] | undefined;
    const servicesSource = source[SERVICE_OFFERINGS_TABLE_NAME] as WorkspaceMemorySchema[typeof SERVICE_OFFERINGS_TABLE_NAME] | undefined;
    const announcementsSource = source[COMMUNITY_ANNOUNCEMENTS_TABLE_NAME] as WorkspaceMemorySchema[typeof COMMUNITY_ANNOUNCEMENTS_TABLE_NAME] | undefined;
    const casesSource = source[COMMUNITY_CASES_TABLE_NAME] as WorkspaceMemorySchema[typeof COMMUNITY_CASES_TABLE_NAME] | undefined;
    const evaluationSource = source[FEEDBACK_EVALUATIONS_TABLE_NAME] as WorkspaceMemorySchema[typeof FEEDBACK_EVALUATIONS_TABLE_NAME] | undefined;
    const evaluationById = { ...(evaluationSource?.byId ?? {}) };
    const caseById = { ...(casesSource?.byId ?? {}) };
    const tasksSource = source[COMMUNITY_TASKS_TABLE_NAME] as WorkspaceMemorySchema[typeof COMMUNITY_TASKS_TABLE_NAME] | undefined;
    const campaignsSource = source[CAMPAIGNS_TABLE_NAME] as WorkspaceMemorySchema[typeof CAMPAIGNS_TABLE_NAME] | undefined;
    const communityGroupsSource = source[COMMUNITY_GROUPS_TABLE_NAME] as WorkspaceMemorySchema[typeof COMMUNITY_GROUPS_TABLE_NAME] | undefined;
    const photoFeedSource = source[PHOTO_FEED_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof PHOTO_FEED_TABLE_NAME]> | undefined;
    const ideaPostsSource = source[IDEA_POSTS_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof IDEA_POSTS_TABLE_NAME]> | undefined;
    const notificationsSource = source[NOTIFICATIONS_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof NOTIFICATIONS_TABLE_NAME]> | undefined;
    const contactsSource = source[CONTACTS_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof CONTACTS_TABLE_NAME]> | undefined;
    const profileExperiencesSource = source[PROFILE_EXPERIENCES_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof PROFILE_EXPERIENCES_TABLE_NAME]> | undefined;
    const shareTokensSource = source[SHARE_TOKENS_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof SHARE_TOKENS_TABLE_NAME]> | undefined;
    const eventsSource = source[EVENTS_TABLE_NAME] as Partial<WorkspaceMemorySchema[typeof EVENTS_TABLE_NAME]> | undefined;
    const ratesUnchanged = previous && ratesSource === previous[USER_RATES_TABLE_NAME]
      && outboxSource === previous[USER_RATES_OUTBOX_TABLE_NAME]
      && activityMembersSource === previous[ACTIVITY_MEMBERS_TABLE_NAME];
    const outbox = previous && outboxSource === previous[USER_RATES_OUTBOX_TABLE_NAME]
      ? previous[USER_RATES_OUTBOX_TABLE_NAME]
      : this.normalizeRatesOutbox(outboxSource, fallback[USER_RATES_OUTBOX_TABLE_NAME]);
    const contactsByOwnerUserId = this.normalizeContactsByOwnerUserId(
      contactsSource?.byOwnerUserId,
      fallback[CONTACTS_TABLE_NAME].byOwnerUserId
    );
    const chatsById = chatsSource?.byId && typeof chatsSource.byId === 'object'
      ? { ...chatsSource.byId }
      : { ...fallback[CHATS_TABLE_NAME].byId };
    const chatMessagesById = chatMessagesSource?.byId && typeof chatMessagesSource.byId === 'object'
      ? { ...chatMessagesSource.byId }
      : { ...fallback[CHAT_MESSAGES_TABLE_NAME].byId };
    const chatMessageIds = Array.isArray(chatMessagesSource?.ids)
      ? chatMessagesSource.ids.map(id => String(id))
      : [...fallback[CHAT_MESSAGES_TABLE_NAME].ids];
    const chatMessageIdsByChatKey = chatMessagesSource?.idsByChatKey && typeof chatMessagesSource.idsByChatKey === 'object'
      ? Object.fromEntries(
          Object.entries(chatMessagesSource.idsByChatKey)
            .filter((entry): entry is [string, string[]] => Array.isArray(entry[1]))
            .map(([chatKey, ids]) => [chatKey, ids.map(id => String(id))])
        )
      : { ...fallback[CHAT_MESSAGES_TABLE_NAME].idsByChatKey };
    const assetsById = this.normalizeAssetsById(assetsSource?.byId, fallback[ASSETS_TABLE_NAME].byId);
    const assetIds = this.normalizeIdList(assetsSource?.ids, fallback[ASSETS_TABLE_NAME].ids);
    return {
      [ASSETS_TABLE_NAME]: {
        byId: assetsById,
        ids: assetIds,
        idsByOwnerUserId: this.normalizeAssetsIdsByOwnerUserId(assetsSource?.idsByOwnerUserId, assetsById, assetIds)
      },
      [ASSET_REQUESTS_TABLE_NAME]: {
        byId: this.normalizeAssetRequestsById(assetRequestsSource?.byId, fallback[ASSET_REQUESTS_TABLE_NAME].byId),
        ids: this.normalizeIdList(assetRequestsSource?.ids, fallback[ASSET_REQUESTS_TABLE_NAME].ids),
        idsByOwnerKey: this.normalizeAssetRequestsIdsByOwnerKey(assetRequestsSource)
      },
      // A membership status change keeps both indices. Repair structural writes and imports.
      [ACTIVITY_MEMBERS_TABLE_NAME]: previous && activityMembersSource?.ids === previous[ACTIVITY_MEMBERS_TABLE_NAME].ids
        && activityMembersSource.idsByOwnerKey === previous[ACTIVITY_MEMBERS_TABLE_NAME].idsByOwnerKey
        ? activityMembersSource
        : this.normalizeActivityCollection(activityMembersSource, fallback[ACTIVITY_MEMBERS_TABLE_NAME]),
      [ACTIVITY_RESOURCES_TABLE_NAME]: this.normalizeActivityCollection(
        activityResourcesSource, fallback[ACTIVITY_RESOURCES_TABLE_NAME], previous?.[ACTIVITY_RESOURCES_TABLE_NAME]
      ),
      [ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]: this.normalizeActivityCollection(
        activitySubEventGroupsSource, fallback[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME], previous?.[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]
      ),
      [ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]: this.normalizeActivityCollection(
        activitySubEventStageRuntimeSource, fallback[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME], previous?.[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]
      ),
      [USERS_TABLE_NAME]: previous && usersSource === previous[USERS_TABLE_NAME] ? previous[USERS_TABLE_NAME] : {
        byId: usersSource?.byId && typeof usersSource.byId === 'object'
          ? { ...usersSource.byId }
          : { ...fallback[USERS_TABLE_NAME].byId },
        ids: Array.isArray(usersSource?.ids)
          ? usersSource.ids.map(id => String(id))
          : [...fallback[USERS_TABLE_NAME].ids]
      },
      [USER_RATES_TABLE_NAME]: ratesUnchanged
        ? previous[USER_RATES_TABLE_NAME]
        : this.normalizeRates(ratesSource, fallback[USER_RATES_TABLE_NAME], outbox, activityMembersSource),
      [USER_RATES_OUTBOX_TABLE_NAME]: outbox,
      [USER_FILTER_PREFERENCES_TABLE_NAME]: {
        byId: filterPreferencesSource?.byId && typeof filterPreferencesSource.byId === 'object'
          ? { ...filterPreferencesSource.byId }
          : { ...fallback[USER_FILTER_PREFERENCES_TABLE_NAME].byId },
        ids: Array.isArray(filterPreferencesSource?.ids)
          ? filterPreferencesSource.ids.map(id => String(id))
          : [...fallback[USER_FILTER_PREFERENCES_TABLE_NAME].ids]
      },
      [CHATS_TABLE_NAME]: {
        byId: chatsById,
        ids: Array.isArray(chatsSource?.ids)
          ? chatsSource.ids.map(id => String(id))
          : [...fallback[CHATS_TABLE_NAME].ids]
      },
      [CHAT_MESSAGES_TABLE_NAME]: {
        byId: chatMessagesById,
        ids: chatMessageIds,
        idsByChatKey: chatMessageIdsByChatKey
      },
      [MINGLE_SESSIONS_TABLE_NAME]: previous && mingleSource === previous[MINGLE_SESSIONS_TABLE_NAME] ? previous[MINGLE_SESSIONS_TABLE_NAME] : {
        byId: mingleSource?.byId && typeof mingleSource.byId === 'object' ? { ...mingleSource.byId } : {},
        ids: Array.isArray(mingleSource?.ids) ? mingleSource.ids.map(String) : []
      },
      [FEEDBACK_STATES_TABLE_NAME]: {
        byId: feedbackSource?.byId && typeof feedbackSource.byId === 'object'
          ? { ...feedbackSource.byId }
          : { ...fallback[FEEDBACK_STATES_TABLE_NAME].byId },
        ids: Array.isArray(feedbackSource?.ids)
          ? feedbackSource.ids.map(id => String(id))
          : [...fallback[FEEDBACK_STATES_TABLE_NAME].ids]
      },
      [EVENT_TICKETS_TABLE_NAME]: {
        byId: eventTicketsSource?.byId && typeof eventTicketsSource.byId === 'object'
          ? { ...eventTicketsSource.byId }
          : { ...fallback[EVENT_TICKETS_TABLE_NAME].byId },
        ids: Array.isArray(eventTicketsSource?.ids)
          ? eventTicketsSource.ids.map(id => String(id))
          : [...fallback[EVENT_TICKETS_TABLE_NAME].ids]
      },
      [HELP_CENTER_TABLE_NAME]: {
        baseGroups: helpCenterSource?.baseGroups ?? {},
        seeded: helpCenterSource?.seeded === true || fallback[HELP_CENTER_TABLE_NAME].seeded === true,
        activeRevisionId: typeof helpCenterSource?.activeRevisionId === 'string'
          ? helpCenterSource.activeRevisionId
          : fallback[HELP_CENTER_TABLE_NAME].activeRevisionId,
        seededKinds: helpCenterSource?.seededKinds && typeof helpCenterSource.seededKinds === 'object'
          ? { ...helpCenterSource.seededKinds }
          : { ...(fallback[HELP_CENTER_TABLE_NAME].seededKinds ?? {}) },
        activeRevisionIdsByKind: helpCenterSource?.activeRevisionIdsByKind && typeof helpCenterSource.activeRevisionIdsByKind === 'object'
          ? { ...helpCenterSource.activeRevisionIdsByKind }
          : { ...(fallback[HELP_CENTER_TABLE_NAME].activeRevisionIdsByKind ?? {}) },
        revisionsById: helpCenterSource?.revisionsById && typeof helpCenterSource.revisionsById === 'object'
          ? { ...helpCenterSource.revisionsById }
          : { ...fallback[HELP_CENTER_TABLE_NAME].revisionsById },
        revisionIds: Array.isArray(helpCenterSource?.revisionIds)
          ? helpCenterSource.revisionIds.map(id => String(id))
          : [...fallback[HELP_CENTER_TABLE_NAME].revisionIds],
        auditById: helpCenterSource?.auditById && typeof helpCenterSource.auditById === 'object'
          ? { ...helpCenterSource.auditById }
          : { ...fallback[HELP_CENTER_TABLE_NAME].auditById },
        auditIds: Array.isArray(helpCenterSource?.auditIds)
          ? helpCenterSource.auditIds.map(id => String(id))
          : [...fallback[HELP_CENTER_TABLE_NAME].auditIds],
        guideFieldsById: previous && helpCenterSource?.guideFieldsById === previous[HELP_CENTER_TABLE_NAME].guideFieldsById
          ? previous[HELP_CENTER_TABLE_NAME].guideFieldsById
          : helpCenterSource?.guideFieldsById && typeof helpCenterSource.guideFieldsById === 'object'
            ? { ...helpCenterSource.guideFieldsById }
            : { ...(fallback[HELP_CENTER_TABLE_NAME].guideFieldsById ?? {}) },
        guideFieldIds: Array.isArray(helpCenterSource?.guideFieldIds)
          ? helpCenterSource.guideFieldIds.map(id => String(id))
          : [...(fallback[HELP_CENTER_TABLE_NAME].guideFieldIds ?? [])],
        privacyConsentsById: helpCenterSource?.privacyConsentsById && typeof helpCenterSource.privacyConsentsById === 'object'
          ? { ...helpCenterSource.privacyConsentsById }
          : { ...(fallback[HELP_CENTER_TABLE_NAME].privacyConsentsById ?? {}) },
        privacyConsentIds: Array.isArray(helpCenterSource?.privacyConsentIds)
          ? helpCenterSource.privacyConsentIds.map(id => String(id))
          : [...(fallback[HELP_CENTER_TABLE_NAME].privacyConsentIds ?? [])]
      },
      [CONTENT_MODERATION_TABLE_NAME]: source[CONTENT_MODERATION_TABLE_NAME] ?? fallback[CONTENT_MODERATION_TABLE_NAME],
      [SERVICE_PROVIDER_CALENDARS_TABLE_NAME]: {byId:{...(calendarsSource?.byId??{})},ids:[...(calendarsSource?.ids??[])]},
      [SERVICE_OFFERINGS_TABLE_NAME]: { byId: { ...(servicesSource?.byId ?? {}) }, ids: [...(servicesSource?.ids ?? [])] },
      [COMMUNITY_ANNOUNCEMENTS_TABLE_NAME]: { byId: { ...(announcementsSource?.byId ?? {}) }, ids: [...(announcementsSource?.ids ?? [])] },
      [FEEDBACK_EVALUATIONS_TABLE_NAME]: { byId: evaluationById, ids: Object.keys(evaluationById) },
      [COMMUNITY_CASES_TABLE_NAME]: { byId: caseById, ids: [...(casesSource?.ids ?? [])] },
      [COMMUNITY_TASKS_TABLE_NAME]: { byId: { ...(tasksSource?.byId ?? {}) }, ids: [...(tasksSource?.ids ?? [])] },
      [CAMPAIGNS_TABLE_NAME]: { byId: { ...(campaignsSource?.byId ?? {}) }, ids: [...(campaignsSource?.ids ?? [])] },
      [COMMUNITY_GROUPS_TABLE_NAME]: { byId: { ...(communityGroupsSource?.byId ?? {}) }, ids: [...(communityGroupsSource?.ids ?? [])] },
      [PHOTO_FEED_TABLE_NAME]: {
        byId: { ...(photoFeedSource?.byId ?? fallback[PHOTO_FEED_TABLE_NAME].byId) },
        ids: [...(photoFeedSource?.ids ?? fallback[PHOTO_FEED_TABLE_NAME].ids)]
      },
      [IDEA_POSTS_TABLE_NAME]: {
        seeded: ideaPostsSource?.seeded === true || fallback[IDEA_POSTS_TABLE_NAME].seeded === true,
        byId: ideaPostsSource?.byId && typeof ideaPostsSource.byId === 'object'
          ? { ...ideaPostsSource.byId }
          : { ...fallback[IDEA_POSTS_TABLE_NAME].byId },
        ids: Array.isArray(ideaPostsSource?.ids)
          ? ideaPostsSource.ids.map(id => String(id))
          : [...fallback[IDEA_POSTS_TABLE_NAME].ids]
      },
      [NOTIFICATIONS_TABLE_NAME]: {
        byId: notificationsSource?.byId && typeof notificationsSource.byId === 'object'
          ? { ...notificationsSource.byId }
          : { ...fallback[NOTIFICATIONS_TABLE_NAME].byId },
        ids: Array.isArray(notificationsSource?.ids)
          ? notificationsSource.ids.map(id => String(id))
          : [...fallback[NOTIFICATIONS_TABLE_NAME].ids],
        idsByRecipientUserId: notificationsSource?.idsByRecipientUserId
          && typeof notificationsSource.idsByRecipientUserId === 'object'
          ? Object.fromEntries(
              Object.entries(notificationsSource.idsByRecipientUserId)
                .filter((entry): entry is [string, string[]] => Array.isArray(entry[1]))
                .map(([userId, ids]) => [userId, ids.map(id => String(id))])
            )
          : { ...fallback[NOTIFICATIONS_TABLE_NAME].idsByRecipientUserId },
        mutedByUserId: notificationsSource?.mutedByUserId
          && typeof notificationsSource.mutedByUserId === 'object'
          ? Object.fromEntries(
              Object.entries(notificationsSource.mutedByUserId)
                .map(([userId, muted]) => [userId, muted === true])
            )
          : { ...fallback[NOTIFICATIONS_TABLE_NAME].mutedByUserId },
        seededUserIds: Array.isArray(notificationsSource?.seededUserIds)
          ? notificationsSource.seededUserIds.map(userId => String(userId))
          : [...fallback[NOTIFICATIONS_TABLE_NAME].seededUserIds]
      },
      [CONTACTS_TABLE_NAME]: {
        chatAccessById: { ...(contactsSource?.chatAccessById ?? {}) },
        byOwnerUserId: contactsByOwnerUserId,
        ownerUserIds: Object.keys(contactsByOwnerUserId)
      },
      [PROFILE_EXPERIENCES_TABLE_NAME]: {
        byUserId: this.normalizeProfileExperiencesByUserId(profileExperiencesSource?.byUserId, fallback[PROFILE_EXPERIENCES_TABLE_NAME].byUserId),
        userIds: Array.isArray(profileExperiencesSource?.userIds)
          ? profileExperiencesSource.userIds.map(id => String(id))
          : [...fallback[PROFILE_EXPERIENCES_TABLE_NAME].userIds]
      },
      [SHARE_TOKENS_TABLE_NAME]: {
        byToken: shareTokensSource?.byToken && typeof shareTokensSource.byToken === 'object'
          ? { ...shareTokensSource.byToken }
          : { ...fallback[SHARE_TOKENS_TABLE_NAME].byToken },
        tokens: Array.isArray(shareTokensSource?.tokens)
          ? shareTokensSource.tokens.map(token => String(token))
          : [...fallback[SHARE_TOKENS_TABLE_NAME].tokens]
      },
      [EVENTS_TABLE_NAME]: previous && eventsSource === previous[EVENTS_TABLE_NAME] ? previous[EVENTS_TABLE_NAME] : {
        byId: eventsSource?.byId && typeof eventsSource.byId === 'object'
          ? { ...eventsSource.byId }
          : { ...fallback[EVENTS_TABLE_NAME].byId },
        ids: Array.isArray(eventsSource?.ids)
          ? eventsSource.ids.map(id => String(id))
          : [...fallback[EVENTS_TABLE_NAME].ids]
      }
    };
  }

  private normalizeActivityCollection<T extends { ownerKey: string }>(
    source: Partial<OwnerRecordCollection<T>> | undefined,
    fallback: OwnerRecordCollection<T>,
    previous?: OwnerRecordCollection<T>
  ): OwnerRecordCollection<T> {
    if (previous && source === previous) return previous;
    const byId = { ...(source?.byId && typeof source.byId === 'object' ? source.byId : fallback.byId) };
    const ids = this.normalizeIdList(source?.ids, fallback.ids);
    return { byId, ids, idsByOwnerKey: this.normalizeOwnerIndex(source?.idsByOwnerKey, byId, ids) };
  }

  private normalizeAssetsById(
    value: unknown,
    fallback: WorkspaceMemorySchema[typeof ASSETS_TABLE_NAME]['byId']
  ): WorkspaceMemorySchema[typeof ASSETS_TABLE_NAME]['byId'] {
    return value && typeof value === 'object'
      ? { ...(value as WorkspaceMemorySchema[typeof ASSETS_TABLE_NAME]['byId']) }
      : { ...fallback };
  }

  private normalizeAssetRequestsById(
    value: unknown,
    fallback: WorkspaceMemorySchema[typeof ASSET_REQUESTS_TABLE_NAME]['byId']
  ): WorkspaceMemorySchema[typeof ASSET_REQUESTS_TABLE_NAME]['byId'] {
    return value && typeof value === 'object'
      ? { ...(value as WorkspaceMemorySchema[typeof ASSET_REQUESTS_TABLE_NAME]['byId']) }
      : { ...fallback };
  }

  private normalizeRatesOutbox(
    source: Partial<WorkspaceMemorySchema[typeof USER_RATES_OUTBOX_TABLE_NAME]> | undefined,
    fallback: WorkspaceMemorySchema[typeof USER_RATES_OUTBOX_TABLE_NAME]
  ): WorkspaceMemorySchema[typeof USER_RATES_OUTBOX_TABLE_NAME] {
    const byId = this.normalizeUserRatesOutboxById(source?.byId, fallback.byId);
    return { byId, ids: this.normalizeIdList(source?.ids, fallback.ids).filter(id => Boolean(byId[id])) };
  }

  private normalizeRates(
    source: Partial<WorkspaceMemorySchema[typeof USER_RATES_TABLE_NAME]> | undefined,
    fallback: WorkspaceMemorySchema[typeof USER_RATES_TABLE_NAME],
    outbox: WorkspaceMemorySchema[typeof USER_RATES_OUTBOX_TABLE_NAME],
    members: Partial<WorkspaceMemorySchema[typeof ACTIVITY_MEMBERS_TABLE_NAME]> | undefined
  ): WorkspaceMemorySchema[typeof USER_RATES_TABLE_NAME] {
    const byId = this.normalizeUserRatesById(source?.byId, fallback.byId);
    const ids = this.normalizeIdList(source?.ids, fallback.ids).filter(id => byId[id] && !byId[id].aggregated);
    for (const [id, row] of Object.entries(byId)) if (row.aggregated) delete byId[id];
    const records = Object.values({
      ...byId,
      ...Object.fromEntries(Object.values(outbox.byId).filter(row => row.status === 'pending').map(row => [row.payload.id, row.payload]))
    });
    const campaignProjection = projectCampaignRateRecords(records);
    const socialPairVoteIds: Record<string, true> = {};
    for (const summary of projectPairRateRecords(records, Object.values(members?.byId ?? {}), socialPairVoteIds)) {
      byId[summary.id] = summary;
      ids.push(summary.id);
    }
    return { byId, ids, campaignProjection, socialPairVoteIds, idsByRelevantUserId: this.normalizeUserRatesIdsByRelevantUserId(byId, ids) };
  }

  private normalizeUserRatesById(
    value: unknown,
    fallback: WorkspaceMemorySchema[typeof USER_RATES_TABLE_NAME]['byId']
  ): WorkspaceMemorySchema[typeof USER_RATES_TABLE_NAME]['byId'] {
    const source = value && typeof value === 'object'
      ? value as Record<string, unknown>
      : fallback as Record<string, unknown>;
    const next: WorkspaceMemorySchema[typeof USER_RATES_TABLE_NAME]['byId'] = {};
    for (const [id, record] of Object.entries(source)) {
      const normalized = this.normalizeUserRateRecord(record);
      if (normalized) {
        next[id] = normalized;
      }
    }
    return next;
  }

  private normalizeUserRatesOutboxById(
    value: unknown,
    fallback: WorkspaceMemorySchema[typeof USER_RATES_OUTBOX_TABLE_NAME]['byId']
  ): WorkspaceMemorySchema[typeof USER_RATES_OUTBOX_TABLE_NAME]['byId'] {
    const source = value && typeof value === 'object'
      ? value as Record<string, unknown>
      : fallback as Record<string, unknown>;
    const next: WorkspaceMemorySchema[typeof USER_RATES_OUTBOX_TABLE_NAME]['byId'] = {};
    for (const [id, record] of Object.entries(source)) {
      if (!record || typeof record !== 'object') {
        continue;
      }
      const outboxRecord = record as UserRateOutboxRecord;
      const payload = this.normalizeUserRateRecord(outboxRecord.payload);
      if (!payload) {
        continue;
      }
      next[id] = {
        ...outboxRecord,
        payload
      };
    }
    return next;
  }

  private normalizeUserRateRecord(value: unknown): UserRateRecord | null {
    if (!value || typeof value !== 'object') {
      return null;
    }
    const source = value as Partial<UserRateRecord>;
    const normalized: UserRateRecord = {
      campaignId: typeof source.campaignId === 'string' ? source.campaignId.trim() || null : null,
      id: this.normalizeRateText(source.id),
      fromUserId: this.normalizeRateText(source.fromUserId),
      toUserId: this.normalizeRateText(source.toUserId),
      rate: this.normalizeRateNumber(source.rate),
      mode: source.mode === 'pair' ? 'pair' : 'single',
      createdAtIso: this.normalizeRateText(source.createdAtIso),
      updatedAtIso: this.normalizeRateText(source.updatedAtIso)
    };
    if (source.ratingDomain && ratingCriteriaFor(source.ratingDomain)?.profileType === source.ratingDomain) {
      normalized.ratingDomain = source.ratingDomain;
    }
    const ownerUserId = this.normalizeRateText(source.ownerUserId);
    if (ownerUserId) {
      normalized.ownerUserId = ownerUserId;
    }
    const displayId = this.normalizeRateText(source.displayId);
    if (displayId) {
      normalized.displayId = displayId;
    }
    if (
      source.displayDirection === 'given'
      || source.displayDirection === 'received'
      || source.displayDirection === 'mutual'
      || source.displayDirection === 'met'
    ) {
      normalized.displayDirection = source.displayDirection;
    }
    if (source.socialContext === 'separated-friends' || source.socialContext === 'friends-in-common') {
      normalized.socialContext = source.socialContext;
    }
    const bridgeUserId = this.normalizeRateText(source.bridgeUserId);
    if (bridgeUserId) {
      normalized.bridgeUserId = bridgeUserId;
    }
    if (Number.isFinite(Number(source.bridgeCount))) {
      normalized.bridgeCount = Math.max(0, Math.trunc(Number(source.bridgeCount)));
    }
    if (Number.isFinite(Number(source.scoreGiven))) {
      normalized.scoreGiven = this.normalizeRateNumber(source.scoreGiven);
    }
    if (Number.isFinite(Number(source.scoreReceived))) {
      normalized.scoreReceived = this.normalizeRateNumber(source.scoreReceived);
    }
    const eventName = this.normalizeRateText(source.eventName);
    if (eventName) {
      normalized.eventName = eventName;
    }
    const happenedAtIso = this.normalizeRateText(source.happenedAtIso);
    if (happenedAtIso) {
      normalized.happenedAtIso = happenedAtIso;
    }
    if (Number.isFinite(Number(source.distanceMetersExact))) {
      normalized.distanceMetersExact = Math.max(0, Math.trunc(Number(source.distanceMetersExact)));
    } else {
      normalized.distanceMetersExact = 0;
    }
    if (source.met === true) {
      normalized.met = true;
    }
    if (source.aggregated === true) {
      normalized.aggregated = true;
      normalized.ratedUserIds = this.normalizeIdList(source.ratedUserIds, []);
      normalized.voteCount = source.voteCount;
      normalized.detailedVoteCount = source.detailedVoteCount;
    }
    if (source.ratingSnapshot) normalized.ratingSnapshot = source.ratingSnapshot;
    if (source.ratingSnapshots) normalized.ratingSnapshots = source.ratingSnapshots;
    return normalized;
  }

  private normalizeRateText(value: unknown): string {
    return `${value ?? ''}`.trim();
  }

  private normalizeRateNumber(value: unknown): number {
    if (!Number.isFinite(Number(value))) {
      return 0;
    }
    return Number(value);
  }

  private normalizeProfileExperiencesByUserId(
    value: unknown,
    fallback: WorkspaceMemorySchema[typeof PROFILE_EXPERIENCES_TABLE_NAME]['byUserId']
  ): WorkspaceMemorySchema[typeof PROFILE_EXPERIENCES_TABLE_NAME]['byUserId'] {
    if (!value || typeof value !== 'object') {
      return { ...fallback };
    }

    const next: WorkspaceMemorySchema[typeof PROFILE_EXPERIENCES_TABLE_NAME]['byUserId'] = {};
    for (const [userId, entries] of Object.entries(value as Record<string, unknown>)) {
      if (!userId.trim() || !Array.isArray(entries)) {
        continue;
      }
      next[userId] = entries
        .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object')
        .map(entry => ({
          id: `${entry['id'] ?? ''}`.trim(),
          type: `${entry['type'] ?? 'Workspace'}`.trim() as WorkspaceMemorySchema[typeof PROFILE_EXPERIENCES_TABLE_NAME]['byUserId'][string][number]['type'],
          title: `${entry['title'] ?? ''}`.trim(),
          org: `${entry['org'] ?? ''}`.trim(),
          city: `${entry['city'] ?? ''}`.trim(),
          dateFrom: `${entry['dateFrom'] ?? ''}`.trim(),
          dateTo: `${entry['dateTo'] ?? ''}`.trim(),
          description: `${entry['description'] ?? ''}`.trim()
        }))
        .filter(entry => entry.id.length > 0);
    }
    return next;
  }

  private normalizeContactsByOwnerUserId(
    value: unknown,
    fallback: WorkspaceMemorySchema[typeof CONTACTS_TABLE_NAME]['byOwnerUserId']
  ): WorkspaceMemorySchema[typeof CONTACTS_TABLE_NAME]['byOwnerUserId'] {
    if (!value || typeof value !== 'object') {
      return { ...fallback };
    }

    const next: WorkspaceMemorySchema[typeof CONTACTS_TABLE_NAME]['byOwnerUserId'] = {};
    for (const [ownerUserId, contacts] of Object.entries(value as Record<string, unknown>)) {
      const normalizedOwnerUserId = ownerUserId.trim();
      if (!normalizedOwnerUserId || !Array.isArray(contacts)) {
        continue;
      }
      const normalizedContacts = contacts
        .filter((contact): contact is Record<string, unknown> => !!contact && typeof contact === 'object')
        .map(contact => this.normalizeContact(contact))
        .filter((contact): contact is StoredContact => Boolean(contact));
      if (normalizedContacts.length > 0) {
        next[normalizedOwnerUserId] = normalizedContacts;
      }
    }
    return next;
  }

  private normalizeContact(value: Record<string, unknown>): StoredContact | null {
    const id = `${value['id'] ?? ''}`.trim();
    const userId = `${value['userId'] ?? ''}`.trim();
    if (!id && !userId) {
      return null;
    }
    return {
      id: id || userId,
      userId,
      name: `${value['name'] ?? ''}`.trim() || 'Contact',
      initials: `${value['initials'] ?? ''}`.trim(),
      gender: value['gender'] === 'woman' ? 'woman' : 'man',
      city: `${value['city'] ?? ''}`.trim(),
      avatarUrl: `${value['avatarUrl'] ?? ''}`.trim(),
      headline: `${value['headline'] ?? ''}`.trim(),
      createdAtIso: `${value['createdAtIso'] ?? ''}`.trim(),
      updatedAtIso: `${value['updatedAtIso'] ?? ''}`.trim(),
      methods: (Array.isArray(value['methods']) ? value['methods'] : [])
        .filter((method): method is Record<string, unknown> => !!method && typeof method === 'object')
        .map(method => this.normalizeContactMethod(method))
        .filter((method): method is ContactMethodDraft => Boolean(method))
    };
  }

  private normalizeContactMethod(value: Record<string, unknown>): ContactMethodDraft | null {
    const type = `${value['type'] ?? ''}`.trim() as ContactMethodType;
    const methodType: ContactMethodType = [
      'phone',
      'sms',
      'whatsapp',
      'email',
      'facebook',
      'instagram',
      'telegram',
      'linkedin',
      'website'
    ].includes(type) ? type : 'phone';
    const methodValue = `${value['value'] ?? ''}`.trim();
    if (!methodValue) {
      return null;
    }
    return {
      id: `${value['id'] ?? ''}`.trim(),
      type: methodType,
      value: methodValue
    };
  }

  private normalizeIdList(value: unknown, fallback: readonly string[]): string[] {
    return Array.isArray(value)
      ? value.map(id => String(id))
      : [...fallback];
  }

  private normalizeAssetRequestsIdsByOwnerKey(
    source: Partial<WorkspaceMemorySchema[typeof ASSET_REQUESTS_TABLE_NAME]> | undefined
  ): Record<string, string[]> {
    const normalizedById = this.normalizeAssetRequestsById(source?.byId, {});
    const normalizedIds = this.normalizeIdList(source?.ids, []);
    return this.normalizeOwnerIndex(source?.idsByOwnerKey, normalizedById, normalizedIds);
  }

  private normalizeAssetsIdsByOwnerUserId(
    raw: unknown,
    byId: WorkspaceMemorySchema[typeof ASSETS_TABLE_NAME]['byId'],
    ids: readonly string[]
  ): Record<string, string[]> {
    const index = copyOwnerIdIndex(raw, key => key.trim() || null, id => Boolean(byId[id]));
    return appendOwnerIds(byId, ids, index, record =>
      typeof record?.ownerUserId === 'string' ? record.ownerUserId.trim() : '');
  }

  private normalizeUserRatesIdsByRelevantUserId(
    normalizedById: Record<string, UserRateRecord>, normalizedIds: string[]
  ): Record<string, string[]> {
    const next: Record<string, string[]> = {};
    const times = new Map<string, number>();
    for (const id of normalizedIds) {
      const record = normalizedById[id];
      const time = Date.parse(record.happenedAtIso ?? record.updatedAtIso);
      times.set(id, Number.isFinite(time) ? time : 0);
      const relevantUserIds = new Set(
        [record.ownerUserId, record.fromUserId, record.toUserId]
          .map(value => typeof value === 'string' ? value.trim() : '')
          .filter(Boolean)
      );

      for (const userId of relevantUserIds) {
        if (record.aggregated && record.ratedUserIds?.includes(userId)) continue;
        (next[userId] ??= []).push(id);
      }
    }

    for (const ids of Object.values(next)) {
      ids.sort((left, right) => times.get(right)! - times.get(left)!);
    }
    return next;
  }
}

@Injectable({
  providedIn: 'root'
})
export class WorkspaceLocalMemoryDb extends WorkspaceMemoryDb {
  protected override get storageScope(): AppStorageScope {
    return 'demo';
  }
}

@Injectable({
  providedIn: 'root'
})
export class WorkspaceHttpMemoryDb extends WorkspaceMemoryDb {
  protected override get storageScope(): AppStorageScope {
    return 'http';
  }
}
