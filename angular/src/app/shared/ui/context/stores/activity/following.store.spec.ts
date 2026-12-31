import '@angular/compiler';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogStore } from '@fssrepository/myscoutee-components';
import { FollowingService } from '../../../../core/base/services/accounts/following.service';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { describe, expect, it, vi } from 'vitest';
import { FollowingStore } from './following.store';
import type { FollowingChangeResult, FollowingState } from '../../../../core/contracts/accounts/following.interface';

function setup(count: number) {
  const stateRef = signal<FollowingState>({ organizerIds: ['organizer'], eventCount: count });
  let resolve!: (result: FollowingChangeResult) => void;
  let reject!: (reason: Error) => void;
  const task = new Promise<FollowingChangeResult>((yes, no) => { resolve = yes; reject = no; });
  const host: any = { revision: 0, stateRef, profile: { activeUserId: () => 'viewer' }, service: { change: vi.fn(() => task) } };
  return { host, stateRef, resolve, reject };
}

describe('following committed state and delta', () => {
  it.each([
    [2, 3, 5], [5, -3, 2], [5, 0, 5], [0, 3, 5], [5, 3, 5]
  ])('reconciles starting %s with delta %s to %s only after save', async (before, delta, after) => {
    const { host, stateRef, resolve } = setup(before);
    const oldRevision = host.revision;
    const saving = FollowingStore.prototype.change.call(host, 'organizer', delta >= 0);
    expect(stateRef().eventCount).toBe(before);
    resolve({ organizerIds: ['organizer'], eventCount: after, eventCountDelta: delta });
    await saving;
    expect(stateRef().eventCount).toBe(after);
    FollowingStore.prototype.applySnapshot.call(host, 'viewer', { organizerIds: [], eventCount: 99 }, oldRevision);
    expect(stateRef().eventCount).toBe(after);
    expect(stateRef()).not.toHaveProperty('eventCountDelta');
  });
  it('does not remove relationship or decrement when save fails', async () => {
    const { host, stateRef, reject } = setup(3);
    const saving = FollowingStore.prototype.change.call(host, 'organizer', false);
    reject(new Error('Save failed'));
    await expect(saving).rejects.toThrow('Save failed');
    expect(stateRef()).toEqual({ organizerIds: ['organizer'], eventCount: 3 });
  });
});

it('scopes snapshots, member requests and the pending confirmation to the selected profile', async () => {
  const activeUserId = signal('');
  const members = vi.fn().mockResolvedValue([]);
  const service = { members, change: vi.fn().mockResolvedValue({ organizerIds: [], eventCount: 0, eventCountDelta: -1 }) };
  const open = vi.fn();
  TestBed.configureTestingModule({ providers: [
    { provide: FollowingService, useValue: service }, { provide: WorkspaceUserProfileStore, useValue: { activeUserId } },
    { provide: DialogStore, useValue: { open } }
  ] });
  const following = TestBed.inject(FollowingStore);
  TestBed.tick();
  expect(following.captureRevision()).toBe(0);
  activeUserId.set('alice');
  TestBed.tick();
  const version = following.captureRevision();
  const snapshot = { organizerIds: ['host'], eventCount: 1 };
  following.applySnapshot('alice', undefined, version);
  following.applySnapshot('bob', snapshot, version);
  expect(following.memberCount()).toBe(0);
  following.applySnapshot('alice', snapshot, version);
  expect(following.memberCount()).toBe(1);
  const ids = following.followedIds();
  expect(ids.has('host')).toBe(true);
  expect(following.followedIds()).toBe(ids);
  await following.members();
  expect(members).toHaveBeenCalledWith('alice');
  const commit = vi.fn();
  following.confirmChange('host', 'Host', false, commit);
  const saving = open.mock.lastCall![0].onConfirm();
  activeUserId.set('bob');
  TestBed.tick();
  await saving;
  expect(commit).not.toHaveBeenCalled();
  expect(following.followedIds().has('host')).toBe(false);
  expect(following.memberCount()).toBe(0);
  following.confirmChange('host', 'Host', true);
  await open.mock.lastCall![0].onConfirm();
  expect(service.change).toHaveBeenLastCalledWith('bob', 'host', true);
  following.confirmChange('host', 'Host', false);
  activeUserId.set('alice');
  await open.mock.lastCall![0].onConfirm();
  expect(service.change).toHaveBeenCalledTimes(2);
});
