import { APP_STATIC_DATA } from '../../../core/common/app-static-data';
import { FeedbackPageResultDto, type FeedbackDto, type FeedbackReceivedEntryDto,
  type SubmittedFeedbackAnswer } from '../../../core/contracts/feedback/feedback.interface';
import {
  FeedbackFilterMenuConverter, FeedbackListPresentationConverter, FeedbackOrganizerItemConverter,
  FeedbackOrganizerCarouselSectionConverter, FeedbackOrganizerMessageGroupConverter
} from './feedback-page.converter';

const start = Date.parse('2026-03-01T10:00:00Z');
const counts = { pending: 2, ownEvents: 1, feedbacked: 0, removed: 3 };
const item: FeedbackDto = {
  eventId: 'event', title: 'Meeting', subtitle: 'Park', imageUrl: '', timeframe: '', startAtMs: start,
  isRemoved: false, isFeedbacked: false, isOwnEvent: true, feedbackedAtMs: start, pendingCards: 0, totalCards: 4
};
const received: FeedbackReceivedEntryDto = {
  eventId: 'event', viewerUserId: 'viewer', viewerName: 'Alex', viewerInitials: 'A', viewerGender: 'woman',
  viewerImageUrl: 'img', organizerNote: ' thanks ', updatedAtIso: '2026-03-02T11:00:00Z', submittedAtIso: '', answers: []
};

describe('Feedback filters and organizer cards', () => {
  it('uses the same live counter for the trigger and the checked radio button', () => {
    const result = new FeedbackPageResultDto({ counts });
    const menu = FeedbackFilterMenuConverter.convert({ result, activeFilter: 'pending', delta: { pending: -1 } });
    expect(menu.trigger).toMatchObject({ label: 'pending', icon: 'schedule', palette: 'amber', counter: { value: 1 } });
    expect(menu.items.find(row => row.checked)?.counter).toEqual(menu.trigger.counter);
    const live = FeedbackFilterMenuConverter.convert({ result, activeFilter: 'own-events', counts: { ...counts, ownEvents: 9 } });
    expect(live.trigger).toMatchObject({ palette: 'violet', counter: { value: 9 } });
    expect(live.items.find(row => row.id === 'feedback-filter-feedbacked')).toMatchObject({ palette: 'green', counter: null });
    expect(live.items.find(row => row.id === 'feedback-filter-removed')).toMatchObject({ palette: 'slate' });
    expect(FeedbackFilterMenuConverter.convert({ result: null, activeFilter: 'pending' }).trigger.counter).toBeNull();
    expect(FeedbackFilterMenuConverter.convert({ result: null, activeFilter: undefined! }).trigger)
      .toMatchObject({ label: 'Pending', icon: 'schedule' });
  });

  it('uses the proper empty descriptions and handles an unknown event date', () => {
    const result = new FeedbackPageResultDto({ items: [item] });
    for (const filter of ['own-events', 'feedbacked', 'pending', 'removed'] as const) {
      const blank = FeedbackListPresentationConverter.convert({ result: null, filter });
      expect(blank.emptyDescription).toBe('feedback.empty.' + (filter === 'own-events' ? 'own' : filter));
      expect(blank.groupLabel).toBe('No date');
      expect(FeedbackListPresentationConverter.convert({ result, filter, itemId: 'event' }).groupLabel).toContain('2026');
    }
    expect(FeedbackListPresentationConverter.convert({ result, filter: 'pending', itemId: 'other' }).groupLabel).toBe('No date');
  });

  it('resolves just the selected organizer record, even when a personal copy has the same ID', () => {
    const organizerItems = Array.from({ length: 300 }, (_, i) => ({ ...item, eventId: String(i) }));
    const result = new FeedbackPageResultDto({
      items: [{ ...item, title: 'Personal' }],
      organizerItems: [...organizerItems, item, { ...item, eventId: 'none', startAtMs: 0 }],
      receivedEvents: [{ eventId: 'event', entries: [received, { ...received, organizerNote: '' }] }]
    });
    const read = vi.spyOn(result, 'receivedEntries');
    expect(FeedbackOrganizerItemConverter.convert(' event ', { result })).toMatchObject({
      eventId: 'event', title: 'Meeting', responseCount: 2, noteCount: 1, latestActivityAtMs: Date.parse(received.updatedAtIso)
    });
    expect(read).toHaveBeenCalledExactlyOnceWith('event');
    expect(FeedbackOrganizerItemConverter.convert('none', { result })).toMatchObject({
      startAtMs: null, responseCount: 4, latestActivityAtMs: start
    });
    expect(FeedbackOrganizerItemConverter.convert('missing', { result })).toBeNull();
    expect(FeedbackOrganizerItemConverter.convert('event', { result: null })).toBeNull();
  });
});

describe('Organizer statistics and messages', () => {
  const traits = APP_STATIC_DATA.personalityTraitCatalog.slice(0, 3);

  it('orders recognized options by count and then label, and bounds progress', () => {
    expect(FeedbackOrganizerCarouselSectionConverter.convert({ stat: null })).toEqual([]);
    const sections = FeedbackOrganizerCarouselSectionConverter.convert({ stat: {
      eventId: 'event', totalResponses: 200, sections: [
        { key: 'overall', responseCount: 200, options: [
          { key: 'good', count: 15 }, { key: 'mixed', count: 15 }, { key: 'excellent', count: 300 },
          { key: 'unknown', count: 400 }, { key: undefined!, count: NaN }, { key: 'needs-work', count: -1 }
        ] },
        { key: 'improve', responseCount: 1, options: [{ key: 'timing', count: 1 }] },
        { key: 'traits', responseCount: 100, options: traits.map((t, i) => ({ key: t.id, count: i === 1 ? 100 : 10 })) }
      ]
    } });
    expect(sections.map(s => s.progressPercent)).toEqual([100, 8, 50]);
    expect(sections[0].items.map(i => i.label)).toEqual(['Excellent', 'Good', 'Mixed']);
    expect(sections[2].topLabel).toBe(traits[1].labelKey);
    const empty = FeedbackOrganizerCarouselSectionConverter.convert({ stat: {
      eventId: 'event', totalResponses: 0, sections: [{ key: 'overall', responseCount: 0, options: [{ key: 'good', count: 1 }] }]
    } });
    expect(empty[0].progressPercent).toBe(0);
  });

  it('groups messages by day, sorting ties by name and putting unanswered notes last', () => {
    const answer = { kind: 'event', eventComment: ' comment ', primaryValue: 'good', secondaryValue: 'timing',
      personalityTraitIds: ['missing', traits[0].id] } as SubmittedFeedbackAnswer;
    const result = new FeedbackPageResultDto({ receivedEvents: [{ eventId: 'event', entries: [
      { ...received, updatedAtIso: '', submittedAtIso: '2026-03-01T10:00:00Z' },
      { ...received, viewerName: 'Zoe' },
      { ...received, answers: [answer] },
      { ...received, updatedAtIso: '2026-03-02T09:00:00Z' },
      { ...received, updatedAtIso: '', viewerInitials: '', viewerName: '', viewerGender: 'man', viewerImageUrl: '',
        answers: [{ ...answer, primaryValue: '', secondaryValue: 'unknown' }] }
    ] }] });
    const groups = FeedbackOrganizerMessageGroupConverter.convert({ eventId: 'event', result });
    expect(groups.map(g => g.items.length)).toEqual([3, 1, 1]);
    const undatedFirst = new FeedbackPageResultDto({ receivedEvents: [{ eventId: 'event', entries: [
      { ...received, updatedAtIso: '', viewerName: 'Zoe' }, { ...received, updatedAtIso: '' }, received
    ] }] });
    const sorted = FeedbackOrganizerMessageGroupConverter.convert({ eventId: 'event', result: undatedFirst });
    expect(sorted[1].items.map(item => item.viewerName)).toEqual(['Alex', 'Zoe']);
    expect(groups[0].items[0]).toMatchObject({ viewerName: 'Alex', eventComment: 'comment', overallLabel: 'Good',
      improveLabel: 'Improve timing', traitLabels: [traits[0].labelKey] });
    expect(groups[2].items[0]).toMatchObject({ viewerName: 'viewer', dayKey: 'undated', overallLabel: null, improveLabel: null });
    expect(FeedbackOrganizerMessageGroupConverter.convert({ eventId: 'event', result: null })).toEqual([]);
  });
});
