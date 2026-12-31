import { type AppMenuItem } from '@fssrepository/myscoutee-components';

export type EventSubeventsListContextAction =
  | 'participantFilter'
  | 'edit'
  | 'manage'
  | 'view'
  | 'members';

export interface EventSubeventsListContextMenuContext {
  menu: 'context';
  action: EventSubeventsListContextAction;
}

export interface EventSubeventsListContextMenuConverterInput {
  participantOnly: boolean;
  editorAction: 'edit' | 'manage' | 'view';
  pendingMembers: number;
  membersDisabled: boolean;
  compactOnMobile?: boolean;
}

export class EventSubeventsListContextMenuConverter {
  static convert(
    input: EventSubeventsListContextMenuConverterInput
  ): readonly AppMenuItem<string, EventSubeventsListContextMenuContext>[] {
    const pendingMembers = this.nonNegativeInteger(input.pendingMembers);
    const canEditEvent = input.editorAction !== 'view';
    const compactOnMobile = input.compactOnMobile !== false;
    return [
      {
        id: 'participant-filter',
        label: 'event.subevents.my.participation',
        compactOnMobile,
        icon: input.participantOnly ? 'person_pin_circle' : 'person_pin',
        kind: 'toggle',
        layout: 'pill',
        active: input.participantOnly,
        checked: input.participantOnly,
        closeOnSelect: false,
        palette: 'green',
        context: { menu: 'context', action: 'participantFilter' }
      },
      {
        id: input.editorAction,
        label: canEditEvent ? 'edit' : 'view',
        icon: canEditEvent ? 'edit' : 'visibility',
        palette: canEditEvent ? 'amber' : 'teal',
        surface: 'tinted',
        layout: 'action',
        compactOnMobile: compactOnMobile && !canEditEvent,
        context: { menu: 'context', action: input.editorAction }
      },
      {
        id: 'members',
        label: 'members',
        compactOnMobile,
        icon: 'groups',
        palette: 'violet',
        surface: 'tinted',
        layout: 'action',
        disabled: input.membersDisabled,
        counter: pendingMembers > 0 ? { value: pendingMembers, max: 99 } : null,
        counterTone: 'alert',
        context: { menu: 'context', action: 'members' }
      }
    ];
  }

  private static nonNegativeInteger(value: unknown): number {
    const count = Number(value);
    return Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  }
}
