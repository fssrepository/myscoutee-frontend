import { describe, expect, it } from 'vitest';
import { APP_STATIC_DATA, escapeHtmlAttribute, withSeededExplanationImages, withSeededExplanationImageHtml } from './app-static-data';

describe('Home explanation images', () => {
  it('reserves the first slot, deduplicates trimmed URLs and respects the eight-image limit', () => {
    const catalog = JSON.parse(`[
      {"id":null,"title":null,"contentHtml":null,"imageUrls":[null,""," first ","first","second","3","4","5","6","7","8"]},
      {"id":"Home Cards","title":"Card","contentHtml":"<img src='own'>"}
    ]`);
    const [empty, supplied] = withSeededExplanationImages('home.game', catalog, 'en');
    expect(empty.imageUrls).toEqual(['help-seeded-image:en/home-game/default', 'first', 'second', '3', '4', '5', '6', '7']);
    expect(empty.contentHtml).toContain('alt=""');
    expect(supplied.imageUrls).toEqual(['help-seeded-image:en/home-game/home-cards']);
    expect(supplied.contentHtml).toBe("<img src='own'>");
    expect(APP_STATIC_DATA.defaultExplanationHomeRevisionsByLang.hu.sections[0].imageUrls![0]).toMatch(/^help-seeded-image:hu\//);
  });

  it('escapes the title and replaces only the previously seeded image', () => {
    const first = withSeededExplanationImageHtml('<p>Text</p>', 'old', 'old');
    const changed = withSeededExplanationImageHtml(first, 'new image', '"Me" & <you>');
    expect(changed).toContain('<p>Text</p>');
    expect(changed).not.toContain('old');
    expect(changed).toContain('lazy-src=new%20image');
    expect(changed).toContain('alt="&quot;Me&quot; &amp; &lt;you&gt;"');
    expect(escapeHtmlAttribute(null)).toBe('');
  });
});
