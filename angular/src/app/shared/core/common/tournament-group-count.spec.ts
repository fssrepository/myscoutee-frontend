import { describe, expect, it } from 'vitest';

import { tournamentGroupCountForIncoming, tournamentParticipationLocked, tournamentCurrentStageFromSubEvents } from './tournament-group-count';

describe('tournamentGroupCountForIncoming', () => {
  it('caps parent incoming capacity at the stage maximum', () => {
    expect(tournamentGroupCountForIncoming({
      groupCapacityMin: 1,
      groupCapacityMax: 2,
      incomingCapacityMax: 8,
      stageCapacityMax: 4
    })).toBe(2);
  });

  it('uses the advancing capacity for a downstream stage', () => {
    expect(tournamentGroupCountForIncoming({
      groupCapacityMin: 1,
      groupCapacityMax: 2,
      incomingCapacityMax: 2,
      stageCapacityMax: 2
    })).toBe(1);
  });

  it('uses whichever capacity boundary is available', () => {
    expect(tournamentGroupCountForIncoming({
      groupCapacityMin: 1,
      groupCapacityMax: 2,
      incomingCapacityMax: 8
    })).toBe(4);
    expect(tournamentGroupCountForIncoming({
      groupCapacityMin: 1,
      groupCapacityMax: 2,
      stageCapacityMax: 4
    })).toBe(2);
  });

  it('ignores optional stages, advances to the first unfinished stage and keeps a completed final', () => {
    const first = { id: 'a', name: 'First', tournamentLeaderboardType: 'SCORE', stageStatus: 'F' };
    const final = { tournamentLeaderboardType: 'Fifa', stageStatus: ' RS ' };
    expect(tournamentCurrentStageFromSubEvents(null)).toBeNull();
    expect(tournamentCurrentStageFromSubEvents([{ optional: true }, {}])).toBeNull();
    expect(tournamentCurrentStageFromSubEvents([first, { ...first, optional: true }, final])).toEqual({
      id: '',
      name: '',
      stageNumber: 2,
      totalStages: 2,
      status: 'RS'
    });
    expect(tournamentCurrentStageFromSubEvents([first, first])).toMatchObject({
      stageNumber: 2,
      status: 'F'
    });
    expect(tournamentCurrentStageFromSubEvents([{ tournamentGroupCapacityMax: 1 }, first])).toMatchObject({
      stageNumber: 1,
      status: 'A'
    });
    expect(tournamentParticipationLocked(null)).toBe(false);
    for (const stageStatus of ['SR', 'F', 'S', 'A', 'RS', 'E']) {
      expect(tournamentParticipationLocked({ tournamentGroupCapacityMin: 1, stageStatus })).toBe(
        !['RS', 'E'].includes(stageStatus)
      );
    }
  });
  it('handles absent or contradictory capacity limits', () => {
    expect(tournamentGroupCountForIncoming({})).toBe(0);
    expect(tournamentGroupCountForIncoming({ groupCapacityMax: 1 })).toBe(0);
    expect(tournamentGroupCountForIncoming({ groupCapacityMax: 3, incomingCapacityMax: 7 })).toBe(3);
    expect(
      tournamentGroupCountForIncoming({ groupCapacityMin: 4, groupCapacityMax: 1, incomingCapacityMax: 6 })
    ).toBe(1);
  });
});
