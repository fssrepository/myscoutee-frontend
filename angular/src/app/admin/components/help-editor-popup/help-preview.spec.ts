import { HelpPreviewHtmlPipe } from './admin-help-editor-popup.component';

describe('Help preview', () => {
  it('escapes a seeded preview and keeps an image already in the HTML', () => {
    const pipe = new HelpPreviewHtmlPipe();
    const seeded = pipe.transform('  Example  ', 'a b.svg', 'A & "B"');
    expect(seeded).toContain('#lazy-src=a%20b.svg');
    expect(seeded).toContain('alt="A &amp; &quot;B&quot;"');
    expect(pipe.transform(seeded, 'other.svg', 'Title')).toBe(seeded);
    expect(pipe.transform('<img src="local.svg">', 'other.svg', 'Title')).toBe('<img src="local.svg">');
    expect(pipe.transform('  Example  ', undefined, '')).toBe('Example');
  });
});
