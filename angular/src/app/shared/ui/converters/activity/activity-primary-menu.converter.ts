import type { PopupMenuControl } from '@fssrepository/myscoutee-components';
import type { ActivitiesPrimaryFilter } from '../../../core/contracts/common/activity.interface';

export const activitySections = {
  rates: { key: 'rates', icon: 'star', palette: 'gold' },
  chats: { key: 'chats', icon: 'chat', palette: 'blue' },
  events: { key: 'events', icon: 'event', palette: 'orange' },
  assets: { key: 'assets', icon: 'inventory_2', palette: 'teal' }
} as const;

const primary = Object.values(activitySections);
type Section = keyof typeof activitySections;
export type ActivityPrimarySelection = { menu: 'primary'; value: Section };

export function activityPrimaryFilters(lite: boolean) {
  return lite ? primary.filter(item => item.key === 'rates' || item.key === 'chats') : primary;
}

export function activityPrimaryMenu(
  active: ActivitiesPrimaryFilter | 'assets',
  lite: boolean,
  counts: Record<Section, number>
): PopupMenuControl<ActivityPrimarySelection> {
  const options = activityPrimaryFilters(lite);
  const items = options.map(({ key, icon, palette }) => ({
    id: 'primary:' + key, label: key, icon, palette, kind: 'radio' as const,
    surface: 'tinted' as const, active: key === active,
    counter: counts[key] > 0 ? { value: counts[key], max: 99 } : null,
    context: { menu: 'primary' as const, value: key }
  }));
  const { label, icon, palette, counter } = items.find(item => item.active) ?? items.find(item => item.context.value === 'chats')!;
  return { kind: 'menu', id: 'primary', trigger: { label, icon, palette, layout: 'pill', counter }, items };
}
