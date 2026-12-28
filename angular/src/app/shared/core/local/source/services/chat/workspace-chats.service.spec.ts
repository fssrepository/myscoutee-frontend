import { describe, expect, it, vi } from 'vitest';
import { WorkspaceLocalChatsService } from './workspace-chats.service';

describe('Linked chat membership in local mode', () => {
  it('reads the viewer’s inviter from the existing batch and hides a blocked inviter', () => {
    const queryRecordsByOwners = vi.fn(() => new Map([['event:e', [
      { userId: 'other', status: 'accepted', invitedByUserId: 'other-inviter' },
      { userId: 'guest', role: 'Member', status: 'accepted', invitedByUserId: 'host' }
    ]]]));
    const isHiddenPeer = vi.fn(() => false);
    const service = Object.assign(Object.create(WorkspaceLocalChatsService.prototype), {
      activityMembersRepository: { queryRecordsByOwners }, chatsRepository: { isHiddenPeer },
      activityResourcesRepository: { queryRecordsByOwnerIds: () => [] },
      activitySubEventStageRuntimeRepository: { queryRecordsByOwnerIds: () => [] }
    });
    const record = { ownerUserId: 'guest', ownerId: 'e', channelType: 'mainEvent' };
    const chats = new Map([['e', { ...record, memberIds: ['guest', 'host'] }]]);
    service.patchChatDtosWithMetrics([record], chats);
    expect(queryRecordsByOwners).toHaveBeenCalledOnce();
    expect(chats.get('e')).toMatchObject({ invitedByUserId: 'host', canLeave: true });
    isHiddenPeer.mockReturnValue(true);
    service.patchChatDtosWithMetrics([record], chats);
    expect(chats.get('e')).toHaveProperty('invitedByUserId', undefined);
  });
});
