import { UiDateUtils } from '@fssrepository/myscoutee-components/foundation';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';

import type * as AssetContracts from '../../../contracts/assets/asset.interface';

export type TicketIndex = ReturnType<typeof AssetTicketBuilder.index>;

type TicketHolder = {
  id?: string | null;
  name?: string | null;
  initials?: string | null;
  images?: readonly string[] | null;
  age?: number | null;
  city?: string | null;
};

export class AssetTicketBuilder {
  static identity(row: AssetContracts.AssetTicketDTO): string {
    return `${row.type}:${row.id}`;
  }

  static revision(row: AssetContracts.AssetTicketDTO): string {
    const explicit = `${row.revision ?? ''}`.trim();
    if (explicit) {
      return explicit;
    }
    return [
      row.scanCode,
      row.status,
      row.usedAtIso,
      row.issuedAtIso,
      row.title,
      row.subtitle,
      row.detail,
      row.dateIso,
      row.startAt,
      row.endAt,
      row.imageUrl,
      row.visibility,
      row.creatorName,
      row.creatorAvatarUrl,
      row.workspaceGroupName,
      row.avatarInitials,
      row.creatorInitials,
      row.distanceMetersExact,
      row.isAdmin,
      row.holderUserId
    ].map(value => `${value ?? ''}`).join('\u001f');
  }

  static pollPosition(row: AssetContracts.AssetTicketDTO): string {
    return row.dateIso;
  }

  static index(rows: readonly AssetContracts.AssetTicketDTO[], order: AssetContracts.AssetTicketPageQueryDTO['order']) {
    const now = Date.now();
    let expires = Infinity;
    const visible: { row: AssetContracts.AssetTicketDTO; start: number }[] = [];
    rows.forEach(row => {
      const start = Date.parse(row.dateIso) || 0;
      const end = Date.parse(row.endAt ?? '');
      const until = end > 0 ? end : start;
      if (until >= now) expires = Math.min(expires, until);
      if ((until < now) === (order === 'past')) visible.push({ row, start });
    });
    visible.sort((a, b) => a.start - b.start);
    if (order === 'past') visible.reverse();
    const positions = new Map<string, number>();
    const items = visible.map(({ row }, index) => {
      positions.set(this.identity(row), index);
      return row;
    });
    return { items, positions, now, expires, order };
  }

  static page(
    index: TicketIndex, query: AssetContracts.AssetTicketPageQueryDTO
  ): AssetContracts.AssetTicketPageResultDTO {
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const size = Math.max(1, Math.trunc(Number(query.pageSize) || 1));
    const start = page * size;
    const length = Math.max(0, Math.min(size, index.items.length - start));
    return { items: Array.from({length}, (_, i) => ({...index.items[start + i]})), total: index.items.length };
  }

  static sync(
    index: TicketIndex, request: AssetContracts.AssetTicketSyncRequestDTO, partialTotal?: number
  ): AssetContracts.AssetTicketSyncResultDTO {
    const known = new Map<string, string>();
    request.knownItems.forEach(item => {
      const id = item.id.trim();
      if (id) known.set(id, item.revision);
    });
    const removedIds: string[] = [];
    const upserts: AssetContracts.AssetTicketDTO[] = [];
    let firstNew = 0;
    known.forEach((revision, id) => {
      const position = index.positions.get(id);
      if (position === undefined) {
        if (partialTotal === undefined) removedIds.push(id);
      } else {
        if (position === firstNew) firstNew++;
        const current = index.items[position];
        if (this.revision(current) !== revision) upserts.push({ ...current });
      }
    });
    const limit = Math.max(1, Math.trunc(Number(request.limit) || 18));
    const loaded = (index.positions.get(request.loadedTail?.id.trim() ?? '') ?? -1) + 1;
    const stop = Math.min(index.items.length, Math.max(known.size, loaded) + limit);
    // Compare all known revisions above. Only new IDs within the window may be appended.
    let position = firstNew;
    while (position < stop && (partialTotal !== undefined || known.size - removedIds.length < index.positions.size)) {
      const row = index.items[position++];
      const id = this.identity(row);
      if (known.has(id)) continue;
      upserts.push({ ...row });
      known.set(id, '');
    }
    return { upserts, removedIds, total: partialTotal ?? index.items.length };
  }

  static createScanPayload(
    row: AssetContracts.AssetTicketDTO,
    holder: TicketHolder
  ): AssetContracts.TicketScanPayloadDTO {
    const issuedAtIso = `${row.issuedAtIso ?? row.startAt ?? row.dateIso}`.trim() || row.dateIso;
    const userId = row.holderUserId.trim() || holder.id?.trim() || '';
    const userName = holder.name?.trim() || 'Ticket Holder';
    const holderAge = Math.max(0, Math.trunc(Number(holder.age) || 0));
    const holderCity = holder.city?.trim() || '';
    return {
      code: row.scanCode.trim(),
      holderUserId: userId,
      holderName: userName,
      holderInitials: holder.initials?.trim() || AppUtils.initialsFromText(userName),
      holderAvatarUrl: AppUtils.firstImageUrl(holder.images),
      holderAge,
      holderCity,
      holderRole: row.isAdmin ? 'Admin' : 'Member',
      eventId: row.id,
      eventTitle: row.title,
      eventSubtitle: row.subtitle,
      eventTimeframe: row.detail,
      eventDateLabel: this.dateLabel(row),
      issuedAtIso,
      usedAtIso: `${row.usedAtIso ?? ''}`.trim()
    };
  }

  static createDemoScanCode(eventId: string, holderUserId: string): string {
    const normalizedEventId = eventId.trim();
    const normalizedHolderUserId = holderUserId.trim();
    if (!normalizedEventId || !normalizedHolderUserId) {
      return '';
    }
    const source = `${normalizedEventId.length}:${normalizedEventId}\u001f${normalizedHolderUserId}`;
    const token = [0, 1, 2, 3]
      .map(round => this.demoScanHash(`ticket:${round}\u001f${source}`)
        .toString(16)
        .padStart(8, '0'))
      .join('');
    return `DEMO-${token}`;
  }

  static isDemoScanCode(code: string): boolean {
    return /^DEMO-[0-9a-f]{32}$/.test(code.trim());
  }

  private static demoScanHash(value: string): number {
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
  }

  static dateLabel(row: AssetContracts.AssetTicketDTO): string {
    const parsed = new Date(row.dateIso);
    if (Number.isNaN(parsed.getTime())) {
      return row.detail;
    }
    return `${UiDateUtils.shortMonthDayLabel(parsed)}, ${UiDateUtils.clockTimeLabel(parsed)}`;
  }

  static groupLabel(dateIso: string): string {
    const parsed = new Date(dateIso);
    if (Number.isNaN(parsed.getTime())) {
      return 'Date unavailable';
    }
    return UiDateUtils.weekdayMonthDayLabel(parsed);
  }
}
