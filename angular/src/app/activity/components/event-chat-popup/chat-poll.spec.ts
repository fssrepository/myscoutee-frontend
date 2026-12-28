import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { parsePollState } from './chat-message-content';
import { EventChatPopupComponent } from './event-chat-popup.component';

const options = [
  { id: 'one', text: 'Today', votes: [{ userId: 'me' }, { userId: 'other', name: 'Sam' }] },
  { id: 'two', text: 'Tomorrow', votes: [] }
];
const poll = { id: 'poll', type: 'poll' as const, title: 'When?', description: JSON.stringify({ question: 'When?', options }) };
const image = { id: 'photo', type: 'image' as const };
const message = { id: 'message', attachments: [poll, image] };

function pollView() {
  const updateChatMessage = vi.fn().mockResolvedValue(true);
  const view = Object.assign(Object.create(EventChatPopupComponent.prototype), {
    activeUserId: () => 'me', session: () => ({ item: { id: 'chat' } }),
    pollQuestionDraft: '', pollOptionDrafts: [], chatInitialLoadPending: false,
    resetVoiceRecorder: vi.fn(), sendLocalAttachmentMessage: vi.fn(),
    messages: () => [message], pollVoteMessageId: signal(''), pollVoteAttachmentId: signal(''),
    selectedPollOptionByMessageId: signal({}), pollVoteMutationSequenceByMessageId: new Map(),
    resolveOptimisticSenderPresentation: () => ({ senderAvatar: { initials: 'AM', gender: 'female' } }),
    chatsService: { updateChatMessage }, replaceExistingChatMessage: vi.fn(),
    schedulePendingMessageTimeout: vi.fn(), clearPendingMessageTimeout: vi.fn(),
    clearPendingMessageState: vi.fn(), cdr: { markForCheck: vi.fn() }
  });
  return { view, updateChatMessage };
}

describe('Event chat polls', () => {
  it('requires a question and two options, limits the editor to six, then sends a clean draft', () => {
    const { view } = pollView();
    view.openPollComposer();
    expect(view.resetVoiceRecorder).toHaveBeenCalledOnce();
    expect(view.pollOptionDrafts).toEqual(['', '']);
    view.pollQuestionDraft = ' When? ';
    view.pollOptionDrafts = [' Today ', 'Tomorrow'];
    view.removePollOption(1);
    expect(view.pollOptionDrafts).toEqual([' Today ', '']);
    view.sendPoll();
    expect(view.sendLocalAttachmentMessage).not.toHaveBeenCalled();
    for (let i = 0; i < 5; i++) view.addPollOption();
    expect(view.pollOptionDrafts).toHaveLength(6);
    view.pollOptionDrafts[2] = ' Tomorrow ';
    view.removePollOption(1);
    expect(view.pollOptionDrafts).toHaveLength(5);
    expect(view.validPollDraft).toBe(true);
    view.chatInitialLoadPending = true;
    view.sendPoll();
    expect(view.sendLocalAttachmentMessage).not.toHaveBeenCalled();
    view.chatInitialLoadPending = false;
    view.sendPoll();
    expect(view.sendLocalAttachmentMessage).toHaveBeenCalledOnce();
    const [sent] = view.sendLocalAttachmentMessage.mock.calls[0];
    expect(sent).toMatchObject({ type: 'poll', title: 'When?' });
    expect(parsePollState(sent)).toMatchObject({ question: 'When?', options: [
      { id: sent.id + ':option:1', text: 'Today', votes: [] },
      { id: sent.id + ':option:2', text: 'Tomorrow', votes: [] }
    ] });
    expect(view.pollComposerOpen).toBe(false);
    expect(view.pollQuestionDraft).toBe('');
    expect(view.validPollDraft).toBe(false);
  });

  it('restores the current vote, rejects empty identifiers and cancels without sending', () => {
    const { view, updateChatMessage } = pollView();
    view.openPollVoteDialog(message, { ...poll, id: ' ' });
    expect(view.pollVoteMessageId()).toBe('');
    view.openPollVoteDialog(message, poll);
    expect(view.selectedPollOptionId(message, poll)).toBe('one');
    expect(view.pollVoteActionMenuItems(message, poll)).toMatchObject([
      { id: 'poll-vote-cancel' }, { id: 'poll-vote-submit', disabled: true }
    ]);
    view.selectPollOption(message, poll, { id: ' ' });
    expect(view.canSubmitPollVote(message, poll)).toBe(false);
    view.selectPollOption(message, poll, options[1]);
    expect(view.canSubmitPollVote(message, poll)).toBe(true);
    view.onPollVoteActionSelect(message, poll, { id: 'poll-vote-cancel' });
    expect(view.pollVoteMessageId()).toBe('');
    expect(view.pollVoteAttachmentId()).toBe('');
    expect(updateChatMessage).not.toHaveBeenCalled();
  });

  it('moves only my vote, retains the other attachment and clears pending state on confirmation', async () => {
    const { view, updateChatMessage } = pollView();
    view.openPollVoteDialog(message, poll);
    view.selectPollOption(message, poll, options[1]);
    view.onPollVoteActionSelect(message, poll, { id: 'poll-vote-submit' });
    const [pending] = view.replaceExistingChatMessage.mock.calls[0];
    expect(pending.deliveryState).toBe('pending');
    expect(pending.attachments[1]).toEqual(image);
    expect(parsePollState(pending.attachments[0]).options).toMatchObject([
      { votes: [{ userId: 'other', name: 'Sam' }] },
      { votes: [{ userId: 'me', initials: 'AM' }] }
    ]);
    expect(parsePollState(poll).options[0].votes).toHaveLength(2);
    expect(updateChatMessage).toHaveBeenCalledWith({ id: 'chat' }, 'message', { attachments: pending.attachments });
    expect(view.schedulePendingMessageTimeout).toHaveBeenCalledWith('message');
    expect(view.pollVoteMessageId()).toBe('');
    await Promise.resolve();
    expect(view.clearPendingMessageTimeout).toHaveBeenCalledWith('message');
    expect(view.clearPendingMessageState).toHaveBeenCalledWith('message');
  });

  it.each(['resolve', 'reject'])('ignores a stale %s while a replacement vote is pending', async outcome => {
    const { view, updateChatMessage } = pollView();
    let finish!: () => void;
    const earlier = new Promise<boolean>((resolve, reject) => {
      finish = () => outcome === 'resolve' ? resolve(true) : reject(new Error('offline'));
    });
    let confirm!: (value: boolean) => void;
    const latest = new Promise<boolean>(resolve => { confirm = resolve; });
    updateChatMessage.mockReturnValueOnce(earlier).mockReturnValueOnce(latest);
    view.selectPollOption(message, poll, options[1]);
    view.submitPollVote(message, poll);
    const [pending] = view.replaceExistingChatMessage.mock.calls[0];
    view.selectPollOption(pending, pending.attachments[0], options[0]);
    view.submitPollVote(pending, pending.attachments[0]);
    finish();
    await earlier.catch(() => undefined);
    expect(view.clearPendingMessageState).not.toHaveBeenCalled();
    confirm(true);
    await latest;
    expect(view.clearPendingMessageState).toHaveBeenCalledExactlyOnceWith('message');
  });

  it('keeps an unconfirmed vote pending for the normal message timeout', async () => {
    const { view, updateChatMessage } = pollView();
    updateChatMessage.mockResolvedValueOnce(null);
    view.submitPollVote(message, poll);
    expect(updateChatMessage).not.toHaveBeenCalled();
    view.selectPollOption(message, poll, options[1]);
    view.submitPollVote(message, poll);
    await Promise.resolve();
    expect(view.schedulePendingMessageTimeout).toHaveBeenCalledWith('message');
    expect(view.clearPendingMessageState).not.toHaveBeenCalled();
  });
});
