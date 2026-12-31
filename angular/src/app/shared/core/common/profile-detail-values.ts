import type { ProfileDetailFormGroup } from '../contracts/accounts/profile.interface';

/** Imported profiles can repeat keys. Keep the first answer, including an explicit clear. */
export function profileDetailValues(groups: readonly ProfileDetailFormGroup[] | undefined): ReadonlyMap<string, string> {
  const details = new Map<string, string>();
  for (const group of groups ?? []) {
    for (const row of group.rows ?? []) {
      const key = (row.labelKey ?? '').trim().toLowerCase();
      if (!details.has(key)) details.set(key, `${row.value ?? ''}`.trim());
    }
  }
  return details;
}
