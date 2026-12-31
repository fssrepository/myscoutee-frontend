import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { UserDto } from '../../../shared/core/contracts/accounts/workspace-user.interface';
import { I18nService, type UserImpressionsDto } from '../../../shared/core';
import { cloneImpressions } from '../../../shared/core/base/builders/accounts/user-impressions.builder';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { ProfileImpressionsPopupComponent } from './impressions-popup.component';

describe('Profile impressions', () => {
  function setup(initial?: UserImpressionsDto, open = true) {
    const data = signal<UserImpressionsDto | undefined>(initial);
    const selected = signal('');
    const user = Object.assign(new UserDto(), {
      id: 'alice', name: 'Alice', initials: 'A', gender: 'woman', age: 30, images: [' a ', 'b', 'a', ' ']
    });
    const active = signal<UserDto | null>(user);
    const activeId = signal('alice');
    const read = vi.fn((_id: string) => {
      const current = data();
      return current ? cloneImpressions(current) : null;
    });
    const profiles = {
      activeUserId: activeId, activeUserProfile: active, getUserProfile: vi.fn().mockReturnValue(null),
      getUserImpressions: read, setUserImpressions: vi.fn(), clearUserImpressionChangeFlags: vi.fn(),
      markUserRealtimeImpressionsClosed: vi.fn()
    };
    const popupOpen = signal(open);
    const context = signal<{ sourceLabel?: string; contextLabel?: string } | null>(null);
    const release = vi.fn();
    const registerContext = vi.fn(() => release);
    const revision = signal(0);
    TestBed.configureTestingModule({ providers: [
      { provide: ExplanationGuideService, useValue: { registerContext } },
      { provide: I18nService, useValue: { revision, translate: (key: string) => key } },
      { provide: WorkspaceUserProfileStore, useValue: profiles },
      { provide: WorkspaceProfileStore, useValue: {
        impressionsPopupUserId: selected, impressionsPopupOpen: popupOpen, impressionsPopupContext: context,
        closeImpressionsPopup: () => popupOpen.set(false)
      } }
    ] });
    const popup = TestBed.runInInjectionContext(() => new ProfileImpressionsPopupComponent());
    const model = () => popup['viewModel']()!;
    TestBed.tick();
    return { user, selected, active, activeId, profiles, data, read, popupOpen, popup, model, context, registerContext, release, revision };
  }

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  it('reads one impression snapshot for the profile and reuses it across photograph and trait selection', () => {
    const personalityTraits = [
      { id: 'empath', label: '', percent: 63 }, { id: 'adventurer', label: '', percent: 45 }
    ];
    const { popup, read, model, revision } = setup({ host: { personalityTraits }, member: { personalityTraits } });
    expect(model().hostActiveTraitCard?.id).toBe('empath');
    expect(model().profilePhotos).toEqual(['a', 'b']);
    expect(read).toHaveBeenCalledTimes(1);
    popup['selectProfilePhoto'](4, new Event('click'));
    expect(model().activeProfilePhoto).toBe('b');
    popup['selectHostTrait'](1);
    popup['selectMemberTrait'](1);
    expect(model().hostActiveTraitCard?.id).toBe('adventurer');
    expect(model().memberActiveTraitCard?.id).toBe('adventurer');
    revision.set(1);
    expect(model().memberPersonalityBadgeItems[0]).toContain('63%');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('skips profile reads while closed and resets only the previous profile on switching', () => {
    const { selected, popupOpen, profiles, read, release, registerContext, data } =
      setup({ score: 42, member: { unreadCount: 3 } }, false);
    expect(read).not.toHaveBeenCalled();
    popupOpen.set(true);
    TestBed.tick();
    expect(registerContext).toHaveBeenCalledWith('profile.impressions');
    selected.set('bob');
    TestBed.tick();
    expect(profiles.clearUserImpressionChangeFlags).toHaveBeenCalledExactlyOnceWith('alice');
    expect(profiles.setUserImpressions).toHaveBeenCalledWith('alice', expect.objectContaining({
      score: 42, member: expect.objectContaining({ unreadCount: 0 })
    }));
    data.set({ host: { unreadCount: 1 } });
    TestBed.tick();
    popupOpen.set(false);
    TestBed.tick();
    expect(profiles.clearUserImpressionChangeFlags).toHaveBeenLastCalledWith('bob');
    expect(profiles.setUserImpressions).toHaveBeenLastCalledWith('bob', expect.objectContaining({
      host: expect.objectContaining({ unreadCount: 0 })
    }));
    expect(release).toHaveBeenCalledOnce();
    read.mockClear();
    data.set({ score: 50 });
    TestBed.tick();
    expect(read).not.toHaveBeenCalled();
  });

  it('handles missing ids, unavailable profiles, custom headings and the active profile fallback', () => {
    const { user, selected, activeId, profiles, popup, popupOpen, context, model, release } = setup();
    expect(model().hasAvailableData).toBe(false);
    expect(model().title).toBe('Alice, 30');
    expect(model().avatarClasses).toEqual(['user-color-woman']);
    expect(popup['impressionsPopupModel']()?.title).toBe('Alice, 30 · Impressions');
    selected.set('missing');
    TestBed.tick();
    expect(popup['impressionsPopupModel']()).toBeNull();
    popup['selectProfilePhoto'](1, new Event('click'));
    popup['selectHostTrait'](1);
    popup['selectMemberTrait'](1);
    selected.set('');
    activeId.set('');
    TestBed.tick();
    expect(model()).toBeNull();
    expect(release).toHaveBeenCalledOnce();
    profiles.getUserProfile.mockReturnValue({
      ...user, id: 'guest', age: 0, name: null, gender: 'man', initials: null, images: null, traitLabel: null,
      impressions: { member: { totalEvents: 2, noShowCount: 1, peopleMet: 4, repeatCount: 3 } }
    });
    context.set({ sourceLabel: '  Party ', contextLabel: '  Review ' });
    selected.set(' guest ');
    TestBed.tick();
    expect(model()).toMatchObject({
      memberTotalEvents: 2, memberNoShowCount: 1, memberPeopleMet: 4, memberReturneesSummary: '3',
      avatarClasses: ['user-color-man'], title: 'profile', activeProfilePhoto: '', hasAvailableData: true
    });
    expect(popup['impressionsPopupModel']()).toMatchObject({ title: 'profile · Review', subtitle: 'Party' });
    (popup['impressionsPopupModel']()!.onClose as () => void)();
    expect(popupOpen()).toBe(false);
    expect(profiles.markUserRealtimeImpressionsClosed).toHaveBeenCalledExactlyOnceWith('guest');
    popup['onWindowEscape'](new Event('keydown'));
    expect(profiles.markUserRealtimeImpressionsClosed).toHaveBeenCalledOnce();
    popup.ngOnDestroy();
  });

  it('orders badges by numeric percentage and name and preserves plain labels and legacy personality badges', () => {
    const { popup, model, active, user, profiles } = setup({ host: {
      averageRating: 9, totalEvents: 3.9, peopleMet: 7, repeatCount: 2, noShowCount: -1,
      vibeBadges: ['Z', ' Happy 92% ', 'B', 'Calm 92%', 'Cool 99%', 'A', 'Slow 0%', ' '],
      categoryBadges: [' Food '], personalityBadges: ['Legacy'],
      personalityTraits: [{ id: 'invalid', label: 'unknown', percent: 5 }]
    } });
    active.set({ ...user, images: [null, 'only'], initials: '' } as any);
    expect(model()).toMatchObject({
      hostAverageRating: '5.0', hostTotalEvents: 3, hostPeopleMet: 7,
      hostRepeatSummary: '2', hostAttendanceNoShowSummary: '0',
      hostVibeBadgeItems: ['Cool 99%', 'Calm 92%', 'Happy 92%', 'Slow 0%', 'A', 'B', 'Z'],
      hostPersonalityBadgeItems: ['Legacy'], hostCategoryBadgeItems: ['Food']
    });
    popup['selectProfilePhoto'](3, new Event('click'));
    popup['selectHostTrait'](-1);
    popup['selectMemberTrait'](-1);
    popup['selectHostTrait'](4);
    popup['selectMemberTrait'](3);
    expect(model().profilePhotoIndex).toBe(0);
    popup['onWindowEscape'](new Event('keydown'));
    expect(profiles.markUserRealtimeImpressionsClosed).toHaveBeenCalledWith('alice');
  });

  it('deduplicates aliases and ranks the strongest three by percentage, evidence, date and title', () => {
    const { model } = setup({ member: { personalityTraits: [
      { id: 'empath', label: 'Empath', percent: 30, evidenceCount: 1 },
      { id: 'Empatikus', label: 'Empath', percent: 30, evidenceCount: 2 },
      { id: 'empath', label: '', percent: 10 },
      { id: 'The Creative Soul', label: '', percent: 30, evidenceCount: 2, lastRatedAtIso: '2026-03-01' },
      { id: 'invalid', label: 'Megbízható', percent: 30, evidenceCount: 2, lastRatedAtIso: '2026-02-01' },
      { id: 'Adventurer', label: '', percent: 30, evidenceCount: 2, lastRatedAtIso: 'bad-date' },
      { label: 'Deep Thinker' }, { id: 'unknown', label: 'Playful Spirit' }, {}
    ] as any } });
    expect(model().memberTraitCards.map(card => card.id)).toEqual(['creative-soul', 'reliable-one', 'adventurer']);
    expect(model().memberPersonalityBadgeItems).toHaveLength(3);
  });

  it('pulses changed metrics and chips separately, restarts the timer and clears it on a switch', () => {
    vi.useFakeTimers();
    const { data, model, selected, popup } = setup();
    const update = (value: UserImpressionsDto) => {
      data.set(value);
      TestBed.tick();
      return model().pulseFlags;
    };
    expect(update({ member: {}, host: {} })).toEqual({ hostTop: true, hostChips: true, memberTop: true, memberChips: true });
    vi.advanceTimersByTime(400);
    update({ host: { peopleMet: 3 }, member: { categoryBadges: ['new'] } });
    vi.advanceTimersByTime(60);
    expect(model().pulseFlags).toEqual({ hostTop: true, hostChips: false, memberTop: false, memberChips: true });
    vi.advanceTimersByTime(400);
    expect(Object.values(model().pulseFlags).some(Boolean)).toBe(false);
    expect(update({ host: { totalEvents: 3, vibeBadges: ['Travel'] } }).hostChips).toBe(true);
    selected.set('other');
    TestBed.tick();
    expect(vi.getTimerCount()).toBe(0);
    popup.ngOnDestroy();
  });

  it('does not highlight reordered or equivalent badges and detects new trait evidence', () => {
    const host = { personalityTraits: [{ id: 'empath', label: 'Empath', percent: 7 },
      { id: 'deep-thinker', label: '', percent: 8 }, { id: 'legacy', label: '' }, {}] as any,
      vibeBadges: ['B', 'A'], categoryBadges: ['Y'], personalityBadges: ['A'] };
    const { data, model, popup } = setup({ host });
    data.set({ host: { ...host, vibeBadges: ['A', 'B'], personalityTraits: [...host.personalityTraits].reverse() } });
    TestBed.tick();
    expect(model().pulseFlags.hostChips).toBe(false);
    data.set({ host: { ...host, personalityTraits: [{ id: 'empath', label: 'Empath', evidenceCount: 5 }] } });
    TestBed.tick();
    expect(model().pulseFlags.hostChips).toBe(true);
    popup.ngOnDestroy();
  });

  it('renders the active photo and closes the real popup with Escape', () => {
    const { popupOpen, profiles } = setup({ host: { totalEvents: 2 } });
    const fixture = TestBed.createComponent(ProfileImpressionsPopupComponent);
    fixture.detectChanges();
    const card = fixture.nativeElement.querySelector('.profile-impressions-person-card');
    expect(card.textContent).toContain('Alice, 30');
    card.querySelectorAll('button')[1].click();
    fixture.detectChanges();
    expect(card.style.backgroundImage).toContain('b');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(popupOpen()).toBe(false);
    expect(profiles.markUserRealtimeImpressionsClosed).toHaveBeenCalledExactlyOnceWith('alice');
    fixture.detectChanges();
    fixture.destroy();
  });
});
