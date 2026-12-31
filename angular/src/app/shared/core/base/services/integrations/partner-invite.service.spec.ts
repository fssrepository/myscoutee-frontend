import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { IntegrationService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/integrations/integration.service';
import { HTTP_ADAPTER, LOCAL_ADAPTER, TRANSPORT_ADAPTERS } from '../../product-adapters';
import { PartnerInviteHttpService } from '../../../http/services/integrations/partner-invite-http.service';
import { ShareTokensService } from '../content/share-tokens.service';
import { PartnerInviteService } from './partner-invite.service';

describe('PartnerInviteService', () => {
  const request = { ownerType: 'asset', userId: 'owner', entityId: 'a', assetType: 'Transport' } as const;

  function setup(localRoutes: string[]) {
    const local = { externalInviteLink: vi.fn().mockResolvedValue({ url: '/game?partnerInvite=group' }) };
    const loadSettings = vi.fn().mockResolvedValue({ affiliate: { url: '/entry?affiliate=ref' } });
    const createToken = vi.fn().mockResolvedValue('token');
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: IntegrationService, useValue: { loadSettings, absoluteBaseUrl: IntegrationService.prototype.absoluteBaseUrl } },
      { provide: ShareTokensService, useValue: { createToken } },
      { provide: TRANSPORT_ADAPTERS, useValue: { reference: (id: unknown) =>
        id === HTTP_ADAPTER.INTEGRATION ? TestBed.inject(PartnerInviteHttpService)
          : id === LOCAL_ADAPTER.INTEGRATION ? local : undefined } }
    ] });
    const api = TestBed.inject(PartnerInviteService);
    vi.spyOn(api as any, 'resolveRouteMode').mockImplementation((route: unknown) =>
      localRoutes.includes(String(route)) ? 'local' : 'http');
    return { api, local, loadSettings, createToken, http: TestBed.inject(HttpTestingController) };
  }

  it('creates an asset link in one request without downloading integration settings', async () => {
    const { api, loadSettings, createToken, http } = setup([]);
    const result = api.externalInviteLink(request);
    const call = http.expectOne(r => r.url.endsWith('/auth/me/partner-invite/link') && r.method === 'POST');
    expect(call.request.body).toEqual(request);
    call.flush({ url: '/game?affiliate=ref&sharedAsset=token' });
    expect(await result).toEqual({ url: location.origin + '/game?affiliate=ref&sharedAsset=token' });
    expect(loadSettings).not.toHaveBeenCalled();
    expect(createToken).not.toHaveBeenCalled();
    http.verify();
  });

  it.each(['/integrations', '/share-tokens'])('keeps the configured adapters when %s is local', async route => {
    const { api, createToken, http } = setup([route]);
    expect(await api.externalInviteLink(request)).toEqual({ url: location.origin + '/game?affiliate=ref&sharedAsset=token' });
    expect(createToken).toHaveBeenCalledWith({ kind: 'asset', entityId: 'a', assetType: 'Transport' });
    createToken.mockResolvedValueOnce('');
    await expect(api.externalInviteLink(request)).rejects.toThrow('Share link unavailable');
    http.verify();
  });

  it('keeps community and event invitations on their configured routes', async () => {
    const { api, local, http } = setup(['/groups']);
    await api.externalInviteLink({ ...request, ownerType: 'community' });
    expect(local.externalInviteLink).toHaveBeenCalledTimes(1);
    const result = api.externalInviteLink({ ...request, ownerType: 'event' });
    http.expectOne(r => r.url.endsWith('/auth/me/partner-invite/link')).flush({ url: '/game?partnerInvite=event' });
    expect(await result).toEqual({ url: location.origin + '/game?partnerInvite=event' });
    http.verify();
  });
});
