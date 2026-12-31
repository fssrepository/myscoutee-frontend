import { convertToParamMap, DefaultUrlSerializer, type Router, UrlSegment, UrlSegmentGroup } from '@angular/router';
import { articlePath, landingLanguage, landingMode, localizedLanding } from './landing-route';

describe('Localized product entry', () => {
  const serializer = new DefaultUrlSerializer();
  const router = { parseUrl: (url: string) => serializer.parse(url) } as Router;

  it('matches only supported products, languages and complete article paths', () => {
    const path = articlePath('hu', 'work', 'a/b c');
    expect(path).toBe('/hu/work/articles/a%2Fb%20c');
    expect(landingLanguage(path)).toBe('hu');
    expect(landingLanguage('/de/community/')).toBe('de');
    for (const invalid of ['/fr/work', '/en/other', '/en/work/foo/bar', '/es/work/articles', '/hu/work/articles//']) {
      expect(landingLanguage(invalid)).toBeUndefined();
    }
    const parts = ['hu', 'work', 'articles', 'slug'].map(value => new UrlSegment(value, {}));
    const match = (segments: UrlSegment[]) => localizedLanding(segments, new UrlSegmentGroup(segments, {}), {});
    expect(match(parts)).toEqual({ consumed: parts, posParams: { lang: parts[0], mode: parts[1], slug: parts[3] } });
    expect(match(parts.slice(0, 2))?.posParams).toEqual({ lang: parts[0], mode: parts[1] });
    expect(match(parts.slice(1))).toBeNull();
  });

  it('accepts a partner invitation on a local redirect and otherwise honours the explicit product', () => {
    const query = convertToParamMap;
    expect(landingMode(router, 'work', query({ redirect: '/join?partnerInvite=yes&mode=community' }))).toBe('community');
    expect(landingMode(router, 'dating', query({ redirect: '/home?mode=work' }))).toBe('dating');
    expect(landingMode(router, 'work', query({ redirect: '//other?partnerInvite=yes&mode=dating' }))).toBe('work');
    expect(landingMode(router, null, query({ mode: 'work' }))).toBe('work');
    expect(landingMode(router, null, query({}))).toBeNull();
    expect(landingMode(router, 'other', query({}))).toBeNull();
  });
});
