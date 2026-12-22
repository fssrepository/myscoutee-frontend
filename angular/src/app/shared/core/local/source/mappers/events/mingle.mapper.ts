import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { LocalMingleSession } from '../../entity/events/mingle.entity';

export function completedMinglePeerIds(session: LocalMingleSession | undefined, viewerId: string): string[] {
  return [...new Set((session?.rounds ?? []).filter(round => round.completedAtIso)
    .flatMap(round => round.tables.filter(table => table.memberUserIds.includes(viewerId)))
    .flatMap(table => table.memberUserIds))].filter(id => id !== viewerId).sort(AppUtils.compareCodeUnits);
}
