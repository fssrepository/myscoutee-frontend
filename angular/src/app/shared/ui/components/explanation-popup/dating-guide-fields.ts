import type { HelpCenterGuideFieldDto as GuideField } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';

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
