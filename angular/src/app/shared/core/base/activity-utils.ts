import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { UiDateUtils, clampNumber } from '@fssrepository/myscoutee-components';

import type { ActivitiesView } from '../contracts';
import type { AssetMemberRequestDTO } from '../contracts';
import type { UserDto } from '../contracts/accounts/workspace-user.interface';

export type AssetRequestUserSource = UserDto[] | (() => ReturnType<typeof ActivityUtils.indexAssetRequestUsers>);

interface ActivityGroupableModel {
  dateIso?: string | null;
  distanceMetersExact?: number | null;
}

export class ActivityUtils extends AppUtils {

  static normalizeFilterCounts(counts: Record<string, number> | null | undefined, fallbackAll: number): Record<string, number> {
    const fallback: Record<string, number> = {
      all: fallbackAll
    };
    const normalized: Record<string, number> = {};
    for (const [key, value] of Object.entries(counts ?? fallback)) {
      const normalizedKey = key.trim();
      const parsed = Math.trunc(Number(value));
      if (normalizedKey && Number.isFinite(parsed)) {
        normalized[normalizedKey] = Math.max(0, parsed);
      }
    }
    return Object.keys(normalized).length ? normalized : fallback;
  }


  static copyActivityCounts(activities: UserDto['activities'] | null | undefined): NonNullable<UserDto['activities']> {
    return { game: activities?.game ?? 0, chats: activities?.chats ?? 0, invitations: activities?.invitations ?? 0, events: activities?.events ?? 0, hosting: activities?.hosting ?? 0, cars: activities?.cars ?? 0, accommodation: activities?.accommodation ?? 0, supplies: activities?.supplies ?? 0, tickets: activities?.tickets ?? 0, contacts: activities?.contacts ?? 0, feedback: activities?.feedback ?? 0 };
  }


  static distanceMeters(
    left: UserDto['locationCoordinates'] | undefined,
    right: UserDto['locationCoordinates'] | undefined
  ): number | null {
    const leftLat = Number(left?.latitude);
    const leftLon = Number(left?.longitude);
    const rightLat = Number(right?.latitude);
    const rightLon = Number(right?.longitude);
    if (![leftLat, leftLon, rightLat, rightLon].every(Number.isFinite)) {
      return null;
    }
    const earthRadiusMeters = 6371000;
    const latitudeDelta = this.toRadians(rightLat - leftLat);
    const longitudeDelta = this.toRadians(rightLon - leftLon);
    const leftLatitude = this.toRadians(leftLat);
    const rightLatitude = this.toRadians(rightLat);
    const haversine = Math.sin(latitudeDelta / 2) ** 2
      + Math.cos(leftLatitude) * Math.cos(rightLatitude) * (Math.sin(longitudeDelta / 2) ** 2);
    return earthRadiusMeters * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
  }


  static toRadians(value: number): number {
    return value * Math.PI / 180;
  }


  static normalizeLocationCoordinates(value: unknown): { latitude: number; longitude: number } | null {
    if (!value || typeof value !== 'object') {
      return null;
    }
    const latitude = Number((value as { latitude?: unknown }).latitude);
    const longitude = Number((value as { longitude?: unknown }).longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return null;
    }
    return {
      latitude,
      longitude
    };
  }


  static joinDistinctResourcePopupHeaderLabels(parts: readonly string[]): string {
    const seen = new Set<string>();
    const labels: string[] = [];
    for (const part of parts) {
      const value = `${part ?? ''}`.trim();
      const key = value.toLocaleLowerCase();
      if (!value || seen.has(key)) {
        continue;
      }
      seen.add(key);
      labels.push(value);
    }
    return labels.join(' - ');
  }

  static resolveEventAffinity(options: {
    id: string;
    title: string;
    subtitle?: string | null;
    topics: readonly string[];
    visibility: string;
    blindMode: string;
    rating?: number | null;
    acceptedMembers?: number | null;
    capacityTotal?: number | null;
  }, participantTokens: readonly string[] = []): number {
    const tokens = this.uniqueAffinityTokens([
      options.title,
      options.subtitle ?? '',
      ...options.topics,
      options.visibility,
      options.blindMode,
      ...participantTokens
    ]);
    return (
      this.resolveAffinityTokenScore(tokens, `event:${options.id}`) * 89
      + Math.round(clampNumber(Number(options.rating) || 0, 0, 10) * 100) * 29
      + Math.max(0, Math.trunc(Number(options.acceptedMembers) || 0)) * 19
      + Math.max(0, Math.trunc(Number(options.capacityTotal) || 0)) * 7
    );
  }

  static resolveAffinityTokenScore(tokens: readonly string[], seedPrefix: string): number {
    return tokens.reduce((total, token) => total + ((ActivityUtils.hashText(`${seedPrefix}:${token}`) % 997) + 1), 0);
  }

  static uniqueAffinityTokens(values: readonly string[]): string[] {
    const seen = new Set<string>();
    for (const value of values) {
      const normalized = this.normalizeText(`${value ?? ''}`.replace(/^#+\s*/, '').trim());
      if (normalized) {
        seen.add(normalized);
      }
    }
    return [...seen];
  }


  static cloneUser(user: UserDto): UserDto {
    return {
      ...user,
      locationCoordinates: user.locationCoordinates
        ? {
            latitude: Number(user.locationCoordinates.latitude),
            longitude: Number(user.locationCoordinates.longitude)
          }
        : undefined,
      languages: [...(user.languages ?? [])],
      images: [...(user.images ?? [])],
      activities: ActivityUtils.copyActivityCounts(user.activities)
    };
  }


  static openGoogleMapsDirections(stops: string[]): void {
    const normalized = stops.map(stop => stop.trim()).filter(Boolean);
    if (normalized.length === 0 || typeof window === 'undefined') {
      return;
    }
    if (normalized.length === 1) {
      this.openGoogleMapsSearch(normalized[0]);
      return;
    }
    const origin = normalized[0];
    const destination = normalized[normalized.length - 1];
    const waypoints = normalized.slice(1, -1);
    let url = `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}`;
    if (waypoints.length > 0) {
      url += `&waypoints=${encodeURIComponent(waypoints.join('|'))}`;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  }


  static openGoogleMapsSearch(query: string): void {
    const trimmed = query.trim();
    if (!trimmed || typeof window === 'undefined') {
      return;
    }
    window.open(
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`,
      '_blank',
      'noopener,noreferrer'
    );
  }


  static createFallbackUser(userId: string): UserDto {
    return {
      id: userId.trim(),
      name: 'User',
      age: 0,
      birthday: '',
      city: '',
      height: '',
      physique: '',
      languages: [],
      horoscope: '',
      initials: 'U',
      gender: 'woman',
      statusText: '',
      hostTier: '',
      traitLabel: '',
      completion: 0,
      headline: '',
      about: '',
      images: [],
      profileStatus: 'public',
      activities: ActivityUtils.copyActivityCounts(undefined)
    };
  }


  static cloneMapItems<T extends object>(input: Record<string, T[]>): Record<string, T[]> {
    const output: Record<string, T[]> = {};
    for (const [key, value] of Object.entries(input)) {
      output[key] = value.map(item => ({ ...item }));
    }
    return output;
  }


  static normalizeText(value: string): string {
    return value
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }


  static findByAlias<T extends { aliases: readonly string[] }>(
    entries: readonly T[],
    value: string
  ): T | null {
    const normalized = this.normalizeText(value);
    if (!normalized) {
      return null;
    }
    return entries.find(entry =>
      entry.aliases.some(alias => normalized.includes(this.normalizeText(alias)))
    ) ?? null;
  }


  static hasText(value: unknown, minLength = 1): boolean {
    return `${value ?? ''}`.trim().length >= Math.max(0, Math.trunc(minLength));
  }


  static positiveInteger(value: unknown, fallback = 0): number {
    const parsed = Math.trunc(Number(value));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }


  static normalizeRoutePath(url: string | null | undefined): string {
    const [pathWithQuery] = `${url ?? '/'}`.split('?');
    const [path] = (pathWithQuery || '').split('#');
    const normalized = path.trim();
    if (!normalized || normalized === '/') {
      return '/';
    }
    return normalized.startsWith('/') ? normalized : `/${normalized}`;
  }


  static revokeObjectUrl(value: string | null | undefined): void {
    const normalized = `${value ?? ''}`.trim();
    if (normalized.startsWith('blob:')) {
      URL.revokeObjectURL(normalized);
    }
  }


  static htmlToText(value: string): string {
    if (typeof document === 'undefined') {
      return value.replace(/<[^<>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    }
    const template = document.createElement('template');
    template.innerHTML = value;
    template.content.querySelectorAll('p, br, li').forEach(node => node.after(' '));
    return template.content.textContent.replace(/\s+/g, ' ').trim();
  }

  static mediaImageVariantHtml(
    html: string | null | undefined,
    variant: 'small' | 'medium' | 'large',
    separateCoverUrl?: string
  ): string {
    const normalized = `${html ?? ''}`;
    if (!normalized || typeof document === 'undefined') {
      return normalized;
    }
    const template = document.createElement('template');
    template.innerHTML = normalized;
    template.content.querySelectorAll<HTMLImageElement>('img[src]').forEach(image => {
      const sourceUrl = image.getAttribute('src');
      const variantUrl = this.mediaImageVariantUrl(sourceUrl, variant);
      if (separateCoverUrl && variantUrl === separateCoverUrl) {
        const figure = image.closest('figure');
        image.remove();
        if (figure && !figure.textContent?.trim() && !figure.childElementCount) figure.remove();
      } else if (variantUrl) {
        image.setAttribute('src', variantUrl);
      }
    });
    return template.innerHTML;
  }


  static removeManagedImageReferencesHtml(
    html: string | null | undefined,
    imageUrls: Iterable<string | null | undefined> | null | undefined
  ): string {
    const normalized = `${html ?? ''}`;
    if (!normalized || typeof document === 'undefined') {
      return normalized;
    }
    const removedGroups = new Set(
      Array.from(imageUrls ?? [])
        .map(imageUrl => this.managedImageGroupKey(`${imageUrl ?? ''}`))
        .filter((groupKey): groupKey is string => Boolean(groupKey))
    );
    if (removedGroups.size === 0) {
      return normalized;
    }
    const template = document.createElement('template');
    template.innerHTML = normalized;
    template.content.querySelectorAll<HTMLElement>('img, a[href]').forEach(element => {
      const attribute = element.tagName.toLowerCase() === 'img' ? 'src' : 'href';
      const reference = element.getAttribute(attribute) ?? '';
      if (element.tagName.toLowerCase() === 'img' && !reference.trim()) {
        element.remove();
        return;
      }
      const groupKey = this.managedImageGroupKey(reference);
      if (groupKey && removedGroups.has(groupKey)) {
        element.remove();
      }
    });
    template.content.querySelectorAll<HTMLElement>('figure').forEach(figure => {
      if (!figure.textContent?.trim() && figure.children.length === 0) {
        figure.remove();
      }
    });
    return template.innerHTML;
  }


  static isHtmlTagPosition(html: string | null | undefined, offset: number): boolean {
    const source = `${html ?? ''}`;
    const normalizedOffset = Math.max(0, Math.min(source.length, Math.trunc(Number(offset)) || 0));
    return normalizedOffset > 0 && source.lastIndexOf('<', normalizedOffset - 1) > source.lastIndexOf('>', normalizedOffset - 1);
  }


  static looksLikeHtmlFragment(value: string | null | undefined): boolean {
    return /^<(?:!--|!doctype\b|\/?[a-z][a-z0-9:-]*(?:\s|>|\/))/i.test(`${value ?? ''}`.trim());
  }


  private static managedImageGroupKey(imageUrl: string): string | null {
    const objectKey = this.mediaPublicObjectKey(imageUrl);
    if (!objectKey?.startsWith('images/')) {
      return null;
    }
    const slashIndex = objectKey.lastIndexOf('/');
    if (slashIndex <= 0 || slashIndex >= objectKey.length - 1) {
      return null;
    }
    const objectName = objectKey.slice(slashIndex + 1);
    return /^(?:original|small\.webp|medium\.webp|large\.webp)$/.test(objectName)
      ? objectKey.slice(0, slashIndex)
      : null;
  }


  static tournamentStageAccentHue(stageNumber: number, totalStages: number): number {
    const normalizedStageNumber = Math.max(1, Math.trunc(Number(stageNumber) || 1));
    const normalizedTotalStages = Math.max(normalizedStageNumber, Math.trunc(Number(totalStages) || 1));
    if (normalizedTotalStages <= 1) {
      return 210;
    }
    const ratio = clampNumber(
      (normalizedStageNumber - 1) / (normalizedTotalStages - 1),
      0,
      1
    );
    return Math.round(210 - (210 * ratio));
  }


  static activityGroupLabel(
    row: ActivityGroupableModel,
    activitiesView: ActivitiesView,
    labels: { dateUnavailable: string; weekPrefix: string }
  ): string {
    if (activitiesView === 'distance') {
      const distanceMeters = Number.isFinite(row.distanceMetersExact)
        ? Math.max(0, Math.trunc(Number(row.distanceMetersExact)))
        : 0;
      const bucket = Math.floor(distanceMeters / 5000) * 5;
      return `${bucket} km`;
    }
    const parsed = new Date(row.dateIso ?? '');
    if (Number.isNaN(parsed.getTime())) {
      return labels.dateUnavailable;
    }
    if (activitiesView === 'day') {
      return UiDateUtils.smartListDayLabel(parsed);
    }
    if (activitiesView === 'month') {
      return parsed.toLocaleDateString(UiDateUtils.browserLocale(), { month: 'long', year: 'numeric' });
    }
    return `${labels.weekPrefix} ${UiDateUtils.isoWeekNumber(parsed)}, ${parsed.getFullYear()}`;
  }


  static findUserByName(users: UserDto[], name: string): UserDto | undefined {
    const target = this.normalizeText(name);
    return users.find(user => this.normalizeText(user.name) === target);
  }


  static indexAssetRequestUsers(users: readonly UserDto[]) {
    const byId = new Map<string, UserDto>();
    const byName = new Map<string, { first: UserDto; byInitials: Map<string, UserDto> }>();
    users.forEach(user => {
      if (!byId.has(user.id)) byId.set(user.id, user);
      let named = byName.get(user.name);
      if (!named) {
        named = { first: user, byInitials: new Map() };
        byName.set(user.name, named);
      }
      if (!named.byInitials.has(user.initials)) named.byInitials.set(user.initials, user);
    });
    return {
      byId,
      named(request: Pick<AssetMemberRequestDTO, 'name' | 'initials'>) {
        const users = byName.get(request.name);
        return users?.byInitials.get(request.initials) ?? users?.first;
      }
    };
  }

  static resolveAssetRequestUserId(request: AssetMemberRequestDTO, users: AssetRequestUserSource): string {
    if (request.userId) {
      return request.userId;
    }
    if (typeof users === 'function') return users().named(request)?.id ?? request.id;
    const matchedUser =
        users.find(user => user.name === request.name && user.initials === request.initials)
        ?? users.find(user => user.name === request.name)
        ?? null;
    return matchedUser?.id ?? request.id;
  }


  static withContextIconItems(summary: string, iconMap: Record<string, string>): string[] {
    return summary
      .split(',')
      .map(part => {
        const trimmed = part.trim();
        const key = Object.keys(iconMap).find(label => trimmed.startsWith(label));
        return key ? `${iconMap[key]} ${trimmed}` : trimmed;
      });
  }


  static badgeItemsLength(items: string[]): number {
    return items.reduce((sum, item) => sum + item.length, 0);
  }
}
