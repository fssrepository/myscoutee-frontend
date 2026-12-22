import { workspaceChatCounters } from './workspace-chat-counters';
import { cloneChatCounters } from '../../ui/context/stores/app/workspace-profile.utils';

describe('Workspace chat counters', () => {
  it('keeps transport coercion separate from the strict UI copy', () => {
    const input = {
      all: '6.5' as unknown as number, contacts: -1, event: '2' as unknown as number,
      groupSupport: 4.7, campaign: 1, cases: -2, supportCases: { pending: '3' as unknown as number, solved: 2.8 }
    };
    expect(workspaceChatCounters(input)).toEqual({
      all: 6, contacts: 0, appSupport: 0, event: 2, subEvent: 0, group: 0, service: 0,
      groupSupport: 4, campaign: 1, cases: 0,
      supportCases: { pending: 3, warned: 0, picked: 0, blocked: 0, solved: 2, all: 0 }
    });
    const copy = cloneChatCounters(input);
    expect(copy).toMatchObject({ all: 0, event: 0, groupSupport: 4, supportCases: { pending: 0, solved: 2 } });
    copy.supportCases.solved = 0;
    expect(input.supportCases.solved).toBe(2.8);
  });
});
