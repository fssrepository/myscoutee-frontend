import { CommonModule } from '@angular/common';
import {
  computed,
  input,
  Component,
  DoCheck,
  EventEmitter,
  Output,
  ViewEncapsulation,
  inject,
  ChangeDetectionStrategy
} from '@angular/core';
import { of } from 'rxjs';

import { APP_STATIC_DATA } from '../../../../shared/core/common/app-static-data';
import { AssetDefaultsBuilder } from '../../../../shared/core/base/builders/assets/asset-defaults.builder';
import * as AppConstants from '../../../../shared/core/common/workspace-constants';
import type * as AppDTOs from '../../../../shared/core/contracts/common/activity.interface';
import {
  type ListQuery,
  type PageResult,
  AppMenuComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuPalette,
  type AppMenuTrigger,
  CARD_MENU_ACTIONS,
  type CardMenuAction,
  type CardMenuActionEvent,
  type CardMenuRequestEvent,
  type InfoCardData,
  InfoCardComponent,
  SmartListComponent,
  type SmartListConfig,
  type SmartListLoadPage
} from '@fssrepository/myscoutee-components';

export interface EventResourceListItem {
  card: AppDTOs.SubEventResourceCardDTO;
  infoCard: InfoCardData;
}

export interface EventResourceListModel {
  filter: AppConstants.AssetType;
  metricIdentity: string;
  filterCounts: Record<AppConstants.AssetType, number>;
  items: readonly EventResourceListItem[];
  canAssign?: boolean;
}

export interface EventResourceCardActionRequest {
  card: AppDTOs.SubEventResourceCardDTO;
  event: CardMenuActionEvent<InfoCardData>;
}

interface ResourceSmartListFilters {
  revision?: number;
  contextKey?: string;
}

type EventResourceListMenuContext =
  | { menu: 'resource-filter'; filter: AppConstants.AssetType }
  | { menu: 'quick-action'; action: 'assign' | 'explore' }
  | {
      menu: 'resource-card';
      card: AppDTOs.SubEventResourceCardDTO;
      infoCard: InfoCardData;
      action: CardMenuAction;
    };

const EMPTY_FILTER_COUNTS: Record<AppConstants.AssetType, number> = {
  [AppConstants.ASSET_TYPE_TRANSPORT]: 0,
  [AppConstants.ASSET_TYPE_ACCOMMODATION]: 0,
  [AppConstants.ASSET_TYPE_SUPPLIES]: 0
};

const EMPTY_MODEL: EventResourceListModel = {
  filter: AppConstants.ASSET_TYPE_TRANSPORT,
  metricIdentity: '',
  filterCounts: EMPTY_FILTER_COUNTS,
  items: []
};

@Component({
  selector: 'app-event-resource-list',
  standalone: true,
  imports: [
    CommonModule,
    AppMenuComponent,
    InfoCardComponent,
    SmartListComponent
  ],
  templateUrl: './event-resource-list.component.html',
  styleUrl: './event-resource-list.component.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.Eager
})
export class EventResourceListComponent implements DoCheck {
  readonly model = input<EventResourceListModel | null>(null);

  @Output() filterSelected = new EventEmitter<AppConstants.AssetType>();
  @Output() assignRequested = new EventEmitter<Event>();
  @Output() exploreRequested = new EventEmitter<Event>();
  @Output() mapRequested = new EventEmitter<AppDTOs.SubEventResourceCardDTO>();
  @Output() badgeDetailsRequested = new EventEmitter<AppDTOs.SubEventResourceCardDTO>();
  @Output() cardActionRequested = new EventEmitter<EventResourceCardActionRequest>();

  private lastItemsSignature = '';
  private resourceListRevision = 0;

  protected readonly resourceFilterOptions: readonly AppConstants.AssetType[] = AppConstants.ASSET_TYPES;

  protected resourceSmartListQuery: Partial<ListQuery<ResourceSmartListFilters>> = {
    filters: {
      revision: 0,
      contextKey: ''
    }
  };

  protected readonly resourceSmartListLoadPage: SmartListLoadPage<EventResourceListItem, ResourceSmartListFilters> = (
    query
  ) => of(this.loadResourceSmartListPage(query));

  protected readonly resourceSmartListConfig: SmartListConfig<EventResourceListItem, ResourceSmartListFilters> = {
    pageSize: 18,
    defaultView: 'list',
    headerProgress: {
      enabled: true
    },
    emptyLabel: 'event.resources.empty.title',
    emptyDescription: () => this.currentModel().canAssign === false
      ? 'The organizer has not published resources for this category.'
      : 'Assign current-user assets to see them here.',
    showStickyHeader: false,
    showGroupMarker: () => false,
    listLayout: 'card-grid',
    desktopColumns: 3,
    containerClass: {
      'experience-card-list': true,
      'assets-card-list': true,
      'subevent-resource-card-list': true
    },
    trackBy: (_index, item) => item.card.id
  };

  ngDoCheck(): void {
    const model = this.currentModel();
    const contextKey = `${model.metricIdentity}:${model.filter}`;
    const signature = `${contextKey}:${model.items.map(item => this.itemSignature(item)).join('|')}`;
    if (signature === this.lastItemsSignature) {
      return;
    }
    this.lastItemsSignature = signature;
    this.resourceListRevision += 1;
    this.resourceSmartListQuery = {
      filters: {
        revision: this.resourceListRevision,
        contextKey
      }
    };
  }

  protected readonly resourceFilterMenuTrigger = computed<AppMenuTrigger>(() => {
    const model = this.currentModel();
    const count = this.resourceFilterCount(model.filter);
    return {
      label: this.resourceTypeLabel(model.filter).toLowerCase(),
      icon: this.resourceTypeIcon(model.filter),
      ariaLabel: 'open.asset.filter',
      palette: this.resourceTypePalette(model.filter),
      counter: count > 0 ? { value: count, max: 99 } : null,
      layout: 'pill'
    };
  });

  protected readonly resourceFilterMenuItems = computed<readonly AppMenuItem<string, EventResourceListMenuContext>[]>(() => {
    const active = this.currentModel().filter;
    return this.resourceFilterOptions.map(option => {
      const count = this.resourceFilterCount(option);
      return {
        id: `resource-filter-${option}`,
        label: this.resourceTypeLabel(option).toLowerCase(),
        icon: this.resourceTypeIcon(option),
        kind: 'radio',
        active: option === active,
        checked: option === active,
        palette: this.resourceTypePalette(option),
        surface: 'tinted',
        counter: count > 0 ? { value: count, max: 99 } : null,
        context: { menu: 'resource-filter', filter: option }
      };
    });
  });

  protected readonly quickActionsMenuTrigger: AppMenuTrigger = {
      icon: 'add',
      closeIcon: 'close',
      ariaLabel: 'open.sub.event.asset.actions',
      hideLabel: true,
      palette: 'green',
      layout: 'icon'
    };

  protected readonly quickActionsMenuItems = computed<readonly AppMenuItem<string, EventResourceListMenuContext>[]>(() => {
    const actions: AppMenuItem<string, EventResourceListMenuContext>[] = [];
    if (this.currentModel().canAssign !== false) {
      actions.push({
        id: 'quick-assign',
        label: 'assign',
        icon: 'assignment_ind',
        palette: 'blue',
        surface: 'tinted',
        context: { menu: 'quick-action', action: 'assign' }
      });
    }
    actions.push({
      id: 'quick-explore',
      label: 'assets.explore',
      icon: 'explore',
      palette: 'green',
      surface: 'tinted',
      context: { menu: 'quick-action', action: 'explore' }
    });
    return actions;
  });

  protected onEventResourceMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const context = event.context as EventResourceListMenuContext | undefined;
    if (!context) {
      return;
    }
    switch (context.menu) {
      case 'resource-filter':
        event.sourceEvent.stopPropagation();
        this.filterSelected.emit(context.filter);
        return;
      case 'quick-action':
        if (context.action === 'assign') {
          this.assignRequested.emit(event.sourceEvent);
          return;
        }
        this.exploreRequested.emit(event.sourceEvent);
        return;
      case 'resource-card':
        this.cardActionRequested.emit({
          card: context.card,
          event: {
            id: context.infoCard.id,
            actionId: context.action.id,
            action: context.action,
            card: context.infoCard
          }
        });
        return;
      default:
        return;
    }
  }

  protected openResourceCardMap(item: EventResourceListItem): void {
    this.mapRequested.emit(item.card);
  }

  protected openResourceCardBadgeDetails(item: EventResourceListItem): void {
    this.badgeDetailsRequested.emit(item.card);
  }

  protected onResourceCardMenuAction(
    item: EventResourceListItem,
    event: CardMenuActionEvent<InfoCardData>
  ): void {
    this.cardActionRequested.emit({
      card: item.card,
      event
    });
  }

  private loadResourceSmartListPage(
    query: ListQuery<ResourceSmartListFilters>
  ): PageResult<EventResourceListItem> {
    const items = this.currentModel().items;
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const pageSize = Math.max(1, Math.trunc(Number(query.pageSize) || 1));
    const start = page * pageSize;
    return {
      items: items.slice(start, start + pageSize),
      total: items.length
    };
  }

  private itemSignature(item: EventResourceListItem): string {
    return [
      item.card.id,
      item.card.accepted,
      item.card.pending,
      item.card.capacityTotal,
      ...(item.card.routes ?? []),
      item.infoCard.title,
      item.infoCard.mediaSubtitle,
      item.infoCard.description,
      ...(item.infoCard.detailRows ?? []),
      ...(item.infoCard.menuActions ?? [])
    ].join(':');
  }

  protected infoCardMenuItems(
    card: AppDTOs.SubEventResourceCardDTO,
    request: CardMenuRequestEvent<InfoCardData>
  ): readonly AppMenuItem<string, EventResourceListMenuContext>[] {
    return (request.actions ?? []).flatMap(actionId => {
      const config = CARD_MENU_ACTIONS[actionId];
      if (!config) {
        return [];
      }
      const action: CardMenuAction = {
        id: actionId,
        ...config
      };
      const context: EventResourceListMenuContext = {
        menu: 'resource-card',
        card,
        infoCard: request.card,
        action
      };
      return [{
        id: actionId,
        label: config.label,
        icon: config.icon,
        palette: this.infoCardActionPalette(config.tone),
        surface: 'tinted',
        context
      }];
    });
  }

  private infoCardActionPalette(tone: CardMenuAction['tone']): AppMenuPalette {
    switch (tone) {
      case 'accent':
        return 'green';
      case 'share':
        return 'teal';
      case 'review':
        return 'violet';
      case 'warning':
        return 'warning';
      case 'destructive':
        return 'danger';
      default:
        return 'neutral';
    }
  }

  private resourceFilterCount(type: AppConstants.AssetType): number {
    return this.currentModel().filterCounts[type] ?? 0;
  }

  private currentModel(): EventResourceListModel {
    return this.model() ?? EMPTY_MODEL;
  }

  private resourceTypeIcon(type: AppConstants.SubEventResourceFilter): string {
    return type === 'Members' ? 'groups' : AssetDefaultsBuilder.assetTypeIcon(type);
  }

  private resourceTypeLabel(type: AppConstants.SubEventResourceFilter): string {
    return APP_STATIC_DATA.subEventResourceFilterLabels[type];
  }

  private resourceTypePalette(type: AppConstants.SubEventResourceFilter): AppMenuPalette {
    switch (type) {
      case 'Members':
        return 'blue';
      case AppConstants.ASSET_TYPE_TRANSPORT:
        return 'sky';
      case AppConstants.ASSET_TYPE_ACCOMMODATION:
        return 'green';
      case AppConstants.ASSET_TYPE_SUPPLIES:
        return 'brown';
      default:
        return 'default';
    }
  }
}
