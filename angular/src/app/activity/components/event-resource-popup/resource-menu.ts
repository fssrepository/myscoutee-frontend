import {
  CARD_MENU_ACTIONS,
  type AppMenuItem,
  type AppMenuPalette,
  type CardMenuAction,
  type CardMenuRequestEvent,
  type InfoCardData
} from '@fssrepository/myscoutee-components';
import type { AssetType } from '../../../shared/core/common/workspace-constants';

export const RESOURCE_FILTER_PALETTES: Readonly<Record<AssetType, AppMenuPalette>> = {
  Transport: 'sky',
  Accommodation: 'green',
  Supplies: 'brown'
};

function actionPalette(tone: CardMenuAction['tone']): AppMenuPalette {
  switch (tone) {
    case 'accent': return 'green';
    case 'share': return 'teal';
    case 'review': return 'violet';
    case 'warning': return 'warning';
    case 'destructive': return 'danger';
    default: return 'neutral';
  }
}

export function resourceCardMenuItems<Menu extends 'resource-card' | 'asset-explore-card', Card>(
  menu: Menu,
  card: Card,
  request: CardMenuRequestEvent<InfoCardData>,
  resumeLabel?: string
): readonly AppMenuItem<string, { menu: Menu; card: Card; infoCard: InfoCardData; action: CardMenuAction }>[] {
  return (request.actions ?? []).flatMap(id => {
    const config = CARD_MENU_ACTIONS[id];
    if (!config) return [];
    const resume = id === 'borrowAsset' && resumeLabel;
    return [{
      id,
      label: resume || config.label,
      icon: resume ? 'shopping_basket' : config.icon,
      palette: resume ? 'orange' : actionPalette(config.tone),
      surface: 'tinted',
      context: { menu, card, infoCard: request.card, action: { id, ...config } }
    }];
  });
}
