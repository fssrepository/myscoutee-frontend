import type { HelpCenterGuideFieldDto as GuideField } from '../../../core/contracts/content/content.interface';
import type { ExplanationGuideOptions } from '../../../core/base/services/help/explanation-guide.service';

import { EXPLAINABLE_SURFACES } from '../../../core/common/help-center-options';
import { APP_STORAGE_KEYS } from '../../../core/common/storage-scope';

/** Product surfaces, consent and persistence stay with the application. */
export function myScouteeGuideOptions(
  options: Pick<ExplanationGuideOptions, 'loadState' | 'storageKey' | 'dismissalScope' | 'adaptFields'>
): ExplanationGuideOptions {
  return {
    ...options,
    isExplainableContext: contextKey => EXPLAINABLE_SURFACES
      .some(surface => surface.enabled && surface.key === contextKey),
    // The one-step introduction points at the launcher above the consent popup.
    contextPriority: contextKey => contextKey === 'landing.guide' ? 2
      : contextKey === null || EXPLAINABLE_SURFACES
        .some(surface => surface.key === contextKey && surface.owner === 'popup') ? 1 : 0,
    introduction: {
      contextKey: 'landing.guide',
      shouldOffer: () => {
        try {
          return localStorage.getItem(APP_STORAGE_KEYS.explanationGuideIntroductionSeen) !== 'true'
            && !localStorage.getItem(APP_STORAGE_KEYS.entryConsent);
        } catch { return true; }
      },
      onComplete: () => {
        try { localStorage.setItem(APP_STORAGE_KEYS.explanationGuideIntroductionSeen, 'true'); }
        catch { /* Session-only when storage is unavailable. */ }
      }
    }
  };
}

const liteDescriptions: Record<string, string> = {
  'guide.home.game.header': 'guide.dating.lite.home',
  'guide.chats.activity.list': 'guide.dating.lite.conversations',
  'guide.chats.chat-list': 'guide.dating.lite.conversations',
  'guide.event.chat.chat-attachments': 'guide.dating.lite.attachments'
};

// The tour already skips controls absent from the current surface. Adjust the
// remaining text and add the Dating controls without changing the saved guide.
export function datingGuideFields(fields: GuideField[], lite: boolean): GuideField[] {
  return fields.flatMap(field => {
    if (field.screenKey === 'navigation.menu' && field.id === 'navigation-profile') {
      return [field, { ...field, id: 'interface-mode', i18nKey: 'guide.dating.mode', order: field.order + 0.5 }];
    }
    if (!lite) return [field];
    if (field.screenKey === 'navigation.menu' && field.id === 'navigation-workspace') return [];
    if (field.screenKey === 'profile.editor'
        && (field.id === 'profile-calendar-export' || field.id === 'profile-api-integration')) return [];
    if (field.screenKey === 'home.game' && field.id === 'home-filter') {
      return [
        field,
        { ...field, id: 'home-chat', i18nKey: 'guide.dating.lite.chat', order: field.order + 0.5 },
        { ...field, id: 'home-contacts', i18nKey: 'guide.navigation.menu.contacts', order: field.order + 0.75 }
      ];
    }
    const key = liteDescriptions[field.i18nKey];
    return [key ? { ...field, i18nKey: key } : field];
  });
}
