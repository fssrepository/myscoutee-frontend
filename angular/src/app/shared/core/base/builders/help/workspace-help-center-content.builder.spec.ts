import '@angular/compiler';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceHelpContent } from './workspace-help-center-content.builder';

describe('Workspace help content', () => {
  afterEach(() => vi.restoreAllMocks());

  it('prefers the requested language, then a supported browser language and finally English', () => {
    const browser = vi.spyOn(WorkspaceHelpContent, 'browserLanguage').mockReturnValue('de-DE');
    const languages = WorkspaceHelpContent.languages;
    expect(WorkspaceHelpContent.requestContentLanguage('es-MX', languages)).toBe('es');
    expect(browser).not.toHaveBeenCalled();
    expect(WorkspaceHelpContent.requestContentLanguage('it', languages)).toBe('de');
    browser.mockReturnValue('it');
    expect(WorkspaceHelpContent.requestContentLanguage(undefined, languages)).toBe('en');
    expect(WorkspaceHelpContent.languageFlag('hu')).toBe('🇭🇺');
    expect(WorkspaceHelpContent.languageFlag('it')).toBe('🌐');
  });

  it.each([
    ['de-DE', 'Hilfe v3'], ['es', 'Ayuda v3'], ['hu', 'Súgó verzió v3'], ['en', 'Help revision v3']
  ])('keeps %s defaults for all document kinds', (lang, title) => {
    expect(WorkspaceHelpContent.defaultTitle('help', 3, lang)).toBe(title);
    const descriptions = (['help', 'privacy', 'terms', 'explanation'] as const)
      .map(kind => WorkspaceHelpContent.defaultDescription(kind, lang));
    expect(new Set(descriptions).size).toBe(4);
    expect(descriptions[1]).toContain(({ en: 'data', hu: 'adataidat', es: 'datos', 'de-DE': 'Daten' } as Record<string, string>)[lang]);
    if (lang === 'en') expect(descriptions[3]).toBe('');
  });
});
