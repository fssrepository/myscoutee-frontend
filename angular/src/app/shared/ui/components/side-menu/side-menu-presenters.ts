import { type AppMenuItem, type AppMenuModel, type AppMenuPalette } from '@fssrepository/myscoutee-components';
import { APP_STATIC_DATA } from '../../../core/common/app-static-data';
import { ActivityUtils } from '../../../core/base/activity-utils';

export interface SideMenuPresentation {
  aliases: readonly string[];
  icon: string;
  colorClass: string;
  toneClass: string;
  menuPalette: AppMenuPalette;
  memberTitle?: string;
}

export type SideMenuPresentationKind = 'hostTier' | 'trait';

interface SideMenuPresentationCatalog {
  entries: readonly SideMenuPresentation[];
  fallback: SideMenuPresentation;
}

export function impressionBadge(score: number) {
  const level = score >= 100 ? 'platinum' : score >= 50 ? 'gold' : score >= 20 ? 'silver' : score >= 5 ? 'bronze' : 'starter';
  return { level, labelKey: `impressions.level.${level}`, icon: level === 'starter' ? 'eco' : resolveSideMenuPresentation('hostTier', level).icon };
}

export function resolveSideMenuPresentation(
  kind: SideMenuPresentationKind,
  value: string
): SideMenuPresentation {
  const catalog = sideMenuPresentationCatalog(kind);
  const presenter = ActivityUtils.findByAlias(catalog.entries, value);
  const fallback = catalog.fallback;
  return {
    aliases: presenter?.aliases ?? fallback.aliases,
    icon: presenter?.icon ?? fallback.icon,
    colorClass: presenter?.colorClass ?? fallback.colorClass,
    toneClass: presenter?.toneClass ?? fallback.toneClass,
    menuPalette: presenter?.menuPalette ?? fallback.menuPalette,
    ...(kind === 'trait' ? { memberTitle: resolveMemberImpressionTitle(value) } : {})
  };
}

function sideMenuPresentationCatalog(kind: SideMenuPresentationKind): SideMenuPresentationCatalog {
  if (kind === 'trait') {
    return {
      entries: APP_STATIC_DATA.navigatorTraitPresenters,
      fallback: APP_STATIC_DATA.navigatorTraitPresenterDefault
    };
  }
  return {
    entries: APP_STATIC_DATA.navigatorHostTierPresenters,
    fallback: APP_STATIC_DATA.navigatorHostTierPresenterDefault
  };
}

function resolveMemberImpressionTitle(traitLabel: string): string {
  const presenter = ActivityUtils.findByAlias(APP_STATIC_DATA.navigatorMemberImpressionTitlePresenters, traitLabel);
  if (presenter?.memberTitle) {
    return presenter.memberTitle;
  }
  const defaultTitle = APP_STATIC_DATA.navigatorTraitPresenterDefault.memberTitle;
  const label = traitLabel.trim();
  return label
    ? `${label} ${defaultTitle}`
    : defaultTitle;
}

const contentActions = {
  feed: { label: 'feed.title', icon: 'photo_library', palette: 'gemini' },
  followed: { label: 'event.following', icon: 'rss_feed', palette: 'cyan' },
  groups: { label: 'groups.title', icon: 'groups', palette: 'lime' },
  campaigns: { label: 'campaign.title', icon: 'campaign', palette: 'blue' },
  cases: { label: 'case.title', icon: 'home_repair_service', palette: 'slate' },
  services: { label: 'service.title', icon: 'handyman', palette: 'scorpio' }
} as const;

export function navigatorContentMenuItem(id: keyof typeof contentActions, count: number): AppMenuItem {
  return {
    id, ...contentActions[id], layout: 'pill', surface: 'tinted', counterTone: 'alert',
    counter: count > 0 ? { value: count, max: 99 } : null
  };
}

export function navigatorTableMenuModel(label: string, attention: boolean, viewportWidth = Infinity): AppMenuModel {
  return {
    layout: 'row', density: 'compact', groups: [{ id: 'table', items: [{
      id: 'table', label, ariaLabel: label, icon: 'table_restaurant', layout: 'pill',
      trailingIcon: 'chevron_right', compactOnMobile: viewportWidth < 375,
      palette: 'rose', surface: 'tinted', counterTone: 'alert',
      counter: attention ? { value: '•' } : null
    }] }]
  };
}
