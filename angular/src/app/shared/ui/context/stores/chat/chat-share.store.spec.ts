import { TestBed } from '@angular/core/testing';
import { EventChatsService } from '../../../../core/base/services/chat/event-chats.service';
import type { ChatDTO, ChatMessageDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import { ChatShareStore } from './chat-share.store';

describe('ChatShareStore', () => {
  const chat = { id: 'chat-1' } as ChatDTO;
  const event = { kind: 'event' as const, entityId: 'event-1', title: 'Event' };
  const oldShare = { id: 'old-message', attachments: [{ type: 'event', entityId: event.entityId, title: event.title }] } as ChatMessageDto;
  let store: ChatShareStore;
  let load: ReturnType<typeof vi.fn>;
  const confirm = () => store.handleMenu({ id: 'chat-share-confirm', item: { id: 'chat-share-confirm' }, sourceEvent: new Event('click') });
  beforeEach(() => {
    load = vi.fn().mockResolvedValue([oldShare]);
    TestBed.configureTestingModule({ providers: [{ provide: EventChatsService, useValue: { queryChatSharedMessages: load } }] });
    store = TestBed.inject(ChatShareStore);
  });
  afterEach(() => TestBed.resetTestingModule());

  it('restores earlier shares without reading the visible message page, and only applies on confirmation', async () => {
    store.open(chat, 'event');
    await Promise.resolve();
    expect(store.selection(event)?.selected).toBe(true);
    store.toggle(event);
    expect(store.applyRequest()).toBeNull();
    confirm();
    expect(store.takeRequest('another-chat')).toBeNull();
    const request = store.takeRequest(chat.id)!;
    expect([...request.removals.keys()]).toEqual(['old-message']);
    expect(request.additions).toEqual([]);
    expect(store.takeRequest(chat.id)).toBeNull();
    store.removed(request, 'old-message');
    store.finish(request, true);
    expect(store.completed()?.id).toBe(request.id);
  });

  it('submits new selections and newly unticked old shares together, with one item per new message', async () => {
    store.open(chat, 'event');
    await Promise.resolve();
    const second = {...event, entityId: 'event-2'};
    const third = {...event, entityId: 'event-3'};
    const cancelled = {...event, entityId: 'never-sent'};
    store.toggle(event);
    store.toggle(second); store.toggle(third);
    store.toggle(cancelled); store.toggle(cancelled);
    confirm();
    const request = store.takeRequest(chat.id)!;
    expect(request.additions).toEqual([second, third]);
    expect([...request.removals.keys()]).toEqual(['old-message']);
    expect(store.busy()).toBe(true);
    store.removed(request, 'old-message');
    store.added(request, second, {id: 'message-2'} as ChatMessageDto);
    store.added(request, third, {id: 'message-3'} as ChatMessageDto);
    store.finish(request, true);
    expect(store.changed()).toBe(false);
  });

  it('does not re-send additions already acknowledged before a partial failure', async () => {
    store.open(chat, 'event');
    await Promise.resolve();
    const second = { ...event, entityId: 'event-2' };
    const third = { ...event, entityId: 'event-3' };
    store.toggle(second); store.toggle(third); confirm();
    const request = store.takeRequest(chat.id)!;
    store.added(request, second, { id: 'new-message' } as ChatMessageDto);
    store.finish(request, false);
    confirm();
    expect(store.takeRequest(chat.id)?.additions).toEqual([third]);
  });

  it('ignores a late selection load from a closed or replaced picker', async () => {
    let resolve!: (messages: ChatMessageDto[]) => void;
    load.mockReturnValueOnce(new Promise<ChatMessageDto[]>(done => { resolve = done; }));
    store.open(chat, 'event');
    store.close('event');
    load.mockResolvedValueOnce([]);
    store.open({ id: 'other-chat' } as ChatDTO, 'asset');
    await Promise.resolve();
    resolve([oldShare]);
    await Promise.resolve();
    expect(store.session()?.chat.id).toBe('other-chat');
    expect(store.selected().size).toBe(0);
  });

  it('keeps selection disabled when its persisted baseline could not be loaded', async () => {
    load.mockRejectedValueOnce(new Error('offline'));
    store.open(chat, 'event');
    await Promise.resolve();
    store.toggle(event); confirm();
    expect(store.error()).toBe(true);
    expect(store.selection(event)?.disabled).toBe(true);
    expect(store.applyRequest()).toBeNull();
  });

  const asset = { kind: 'asset' as const, entityId: 'boat', title: 'Boat' };
  const menu = (id: string, action?: 'remove') =>
    store.handleMenu({ id, item: { id }, action, sourceEvent: new Event('click') });
  function items(kind: 'event' | 'asset' = 'event') {
    const control = store.controls(kind)[0];
    if (!('items' in control)) throw new Error('Missing menu');
    return control.items!;
  }

  it('displays the selection count and permits removal only via the basket action', async () => {
    expect(store.controls('event')).toEqual([]);
    expect(store.selection(asset)).toBeNull();
    expect(menu('unrelated')).toBe(false);
    store.open(chat, 'event');
    expect(items()).toMatchObject([{ disabled: true, progress: { state: 'loading' } }]);
    await Promise.resolve();
    expect(items()).toMatchObject([
      { counter: 1, items: [{ icon: 'event', label: 'Event' }] },
      { disabled: true, progress: null }
    ]);
    const remove = 'chat-share-remove:event:event-1';
    menu(remove);
    menu('chat-share-remove:event:missing', 'remove');
    expect(store.selected().size).toBe(1);
    menu(remove, 'remove');
    expect(items()).toMatchObject([{ id: 'chat-share-confirm', disabled: false }]);
    confirm();
    expect(items()).toMatchObject([{ disabled: true, progress: { state: 'loading' } }]);
    store.close('event');
    store.cancelForChat('');
    store.cancelForChat('other');
    expect(store.busy()).toBe(true);
    store.cancelForChat(chat.id);
    expect(store.takeRequest(chat.id)).toBeNull();
    expect(store.busy()).toBe(false);
    expect(store.ready()).toBe(false);
  });

  it('retries one failed read, guards double clicks and keeps failed writes on the confirm path', async () => {
    load.mockRejectedValueOnce(new Error('offline'));
    store.open(chat, 'asset');
    await Promise.resolve();
    expect(items('asset')).toMatchObject([
      { id: 'chat-share-retry', icon: 'refresh', progress: { state: 'error' } }
    ]);
    menu('chat-share-retry');
    menu('chat-share-retry');
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(2);
    store.toggle(asset);
    expect(items('asset')[0]).toMatchObject({ items: [{ icon: 'inventory_2', label: 'Boat' }] });
    confirm();
    const request = store.takeRequest(chat.id)!;
    store.finish(request, false);
    expect(items('asset')[1]).toMatchObject({
      id: 'chat-share-confirm',
      icon: 'done',
      palette: 'danger',
      disabled: false
    });
    menu('chat-share-retry');
    expect(load).toHaveBeenCalledTimes(2);
    confirm();
    expect(store.takeRequest(chat.id)?.additions).toEqual([asset]);
  });

  it('clears loading when closed and ignores a late failure and stale menu events', async () => {
    load.mockRejectedValueOnce(new Error('offline'));
    store.open(chat, 'event');
    store.close('asset');
    expect(store.active('event')).toBe(true);
    store.close('event');
    await Promise.resolve();
    expect(store.loading()).toBe(false);
    expect(store.error()).toBe(false);
    menu('chat-share-retry');
    expect(load).toHaveBeenCalledTimes(1);
    store.open(chat, 'event');
    await Promise.resolve();
    store.toggle(event);
    store.close('event');
    confirm();
    expect(store.applyRequest()).toBeNull();
    expect(store.selected().size).toBe(0);
  });

  it('only retries outstanding message ids and ignores acknowledgments from a cancelled chat', async () => {
    load.mockResolvedValueOnce([
      {},
      { attachments: [{ type: 'asset' }, { type: 'event' }] },
      oldShare,
      { ...oldShare, id: 'duplicate' }
    ]);
    store.open(chat, 'event');
    await Promise.resolve();
    expect(store.selected().size).toBe(1);
    store.toggle(event);
    confirm();
    const request = store.takeRequest(chat.id)!;
    store.removed(request, 'old-message');
    store.finish(request, false);
    confirm();
    expect([...store.takeRequest(chat.id)!.removals.keys()]).toEqual(['duplicate']);
    store.cancelForChat(chat.id);
    store.open(chat, 'event');
    await Promise.resolve();
    store.removed(request, 'old-message');
    store.added(request, asset, oldShare);
    store.finish(request, false);
    expect(store.changed()).toBe(false);
    expect(store.error()).toBe(false);
  });
});
