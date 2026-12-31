import { describe, expect, it } from 'vitest';
import { ActivityMembersBuilder } from './activity-members.builder';

describe('ActivityMembersBuilder', () => {
  it('accepts the creator and delegated administrators without granting blank ids', () => {
    const record = { creatorUserId: ' owner ', adminIds: [' ', ' delegate '] };
    expect(ActivityMembersBuilder.isEventAdminRecord(record, '  ')).toBe(false);
    expect(ActivityMembersBuilder.isEventAdminRecord(record, 'owner')).toBe(true);
    expect(ActivityMembersBuilder.isEventAdminRecord(record, ' delegate')).toBe(true);
    expect(ActivityMembersBuilder.isEventAdminRecord(record, 'other')).toBe(false);
    expect(ActivityMembersBuilder.isEventAdminRecord({creatorUserId:'owner'}, 'other')).toBe(false);
  });

  it('deduplicates imported ids in first-seen order and ignores missing ids', () => {
    expect(ActivityMembersBuilder.normalizeUserIds(undefined)).toEqual([]);
    const ids = JSON.parse('[" a ", null, " ", "b", "a"]');
    expect(ActivityMembersBuilder.normalizeUserIds(ids)).toEqual(['a', 'b']);
  });
});
