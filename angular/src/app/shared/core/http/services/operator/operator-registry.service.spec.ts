import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import type {
  OperatorRegistryStatusDto
} from '../../../contracts/operator/workspace-operator.interface';
import { HttpOperatorRegistryService } from './operator-registry.service';

describe('HttpOperatorRegistryService', () => {
  const get = vi.fn();
  const post = vi.fn();
  const put = vi.fn();
  const withRequestTimeout = vi.fn();
  let currentSession: unknown;

  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    put.mockReset();
    withRequestTimeout
      .mockReset()
      .mockImplementation((_route: string, task: Promise<unknown>) => task);
    currentSession = {
      kind: 'demo',
      userId: ' operator-demo-dev '
    };
    TestBed.configureTestingModule({
      providers: [
        HttpOperatorRegistryService,
        { provide: HttpClient, useValue: { get, post, put } },
        {
          provide: SessionService,
          useValue: {
            currentSession: () => currentSession
          }
        },
        {
          provide: I18nService,
          useValue: {
            currentLanguage: () => 'en'
          }
        },
        { provide: RouteDelayService, useValue: { withRequestTimeout } }
      ]
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it.each([
    [false, 'UNCONFIGURED', 'operator.claim.error.registration.required'],
    [true, 'REGISTERED', 'operator.request.failed']
  ])('translates Claim conflict without exposing transport details (enabled=%s)', async (enabled, lifecycle, key) => {
    get.mockImplementation((url: string) => url.endsWith('/claim')
      ? throwError(() => new HttpErrorResponse({ status: 409, statusText: 'OK', url: 'https://localhost/api/operator/claim' }))
      : of({ ...registryStatus(), enabled, lifecycle }));
    await expect(TestBed.inject(HttpOperatorRegistryService).loadClaimStatus()).rejects.toThrow(String(key));
    expect(post).not.toHaveBeenCalled();
  });

  it.each([
    [409, false, 'UNCONFIGURED', 'operator.leaderboard.error.registration.required'],
    [409, true, 'REGISTERED', 'operator.request.failed'],
    [502, true, 'REGISTERED', 'operator.request.failed']
  ])('preserves leaderboard failure instead of returning an empty page (%s, %s)', async (status, enabled, lifecycle, key) => {
    get.mockImplementation((url: string) => url.endsWith('/leaderboard')
      ? throwError(() => new HttpErrorResponse({ status: Number(status) }))
      : of({ ...registryStatus(), enabled, lifecycle }));
    await expect(TestBed.inject(HttpOperatorRegistryService).leaderboardPage({ page: 0, pageSize: 8 }))
      .rejects.toThrow(String(key));
    expect(post).not.toHaveBeenCalled();
  });

  it('sends the current demo operator identity through Java and centralizes the 30 second timeout', async () => {
    const status = registryStatus();
    get.mockReturnValue(of(status));

    const result = await TestBed.inject(HttpOperatorRegistryService).loadStatus();

    expect(result).toEqual(status);
    expect(get).toHaveBeenCalledTimes(1);
    const [, options] = get.mock.calls[0] as [string, { headers?: HttpHeaders }];
    expect(options.headers?.get('X-Demo-User-Id')).toBe('operator-demo-dev');
    expect(withRequestTimeout).toHaveBeenCalledWith(
      '/operator/registry',
      expect.any(Promise),
      'operator.request.timeout'
    );
  });

  it('posts only the normalized registration contract and does not send a demo identity for Firebase', async () => {
    currentSession = {
      kind: 'authenticated', accessToken: 'app-token', expiresAt: '2099-07-29T12:00:00Z', profile: {
        id: 'operator-real',
        name: 'Real Operator',
        email: 'operator@example.com',
        initials: 'RO'
      }
    };
    post.mockReturnValue(of({ status: registryStatus(), leaderboardEntry: null }));
    await TestBed.inject(HttpOperatorRegistryService).register({
      registryBaseUrl: ' https://registry.example.com ',
      expectedRegistryScope: ' partner:europe '
    });
    expect(post).toHaveBeenCalledExactlyOnceWith(
      '/api/operator/registry/register',
      { registryBaseUrl: 'https://registry.example.com', expectedRegistryScope: 'partner:europe' },
      {}
    );
  });

  it('uses the exact explicit register contract and a null disconnect body', async () => {
    const status = registryStatus();
    const unclaimedRow = {
      rowId: 'dep_demo',
      view: 'unclaimed',
      groupId: '',
      label: 'dep_demo',
      avatarUrl: '',
      claimState: 'unclaimed',
      eligibilityStatus: 'inactive',
      deploymentCount: 1,
      weightNumerator: '0',
      weightDenominator: '1',
      shareNumerator: '0',
      shareDenominator: '1'
    };
    post.mockImplementation((url: string) =>
      url.endsWith('/register') || url.endsWith('/disconnect')
        ? of({
            status,
            leaderboardEntry: url.endsWith('/register')
              ? unclaimedRow
              : null,
            leaderboardUpserts: url.endsWith('/register')
              ? [unclaimedRow]
              : [],
            removedLeaderboardEntryIds: url.endsWith('/disconnect')
              ? ['dep_demo']
              : [],
            leaderboardTotalDelta: url.endsWith('/register') ? 1 : -1,
            created: url.endsWith('/register')
          })
        : of(status)
    );
    const service = TestBed.inject(HttpOperatorRegistryService);

    const registered = await service.register({
      registryBaseUrl: ' https://registry.example.com ',
      expectedRegistryScope: ' partner:europe '
    });
    const disconnected = await service.disconnect();

    expect(registered.leaderboardEntry).toEqual(expect.objectContaining({
      id: 'dep_demo',
      nodeId: 'dep_demo',
      group: 'UNCLAIMED'
    }));
    expect(registered.leaderboardUpserts).toEqual([
      expect.objectContaining({ id: 'dep_demo', group: 'UNCLAIMED' })
    ]);
    expect(registered.leaderboardTotalDelta).toBe(1);
    expect(disconnected.removedLeaderboardEntryIds).toEqual(['dep_demo']);
    expect(disconnected.leaderboardUpserts).toEqual([]);
    expect(disconnected.leaderboardTotalDelta).toBe(-1);

    expect(post.mock.calls.map((call: unknown[]) => [call[0], call[1]])).toEqual([
      ['/api/operator/registry/register', {
        registryBaseUrl: 'https://registry.example.com',
        expectedRegistryScope: 'partner:europe'
      }],
      ['/api/operator/registry/disconnect', null]
    ]);
    for (const call of post.mock.calls as Array<[string, unknown, { headers?: HttpHeaders }]>) {
      expect(call[2].headers?.get('X-Demo-User-Id')).toBe('operator-demo-dev');
    }
  });

  it('synchronizes QMAU delivery, pages blocked reports, and requeues one exact report', async () => {
    const report = {
      id: '0123456789abcdef01234567',
      period: '2026-06',
      windowStart: '2026-05-03',
      windowEnd: '2026-06-01',
      revision: 1,
      rulesetVersion: 'qmau-v1',
      qualifiedMauCount: 248,
      actionCount: 731,
      status: 'BLOCKED' as const,
      attemptCount: 2,
      nextRetryAt: null,
      failureCode: 'RECEIPT_INVALID',
      failureMessage: 'The registry receipt was invalid.',
      batchId: null,
      acceptedAt: null,
      createdAt: '2026-07-01T00:01:00.000Z',
      updatedAt: '2026-07-01T00:03:00.000Z'
    };
    const synchronization = {
      state: 'BLOCKED' as const,
      code: 'MEASUREMENT_OUTBOX_BLOCKED',
      message: 'A QMAU report requires operator review.',
      materialized: 1,
      submitted: 1,
      accepted: 0,
      pending: 0,
      blocked: 1,
      synchronizedAt: '2026-07-01T00:04:00.000Z'
    };
    post.mockReturnValueOnce(of(synchronization));
    get.mockReturnValueOnce(of({
      items: [report],
      page: 0,
      size: 4,
      totalElements: 1,
      totalPages: 1
    }));
    post.mockReturnValueOnce(of({
      ...report,
      status: 'PENDING' as const,
      updatedAt: '2026-07-01T00:05:00.000Z'
    }));
    const service = TestBed.inject(HttpOperatorRegistryService);

    const syncResult = await service.synchronizeMeasurements();
    const page = await service.measurementReportPage({
      page: 0,
      pageSize: 4,
      filters: {
        status: 'BLOCKED',
        revision: 'client-cache-only'
      }
    });
    const requeued = await service.requeueMeasurementReport(report.id);

    expect(syncResult).toEqual(synchronization);
    expect(page).toEqual({ items: [report], total: 1 });
    expect(requeued.status).toBe('PENDING');
    expect(post.mock.calls[0]).toEqual([
      '/api/operator/measurements/synchronize',
      null,
      expect.objectContaining({ headers: expect.any(HttpHeaders) })
    ]);
    const reportCall = get.mock.calls[0] as [
      string,
      { params: { get(name: string): string | null } }
    ];
    expect(reportCall[0]).toBe('/api/operator/measurements/reports');
    expect(reportCall[1].params.get('status')).toBe('BLOCKED');
    expect(reportCall[1].params.get('page')).toBe('0');
    expect(reportCall[1].params.get('size')).toBe('4');
    expect(reportCall[1].params.get('revision')).toBeNull();
    expect(post.mock.calls[1]).toEqual([
      '/api/operator/measurements/reports/0123456789abcdef01234567/requeue',
      null,
      expect.objectContaining({ headers: expect.any(HttpHeaders) })
    ]);
  });

  it('wires claim, grouping-token, and group-link actions to the Java operator routes', async () => {
    const claimStatus = {
      claimed: true,
      claimedAt: '2026-07-28T18:00:00.000Z',
      claimantUserId: 'operator-demo-dev',
      claimantName: 'Demo Operator',
      claimantAvatarUrl: null,
      operatorGroupId: 'opg_demo',
      activeLinkId: null,
      sharePercent: 4.25,
      shareNumerator: '17',
      shareDenominator: '400',
      verificationCapability: 'AVAILABLE',
      verificationUnavailableReason: null,
      verificationStatus: 'PENDING_REVIEW',
      verificationSubmittedAt: '2026-07-28T18:00:00.000Z',
      legalName: 'Demo Operator s.r.o.',
      eligibilityStatus: 'inactive'
    };
    const claimedRow = {
      rowId: 'opg_demo',
      view: 'claimed',
      groupId: 'opg_demo',
      label: 'Demo Operator s.r.o.',
      avatarUrl: null,
      claimState: 'pending-review',
      eligibilityStatus: 'inactive',
      deploymentCount: 1,
      weightNumerator: '17',
      weightDenominator: '1',
      shareNumerator: '17',
      shareDenominator: '400'
    };
    const claimMutation = {
      status: claimStatus,
      submission: {
        legalName: 'Demo Operator s.r.o.',
        registrationNumber: '51 234 567',
        jurisdiction: 'Slovakia',
        registeredAddress: 'Main Street 1, Bratislava',
        website: 'https://operator.example.test/',
        verificationContactName: 'Demo Operator',
        verificationContactRole: 'Managing director',
        verificationContactEmail: 'operator@example.test',
        authorityAttested: true
      },
      leaderboardEntry: claimedRow,
      leaderboardUpserts: [claimedRow],
      removedLeaderboardEntryIds: ['dep_demo'],
      leaderboardTotalDelta: 0
    };
    get.mockReturnValue(of({
      status: claimStatus,
      submission: claimMutation.submission
    }));
    post.mockImplementation((url: string) =>
      url.endsWith('/claim') || url.endsWith('/claim/redeem')
        ? of(claimMutation)
        : of({
          clientToken: url.endsWith('/client-token') ? 'client_token_1' : null,
          receipt: {
            acceptedAt: '2026-07-28T18:00:00.000Z',
            claimState: 'pending-review',
            groupId: 'opg_demo',
            tokenExpiresAt: url.endsWith('/client-token')
              ? '2026-07-28T18:05:00.000Z'
              : null
          }
        })
    );
    const service = TestBed.inject(HttpOperatorRegistryService);

    const loaded = await service.loadClaimStatus();
    const claimed = await service.claimShare({
      legalName: ' Demo Operator s.r.o. ',
      registrationNumber: ' 51 234 567 ',
      jurisdiction: ' Slovakia ',
      registeredAddress: ' Main Street 1, Bratislava ',
      website: ' https://operator.example.test ',
      verificationContactName: ' Demo Operator ',
      verificationContactRole: ' Managing director ',
      verificationContactEmail: ' OPERATOR@EXAMPLE.TEST ',
      authorityAttested: true
    });
    const token = await service.issueGroupingToken();
    const grouped = await service.linkOperatorGroup({
      clientToken: ' token_from_other_claimed_deployment '
    });

    expect(loaded).toEqual({
      status: {
        ...claimStatus,
        eligibilityStatus: 'INACTIVE'
      },
      submission: claimMutation.submission
    });
    expect(claimed).toEqual({
      status: {
        ...claimStatus,
        eligibilityStatus: 'INACTIVE'
      },
      submission: claimMutation.submission,
      leaderboardEntry: expect.objectContaining({
        id: 'opg_demo',
        group: 'CLAIMED',
        operatorGroupId: 'opg_demo',
        claimed: true
      }),
      leaderboardUpserts: [
        expect.objectContaining({
          id: 'opg_demo',
          group: 'CLAIMED',
          operatorGroupId: 'opg_demo'
        })
      ],
      removedLeaderboardEntryIds: ['dep_demo'],
      leaderboardTotalDelta: 0
    });
    expect(grouped).toEqual({
      status: {
        ...claimStatus,
        eligibilityStatus: 'INACTIVE'
      },
      submission: claimMutation.submission,
      leaderboardEntry: expect.objectContaining({
        id: 'opg_demo',
        group: 'CLAIMED',
        operatorGroupId: 'opg_demo',
        claimed: true
      }),
      leaderboardUpserts: [
        expect.objectContaining({
          id: 'opg_demo',
          group: 'CLAIMED',
          operatorGroupId: 'opg_demo'
        })
      ],
      removedLeaderboardEntryIds: ['dep_demo'],
      leaderboardTotalDelta: 0
    });
    expect(token).toEqual({
      clientToken: 'client_token_1',
      expiresAt: '2026-07-28T18:05:00.000Z'
    });
    expect(post.mock.calls.map((call: unknown[]) => [call[0], call[1]])).toEqual([
      ['/api/operator/claim', {
        legalName: 'Demo Operator s.r.o.',
        registrationNumber: '51 234 567',
        jurisdiction: 'Slovakia',
        registeredAddress: 'Main Street 1, Bratislava',
        website: 'https://operator.example.test/',
        verificationContactName: 'Demo Operator',
        verificationContactRole: 'Managing director',
        verificationContactEmail: 'operator@example.test',
        authorityAttested: true
      }],
      ['/api/operator/claim/client-token', null],
      ['/api/operator/claim/redeem', {
        clientToken: 'token_from_other_claimed_deployment'
      }]
    ]);
    expect(get.mock.calls.filter(
      (call: unknown[]) => call[0] === '/api/operator/claim'
    )).toHaveLength(1);
  });

  it('hydrates registry and claim from one workspace request', async () => {
    get.mockReturnValue(of({ ...registryStatus(), claimOverview: { status: { claimed: false }, submission: null } }));
    const result = await TestBed.inject(HttpOperatorRegistryService).loadStatus(true);
    expect(result.claimOverview?.status.verificationCapability).toBe('BACKEND_UNAVAILABLE');
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][1].params.get('view')).toBe('workspace');
  });

  it('does not post structured verification to a legacy claim endpoint', async () => {
    get.mockReturnValue(of({
      status: {
        claimed: false,
        claimedAt: null,
        claimantUserId: null,
        claimantName: null,
        claimantAvatarUrl: null,
        operatorGroupId: null,
        sharePercent: 0
      },
      submission: null
    }));
    const service = TestBed.inject(HttpOperatorRegistryService);

    const status = await service.loadClaimStatus();

    expect(status.status.verificationCapability).toBe('BACKEND_UNAVAILABLE');
    await expect(service.claimShare({
      legalName: 'Example Operator s.r.o.',
      registrationNumber: '51 234 567',
      jurisdiction: 'Slovakia',
      registeredAddress: 'Main Street 1, Bratislava',
      website: '',
      verificationContactName: 'Authorized Contact',
      verificationContactRole: 'Managing director',
      verificationContactEmail: 'operator@example.test',
      authorityAttested: true
    })).rejects.toThrow('operator.claim.verification.backend.unavailable');
    expect(post).not.toHaveBeenCalled();
  });

  it('maps the three Java leaderboard views into one grouped cursor stream', async () => {
    const snapshot = leaderboardSnapshot();
    get.mockImplementation((_url: string, options: { params?: { get(name: string): string | null } }) => {
      const view = options.params?.get('view');
      if (view === 'founder') {
        return of({
          snapshot,
          view,
          items: [{
            rowId: 'founder',
            view,
            groupId: null,
            label: 'MyScoutee',
            avatarUrl: null,
            claimState: 'founder',
            eligibilityStatus: 'active',
            deploymentCount: 1,
            weightNumerator: '100000',
            weightDenominator: '1',
            shareNumerator: '1',
            shareDenominator: '2'
          }],
          nextCursor: null
        });
      }
      if (view === 'claimed') {
        return of({
          snapshot,
          view,
          items: [{
            rowId: 'claimed-group:campus',
            view,
            groupId: 'opg_campus',
            label: 'Campus Operator',
            avatarUrl: 'https://example.com/campus.webp',
            claimState: 'pending-review',
            eligibilityStatus: 'future-state',
            deploymentCount: 2,
            weightNumerator: '60000',
            weightDenominator: '1',
            shareNumerator: '1',
            shareDenominator: '4'
          }],
          nextCursor: null
        });
      }
      return of({
        snapshot,
        view: 'unclaimed',
        items: [{
          rowId: 'dep_unclaimed',
          view: 'unclaimed',
          groupId: null,
          label: 'Unclaimed deployment',
          avatarUrl: null,
          claimState: 'unclaimed',
          eligibilityStatus: 'inactive',
          deploymentCount: 1,
          weightNumerator: '40000',
          weightDenominator: '1',
          shareNumerator: '0',
          shareDenominator: '1'
        }],
        nextCursor: null
      });
    });
    const service = TestBed.inject(HttpOperatorRegistryService);

    const first = await service.leaderboardPage({
      page: 0,
      pageSize: 2,
      sort: 'share',
      direction: 'desc'
    });
    const second = await service.leaderboardPage({
      page: 1,
      pageSize: 2,
      cursor: first.nextCursor,
      sort: 'share',
      direction: 'desc'
    });

    expect(first.items.map(item => item.group)).toEqual(['FOUNDER', 'CLAIMED']);
    expect(first.items[1]).toEqual(expect.objectContaining({
      operatorGroupId: 'opg_campus',
      deploymentCount: 2,
      verifiedWeight: 60_000,
      sharePercent: 25,
      claimVerificationStatus: 'PENDING_REVIEW',
      eligibilityStatus: 'INACTIVE'
    }));
    expect(first.nextCursor).toMatch(/^operator-http:/);
    expect(second.items).toEqual([
      expect.objectContaining({
        id: 'dep_unclaimed',
        nodeId: 'dep_unclaimed',
        group: 'UNCLAIMED',
        verifiedWeight: 40_000,
        sharePercent: 0,
        eligibilityStatus: 'INACTIVE'
      })
    ]);
    expect(second.nextCursor).toBeNull();
    expect(second.total).toBe(3);
    expect(first.context?.snapshotBoundary).toEqual(expect.objectContaining({
      throughLedgerIndex: 42,
      throughAuditIndex: 17,
      throughReviewIndex: 3,
      throughEligibilityIndex: 2,
      reviewHeadHash: snapshot.reviewHeadHash,
      eligibilityHeadHash: snapshot.eligibilityHeadHash
    }));
    expect(second.context?.groupSummaries).toEqual([
      expect.objectContaining({
        group: 'FOUNDER',
        verifiedWeight: 100_000,
        sharePercent: 50
      }),
      expect.objectContaining({
        group: 'CLAIMED',
        verifiedWeight: 0,
        sharePercent: 0
      }),
      expect.objectContaining({
        group: 'UNCLAIMED',
        verifiedWeight: 100_000,
        sharePercent: 0
      })
    ]);
    const leaderboardCalls = get.mock.calls.filter(
      (call: unknown[]) => call[0] === '/api/operator/leaderboard'
    );
    expect(leaderboardCalls.map(
      (call: unknown[]) => (call[1] as { params: { get(name: string): string | null } })
        .params.get('view')
    )).toEqual(['founder', 'claimed', 'unclaimed']);
    expect((leaderboardCalls[2]?.[1] as {
      params: { get(name: string): string | null };
    }).params.get('throughPeriod')).toBe('2026-07');
  });

  it('rejects a leaderboard page when its signed snapshot boundary changes', async () => {
    const snapshot = {
      snapshotId: 'lbs_0123456789abcdef0123456789abcdef',
      formulaVersion: 'six-complete-month-average-v1',
      rulesetVersion: 'qmau-v1',
      throughPeriod: '2026-07',
      throughLedgerIndex: 42,
      throughAuditIndex: 17,
      throughReviewIndex: 3,
      throughEligibilityIndex: 2,
      throughTransferEventIndex: 0,
      ledgerHeadHash: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      auditHeadHash: 'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      reviewHeadHash: 'sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
      eligibilityHeadHash: 'sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
      transferEventHeadHash: 'sha256:0000000000000000000000000000000000000000000000000000000000000000',
      founderUnitsNumerator: '100000',
      founderUnitsDenominator: '1',
      founderShareNumerator: '1',
      founderShareDenominator: '2',
      measuredWeightNumerator: '100000',
      measuredWeightDenominator: '1',
      claimedWeightNumerator: '0',
      claimedWeightDenominator: '1',
      createdAt: '2026-07-29T00:00:00.000Z',
      snapshotHash: 'sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'
    };
    get.mockImplementation((
      _url: string,
      options: { params?: { get(name: string): string | null } }
    ) => {
      const view = options.params?.get('view') ?? 'founder';
      return of({
        snapshot: view === 'claimed'
          ? {
              ...snapshot,
              throughEligibilityIndex: 3,
              eligibilityHeadHash:
                'sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff'
            }
          : snapshot,
        view,
        items: view === 'founder'
          ? [{
              rowId: 'founder',
              view,
              groupId: null,
              label: 'MyScoutee',
              avatarUrl: null,
              claimState: 'founder',
              eligibilityStatus: 'active',
              deploymentCount: 1,
              weightNumerator: '100000',
              weightDenominator: '1',
              shareNumerator: '1',
              shareDenominator: '2'
            }]
          : [],
        nextCursor: null
      });
    });
    const service = TestBed.inject(HttpOperatorRegistryService);

    await expect(service.leaderboardPage({
      page: 0,
      pageSize: 2,
      sort: 'share',
      direction: 'desc'
    })).rejects.toThrow('operator.leaderboard.error.snapshot.changed');
  });

  it('resumes a legacy compound cursor at the zero ownership-transfer boundary', async () => {
    const zeroHash =
      'sha256:0000000000000000000000000000000000000000000000000000000000000000';
    const legacyCursor = `operator-http:${encodeURIComponent(JSON.stringify({
      viewIndex: 1,
      viewCursor: 'registry-v2-cursor',
      throughPeriod: '2026-07',
      throughLedgerIndex: 42,
      throughAuditIndex: 17,
      throughReviewIndex: 3,
      throughEligibilityIndex: 2,
      ledgerHeadHash:
        'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      auditHeadHash:
        'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      reviewHeadHash:
        'sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
      eligibilityHeadHash:
        'sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
      emitted: 1
    }))}`;
    const snapshot = {
      snapshotId: 'lbs_0123456789abcdef0123456789abcdef',
      formulaVersion: 'six-complete-month-average-v1',
      rulesetVersion: 'qmau-v1',
      throughPeriod: '2026-07',
      throughLedgerIndex: 42,
      throughAuditIndex: 17,
      throughReviewIndex: 3,
      throughEligibilityIndex: 2,
      throughTransferEventIndex: 0,
      ledgerHeadHash:
        'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      auditHeadHash:
        'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      reviewHeadHash:
        'sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
      eligibilityHeadHash:
        'sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
      transferEventHeadHash: zeroHash,
      founderUnitsNumerator: '100000',
      founderUnitsDenominator: '1',
      founderShareNumerator: '1',
      founderShareDenominator: '2',
      measuredWeightNumerator: '100000',
      measuredWeightDenominator: '1',
      claimedWeightNumerator: '60000',
      claimedWeightDenominator: '1',
      createdAt: '2026-07-29T00:00:00.000Z',
      snapshotHash:
        'sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'
    };
    get.mockReturnValue(of({
      snapshot,
      view: 'claimed',
      items: [{
        rowId: 'claimed-group:campus',
        view: 'claimed',
        groupId: 'opg_campus',
        label: 'Campus Operator',
        avatarUrl: null,
        claimState: 'approved',
        eligibilityStatus: 'active',
        deploymentCount: 2,
        weightNumerator: '60000',
        weightDenominator: '1',
        shareNumerator: '1',
        shareDenominator: '4'
      }],
      nextCursor: null
    }));
    const service = TestBed.inject(HttpOperatorRegistryService);

    const result = await service.leaderboardPage({
      page: 1,
      pageSize: 1,
      cursor: legacyCursor,
      sort: 'share',
      direction: 'desc'
    });

    expect(result.items).toHaveLength(1);
    expect(result.context?.snapshotBoundary).toEqual(expect.objectContaining({
      throughTransferEventIndex: 0,
      transferEventHeadHash: zeroHash
    }));
    const [, options] = get.mock.calls[0] as [
      string,
      { params: { get(name: string): string | null } }
    ];
    expect(options.params.get('view')).toBe('claimed');
    expect(options.params.get('cursor')).toBe('registry-v2-cursor');
  });

  it('pages claimed-group deployments without reloading the leaderboard stream', async () => {
    const groupId = 'opg_0123456789abcdef0123456789abcdef';
    const snapshot = {
      snapshotId: 'lbs_0123456789abcdef0123456789abcdef',
      formulaVersion: 'six-complete-month-average-v1',
      rulesetVersion: 'qmau-v1',
      throughPeriod: '2026-07',
      throughLedgerIndex: 42,
      throughAuditIndex: 17,
      throughReviewIndex: 3,
      throughEligibilityIndex: 2,
      throughTransferEventIndex: 0,
      ledgerHeadHash: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      auditHeadHash: 'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      reviewHeadHash: 'sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
      eligibilityHeadHash: 'sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
      transferEventHeadHash: 'sha256:0000000000000000000000000000000000000000000000000000000000000000',
      founderUnitsNumerator: '1',
      founderUnitsDenominator: '1',
      founderShareNumerator: '1',
      founderShareDenominator: '10',
      measuredWeightNumerator: '100',
      measuredWeightDenominator: '1',
      claimedWeightNumerator: '100',
      claimedWeightDenominator: '1',
      createdAt: '2026-07-29T00:00:00.000Z',
      snapshotHash: 'sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'
    };
    get.mockImplementation((
      _url: string,
      options: { params: { get(name: string): string | null } }
    ) => options.params.get('cursor')
      ? of({
          snapshot,
          groupId,
          items: [{
            deploymentId: 'dep_east',
            groupId,
            claimState: 'rejected',
            eligibilityStatus: 'inactive',
            membershipState: 'linked',
            weightNumerator: '125',
            weightDenominator: '2',
            shareNumerator: '0',
            shareDenominator: '1'
          }],
          nextCursor: null
        })
      : of({
          snapshot,
          groupId,
          items: [{
            deploymentId: 'dep_owner',
            groupId,
            claimState: 'pending-review',
            eligibilityStatus: 'inactive',
            membershipState: 'owner',
            weightNumerator: '75',
            weightDenominator: '1',
            shareNumerator: '0',
            shareDenominator: '1'
          }],
          nextCursor: 'registry-cursor-2'
        })
    );
    const service = TestBed.inject(HttpOperatorRegistryService);

    const first = await service.leaderboardDeploymentPage(groupId, {
      page: 0,
      pageSize: 1
    });
    const second = await service.leaderboardDeploymentPage(groupId, {
      page: 1,
      pageSize: 1,
      cursor: first.nextCursor
    });

    expect(first).toEqual({
      items: [{
        deploymentId: 'dep_owner',
        groupId,
        claimState: 'pending-review',
        eligibilityStatus: 'INACTIVE',
        membershipState: 'owner',
        verifiedWeight: 75,
        sharePercent: 0
      }],
      total: 2,
      nextCursor: 'registry-cursor-2',
      context: expect.objectContaining({
        throughReviewIndex: 3,
        throughEligibilityIndex: 2,
        reviewHeadHash: snapshot.reviewHeadHash,
        eligibilityHeadHash: snapshot.eligibilityHeadHash
      })
    });
    expect(second).toEqual({
      items: [{
        deploymentId: 'dep_east',
        groupId,
        claimState: 'rejected',
        eligibilityStatus: 'INACTIVE',
        membershipState: 'linked',
        verifiedWeight: 62.5,
        sharePercent: 0
      }],
      total: 2,
      nextCursor: null,
      context: expect.objectContaining({
        throughReviewIndex: 3,
        throughEligibilityIndex: 2
      })
    });
    expect(get.mock.calls.map((call: unknown[]) => call[0])).toEqual([
      `/api/operator/leaderboard/groups/${groupId}/deployments`,
      `/api/operator/leaderboard/groups/${groupId}/deployments`
    ]);
    const deploymentCalls = get.mock.calls as Array<[
      string,
      { params: { get(name: string): string | null } }
    ]>;
    expect(deploymentCalls[0]?.[1].params.get('limit')).toBe('1');
    expect(deploymentCalls[0]?.[1].params.get('cursor')).toBeNull();
    expect(deploymentCalls[1]?.[1].params.get('cursor'))
      .toBe('registry-cursor-2');
  });

  it.each([
    [409, false, 'UNCONFIGURED', 'operator.community.error.registration.required'],
    [409, true, 'REGISTERED', 'operator.request.failed'],
    [503, false, 'UNCONFIGURED', 'operator.request.failed']
  ])('translates Community errors without exposing the URL (%s, %s)', async (status, enabled, lifecycle, key) => {
    get.mockImplementation((url: string) => {
      if (url.endsWith('/announcements')) {
        return throwError(() => new HttpErrorResponse({ status: Number(status), url }));
      }
      return of({ ...registryStatus(), enabled, lifecycle });
    });
    await expect(TestBed.inject(HttpOperatorRegistryService).loadCommunityStatus())
      .rejects.toThrow(String(key));
    expect(post).not.toHaveBeenCalled();
  });

  it('combines deployment community providers and signed announcements', async () => {
    get.mockReturnValue(of({ page: remoteAnnouncementPage(), providers: [
          {
            id: ' discord ',
            name: ' Discord ',
            purpose: ' operator.community.provider.discord.purpose ',
            url: 'https://discord.com/',
            configured: false,
            available: true
          },
          {
            id: 'discourse',
            name: 'Discourse',
            purpose: 'operator.community.provider.discourse.purpose',
            url: 'https://www.discourse.org/',
            configured: false,
            available: true
          }
    ] }));

    const community = await TestBed.inject(HttpOperatorRegistryService)
      .loadCommunityStatus();

    expect(community).toEqual(expect.objectContaining({
      availability: 'INVISIBLE',
      updatedAt: '2026-07-28T18:30:00.000Z',
      providers: [
        {
          id: 'discord',
          name: 'Discord',
          purpose: 'operator.community.provider.discord.purpose',
          url: 'https://discord.com/',
          configured: false,
          available: true
        },
        {
          id: 'discourse',
          name: 'Discourse',
          purpose: 'operator.community.provider.discourse.purpose',
          url: 'https://www.discourse.org/',
          configured: false,
          available: true
        }
      ]
    }));
    expect(community.announcements).toEqual([
      expect.objectContaining({
        id: 'ann_update_1',
        kind: 'UPDATE',
        severity: 'INFO',
        status: 'PUBLISHED',
        unread: true,
        title: 'MyScoutee 1.2.3 is available',
        body: 'Install the verified stable release.',
        links: [
          expect.objectContaining({
            label: 'operator.community.announcement.link.release.notes',
            verified: true
          })
        ],
        update: expect.objectContaining({
          version: '1.2.3',
          artifact: expect.objectContaining({
            downloadUrlVerified: true,
            sha256Digest: 'sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
            packageSigningKeyId: 'pkey_86dfce4288ce436029e7236ac60b0604',
            signature: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
            signatureVerified: true,
            sizeBytes: 12_345
          })
        })
      })
    ]);
    expect(get).toHaveBeenCalledTimes(1);
    const [url, options] = get.mock.calls[0];
    expect(options.params.get('view')).toBe('community');
    expect(url).toBe('/api/operator/announcements');
    expect(options.params.get('includeExpired')).toBe('false');
    expect(options.params.get('limit')).toBe('100');
    expect(withRequestTimeout.mock.calls.map(call => call[0])).toEqual([
      '/operator/announcements'
    ]);
  });

  it('loads currency-separated deployment revenue through the operator route', async () => {
    const revenue = {
      generatedAtIso: '2026-07-28T18:30:00.000Z',
      rulesetVersion: 'net-captured-revenue-v1',
      commissionRateBasisPoints: 500,
      currencies: [
        {
          currencyCode: 'EUR',
          fractionDigits: 2,
          payableEvents: 1,
          payableAssets: 2,
          projectedEventMinor: 1_000,
          projectedAssetMinor: 2_000,
          capturedPaymentMinor: 900,
          refundedPaymentMinor: 100,
          netPaymentMinor: 800,
          commissionBasisMinor: 800,
          estimatedCommissionMinor: 40,
          paymentCount: 2,
          payingUsers: 2,
          eventBuyers: 1,
          assetBorrowers: 1,
          assetCategories: [],
          timeline: []
        }
      ]
    };
    get.mockReturnValue(of(revenue));

    const result = await TestBed.inject(HttpOperatorRegistryService).loadRevenue();

    expect(result).toEqual(revenue);
    expect(get).toHaveBeenCalledWith(
      '/api/operator/revenue',
      expect.objectContaining({ headers: expect.any(HttpHeaders) })
    );
    expect(withRequestTimeout).toHaveBeenCalledWith(
      '/operator/revenue',
      expect.any(Promise),
      'operator.request.timeout'
    );
  });

  it('runs explicit revenue synchronization and returns the aggregate delivery state', async () => {
    const synchronization = {
      state: 'BLOCKED' as const,
      code: 'REVENUE_OUTBOX_BLOCKED',
      message: 'A revenue report requires operator review.',
      materialized: 1,
      submitted: 2,
      accepted: 1,
      pending: 0,
      blocked: 1,
      synchronizedAtIso: '2026-07-28T18:31:00.000Z'
    };
    post.mockReturnValue(of(synchronization));

    const result = await TestBed.inject(
      HttpOperatorRegistryService
    ).synchronizeRevenue();

    expect(result).toEqual(synchronization);
    expect(post).toHaveBeenCalledWith(
      '/api/operator/revenue/synchronize',
      null,
      expect.objectContaining({ headers: expect.any(HttpHeaders) })
    );
    expect(withRequestTimeout).toHaveBeenCalledWith(
      '/operator/revenue/synchronize',
      expect.any(Promise),
      'operator.request.timeout'
    );
  });

  it('loads only blocked revenue reports and requeues one exact report', async () => {
    const report = {
      id: '0123456789abcdef01234567',
      period: '2026-07-27',
      revision: 2,
      supersedesBatchId: null,
      rulesetVersion: 'net-captured-revenue-v1',
      commissionRateBasisPoints: 500,
      currencies: [],
      payloadHash: 'payload-hash',
      status: 'BLOCKED' as const,
      attemptCount: 1,
      nextRetryAt: null,
      failureCode: 'INVALID_REVENUE_RECEIPT',
      failureMessage: 'Registry receipt was invalid.',
      failureRetryable: false,
      failedAt: '2026-07-28T18:31:00.000Z',
      acceptedBatchId: null,
      acceptedAt: null,
      createdAt: '2026-07-28T18:30:00.000Z',
      updatedAt: '2026-07-28T18:31:00.000Z'
    };
    get.mockReturnValue(of({
      items: [report],
      page: 0,
      size: 5,
      totalElements: 1,
      totalPages: 1
    }));
    post.mockReturnValue(of({
      ...report,
      status: 'PENDING' as const,
      updatedAt: '2026-07-28T18:32:00.000Z'
    }));
    const service = TestBed.inject(HttpOperatorRegistryService);

    const page = await service.revenueReportPage({
      page: 0,
      pageSize: 5,
      filters: { status: 'BLOCKED', revision: 'ignored-by-http' }
    });
    const requeued = await service.requeueRevenueReport(report.id);

    expect(page).toEqual({ items: [report], total: 1 });
    expect(requeued.status).toBe('PENDING');
    const reportCall = get.mock.calls[0] as [
      string,
      { params: { get(name: string): string | null } }
    ];
    expect(reportCall[0]).toBe('/api/operator/revenue/reports');
    expect(reportCall[1].params.get('status')).toBe('BLOCKED');
    expect(reportCall[1].params.get('page')).toBe('0');
    expect(reportCall[1].params.get('size')).toBe('5');
    expect(reportCall[1].params.get('revision')).toBeNull();
    expect(post).toHaveBeenCalledWith(
      '/api/operator/revenue/reports/0123456789abcdef01234567/requeue',
      null,
      expect.objectContaining({ headers: expect.any(HttpHeaders) })
    );
  });

  it('pages validated currency-separated registry settlements with the compound cursor', async () => {
    const settlement = remoteSettlement();
    get
      .mockReturnValueOnce(of({
        items: [settlement],
        nextAfterPeriod: '2026-06',
        nextAfterSettlementId: settlement.settlementId,
        generatedAtIso: '2026-07-02T08:00:00.000Z'
      }))
      .mockReturnValueOnce(of({
        items: [],
        nextAfterPeriod: null,
        nextAfterSettlementId: null,
        generatedAtIso: '2026-07-02T08:00:00.000Z'
      }));
    const service = TestBed.inject(HttpOperatorRegistryService);

    const first = await service.settlementPage({
      page: 0,
      pageSize: 1,
      filters: {
        currencyCode: ' eur ',
        fromPeriod: '2026-01',
        throughPeriod: '2026-06',
        includeSuperseded: false
      }
    });
    await service.settlementPage({
      page: 1,
      pageSize: 1,
      cursor: first.nextCursor
    });

    expect(first.items).toEqual([expect.objectContaining({
      settlementId: settlement.settlementId,
      currencyCode: 'EUR',
      beneficiaryType: 'OPERATOR_GROUP',
      valuationIsNonBinding: true,
      indicativeNetworkValueMinor: 3_378_060
    })]);
    expect(first.context).toEqual({
      generatedAtIso: '2026-07-02T08:00:00.000Z'
    });
    expect(first.nextCursor).toMatch(/^operator-settlement:/);
    const firstCall = get.mock.calls[0] as [
      string,
      { params: { get(name: string): string | null } }
    ];
    expect(firstCall[0]).toBe('/api/operator/revenue/settlements');
    expect(firstCall[1].params.get('currencyCode')).toBe('EUR');
    expect(firstCall[1].params.get('fromPeriod')).toBe('2026-01');
    expect(firstCall[1].params.get('throughPeriod')).toBe('2026-06');
    expect(firstCall[1].params.get('includeSuperseded')).toBe('false');
    expect(firstCall[1].params.get('limit')).toBe('1');
    const secondCall = get.mock.calls[1] as [
      string,
      { params: { get(name: string): string | null } }
    ];
    expect(secondCall[1].params.get('afterPeriod')).toBe('2026-06');
    expect(secondCall[1].params.get('afterSettlementId')).toBe(
      settlement.settlementId
    );
  });

  it('rejects an unverified registry settlement response', async () => {
    get.mockReturnValue(of({
      items: [{
        ...remoteSettlement(),
        valuationIsNonBinding: false
      }],
      nextAfterPeriod: null,
      nextAfterSettlementId: null,
      generatedAtIso: '2026-07-02T08:00:00.000Z'
    }));

    await expect(
      TestBed.inject(HttpOperatorRegistryService).settlementPage({
        page: 0,
        pageSize: 6
      })
    ).rejects.toThrow('operator.revenue.settlement.response.invalid');
  });

  it('loads, saves, and tests the persisted operator configuration through Java', async () => {
    const configuration = operatorConfiguration();
    get.mockReturnValue(of(configuration));
    put.mockReturnValue(of({
      ...configuration,
      branding: {
        ...configuration.branding,
        productName: 'Community Hub',
        revision: 2
      }
    }));
    post.mockReturnValue(of({
      kind: 'FIREBASE_AUTHENTICATION',
      success: true,
      message: 'operator.configuration.test.success',
      testedAt: '2026-07-28T19:00:00.000Z',
      firebase: null
    }));
    const service = TestBed.inject(HttpOperatorRegistryService);
    const request = {
      adminEmails: ['operator@example.test'],
      privacyContact: {
        dataControllerName: 'Example Operator s.r.o.',
        privacyContactEmail: 'privacy@example.test'
      },
      socialLinks: [{
        provider: 'community',
        label: 'Community',
        url: 'https://community.example.test/',
        icon: 'forum',
        handle: '@community'
      }],
      branding: {
        productName: 'Community Hub',
        logoUrl: '/api/media/operator/logo.webp',
        logoCharacterIndex: null,

      },
      payment: {
        providerId: 'stripe',
        publicBaseUrl: 'https://community.example.test',
        merchantAccount: '',
        credential: 'write-only-token'
      },
      firebase: {
        projectId: 'community-hub',
        apiKey: 'browser-api-key',
        authDomain: 'community-hub.firebaseapp.com',
        storageBucket: 'community-hub.firebasestorage.app',
        messagingSenderId: '123456789',
        appId: '1:123456789:web:abc',
        measurementId: '',
        vapidKey: '',
        authenticationCredential: 'write-only-auth',
        messagingCredential: 'write-only-messaging'
      }
    };

    const loaded = await service.loadConfiguration();
    const saved = await service.saveConfiguration(request);
    const tested = await service.testConfiguration({
      kind: 'FIREBASE_AUTHENTICATION'
    });

    expect(saved.branding.productName).toBe('Community Hub');
    expect(loaded.payment.availableProviders).toEqual([
      {
        id: 'stripe',
        label: 'Stripe',
        logoUrl: 'assets/payment-providers/stripe.svg',
        logoAlt: 'Stripe',
        palette: 'violet'
      },
      {
        id: 'barion',
        label: 'Barion',
        logoUrl: 'assets/payment-providers/barion.svg',
        logoAlt: 'Barion',
        palette: 'blue'
      }
    ]);
    expect(tested.success).toBe(true);
    expect(get).toHaveBeenCalledWith(
      '/api/operator/configuration',
      expect.objectContaining({ headers: expect.any(HttpHeaders) })
    );
    expect(put).toHaveBeenCalledWith(
      '/api/operator/configuration',
      request,
      expect.objectContaining({ headers: expect.any(HttpHeaders) })
    );
    expect(post).toHaveBeenCalledWith(
      '/api/operator/configuration/tests',
      { kind: 'FIREBASE_AUTHENTICATION' },
      expect.objectContaining({ headers: expect.any(HttpHeaders) })
    );
  });

  it('sends trimmed write-only browser proof for the Firebase messaging test', async () => {
    post.mockReturnValue(of({
      kind: 'FIREBASE_MESSAGING',
      success: true,
      message: 'Firebase messaging test succeeded.',
      testedAt: '2026-07-28T19:05:00.000Z',
      firebase: null
    }));

    const result = await TestBed.inject(
      HttpOperatorRegistryService
    ).testConfiguration({
      kind: 'FIREBASE_MESSAGING',
      destinationToken: ' registration-token ',
      browserReadinessToken: ' browser-generated-token ',
      browserConfigurationRevision: 7,
      browserAppId: ' 1:123456789:web:operator '
    });

    expect(result.success).toBe(true);
    expect(post).toHaveBeenCalledWith(
      '/api/operator/configuration/tests',
      {
        kind: 'FIREBASE_MESSAGING',
        destinationToken: 'registration-token',
        browserReadinessToken: 'browser-generated-token',
        browserConfigurationRevision: 7,
        browserAppId: '1:123456789:web:operator'
      },
      expect.objectContaining({ headers: expect.any(HttpHeaders) })
    );
  });

  it.each([
    [409, 'operator.update.error.check'],
    [412, 'operator.update.error.metadata'],
    [428, 'operator.update.error.key'],
    [502, 'operator.update.error.check']
  ])('keeps update discovery HTTP %s diagnostics out of the UI', async (status, key) => {
    get.mockImplementation((url: string) => {
      if (url === '/api/operator/updates') {
        return of({ enabled: true, currentVersion: '1.0.0', latestJob: null });
      }
      if (url === '/api/operator/updates/releases') {
        return throwError(() => new HttpErrorResponse({
          status: Number(status),
          statusText: 'OK',
          url: 'https://localhost/api/operator/updates/releases',
          error: { detail: 'Internal Registry diagnostic with sensitive configuration' }
        }));
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    await expect(TestBed.inject(HttpOperatorRegistryService).loadDeploymentUpdate())
      .rejects.toThrow(String(key));
    expect(post).not.toHaveBeenCalled();
  });

  it('approves a verified update and streams Java status/events into update progress', async () => {
    const announcementPage = remoteAnnouncementPage();
    const checking = remoteUpdateJob('CHECKING', 5, '1.0.0');
    const downloading = remoteUpdateJob('DOWNLOADING', 35, '1.0.0');
    const completed = remoteUpdateJob('COMPLETED', 100, '1.2.3');
    post.mockReturnValue(of(checking));
    get.mockImplementation((url: string) => {
      if (url === '/api/operator/updates') {
        return of({
          enabled: true,
          currentVersion: '1.0.0',
          latestJob: null
        });
      }
      if (url === '/api/operator/updates/releases') {
        return of({ checkedAt: announcementPage.snapshot.asOf, items: announcementPage.items });
      }
      if (url === '/api/operator/updates/jobs/update_job_1') {
        return of(downloading);
      }
      if (url === '/api/operator/updates/jobs/update_job_1/events') {
        return of({
          items: [
            { sequence: 1, status: downloading },
            { sequence: 2, status: completed }
          ],
          nextAfter: 2,
          terminal: true
        });
      }
      throw new Error(`Unexpected GET ${url}`);
    });
    const progress = vi.fn();
    const service = TestBed.inject(HttpOperatorRegistryService);

    const available = await service.loadDeploymentUpdate();
    const result = await service.applyDeploymentUpdate(progress);

    expect(available).toEqual(expect.objectContaining({
      currentVersion: '1.0.0',
      availableVersion: '1.2.3',
      updateAvailable: true,
      progress: expect.objectContaining({ phase: 'IDLE' })
    }));
    expect(post).toHaveBeenCalledWith(
      '/api/operator/updates',
      { announcementId: 'ann_update_1' },
      expect.objectContaining({ headers: expect.any(HttpHeaders) })
    );
    expect(result).toEqual(expect.objectContaining({
      currentVersion: '1.2.3',
      availableVersion: '1.2.3',
      updateAvailable: false,
      lastUpdatedAt: '2026-07-28T18:40:00.000Z',
      progress: expect.objectContaining({
        phase: 'COMPLETED',
        percent: 100,
        bytesDownloaded: 12_345,
        bytesTotal: 12_345
      })
    }));
    expect(progress.mock.calls.map(call => call[0].phase)).toEqual([
      'CHECKING',
      'DOWNLOADING',
      'DOWNLOADING',
      'COMPLETED'
    ]);
    const eventCall = get.mock.calls.find(
      (call: unknown[]) => call[0] === '/api/operator/updates/jobs/update_job_1/events'
    ) as [string, { params: { get(name: string): string | null } }];
    expect(eventCall[1].params.get('after')).toBe('0');
    expect(eventCall[1].params.get('limit')).toBe('100');
    expect(withRequestTimeout.mock.calls.map(call => call[0])).toEqual([
      '/operator/updates',
      '/operator/updates/releases',
      '/operator/updates',
      '/operator/updates/jobs/update_job_1',
      '/operator/updates/jobs/update_job_1/events'
    ]);
  });

  it('follows host progress through an API outage with one approval and no reload', async () => {
    const token = 'b'.repeat(64);
    const checking = { ...remoteUpdateJob('CHECKING', 5, '1.0.0'), monitorToken: token };
    const statuses = [remoteUpdateJob('LOADING_IMAGES', 87, '1.0.0'), remoteUpdateJob('PREPARING_DATA', 93, '1.2.3'), remoteUpdateJob('WAITING_FOR_HEALTH', 96, '1.2.3'), remoteUpdateJob('COMPLETED', 100, '1.2.3')];
    const page = remoteAnnouncementPage();
    post.mockReturnValue(of(checking));
    get.mockImplementation((url: string, options: { headers?: HttpHeaders }) => {
      if (url === '/api/operator/updates') return of({ enabled: true, currentVersion: '1.0.0', latestJob: null });
      if (url === '/api/operator/updates/releases') return of({ checkedAt: page.snapshot.asOf, items: page.items });
      if (url === '/operator-update-status/update_job_1') {
        expect(options.headers?.get('Authorization')).toBe(`UpdateMonitor ${token}`);
        return of(statuses.shift());
      }
      throw new Error(`Application API is offline: ${url}`);
    });
    const service = TestBed.inject(HttpOperatorRegistryService);
    vi.spyOn(service as any, 'waitForUpdatePoll').mockResolvedValue(undefined);
    await service.loadDeploymentUpdate();
    const progress = vi.fn();
    const result = await service.applyDeploymentUpdate(progress);
    expect(result.progress.phase).toBe('COMPLETED');
    expect(result.progress.percent).toBe(100);
    expect(result.updateAvailable).toBe(false);
    expect(progress.mock.calls.map(call => call[0].phase)).toEqual(expect.arrayContaining(['LOADING_IMAGES', 'PREPARING_DATA', 'WAITING_FOR_HEALTH', 'COMPLETED']));
    expect(post).toHaveBeenCalledTimes(1);
    expect(get.mock.calls.filter(call => String(call[0]).includes('/jobs/'))).toHaveLength(0);
  });

  it('keeps the retained rollback action after an installer failure received from the host reader', async () => {
    const point = {jobId:'update_job_1', fromVersion:'1.2.3', targetVersion:'1.0.0', artifactSha256:'sha256:'+'a'.repeat(64)};
    const page = remoteAnnouncementPage();
    post.mockReturnValue(of({...remoteUpdateJob('CHECKING',5,'1.0.0'),monitorToken:'b'.repeat(64)}));
    get.mockImplementation((url: string) => {
      if (url === '/api/operator/updates') return of({enabled:true,currentVersion:'1.0.0',latestJob:null});
      if (url === '/api/operator/updates/releases') return of({checkedAt:page.snapshot.asOf,items:page.items});
      if (url === '/operator-update-status/update_job_1') return of({...remoteUpdateJob('RECOVERY_REQUIRED',96,'1.2.3'),rollback:point});
      throw new Error(`Application API is offline: ${url}`);
    });
    const service = TestBed.inject(HttpOperatorRegistryService);
    await service.loadDeploymentUpdate();
    const result = await service.applyDeploymentUpdate();
    expect(result.progress.phase).toBe('FAILED');
    expect(result.rollback).toEqual(point);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('offers the newest release even when an older update job is already completed', async () => {
    get.mockImplementation((url: string) => {
      if (url === '/api/operator/updates') return of({ enabled: true, currentVersion: '1.0.0',
        latestJob: { ...remoteUpdateJob('COMPLETED', 100, '1.0.0'), targetVersion: '1.0.0' } });
      if (url === '/api/operator/updates/releases') return of({ checkedAt: '2026-09-16', items: remoteAnnouncementPage().items });
      throw new Error(`Unexpected GET ${url}`);
    });
    const result = await TestBed.inject(HttpOperatorRegistryService).loadDeploymentUpdate();
    expect(result.currentVersion).toBe('1.0.0');
    expect(result.availableVersion).toBe('1.2.3');
    expect(result.updateAvailable).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });

  it('rolls back the retained package through one explicit approval and durable job', async () => {
    const announcement = remoteAnnouncementPage().items[0]!;
    const previousJob = 'upd_12345678901234567890123456789012';
    const completed = remoteUpdateJob('COMPLETED', 100, '1.2.3');
    post.mockReturnValue(of(completed));
    get.mockImplementation((url: string) => {
      if (url === '/api/operator/updates') return of({
        enabled: true, currentVersion: '1.3.0', latestJob: null,
        rollback: { jobId: previousJob, fromVersion: '1.3.0', targetVersion: '1.2.3',
          artifactSha256: announcement.updateManifest!.artifactSha256 }
      });
      if (url === '/api/operator/updates/releases') return of({ checkedAt: '2026-09-16', items: [announcement] });
      if (url === '/api/operator/updates/releases/1.2.3') return of(announcement);
      if (url === '/api/operator/updates/jobs/update_job_1') return of(completed);
      throw new Error(`Unexpected GET ${url}`);
    });
    const service = TestBed.inject(HttpOperatorRegistryService);
    expect((await service.loadDeploymentUpdate()).rollback?.jobId).toBe(previousJob);
    const result = await service.rollbackDeploymentUpdate();
    expect(result.progress.phase).toBe('COMPLETED');
    expect(result.rollback).toBeNull();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]?.[0]).toBe(`/api/operator/updates/jobs/${previousJob}/rollback`);
  });

  it.each([0, 502, 503, 504])('keeps following the same accepted update across HTTP %s restart gaps', async status => {
    const announcementPage = remoteAnnouncementPage();
    const installing = remoteUpdateJob('INSTALLING', 85, '1.0.0');
    const completed = remoteUpdateJob('COMPLETED', 100, '1.2.3');
    let reads = 0;
    post.mockReturnValue(of(installing));
    get.mockImplementation((url: string) => {
      if (url === '/api/operator/updates') {
        return of({ enabled: true, currentVersion: '1.0.0', latestJob: null });
      }
      if (url === '/api/operator/updates/releases') {
        return of({ checkedAt: announcementPage.snapshot.asOf, items: announcementPage.items });
      }
      if (url === '/api/operator/updates/jobs/update_job_1') {
        return of(installing);
      }
      if (url.endsWith('/events')) {
        reads++;
        return reads === 1
          ? of({ items: [{ sequence: 1, status: installing }], nextAfter: 1, terminal: false })
          : reads === 2
            ? throwError(() => new HttpErrorResponse({ status, url, statusText: 'Restarting' }))
            : of({ items: [{ sequence: 2, status: completed }], nextAfter: 2, terminal: true });
      }
      throw new Error(`Unexpected GET ${url}`);
    });
    const service = TestBed.inject(HttpOperatorRegistryService);
    const wait = vi.spyOn(service as unknown as { waitForUpdatePoll(): Promise<void> }, 'waitForUpdatePoll')
      .mockResolvedValue(undefined);
    try {
      await service.loadDeploymentUpdate();
      const progress = vi.fn();
      const result = await service.applyDeploymentUpdate(progress);
      expect(result.progress.phase).toBe('COMPLETED');
      expect(post).toHaveBeenCalledTimes(1);
      expect(progress.mock.calls.some(call => call[0].phase === 'FAILED')).toBe(false);
      expect(get.mock.calls.filter(call => call[0].endsWith('/events'))
        .map(call => call[1].params.get('after'))).toEqual(['0', '1', '1']);
    } finally {
      wait.mockRestore();
    }
  });

  it.each([401, 403, 404])('reports an i18n error without retrying permanent update-read HTTP %s', async status => {
    const announcementPage = remoteAnnouncementPage();
    post.mockReturnValue(of(remoteUpdateJob('INSTALLING', 85, '1.0.0')));
    get.mockImplementation((url: string) => {
      if (url === '/api/operator/updates') {
        return of({ enabled: true, currentVersion: '1.0.0', latestJob: null });
      }
      if (url === '/api/operator/updates/releases') {
        return of({ checkedAt: announcementPage.snapshot.asOf, items: announcementPage.items });
      }
      return throwError(() => new HttpErrorResponse({ status, url, statusText: 'Internal diagnostic' }));
    });
    const service = TestBed.inject(HttpOperatorRegistryService);
    await service.loadDeploymentUpdate();
    await expect(service.applyDeploymentUpdate()).rejects.toThrow('operator.update.error.status');
    expect(post).toHaveBeenCalledTimes(1);
    expect(get.mock.calls.filter(call => call[0].includes('/jobs/'))).toHaveLength(1);
  });

  it('reconnects to the durable latest update job and maps recovery-required as terminal failure', async () => {
    const recoveryRequired = remoteUpdateJob(
      'RECOVERY_REQUIRED',
      72,
      '1.0.0'
    );
    get.mockImplementation((url: string) => {
      if (url === '/api/operator/updates') {
        return of({
          enabled: true,
          currentVersion: '1.0.0',
          latestJob: recoveryRequired
        });
      }
      if (url === '/api/operator/updates/releases') {
        return of(remoteAnnouncementPage());
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    const update = await TestBed.inject(HttpOperatorRegistryService)
      .loadDeploymentUpdate();

    expect(update.currentVersion).toBe('1.0.0');
    expect(update.progress).toEqual(expect.objectContaining({
      phase: 'FAILED',
      percent: 72,
      message: 'operator.update.error.recovery.required'
    }));
    expect(get.mock.calls.map((call: unknown[]) => call[0])).toEqual([
      '/api/operator/updates',
      '/api/operator/updates/releases'
    ]);
  });

  const page = { page: 0, pageSize: 0 };
  const entry = {
    view: 'founder',
    rowId: 'one',
    label: 'Sample',
    eligibilityStatus: 'active',
    weightNumerator: '2',
    weightDenominator: '1',
    shareNumerator: '1',
    shareDenominator: '2'
  };
  const snapshot = leaderboardSnapshot();
  const cursor = (fields: object) => 'operator-http:' + encodeURIComponent(JSON.stringify(fields));

  it('handles empty reports, cancellation and rejected retries without speculative requests', async () => {
    const service = TestBed.inject(HttpOperatorRegistryService);
    await expect(service.requeueMeasurementReport('bad')).rejects.toThrow(
      'operator.measurements.report.id.invalid'
    );
    await expect(service.requeueRevenueReport('bad')).rejects.toThrow(
      'operator.revenue.delivery.report.id.invalid'
    );
    expect(post).not.toHaveBeenCalled();
    await expect(service.measurementReportPage(page, AbortSignal.abort())).rejects.toMatchObject({
      name: 'AbortError'
    });
    expect(get).not.toHaveBeenCalled();
    get
      .mockReturnValueOnce(of({ page: 0 }))
      .mockReturnValueOnce(of({ page: 2 }))
      .mockReturnValueOnce(of({ page: 1 }));
    expect(await service.revenueReportPage(page)).toEqual({ items: [], total: 0 });
    expect(get.mock.calls[0][1].params.get('size')).toBe('10');
    expect(get.mock.calls[0][1].params.has('status')).toBe(false);
    await expect(service.revenueReportPage(page)).rejects.toThrow(
      'operator.revenue.delivery.reports.response.invalid'
    );
    await expect(service.measurementReportPage(page)).rejects.toThrow(
      'operator.measurements.reports.response.invalid'
    );
    const controller = new AbortController();
    get.mockReturnValueOnce(of({ page: 0 }));
    const pending = service.measurementReportPage(page, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(get).toHaveBeenCalledTimes(4);
  });

  it('omits empty scopes and normalizes legacy mutation entries', async () => {
    const service = TestBed.inject(HttpOperatorRegistryService);
    post
      .mockReturnValueOnce(
        of({
          status: registryStatus(),
          leaderboardEntry: entry,
          removedLeaderboardEntryIds: [null, 'gone', 'gone']
        })
      )
      .mockReturnValueOnce(
        of({
          status: registryStatus(),
          leaderboardEntry: null,
          leaderboardUpserts: [{ ...entry, rowId: '  ' }]
        })
      )
      .mockReturnValueOnce(of({ status: registryStatus() }));
    const result = await service.register({ registryBaseUrl: ' https://demo.example.test ' });
    expect(result.leaderboardUpserts).toMatchObject([{ id: 'one' }]);
    expect(result.removedLeaderboardEntryIds).toEqual(['gone']);
    expect(result.leaderboardTotalDelta).toBe(0);
    expect(post.mock.calls[0][1]).toEqual({ registryBaseUrl: 'https://demo.example.test' });
    expect((await service.disconnect()).leaderboardUpserts).toEqual([]);
    expect((await service.disconnect()).leaderboardUpserts).toEqual([]);
  });

  it('only attempts a registration lookup for a conflict and preserves the original timeout', async () => {
    const service = TestBed.inject(HttpOperatorRegistryService);
    const conflict = throwError(() => new HttpErrorResponse({ status: 409 }));
    get
      .mockReturnValueOnce(conflict)
      .mockReturnValueOnce(of(registryStatus()))
      .mockReturnValueOnce(conflict)
      .mockReturnValueOnce(throwError(() => new Error('unreachable')))
      .mockReturnValueOnce(throwError(() => new Error('operator.request.timeout')))
      .mockReturnValueOnce(throwError(() => 'failed'));
    await expect(service.leaderboardPage(page)).rejects.toThrow(
      'operator.leaderboard.error.registration.required'
    );
    await expect(service.loadCommunityStatus()).rejects.toThrow('operator.request.failed');
    await expect(service.loadClaimStatus()).rejects.toThrow('operator.request.timeout');
    await expect(service.loadCommunityStatus()).rejects.toThrow('operator.request.failed');
    expect(get).toHaveBeenCalledTimes(6);
    expect(post).not.toHaveBeenCalled();
  });

  it('rejects repeated nonempty pages and stops malformed cursor streams', async () => {
    const service = TestBed.inject(HttpOperatorRegistryService);
    const response = { view: 'founder', snapshot, items: [entry], nextCursor: 'same' };
    get.mockReturnValue(of(response));
    await expect(service.leaderboardPage(page)).rejects.toThrow('operator.leaderboard.error.pagination');
    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[1][1].params.get('cursor')).toBe('same');
    get.mockClear();
    get.mockImplementation(() => of({ ...response, items: [], nextCursor: String(get.mock.calls.length) }));
    await expect(service.leaderboardPage(page)).rejects.toThrow('operator.leaderboard.error.pagination');
    expect(get).toHaveBeenCalledTimes(100);
    get.mockClear();
    for (const bad of [
      'old',
      'operator-http:bad',
      cursor({}),
      cursor({ viewIndex: 3 }),
      cursor({ viewIndex: -1 }),
      cursor({ viewIndex: 0, throughLedgerIndex: -1 }),
      cursor({ viewIndex: 0, ledgerHeadHash: 'unknown' }),
      cursor({ viewIndex: 0, throughPeriod: '2026-07' })
    ]) {
      await expect(service.leaderboardPage({ ...page, cursor: bad })).rejects.toThrow(
        'operator.leaderboard.error.cursor.invalid'
      );
    }
    expect(get).not.toHaveBeenCalled();
  });

  it('checks snapshot fields, group identity and eligibility before returning any rows', async () => {
    const service = TestBed.inject(HttpOperatorRegistryService);
    get.mockReturnValueOnce(of({ view: 'claimed' }));
    await expect(service.leaderboardPage(page)).rejects.toThrow('operator.leaderboard.error.response');
    for (const invalid of [
      null,
      {},
      { ...snapshot, throughReviewIndex: -1 },
      { ...snapshot, transferEventHeadHash: null }
    ]) {
      get.mockReturnValueOnce(of({ view: 'founder', snapshot: invalid }));
      await expect(service.leaderboardPage(page)).rejects.toThrow(
        'operator.leaderboard.error.snapshot.invalid'
      );
    }
    get.mockReturnValueOnce(
      of({ view: 'founder', items: [{ ...entry, eligibilityStatus: null }], snapshot })
    );
    await expect(service.leaderboardPage(page)).rejects.toThrow(
      'operator.leaderboard.error.eligibility.invalid'
    );
    await expect(service.leaderboardDeploymentPage(' ', page)).rejects.toThrow(
      'operator.leaderboard.deployments.error.group.invalid'
    );
    get.mockReturnValueOnce(of({ groupId: 'wrong' })).mockReturnValueOnce(of({ groupId: 'g', snapshot }));
    await expect(service.leaderboardDeploymentPage('g', page)).rejects.toThrow(
      'operator.leaderboard.deployments.error.response'
    );
    expect((await service.leaderboardDeploymentPage('g', page)).items).toEqual([]);
  });

  it('keeps status and weight fallbacks distinct for operators and group deployments', async () => {
    const service = TestBed.inject(HttpOperatorRegistryService);
    const claimed = { ...entry, view: 'claimed' };
    get
      .mockReturnValueOnce(of({ view: 'founder', snapshot, items: [] }))
      .mockReturnValueOnce(
        of({
          view: 'claimed',
          snapshot,
          items: [
            { ...claimed, eligibilityStatus: null, claimState: 'rejected' },
            { ...claimed, eligibilityStatus: 'partially-suspended' },
            { ...claimed, eligibilityStatus: 'suspended' }
          ]
        })
      )
      .mockReturnValueOnce(
        of({
          view: 'unclaimed',
          snapshot,
          items: [{ ...entry, view: 'unclaimed', eligibilityStatus: null, weightDenominator: 0 }]
        })
      );
    const result = await service.leaderboardPage({ ...page, cursor: cursor({ viewIndex: 0 }) });
    expect(result.items.map(item => item.eligibilityStatus)).toEqual([
      'INACTIVE',
      'PARTIALLY_SUSPENDED',
      'SUSPENDED',
      'INACTIVE'
    ]);
    expect(result.items[0].claimVerificationStatus).toBe('REJECTED');
    expect(result.items.at(-1)?.verifiedWeight).toBe(0);
    get.mockReturnValueOnce(
      of({
        groupId: 'group',
        snapshot,
        items: ['approved', 'withdrawn', 'previous'].map((claimState, i) => ({
          ...entry,
          claimState,
          eligibilityStatus: ['active', 'suspended', null][i]
        }))
      })
    );
    const deployments = await service.leaderboardDeploymentPage('group', page);
    expect(deployments.items.map(d => d.claimState)).toEqual(['approved', 'withdrawn', 'claimed']);
    expect(deployments.items.map(d => d.eligibilityStatus)).toEqual(['ACTIVE', 'SUSPENDED', 'INACTIVE']);
    expect(deployments.items[0].groupId).toBe('group');
  });
  it('handles localized announcements, optional manifests and provider visibility', async () => {
    const service = TestBed.inject(HttpOperatorRegistryService);
    vi.spyOn(TestBed.inject(I18nService), 'currentLanguage').mockReturnValue(
      'fr-CA' as ReturnType<I18nService['currentLanguage']>
    );
    const first = remoteAnnouncementPage().items[0];
    const row = (sequence: number, kind: string, severity: string, patch: object = {}) => ({
      ...first,
      announcementId: 'id' + sequence,
      sequence,
      localizations: null,
      kind,
      severity,
      links: null,
      updateManifest: null,
      ...patch
    });
    const items = [
      row(1, 'other', 'success', { expiresAt: '2020-01-01T10:00:00Z' }),
      row(5, 'maintenance', 'warning', {
        localizations: [
          { locale: 'en', title: 'English' },
          { locale: 'fr', title: 'French' }
        ],
        links: ['release_notes', 'project', 'contact_us', ''].map(relation => ({
          relation,
          url: 'https://demo.example.test/'
        }))
      }),
      row(2, 'security', 'error', {
        localizations: [{ locale: 'de', title: 'Titel' }],
        updateManifest: { status: 'REVOKED' }
      }),
      row(3, 'security', 'critical', {
        localizations: [
          { locale: 'de', title: 'Titel' },
          { locale: 'en', title: 'English' }
        ],
        updateManifest: { status: 'SUPERSEDED' }
      }),
      row(4, 'update', 'warn', { titleKey: 'name', bodyKey: 'body', updateManifest: { status: 'WITHDRAWN' } })
    ];
    get.mockReturnValueOnce(
      of({ providers: [{ url: 'http://example.test', available: true }, {}], page: { snapshot: {}, items } })
    );
    const data = await service.loadCommunityStatus();
    expect(data.updatedAt).toBeNull();
    expect(data.providers[0]).toMatchObject({ available: false, id: '', name: '', purpose: '', url: '' });
    expect(data.announcements.map(a => a.title)).toEqual(['French', 'name', 'English', 'Titel', 'id1']);
    expect(data.announcements.map(a => a.status)).toEqual([
      'PUBLISHED',
      'WITHDRAWN',
      'ARCHIVED',
      'WITHDRAWN',
      'ARCHIVED'
    ]);
    expect(data.announcements.map(a => a.severity)).toEqual([
      'WARNING',
      'WARNING',
      'CRITICAL',
      'CRITICAL',
      'SUCCESS'
    ]);
    expect(data.announcements[0].links.map(l => l.label)).toEqual([
      'operator.community.announcement.link.release.notes',
      'operator.community.announcement.link.project',
      'Contact Us',
      'operator.community.announcement.link.open'
    ]);
  });

  it('requires complete grouping and claim details and canonicalizes the submitted website', async () => {
    const service = TestBed.inject(HttpOperatorRegistryService);
    post.mockReturnValueOnce(of({})).mockReturnValueOnce(of({ clientToken: 'token' }));
    for (let i = 0; i < 2; i++)
      await expect(service.issueGroupingToken()).rejects.toThrow('operator.group.error.token.response');
    const status = { claimed: false, eligibilityStatus: 'suspended', verificationCapability: 'AVAILABLE' };
    get.mockReturnValue(of({ status, submission: {} }));
    const input = {
      legalName: 'Legal name',
      registrationNumber: '123',
      jurisdiction: 'UK',
      registeredAddress: 'Street 1',
      website: 'http://operator.example.test',
      verificationContactName: 'Sam',
      verificationContactRole: 'Owner',
      verificationContactEmail: 'SAM@example.test',
      authorityAttested: true
    };
    for (const website of [
      undefined,
      'x'.repeat(2049),
      'file:///local',
      'not a URL',
      'https://user:pass@example.test'
    ]) {
      await expect(service.claimShare({ ...input, website } as typeof input)).rejects.toThrow(
        'operator.claim.verification.error.website'
      );
    }
    for (const field of Object.keys(input).filter(key => key !== 'website')) {
      await expect(service.claimShare({ ...input, [field]: undefined })).rejects.toThrow(
        'operator.claim.verification.error.required'
      );
    }
    expect(get).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledTimes(2);
    post.mockReturnValueOnce(of({ status: { ...status, eligibilityStatus: 'active' }, submission: {} }));
    const claim = await service.claimShare(input);
    expect(claim.status.eligibilityStatus).toBe('ACTIVE');
    expect(claim.submission).toMatchObject({
      legalName: '',
      verificationContactEmail: '',
      authorityAttested: false
    });
    expect(post.mock.calls.at(-1)![1]).toMatchObject({
      website: 'https://operator.example.test/',
      verificationContactEmail: 'sam@example.test'
    });
  });

  it('rejects invalid settlement periods, cursors and revisions before displaying any rows', async () => {
    const service = TestBed.inject(HttpOperatorRegistryService);
    const message = 'operator.revenue.settlement.';
    for (const filters of [
      { fromPeriod: '2026-13' },
      { throughPeriod: '2026-00' },
      { fromPeriod: '2026-07', throughPeriod: '2026-06' }
    ]) {
      await expect(service.settlementPage({ ...page, filters })).rejects.toThrow(message + 'period.invalid');
    }
    await expect(service.settlementPage({ ...page, filters: { currencyCode: 'EU' } })).rejects.toThrow(
      message + 'currency.invalid'
    );
    for (const cursor of [
      'legacy',
      'operator-settlement:bad',
      'operator-settlement:{}',
      'operator-settlement:{"afterPeriod":"2026-01"}'
    ]) {
      await expect(service.settlementPage({ ...page, cursor })).rejects.toThrow(message + 'cursor.invalid');
    }
    expect(get).not.toHaveBeenCalled();
    const response = { generatedAtIso: '2026-07-02T08:00:00.000Z', items: [] };
    for (const patch of [{ items: null }, { generatedAtIso: 'bad' }]) {
      get.mockReturnValueOnce(of({ ...response, ...patch }));
      await expect(service.settlementPage(page)).rejects.toThrow(message + 'response.invalid');
    }
    for (const patch of [
      { nextAfterPeriod: '2026-07' },
      { nextAfterPeriod: 'bad', nextAfterSettlementId: 'bad' },
      { nextAfterPeriod: '2026-07', nextAfterSettlementId: 'bad' }
    ]) {
      get.mockReturnValueOnce(of({ ...response, ...patch }));
      await expect(service.settlementPage(page)).rejects.toThrow(message + 'cursor.invalid');
    }
    for (const patch of [
      { revision: 2 },
      { revision: 2, supersedesSettlementId: 'wrong' },
      { shareNumerator: 'bad' },
      { shareDenominator: '0' },
      { fractionDigits: 2.3 },
      { shareNumerator: '2', shareDenominator: '4' },
      { shareNumerator: '6', shareDenominator: '5' },
      { earlierThreeMonthAverageMinor: 1, priorThreeMonthAverageMinor: 10, recentThreeMonthAverageMinor: 0 },
      { priorThreeMonthAverageMinor: 0, earlierThreeMonthAverageMinor: 0 },
      { priorThreeMonthAverageMinor: 0, earlierThreeMonthAverageMinor: 1 }
    ]) {
      get.mockReturnValueOnce(of({ ...response, items: [{ ...remoteSettlement(), ...patch }] }));
      await expect(service.settlementPage(page)).rejects.toThrow(message + 'response.invalid');
    }
  });
  it('recognizes a legacy verified claim without an explicit verification status', async () => {
    get.mockReturnValueOnce(of({ status: { claimed: true }, submission: null }));
    const result = await TestBed.inject(HttpOperatorRegistryService).loadClaimStatus();
    expect(result.status.verificationStatus).toBe('VERIFIED');
  });

  it('reports an unrepresentable settlement share as an invalid response', async () => {
    const service = TestBed.inject(HttpOperatorRegistryService);
    const item = remoteSettlement();
    get.mockReturnValueOnce(of({ generatedAtIso: item.acceptedAtIso, items: [item] }));
    const original = BigInt;
    const conversion = vi.spyOn(globalThis, 'BigInt').mockImplementation(value => {
      if (value === item.shareNumerator) throw new RangeError('Maximum BigInt size exceeded');
      return original(value);
    });
    try {
      await expect(service.settlementPage(page)).rejects.toThrow(
        'operator.revenue.settlement.response.invalid'
      );
      expect(conversion).toHaveBeenCalledWith(item.shareNumerator);
    } finally {
      conversion.mockRestore();
    }
  });
});

function registryStatus(): OperatorRegistryStatusDto {
  return {
    mode: 'DEMO',
    lifecycle: 'UNCONFIGURED',
    enabled: false,
    simulation: false,
    candidateDefaults: {
      baseUrl: 'https://registry.example.com',
      registryScope: 'partner:europe'
    },
    draftInspection: null,
    selection: null,
    nodeIdentity: {
      state: 'MISSING',
      initializedAt: null
    },
    enrollment: null,
    audit: {
      createdAt: null,
      updatedAt: null,
      lastAttemptAt: null,
      lastSuccessAt: null,
      disabledAt: null,
      updatedBy: null
    },
    lastError: null
  };
}

function remoteSettlement() {
  return {
    settlementId: `stl_${'1'.padStart(32, '0')}`,
    period: '2026-06',
    currencyCode: 'EUR',
    fractionDigits: 2,
    revision: 1,
    supersedesSettlementId: null,
    beneficiaryType: 'OPERATOR_GROUP',
    beneficiaryId: `opg_${'1'.repeat(32)}`,
    shareNumerator: '277',
    shareDenominator: '5000',
    networkPoolMinor: 52_500,
    networkPoolAllocationMinor: 2_908,
    ttmCommissionBasisMinor: 1_050_000,
    ttmNetworkCommissionPoolMinor: 52_500,
    indicativeNetworkValueMinor: 3_378_060,
    indicativeValueAllocationMinor: 187_144,
    valuationRulesetVersion: 'three-month-acceleration-valuation-v1',
    baseValuationMultiplierBasisPoints: 30_000,
    recentThreeMonthAverageMinor: 96_000,
    priorThreeMonthAverageMinor: 81_000,
    earlierThreeMonthAverageMinor: 75_000,
    recentGrowthBasisPoints: 1_851,
    priorGrowthBasisPoints: 800,
    accelerationBasisPoints: 1_051,
    valuationAdjustmentBasisPoints: 724,
    effectiveValuationMultiplierBasisPoints: 32_172,
    valuationIsNonBinding: true,
    throughLedgerIndex: 42,
    throughAuditIndex: 22,
    throughReviewIndex: 8,
    throughEligibilityIndex: 6,
    sourceFingerprint: `sha256:${'a'.repeat(64)}`,
    settlementHash: `sha256:${'b'.repeat(64)}`,
    acceptedAtIso: '2026-07-02T08:00:00.000Z'
  };
}

function operatorConfiguration() {
  return {
    capability: 'AVAILABLE' as const,
    unavailableReason: null,
    adminEmails: [],
    privacyContact: {
      configured: false,
      dataControllerName: '',
      privacyContactEmail: ''
    },
    socialLinks: [],
    branding: {
      productName: 'MyScoutee',
      homeLabel: 'Your preferences come first',
      logoUrl: 'assets/logo/heart.webp',
      logoCharacterIndex: null,

      revision: 1
    },
    payment: {
      availableProviders: [
        {
          id: 'stripe',
          label: 'Stripe',
          logoUrl: 'assets/payment-providers/stripe.svg',
          logoAlt: 'Stripe',
          palette: 'violet' as const
        },
        {
          id: 'barion',
          label: 'Barion',
          logoUrl: 'assets/payment-providers/barion.svg',
          logoAlt: 'Barion',
          palette: 'blue' as const
        }
      ],
      providerId: null,
      publicBaseUrl: null,
      merchantAccount: null,
      credentialConfigured: false,
      credentialMask: null
    },
    firebase: {
      projectId: 'myscoutee',
      authenticationCredentialConfigured: false,
      messagingCredentialConfigured: false,
      publicConfiguration: {
        revision: 0,
        apiKey: '',
        authDomain: '',
        projectId: 'myscoutee',
        storageBucket: '',
        messagingSenderId: '',
        appId: '',
        measurementId: null,
        vapidKey: null
      },
      active: false,
      readyToActivate: false,
      authenticationTestedAt: null,
      messagingTestedAt: null,
      activatedAt: null
    },
    updatedAt: '2026-07-28T18:00:00.000Z'
  };
}

function remoteAnnouncementPage() {
  return {
    snapshot: {
      asOf: '2026-07-28T18:30:00.000Z',
      throughSequence: 1,
      createdAt: '2026-07-28T18:30:00.000Z'
    },
    items: [
      {
        sequence: 1,
        announcementId: 'ann_update_1',
        kind: 'UPDATE',
        severity: 'NOTICE',
        publishedAt: '2026-07-28T18:00:00.000Z',
        expiresAt: null,
        titleKey: null,
        bodyKey: null,
        localizations: [
          {
            locale: 'en',
            title: 'MyScoutee 1.2.3 is available',
            body: 'Install the verified stable release.'
          }
        ],
        links: [
          {
            relation: 'release-notes',
            url: 'https://downloads.example.test/releases/1.2.3'
          }
        ],
        updateManifest: {
          manifestVersion: '1',
          releaseVersion: '1.2.3',
          channel: 'stable',
          publishedAt: '2026-07-28T18:00:00.000Z',
          minimumCompatibleVersion: '1.0.0',
          maximumCompatibleVersion: '2.0.0',
          artifactUrl: 'https://downloads.example.test/myscoutee_1.2.3_amd64.deb',
          artifactSizeBytes: 12_345,
          artifactSha256: 'sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
          packageSigningKeyId: 'pkey_86dfce4288ce436029e7236ac60b0604',
          packageSignature: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
          releaseNotesUrl: 'https://downloads.example.test/releases/1.2.3',
          backupRequired: true,
          expectedDowntimeSeconds: 90,
          status: 'AVAILABLE',
          supersedesVersion: null,
          supersededByVersion: null,
          revocationReason: null,
          packageSigningKeyConfigured: true,
          packageSigningKeyMatches: true,
          packageSignatureVerified: true
        },
        updateManifestHash: 'sha256:manifest',
        announcementHash: 'sha256:announcement'
      }
    ],
    nextCursor: null
  };
}

function remoteUpdateJob(phase: string, percent: number, currentVersion: string) {
  return {
    schemaVersion: 1,
    jobId: 'update_job_1',
    phase,
    percent,
    message: null,
    updatedAt: phase === 'COMPLETED'
      ? '2026-07-28T18:40:00.000Z'
      : '2026-07-28T18:35:00.000Z',
    requestedAt: '2026-07-28T18:34:00.000Z',
    requestedBy: 'operator-real',
    manifestHash: 'sha256:manifest',
    currentVersion,
    targetVersion: '1.2.3',
    channel: 'stable',
    artifactSha256: 'sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
    backupPath: phase === 'COMPLETED' ? '/var/backups/myscoutee/update_job_1' : null
  };
}

function leaderboardSnapshot() {
  return {
    snapshotId: 'lbs_0123456789abcdef0123456789abcdef',
    formulaVersion: 'six-complete-month-average-v1',
    rulesetVersion: 'qmau-v1',
    throughPeriod: '2026-07',
    throughLedgerIndex: 42,
    throughAuditIndex: 17,
    throughReviewIndex: 3,
    throughEligibilityIndex: 2,
    throughTransferEventIndex: 0,
    ledgerHeadHash: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    auditHeadHash: 'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    reviewHeadHash: 'sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
    eligibilityHeadHash: 'sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
    transferEventHeadHash: 'sha256:0000000000000000000000000000000000000000000000000000000000000000',
    founderUnitsNumerator: '100000',
    founderUnitsDenominator: '1',
    founderShareNumerator: '1',
    founderShareDenominator: '2',
    measuredWeightNumerator: '100000',
    measuredWeightDenominator: '1',
    claimedWeightNumerator: '0',
    claimedWeightDenominator: '1',
    createdAt: '2026-07-29T00:00:00.000Z',
    snapshotHash: 'sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'
  };
}
