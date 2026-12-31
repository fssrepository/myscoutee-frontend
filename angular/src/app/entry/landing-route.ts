import type { ParamMap, Router, UrlMatcher, UrlSegment } from '@angular/router';
import { GROUP_TYPES, type GroupType } from '../shared/core/contracts/groups/group-type';

function matchesLanding(parts: string[]): boolean {
  return ['en', 'hu', 'de', 'es'].includes(parts[0])
    && GROUP_TYPES.some(mode => mode === parts[1])
    && (parts.length === 2 || (parts.length === 4 && parts[2] === 'articles' && !!parts[3]));
}

export function landingLanguage(path: string): string | undefined {
  const parts = path.replace(/\/$/, '').split('/').slice(1);
  return matchesLanding(parts) ? parts[0] : undefined;
}

export const localizedLanding: UrlMatcher = segments => {
  if (!matchesLanding(segments.map(segment => segment.path))) return null;
  const [lang, mode, , slug] = segments;
  const posParams: Record<string, UrlSegment> = { lang, mode };
  if (slug) posParams['slug'] = slug;
  return { consumed: segments, posParams };
};

export function landingMode(router: Router, mode: string | null, query: ParamMap): GroupType | null {
  const redirect = query.get('redirect');
  const invite = redirect?.startsWith('/') && !redirect.startsWith('//')
    ? router.parseUrl(redirect).queryParamMap : null;
  const requested = invite?.get('partnerInvite') ? invite.get('mode') : mode ?? query.get('mode');
  return GROUP_TYPES.find(type => type === requested) ?? null;
}

export function articlePath(lang: string, mode: GroupType, contentKey: string): string {
  return `/${lang}/${mode}/articles/${encodeURIComponent(contentKey)}`;
}
