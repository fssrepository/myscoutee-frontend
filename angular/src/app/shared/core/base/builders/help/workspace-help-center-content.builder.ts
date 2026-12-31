import type { HelpCenterDocumentKind } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import { HelpCenterContentBuilder } from '@fssrepository/myscoutee-base/app/shared/core/base/builders/help/help-center-content.builder';
import {
  CONTENT_LANGUAGES, DEFAULT_HELP_CENTER_DESCRIPTION, DEFAULT_PRIVACY_CENTER_DESCRIPTION,
  DEFAULT_TERMS_CENTER_DESCRIPTION, DEFAULT_TERMS_CENTER_DESCRIPTION_HU,
  DEFAULT_HELP_CENTER_DESCRIPTION_HU, DEFAULT_EXPLANATION_HOME_DESCRIPTION_HU
} from '../../../common/help-center-options';

export class WorkspaceHelpContent extends HelpCenterContentBuilder {
  static override readonly languages = CONTENT_LANGUAGES;

  private static readonly flags = new Map([
    ['en', '🇬🇧'], ['hu', '🇭🇺'], ['de', '🇩🇪'], ['es', '🇪🇸']
  ]);

  static languageFlag(languageCode: string): string {
    return this.flags.get(languageCode) ?? '🌐';
  }

  // A workspace row without an explicit kind cannot become a public help page.
  static override storedDocumentKind = HelpCenterContentBuilder.toDocumentKind;

  static requestContentLanguage(lang: string | null | undefined, languages: readonly { lang: string }[]): string {
    const explicit = this.normalizeRequestLanguage(lang);
    if (languages.some(language => language.lang === explicit)) return explicit;
    const browser = this.normalizeRequestLanguage(this.browserLanguage());
    return languages.some(language => language.lang === browser) ? browser : 'en';
  }

  static override defaultTitle(kind: HelpCenterDocumentKind, version: number, lang = 'en'): string {
    const language = this.normalizeLang(lang);
    if (language === 'de') {
      const labels = { help: 'Hilfe', privacy: 'Datenschutz', terms: 'Bedingungen', explanation: 'Erklärung' };
      return `${labels[kind]} v${version}`;
    }
    if (language === 'es') {
      const labels = { help: 'Ayuda', privacy: 'Privacidad', terms: 'Términos', explanation: 'Guía' };
      return `${labels[kind]} v${version}`;
    }
    return super.defaultTitle(kind, version, lang);
  }

  static override defaultDescription(kind: HelpCenterDocumentKind, lang = 'en'): string {
    const language = this.normalizeLang(lang);
    if (language === 'de') return {
      help: 'Profile, Communities, Events, Chats und Tools: Wähle ein Thema und folge den Schritten.',
      privacy: 'Prüfe und akzeptiere, wie MyScoutee deine Daten nutzt, bevor du fortfährst.',
      terms: 'Lies die Bedingungen für MyScoutee, Konten, Events, Chats und Community-Funktionen.',
      explanation: 'Entdecke die Funktionen und nächsten Schritte auf dieser Seite.'
    }[kind];
    if (language === 'es') return {
      help: 'Perfiles, comunidades, eventos, chats y herramientas: elige un tema y sigue los pasos.',
      privacy: 'Revisa y acepta cómo MyScoutee usa tus datos antes de continuar.',
      terms: 'Revisa las condiciones de MyScoutee, cuentas, eventos, chats y funciones de comunidad.',
      explanation: 'Descubre las funciones y los próximos pasos de esta página.'
    }[kind];
    if (language === 'hu') {
      return kind === 'privacy'
        ? 'Folytatás előtt nézd át és fogadd el, hogyan használja a MyScoutee az adataidat.'
        : kind === 'terms'
          ? DEFAULT_TERMS_CENTER_DESCRIPTION_HU
        : kind === 'explanation'
          ? DEFAULT_EXPLANATION_HOME_DESCRIPTION_HU
          : DEFAULT_HELP_CENTER_DESCRIPTION_HU;
    }
    return kind === 'privacy'
      ? DEFAULT_PRIVACY_CENTER_DESCRIPTION
      : kind === 'terms'
        ? DEFAULT_TERMS_CENTER_DESCRIPTION
      : kind === 'explanation'
        ? ''
        : DEFAULT_HELP_CENTER_DESCRIPTION;
  }
}
