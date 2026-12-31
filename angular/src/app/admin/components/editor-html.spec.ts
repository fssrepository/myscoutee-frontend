import { describe, expect, it } from 'vitest';
import { clipboardImageHtml, editorFragment, formatHtmlFragment } from './editor-html';

describe('Admin editor HTML', () => {
  it('formats nested content, escaping decoded text and attributes exactly once', () => {
    const html = '<p title="&quot; &amp; &lt;">\n Hello   world <b>&lt;test&gt;</b><br><span> </span></p>';
    const result = '<p title="&quot; &amp; &lt;">\n  Hello world\n  <b>&lt;test&gt;</b>\n  <br>\n  <span></span>\n</p>';
    expect(formatHtmlFragment(html)).toBe(result);
    expect(formatHtmlFragment(result)).toBe(result);
    expect(formatHtmlFragment('  ')).toBe('');
    expect(formatHtmlFragment(null)).toBe('');
    expect(formatHtmlFragment('<p>A</p>  <p>B</p>')).toBe('<p>A</p>\n<p>B</p>');
    expect(formatHtmlFragment('  Text  ')).toBe('Text');
  });

  it('keeps local image sources only on images and removes active markup', () => {
    const content = editorFragment(
      '<img src="blob:https://example.org/a" onerror="bad()"><img src="indexeddb:preview">' +
      '<a href="blob:https://example.org/a">Label</a><script>bad()</script><style>p{color:red}</style>'
    );
    expect(Array.from(content.querySelectorAll('img'), img => img.getAttribute('src')))
      .toEqual(['blob:https://example.org/a', 'indexeddb:preview']);
    expect(content.querySelector('a')?.hasAttribute('href')).toBe(false);
    expect(content.querySelector('script, [onerror], style')).toBeNull();
    expect(content.textContent).toBe('Label');
  });

  it.each([
    'data:image/png;base64,abc', 'blob:https://example.org/a', '/api/media/public?id=1',
    'https://example.org/media/public?id=2', 'https://example.org/logo.SVG?size=2'
  ])('embeds a single image URL from %s', url => {
    expect(clipboardImageHtml(url, false)).toBe('<img src="' + url + '" alt="">');
  });

  it('keeps local references scoped to help and escapes image attributes', () => {
    expect(clipboardImageHtml('indexeddb:preview', false)).toBeNull();
    expect(clipboardImageHtml('blob:local', false)).toBeNull();
    expect(clipboardImageHtml('blob:local', true)).toContain('src="blob:local"');
    expect(clipboardImageHtml('indexeddb:x" alt="y', true)).toBe('<img src="indexeddb:x&quot; alt=&quot;y" alt="">');
    expect(clipboardImageHtml('https://example.org/logo.png followed by text', true)).toBeNull();
  });
});
