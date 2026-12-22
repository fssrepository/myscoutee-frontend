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
