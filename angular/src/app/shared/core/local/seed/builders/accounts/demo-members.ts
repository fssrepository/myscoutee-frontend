import type { WorkspaceUserRecord } from '../../../source/entity/accounts/workspace-user.entity';
import { SeedUserBuilder } from './user-seed.builder';

// The fixed, ordered participants for demo chats and events. Live profiles live in the user table.
export const DEMO_MEMBERS: readonly WorkspaceUserRecord[] = SeedUserBuilder.buildExpandedDemoUsers(50);
export const DEMO_MEMBERS_BY_ID: ReadonlyMap<string, WorkspaceUserRecord> =
  new Map(DEMO_MEMBERS.map(user => [user.id, user]));

// Fixture names identify the original participants, even after a profile is renamed.
const accountIds = new Map(DEMO_MEMBERS.map(user => [user.name, user.id]));

export function demoAccountId(name: string): string {
  const id = accountIds.get(name);
  if (!id) throw new Error(`Unknown demo participant: ${name}`);
  return id;
}

export function communityAccountLookup(users: Readonly<Record<string, WorkspaceUserRecord>>) {
  return (name: string): string => {
    const id = demoAccountId(name);
    if (!users[id] || users[id].workspaceGroupId) throw new Error(`Missing Community actor: ${name}`);
    return id;
  };
}
