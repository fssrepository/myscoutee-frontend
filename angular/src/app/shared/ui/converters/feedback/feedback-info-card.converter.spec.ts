import { describe, expect, it } from 'vitest';

import { FeedbackPageResultDto, FeedbackDetailDto, type FeedbackDto, type FeedbackStateDto } from '../../../core/contracts/feedback/feedback.interface';
import { FeedbackFormFlowConverter } from './feedback-form-flow.converter';
import { FeedbackOrganizerInfoCardConverter } from './feedback-info-card.converter';
import { FeedbackDetailImageCardConverter, FeedbackDetailConverter } from './feedback-detail.converter';
import { FeedbackInfoCardConverter } from './feedback-info-card.converter';
import type { FeedbackEvaluationItem } from '../../../core/contracts/feedback/feedback.interface';

describe('FeedbackInfoCardConverter submitted feedback', () => {
  const service: FeedbackEvaluationItem = {
    providerName: 'Provider', reviewerName: 'Reviewer', serviceTitle: 'Plumbing', serviceImageUrl: '/service.webp',
    feedback: { id: 'review', baseGroupId: 'myscoutee-community', caseId: 'case', caseTitle: 'Meter replacement',
      serviceId: 'service', providerAccountId: 'provider', viewerAccountId: 'reviewer', status: 'removed',
      criteria: {}, average: null, comment: '', createdAtIso: '2026-10-14T10:00:00Z', submittedAtIso: null }
  };

  it('shows service identity and uses the same muted badge as the removed filter', () => {
    const card = FeedbackInfoCardConverter.convertService(service, false);
    expect(card).toMatchObject({ title: 'Plumbing', imageUrl: '/service.webp',
      metaRows: ['Provider', 'Meter replacement'], mediaEnd: { label: 'feedback.evaluation.removed', tone: 'slate', interactive: false } });
    expect(card.menuActions).toEqual(['restoreFeedback']);
  });

  it('uses the submitted date and view-only menu for a rated service', () => {
    const card = FeedbackInfoCardConverter.convertService({
      ...service, feedback: { ...service.feedback, status: 'feedbacked', submittedAtIso: '2026-10-15' }
    }, false);
    expect(card.dateIso).toBe('2026-10-15');
    expect(card.menuActions).toEqual(['viewSubmittedFeedback']);
    expect(card.mediaEnd).toMatchObject({ interactive: false, label: 'feedbacked' });
  });

  it('leaves unavailable service images empty for the shared placeholder and retains received identities', () => {
    const card = FeedbackInfoCardConverter.convertService({ ...service, serviceImageUrl: null, serviceTitle: null }, true);
    expect(card.imageUrl).toBe('');
    expect(card.mediaMode).toBeUndefined();
    expect(card.title).toBe('Meter replacement');
    expect(card.metaRows).toEqual(['Provider', 'Reviewer', 'Meter replacement']);
    expect(card.menuActions).toEqual(['viewSubmittedFeedback']);
  });

  it('preserves an empty event image so the shared card renders its neutral placeholder', () => {
    const eventId = 'manual-event';
    const [card] = FeedbackDetailConverter.convert(new FeedbackDetailDto({
      eventId,
      title: 'Manual event',
      cards: [{
        id: `feedback-event-${eventId}`,
        eventId,
        kind: 'event',
        eventTitle: 'Manual event',
        eventSubtitle: '',
        eventImageUrl: '',
        eventTimeframe: '',
        eventStartAtIso: '',
        eventLabel: '',
        targetName: 'Host'
      }]
    }));

    expect(card?.imageUrl).toBe('');
  });

  it('uses a submitted-rating menu action instead of pending actions', () => {
    const item: FeedbackDto = {
      eventId: 'event-1',
      title: 'Finished event',
      subtitle: 'Seattle',
      timeframe: 'Jul 12',
      imageUrl: '',
      startAtMs: 1,
      pendingCards: 0,
      totalCards: 1,
      isRemoved: false,
      isFeedbacked: true,
      feedbackedAtMs: 2
    };

    const card = FeedbackInfoCardConverter.convert(item);

    expect(card.menuActions).toEqual(['viewSubmittedFeedback', 'addOrganizerNote']);
  });

  it('hydrates the read-only detail from the persisted state answers', () => {
    const detail = new FeedbackDetailDto({
      eventId: 'event-1',
      title: 'Finished event',
      cards: [{
        id: 'card-1',
        eventId: 'event-1',
        kind: 'event',
        eventTitle: 'Finished event',
        eventSubtitle: '',
        eventImageUrl: '',
        eventTimeframe: '',
        eventStartAtIso: '',
        eventLabel: '',
        targetName: 'Host'
      }]
    });
    const state: FeedbackStateDto = {
      eventId: 'event-1',
      removed: false,
      submittedAtIso: '2026-07-23T18:00:00Z',
      organizerNote: '',
      answersByCardId: {
        'card-1': {
          cardId: 'card-1',
          eventId: 'event-1',
          kind: 'event',
          targetUserId: 'host-1',
          targetRole: 'Admin',
          primaryValue: 'good',
          secondaryValue: 'resources',
          eventComment: 'A focused and welcoming event.',
          personalityTraitIds: ['reliable-one'],
          tags: [],
          submittedAtIso: '2026-07-23T18:00:00Z'
        }
      }
    };

    const persisted = detail.withPersistedState(state);

    expect(persisted.submittedAtIso).toBe('2026-07-23T18:00:00Z');
    expect(persisted.cards[0]?.answerPrimary).toBe('good');
    expect(persisted.cards[0]?.eventComment).toBe('A focused and welcoming event.');
    expect(persisted.cards[0]?.answerSecondary).toBe('resources');
    expect(persisted.cards[0]?.selectedTraitIds).toEqual(['reliable-one']);
  });
});

describe('Feedback card presentation', () => {
  const item: FeedbackDto = {
    eventId: 'event', title: 'Tennis', subtitle: 'Outdoor', timeframe: '10:00', imageUrl: '', startAtMs: 1,
    pendingCards: 1, totalCards: 1, isRemoved: false, isFeedbacked: false, feedbackedAtMs: null
  };
  const host = {
    id: 'host', kind: 'event' as const, eventId: 'event', targetName: 'Alex', eventTitle: 'Tennis', eventSubtitle: 'Outdoor',
    targetUserId: 'alex', eventTimeframe: '10:00', eventLabel: 'Sunday', eventImageUrl: 'event.jpg', eventStartAtIso: ''
  };
  const member = {
    ...host, kind: 'attendee' as const, id: 'guest', targetName: 'Jo', targetRole: 'Manager' as const,
    attendeeUserId: 'jo', targetUserId: 'jo', targetCity: 'Paris', targetAge: 25.9,
    targetTraitLabel: 'Creative', targetImageUrl: 'avatar.jpg', selectedTraitIds: ['creative-soul']
  };

  it('distinguishes organizer, pending, removed and completed events including optional notes', () => {
    const page = new FeedbackPageResultDto().patchOrganizerNote('event', 'Well done');
    const [active, removed, saved, own, empty] = FeedbackInfoCardConverter.convertList([
      item, page.removeItem(item), { ...item, isFeedbacked: true, pendingCards: 0 },
      { ...item, isOwnEvent: true }, { ...item, eventId: '', pendingCards: 0, totalCards: 2 }
    ], { state: page.state });
    expect(active.detailRows).toContain('1/1 feedback item pending.');
    expect(active.menuActions).toEqual(['startFeedback', 'removeFeedback', 'editOrganizerNote']);
    expect(removed.menuActions).toEqual(['restoreFeedback', 'editOrganizerNote']);
    expect(removed.detailRows).toContain('Removed without feedback.');
    expect(saved.menuActions).toEqual(['viewSubmittedFeedback', 'editOrganizerNote']);
    expect(own.mediaEnd).toMatchObject({ label: 'view.feedbacks', pendingCount: 1 });
    expect(empty.menuActions).toEqual(['removeFeedback', 'addOrganizerNote']);
    expect(empty.detailRows).toContain('0/2 feedback items pending.');
    expect(FeedbackInfoCardConverter.convertList([item])[0].menuActions).toContain('addOrganizerNote');
    const organizer = { ...item, responseCount: 1, noteCount: 0 };
    expect(FeedbackOrganizerInfoCardConverter.convertList([organizer])[0]).toEqual(own);
    expect(FeedbackOrganizerInfoCardConverter.convert(organizer, { showAction: false }).mediaEnd).toBeNull();
    expect(FeedbackInfoCardConverter.serviceItem(active)).toBeNull();
  });

  it('keeps form answers, icons, trait labels and palettes in the same order', () => {
    const detail = new FeedbackDetailDto({ eventId: 'event', title: 'Tennis', cards: [host, member] });
    const form = FeedbackFormFlowConverter.convert(detail);
    expect(form.subtitle).toBe('Tennis');
    const [event, attendee] = form.steps as any;
    expect(event.header.infoCard.detailRows).toEqual(['Alex · Host']);
    expect(attendee.header.imageCard).toMatchObject({ title: 'Jo, 25', subtitle: 'Manager · Paris', imageUrl: 'avatar.jpg' });
    expect(event.controls.at(-1)).toMatchObject({ kind: 'textarea', maxLength: 160 });
    expect(attendee.controls).toHaveLength(3);
    const menu = (step: any, i: number) => step.controls[i].config.model;
    const palettes = (step: any, i: number) => menu(step, i).groups[0].items.map((entry: any) => entry.palette);
    expect(palettes(event, 0)).toEqual(['sky', 'green', 'slate', 'mint']);
    expect(palettes(event, 1)).toEqual(['amber', 'violet', 'mint', 'slate']);
    expect(palettes(attendee, 0)).toEqual(['green', 'green', 'slate', 'orange']);
    expect(palettes(attendee, 1)).toEqual(['green', 'violet', 'red', 'orange']);
    expect(palettes(attendee, 2)).toEqual(['teal', 'blue', 'cyan', 'green', 'violet', 'pink', 'sky', 'orange']);
    expect(menu(event, 2).maxSelected).toBe(3);
    expect(menu(attendee, 2).groups[0].items[0]).toMatchObject({
      kind: 'checkbox', label: 'social.charmer', value: 'social-charmer', context: { cardId: 'guest', group: 'traits' }
    });
    const [converted] = FeedbackDetailConverter.convert(detail);
    expect(FeedbackDetailImageCardConverter.convert(converted)).toMatchObject({
      detail: 'Alex · Host', placeholderLabel: 'Event', statusChip: { palette: 'blue' }
    });
  });

  it('retains existing participant roles, age and image fallbacks for incomplete records', () => {
    const incomplete = { ...member, targetName: '', eventLabel: '', eventTimeframe: '', eventTitle: '', targetImageUrl: '',
      targetAge: 0, targetRole: undefined, targetUserId: undefined, attendeeUserId: undefined, eventImageUrl: '' };
    const [fallback, admin, participant, plain] = FeedbackDetailConverter.convert({
      cards: [incomplete, { ...member, targetRole: 'Admin', targetImageUrl: '' },
        { ...incomplete, targetRole: 'Member', targetAge: undefined, targetUserId: 'jo', selectedTraitIds: undefined }, host]
    } as FeedbackDetailDto);
    expect(plain).toMatchObject({ answerPrimary: '', answerSecondary: '', selectedTraitIds: [], eventComment: '' });
    expect(participant.selectedTraitIds).toEqual([]);
    expect(fallback.identityTitle).toBe('Member');
    expect(fallback.subheading).toContain('Recent event');
    expect(fallback.imageUrl).toContain('feedback-attendee-event-guest');
    expect(admin.imageUrl).toBe('event.jpg');
    expect(admin.toneClass).toContain('feedback-role-admin');
    expect(participant.imageUrl).toContain('feedback-attendee-event-jo');
    expect(participant.toneClass).toContain('feedback-role-member');
    expect(FeedbackDetailConverter.convert({} as FeedbackDetailDto)).toEqual([]);
  });
});
