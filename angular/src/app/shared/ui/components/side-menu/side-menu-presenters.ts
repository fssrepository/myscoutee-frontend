import { type AppMenuModel, type AppMenuPalette } from '@fssrepository/myscoutee-components';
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
type SideMenuPresentationCatalogKind = SideMenuPresentationKind | 'title';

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

function sideMenuPresentationCatalog(kind: SideMenuPresentationCatalogKind): SideMenuPresentationCatalog {
  if (kind === 'title') {
    return {
      entries: APP_STATIC_DATA.navigatorMemberImpressionTitlePresenters,
      fallback: APP_STATIC_DATA.navigatorTraitPresenterDefault
    };
  }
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
  const catalog = sideMenuPresentationCatalog('title');
  const presenter = ActivityUtils.findByAlias(catalog.entries, traitLabel);
  if (presenter?.memberTitle) {
    return presenter.memberTitle;
  }
  const defaultTitle = catalog.fallback.memberTitle ?? 'Attendee';
  const label = `${traitLabel ?? ''}`.trim();
  return label
    ? `${label} ${defaultTitle}`
    : defaultTitle;
}

export function navigatorContentMenuModel(id: 'feed' | 'followed' | 'groups' | 'campaigns' | 'cases' | 'services', count: number): AppMenuModel {
  return {
    layout: 'row', density: 'compact', groups: [{ id, items: [{
      id, label: id === 'services' ? 'service.title' : id === 'cases' ? 'case.title' : id === 'campaigns' ? 'campaign.title' : id === 'feed' ? 'feed.title' : id === 'groups' ? 'groups.title' : 'event.following',
      icon: id === 'services' ? 'handyman' : id === 'cases' ? 'home_repair_service' : id === 'campaigns' ? 'campaign' : id === 'feed' ? 'photo_library' : id === 'groups' ? 'groups' : 'rss_feed', layout: 'pill',
      palette: id === 'services' ? 'violet' : id === 'cases' ? 'teal' : id === 'campaigns' ? 'blue' : id === 'feed' ? 'orange' : id === 'groups' ? 'lime' : 'cyan', surface: 'tinted', counterTone: 'alert',
      counter: count > 0 ? { value: count, max: 99 } : null
    }] }]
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
