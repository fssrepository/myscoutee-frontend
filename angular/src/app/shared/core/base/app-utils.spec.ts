import { ActivityUtils } from './activity-utils';

describe('ActivityUtils canonical ordering', () => {
  it('keeps mixed case, punctuation and Unicode identifiers in the persisted key order', () => {
    expect(['z', 'A', 'a', 'ä', '_', '10', '2'].sort(ActivityUtils.compareCodeUnits))
      .toEqual(['10', '2', 'A', '_', 'a', 'z', 'ä']);
  });
});

describe('ActivityUtils input normalization', () => {
  it('removes only the configured edge characters and preserves internal separators', () => {
    expect(ActivityUtils.trimCharacters('---public--guide---', '-')).toBe('public--guide');
    expect(ActivityUtils.trimEndCharacters('https://example.test/path///', '/')).toBe('https://example.test/path');
    expect(ActivityUtils.trimEndCharacters('url).!a', ').!')).toBe('url).!a');
    expect(ActivityUtils.trimCharacters('-'.repeat(100_000), '-')).toBe('');
  });

  it.each(['member@example.test', 'a+b@sub.example.test', 'a@b..test'])('accepts the existing email syntax: %s', value => {
    expect(ActivityUtils.isEmail(value)).toBe(true);
  });

  it('rejects invalid syntax and a long domain without a dot', () => {
    for (const value of ['@example.test', 'a@.test', 'a@example.', 'a@@example.test', 'a b@example.test', 'a@' + 'b'.repeat(100_000)]) {
      expect(ActivityUtils.isEmail(value)).toBe(false);
    }
  });
});

describe('ActivityUtils media image variants', () => {
  it.each(['private', 'public/demo', 'public/branding'])('uses the small variant within the %s namespace', namespace => {
    const path = namespace === 'private' ? '/api/media/private' : '/media/public';
    const source = `${path}?key=${encodeURIComponent(`${namespace}/images/owner/profile/upload/large.webp`)}`;
    expect(ActivityUtils.mediaImageVariantUrl(source, 'small'))
      .toBe(`${path}?key=${encodeURIComponent(`${namespace}/images/owner/profile/upload/small.webp`)}`);
  });
  it('rewrites only the managed image object name', () => {
    const source = managedImageUrl('large');

    expect(ActivityUtils.mediaImageVariantUrl(source, 'small')).toBe(managedImageUrl('small'));
    expect(ActivityUtils.mediaImageVariantUrl(source, 'medium')).toBe(managedImageUrl('medium'));
    expect(ActivityUtils.mediaImageVariantUrl(source, 'large')).toBe(source);
  });

  it('rewrites managed article images without changing external images', () => {
    const managed = managedImageUrl('medium');
    const external = 'https://cdn.example.test/article.jpg';
    const rendered = ActivityUtils.mediaImageVariantHtml(
      `<p>Body</p><img src="${managed}" alt="Managed"><img src="${external}" alt="External">`,
      'large'
    );
    const template = document.createElement('template');
    template.innerHTML = rendered;
    const images = Array.from(template.content.querySelectorAll<HTMLImageElement>('img'));

    expect(images.map(image => image.getAttribute('src'))).toEqual([
      managedImageUrl('large'),
      external
    ]);
  });

  it('removes image and link elements for every variant of a managed image group', () => {
    const html = `<p>Body</p><figure><img src="${managedImageUrl('small')}" alt="Managed"></figure>`
      + `<a href="${managedImageUrl('medium')}">Managed link</a>`
      + '<img alt="Already broken">'
      + '<img src="https://cdn.example.test/keep.jpg" alt="Keep">';

    const rendered = ActivityUtils.removeManagedImageReferencesHtml(html, [managedImageUrl('large')]);
    const template = document.createElement('template');
    template.innerHTML = rendered;

    expect(template.content.querySelectorAll('figure, a')).toHaveLength(0);
    expect(Array.from(template.content.querySelectorAll('img')).map(image => image.getAttribute('src')))
      .toEqual(['https://cdn.example.test/keep.jpg']);
  });

  it('detects paste positions inside an HTML tag without treating body text as markup', () => {
    const html = '<p>Body</p>\n<img src="" alt="Managed">';
    const attributeOffset = html.indexOf('src="') + 'src="'.length;

    expect(ActivityUtils.isHtmlTagPosition(html, attributeOffset)).toBe(true);
    expect(ActivityUtils.isHtmlTagPosition(html, html.indexOf('Body') + 2)).toBe(false);
    expect(ActivityUtils.isHtmlTagPosition(html, html.length)).toBe(false);
  });

  it('recognizes copied plain-text HTML fragments from rendered code blocks', () => {
    expect(ActivityUtils.looksLikeHtmlFragment('<p>Copied body</p>')).toBe(true);
    expect(ActivityUtils.looksLikeHtmlFragment('<img src="/media/public?key=image">')).toBe(true);
    expect(ActivityUtils.looksLikeHtmlFragment('Copied body')).toBe(false);
  });
});

function managedImageUrl(variant: 'small' | 'medium' | 'large'): string {
  return `/api/media/public?key=${encodeURIComponent(`images/owner/article/upload-1/${variant}.webp`)}`;
}

describe('ActivityUtils locations and directions', () => {
  afterEach(() => vi.restoreAllMocks());

  it('distinguishes an unknown location from a valid point on the equator', () => {
    const origin = { latitude: 0, longitude: 0 };
    expect(ActivityUtils.normalizeLocationCoordinates({ latitude: '0', longitude: '0' })).toEqual(origin);
    expect(ActivityUtils.normalizeLocationCoordinates({ latitude: 0 })).toBeNull();
    expect(ActivityUtils.normalizeLocationCoordinates(null)).toBeNull();
    expect(ActivityUtils.normalizeLocationCoordinates({ latitude: Infinity, longitude: 1 })).toBeNull();
    expect(ActivityUtils.distanceMeters(origin, undefined)).toBeNull();
    expect(ActivityUtils.distanceMeters(origin, origin)).toBe(0);
  });

  it('uses the shorter path across the date line in both directions', () => {
    const west = { latitude: 0, longitude: -179.9 };
    const east = { latitude: 0, longitude: 179.9 };
    const distance = ActivityUtils.distanceMeters(west, east)!;
    expect(distance).toBeCloseTo(22239, 0);
    expect(ActivityUtils.distanceMeters(east, west)).toBeCloseTo(distance, 5);
  });

  it('does not open a window for blank stops and opens a search for a single usable address', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    ActivityUtils.openGoogleMapsDirections(['  ', '']);
    ActivityUtils.openGoogleMapsSearch(' ');
    expect(open).not.toHaveBeenCalled();
    ActivityUtils.openGoogleMapsDirections([' ', ' A & B tér ', '']);
    expect(open).toHaveBeenCalledExactlyOnceWith(
      'https://www.google.com/maps/search/?api=1&query=A%20%26%20B%20t%C3%A9r', '_blank', 'noopener,noreferrer'
    );
  });

  it('preserves intermediate stops and keeps address punctuation out of the query structure', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    ActivityUtils.openGoogleMapsDirections([' A ', 'B + C', '', 'D & E', ' F #2 ']);
    const url = new URL(String(open.mock.calls[0][0]));
    expect(url.pathname).toBe('/maps/dir/');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      api: '1', travelmode: 'driving', origin: 'A', destination: 'F #2', waypoints: 'B + C|D & E'
    });
    ActivityUtils.openGoogleMapsDirections(['A', 'B']);
    expect(new URL(String(open.mock.calls[1][0])).searchParams.has('waypoints')).toBe(false);
  });
});

describe('ActivityUtils display and identity', () => {
  it('keeps the first header spelling and drops blank and duplicate resource labels', () => {
    expect(ActivityUtils.joinDistinctResourcePopupHeaderLabels([' Boat ', 'boat', '  ', 'A', 'BOAT']))
      .toBe('Boat - A');
  });

  it('matches accents and hashtags consistently without changing the catalog', () => {
    const entries = [{ aliases: ['Kerékpár'] }, { aliases: ['Víz'] }];
    expect(ActivityUtils.uniqueAffinityTokens(['## TÚRA', 'tura', '#Víz', '', '#'])).toEqual(['tura', 'viz']);
    expect(ActivityUtils.findByAlias(entries, 'KEREKPAR trip')).toBe(entries[0]);
    expect(ActivityUtils.findByAlias(entries, '')).toBeNull();
    expect(ActivityUtils.findByAlias(entries, 'unknown')).toBeNull();
    expect(entries[0].aliases).toEqual(['Kerékpár']);
  });

  it('keeps explicit zero filter counts and falls back only when every entry is unusable', () => {
    expect(ActivityUtils.normalizeFilterCounts({ ' open ': 3.8, closed: -1, invalid: NaN }, 9))
      .toEqual({ open: 3, closed: 0 });
    expect(ActivityUtils.normalizeFilterCounts({ ' ': 2, bad: Infinity }, 9)).toEqual({ all: 9 });
    expect(ActivityUtils.normalizeFilterCounts(undefined, 4)).toEqual({ all: 4 });
  });

  it('resolves an asset request by stable user id, then matching initials, name or request id', () => {
    const first = ActivityUtils.chatUser('first', 'Renée', 'RA', 'woman');
    const second = ActivityUtils.chatUser('second', 'Renée', 'RB', 'woman');
    const users = [first, second];
    const request = { id: 'request', name: 'Renée', initials: 'RB', gender: 'woman', status: 'pending', note: '' } as const;
    expect(ActivityUtils.resolveAssetRequestUserId({ ...request, userId: 'owner' }, users)).toBe('owner');
    expect(ActivityUtils.resolveAssetRequestUserId(request, users)).toBe('second');
    expect(ActivityUtils.resolveAssetRequestUserId({ ...request, initials: '?' }, users)).toBe('first');
    expect(ActivityUtils.resolveAssetRequestUserId(request, [])).toBe('request');
    expect(ActivityUtils.findUserByName(users, 'RENEE')).toBe(first);
  });

  it('isolates copied user coordinates, images, languages and activity counts', () => {
    const user = ActivityUtils.createFallbackUser(' demo ');
    user.locationCoordinates = { latitude: 47, longitude: 19 };
    user.languages = ['hu'];
    user.images = ['old.png'];
    const copy = ActivityUtils.cloneUser(user);
    copy.locationCoordinates!.latitude = 48;
    copy.images!.pop();
    copy.languages.push('en');
    copy.activities.game = 7;
    expect(user).toMatchObject({
      id: 'demo', languages: ['hu'], images: ['old.png'], activities: { game: 0 },
      locationCoordinates: { latitude: 47, longitude: 19 }
    });
  });

  it('normalizes links to one application path without fragment or query parameters', () => {
    expect(ActivityUtils.normalizeRoutePath(' events/42?from=profile#chat')).toBe('/events/42');
    expect(ActivityUtils.normalizeRoutePath('/events/42#chat')).toBe('/events/42');
    expect(ActivityUtils.normalizeRoutePath('?redirect=account')).toBe('/');
    expect(ActivityUtils.normalizeRoutePath(null)).toBe('/');
  });

  it('preserves word boundaries and decoded entities when flattening rich-text descriptions', () => {
    expect(ActivityUtils.htmlToText('<p>Food &amp; drinks</p><p>Bring<br>a cup</p><ul><li>A</li><li>B</li></ul>'))
      .toBe('Food & drinks Bring a cup A B');
  });

  it('groups activities by the local week and uses the supplied fallback for an invalid date', () => {
    const labels = { weekPrefix: 'Hét', dateUnavailable: 'Nincs dátum' };
    expect(ActivityUtils.activityGroupLabel({ dateIso: '2026-10-12T12:00:00' }, 'week', labels)).toBe('Hét 42, 2026');
    expect(ActivityUtils.activityGroupLabel({ dateIso: 'invalid' }, 'month', labels)).toBe(labels.dateUnavailable);
    expect(ActivityUtils.activityGroupLabel({}, 'day', labels)).toBe(labels.dateUnavailable);
  });
});
