import documents from '../../data/help-center-documents.json';
import fields from '../../data/help-center-guide-fields.json';
import versions from '../../data/help-center-guide-versions.json';
import { describe, expect, it } from 'vitest';
import { SeedHelpCenterContentBuilder } from './help-center-content-seed.builder';
import en from '../../../../../../../assets/i18n/en.json';
import de from '../../../../../../../assets/i18n/de.json';
import es from '../../../../../../../assets/i18n/es.json';

describe('localized default help seeds', () => {
  it.each(['en', 'hu', 'de', 'es'])('shows the child safety introduction once in %s', lang => {
    const revision = SeedHelpCenterContentBuilder.defaultRevision('terms', lang);
    const sections = revision.sections.filter(section => section.id === 'child-safety');
    expect(sections).toHaveLength(1);
    expect(sections[0].title).toBeTruthy();
    expect(sections[0].blurb).toBe('');
    expect(sections[0].contentHtml).toContain('CSAM');
    expect(sections[0].contentHtml?.match(/<p>/g)).toHaveLength(3);
  });

  it('uses the home explanation for unknown contexts and localizes the fallback', () => {
    const english = SeedHelpCenterContentBuilder.defaultRevision('explanation');
    const german = SeedHelpCenterContentBuilder.defaultRevision('explanation', 'de', 'missing', key => 'de-' + key);
    expect(german.lang).toBe('de');
    expect(german.title).toBe('de-' + english.title);
    expect(german.sections).toEqual(english.sections.map(section => ({
      ...section, title: 'de-' + section.title, blurb: 'de-' + section.blurb, contentHtml: 'de-' + section.contentHtml
    })));
    expect(SeedHelpCenterContentBuilder.defaultRevision('explanation', 'hu').lang).toBe('hu');
  });

  it('reports the missing translated document and language', () => {
    const index = documents.findIndex(document => document.documentKind === 'privacy' && document.lang === 'es');
    const [removed] = documents.splice(index, 1);
    try {
      expect(() => SeedHelpCenterContentBuilder.defaultRevision('privacy', 'es')).toThrow('privacy:es');
    } finally {
      documents.splice(index, 0, removed);
    }
  });

  it('uses the original tour version for unversioned guides but rejects a missing field list', () => {
    const key = 'home.game';
    const original = fields[key];
    const version = versions[key];
    try {
      Reflect.deleteProperty(versions, key);
      expect(SeedHelpCenterContentBuilder.defaultRevision('explanation', 'en', key).version).toBe(4);
      Reflect.deleteProperty(fields, key);
      expect(() => SeedHelpCenterContentBuilder.defaultRevision('explanation', 'en', key)).toThrow('No guide fields');
    } finally {
      fields[key] = original;
      versions[key] = version;
    }
  });

  for (const bundle of [de, es]) {
    it(`seeds complete ${bundle.lang} documents without English fallbacks`, () => {
      const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();
      const keys = new Map(Object.entries(en.messages).map(([key, value]) => [normalize(value), key]));
      const missing = new Set<string>();
      const translate = (text: string) => {
        if (!text.trim()) return text;
        const key = keys.get(normalize(text)) ?? text;
        const value = (bundle.messages as Record<string, string>)[key];
        if (!value) missing.add(text);
        return value ?? text;
      };
      for (const kind of ['help', 'privacy', 'terms'] as const) {
        const revision = SeedHelpCenterContentBuilder.defaultRevision(kind, bundle.lang, null, translate);
        expect(revision.lang).toBe(bundle.lang);
        expect(revision.sections.length).toBeGreaterThan(0);
      }
      for (const context of SeedHelpCenterContentBuilder.explanationBootstrapContextKeys()) {
        const revision = SeedHelpCenterContentBuilder.defaultRevision('explanation', bundle.lang, context, translate);
        expect(revision.lang).toBe(bundle.lang);
        expect(revision.sections.length, context).toBeGreaterThan(0);
      }
      expect([...missing]).toEqual([]);
    });
  }
});
