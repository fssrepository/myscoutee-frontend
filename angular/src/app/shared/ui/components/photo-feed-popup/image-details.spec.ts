import { TestBed } from '@angular/core/testing';
import { ImageGalleryStore, ImageGalleryRequest } from '@fssrepository/myscoutee-components';

import { PhotoFeedConverter } from '../../converters/content/photo-feed.converter';
import { MYSCOUTEE_IMAGE_DETAILS as adapter } from './image-details';

describe('MyScoutee gallery event requirement', () => {
  it('requires a saved event on each uploaded image only when configured', async () => {
    const store = TestBed.runInInjectionContext(() => new ImageGalleryStore()), save = vi.fn();
    const event = { id: 'event', title: 'Event', organizerId: 'host', organizerName: 'Host', location: 'Park' };
    const token = store.open({ images: ['one', 'two'], slotCount: 5, readOnly: false, title: '',
      uploadOwnerId: 'uploader', uploadEntityId: 'post', onSave: save, detailsConfig: { eventRequired: true } });
    expect(store.invalid()).toBe(true);
    await store.save(token);
    expect(save).not.toHaveBeenCalled();
    store.updateDetails(token, { one: { location: 'Park', caption: '', event } });
    expect(store.invalid()).toBe(true);
    store.updateImages(token, ['one']);
    expect(store.invalid()).toBe(false);
    await store.save(token);
    expect(save).toHaveBeenCalledOnce();
    store.open({ images: ['one'], slotCount: 5, readOnly: false, title: '', uploadOwnerId: 'uploader', uploadEntityId: 'event' });
    expect(store.invalid()).toBe(false);
  });
});

describe('Photo feed event details', () => {
  const event = { id: 'e', title: 'Run', organizerId: 'host', organizerName: 'Alex', location: 'Park' };
  const blank = { location: '', caption: '' };
  const linked = { ...blank, event };
  const required = { eventRequired: true };

  it('requires an event in the feed and preserves optional photos in other editors', async () => {
    expect(adapter.field(blank, {}, false)).toBeNull();
    expect(adapter.valid(undefined, {})).toBe(true);
    expect(adapter.valid(undefined, required)).toBe(false);
    expect(adapter.valid(linked, required)).toBe(true);
    expect(adapter.showLocation({}, false)).toBe(true);
    expect(adapter.showLocation(required, false)).toBe(false);
    expect(adapter.showLocation(required, true)).toBe(true);
    const field = adapter.field(blank, required, false)!;
    expect(field.items[0]).toMatchObject({ label: 'feed.event.select', palette: 'danger', disabled: false });
    expect(await field.select!()).toBeNull();
    const readOnly = adapter.field(linked, {}, true)!;
    expect(readOnly.description).toBe('Alex');
    expect(readOnly.items[0]).toMatchObject({ label: 'Run', palette: 'blue', disabled: true });
    expect(adapter.field(blank, required, true)?.description).toBeUndefined();
  });

  it('updates location on selection and keeps the original details on cancellation', async () => {
    const next = { ...event, id: 'new', location: 'Hall' };
    const selectEvent = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(next);
    const field = adapter.field(linked, { ...required, selectEvent }, false)!;
    expect(await field.select!()).toBeNull();
    expect(await field.select!()).toEqual({ ...blank, event: next, location: 'Hall' });
    expect(selectEvent).toHaveBeenCalledWith(event);
    expect(linked.event).toBe(event);
  });

  it('checks organizer actions across photos, including photos without an event', () => {
    const post = { id: 'p', creatorUserId: 'owner', creatorName: 'Pat', creatorAvatarUrl: '',
      createdAtIso: '2026-01-01T00:00:00Z', imageUrls: ['one', 'two'], distanceKm: 5, imageDetails: { two: linked } };
    expect(PhotoFeedConverter.convert(post).hasMenuOptions).toBe(false);
    expect(PhotoFeedConverter.convert(post, 'host').hasMenuOptions).toBe(false);
    expect(PhotoFeedConverter.convert(post, 'owner').hasMenuOptions).toBe(true);
    const cards = PhotoFeedConverter.convertList([post, { ...post, imageDetails: { one: { ...blank, caption: 'Start' } } }], 'viewer');
    expect(cards[0]).toMatchObject({ title: 'Pat', hasMenuOptions: true });
    expect(cards[1]).toMatchObject({ title: 'Start', hasMenuOptions: false });
  });
});
