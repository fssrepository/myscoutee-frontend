export class ActivityMembersBuilder {

  static isEventAdminRecord(record: {
    creatorUserId: string;
    adminIds?: string[];
  }, userId: string): boolean {
    const normalizedUserId = userId?.trim();
    if (!normalizedUserId) {
      return false;
    }
    return record.creatorUserId?.trim() === normalizedUserId
      || record.adminIds?.some(id => id?.trim() === normalizedUserId) === true;
  }

  static normalizeUserIds(userIds: readonly string[] | undefined): string[] {
    return Array.from(new Set((userIds ?? [])
      .map(userId => `${userId ?? ''}`.trim())
      .filter(userId => userId.length > 0)));
  }
}
