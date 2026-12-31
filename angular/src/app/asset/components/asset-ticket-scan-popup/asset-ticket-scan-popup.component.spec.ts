import { TestBed } from '@angular/core/testing';
import { AssetTicketsService, I18nService, WorkspaceUsersService } from '../../../shared/core';
import type { AssetTicketDTO } from '../../../shared/core/contracts/assets/asset.interface';
import { AssetPopupStore } from '../../../shared/ui/context/stores/asset/asset-popup.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AssetTicketScanConverter } from '../../../shared/ui/converters/asset/asset-ticket-scan.converter';
import { AssetTicketScannerPopupComponent } from '../asset-ticket-scanner-popup/asset-ticket-scanner-popup.component';
import { AssetTicketScanPopupComponent } from './asset-ticket-scan-popup.component';

const ticket: AssetTicketDTO = {
  id: 'walk', scanCode: 'code', holderUserId: 'guest', type: 'events', title: 'Walk', subtitle: 'Park',
  status: 'A', detail: 'Noon', dateIso: '2026-03-01T12:00:00Z', usedAtIso: null
};
const guest = { name: 'Sam', id: 'guest', age: 30, city: 'Oslo', initials: 'S', images: [] };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

describe('Ticket display and camera sessions', () => {
  function setup(render = false) {
    const validate = vi.fn();
    const lookup = vi.fn().mockReturnValue(guest);
    const all = vi.fn(() => [guest]);
    const qr = vi.spyOn(AssetTicketScanConverter, 'qrImageDataUrl').mockResolvedValue('img');
    TestBed.configureTestingModule({ providers: [
      { provide: AssetTicketsService, useValue: { validateTicket: validate } },
      { provide: WorkspaceUsersService, useValue: { peekCachedUserById: lookup, peekCachedUsers: all } },
      { provide: WorkspaceUserProfileStore, useValue: { getActiveUserId: () => ' host ', getUserProfile: () => null } },
      { provide: I18nService, useValue: { currentLanguage: () => 'en', revision: () => 0, translate: (key: string) => key } }
    ] });
    const store = TestBed.inject(AssetPopupStore);
    const fixture = render ? TestBed.createComponent(AssetTicketScanPopupComponent) : null;
    const component = fixture?.componentInstance ?? TestBed.runInInjectionContext(() => new AssetTicketScanPopupComponent());
    const view = component as any;
    TestBed.tick();
    return { fixture, component, view, validate, store, lookup, all, qr };
  }

  function camera() {
    const { store, view, ...rest } = setup();
    const stop = vi.fn();
    const stream = { getTracks: () => [{ stop }] };
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
    const detect = vi.fn().mockResolvedValue([]);
    vi.stubGlobal('BarcodeDetector', class { detect = detect; });
    const video = { play: vi.fn().mockResolvedValue(undefined), pause: vi.fn(), setAttribute: vi.fn(),
      readyState: 4, videoWidth: 1280, videoHeight: 720, srcObject: null };
    const frames = new Map<number, FrameRequestCallback>();
    let id = 0;
    vi.stubGlobal('requestAnimationFrame', (tick: FrameRequestCallback) => { frames.set(++id, tick); return id; });
    vi.stubGlobal('cancelAnimationFrame', (key: number) => frames.delete(key));
    const frame = () => {
      const [key, tick] = [...frames][0];
      frames.delete(key);
      tick(0);
    };
    store.openTicketScanner();
    TestBed.tick();
    const attach = () => view.onTicketScannerVideoElementChange(video);
    return { ...rest, store, view, stop, stream, getUserMedia, detect, video, frames, frame, attach };
  }

  const media = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  afterEach(() => {
    TestBed.resetTestingModule();
    if (media) Object.defineProperty(navigator, 'mediaDevices', media);
    else Reflect.deleteProperty(navigator, 'mediaDevices');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('resolves just the ticket holder once and reuses the QR image when only the title changes', async () => {
    const { store, view, lookup, all, qr } = setup();
    store.openTicketCode(ticket, 'code');
    TestBed.tick();
    await Promise.resolve();
    expect(view.ticketCodeView().personLine).toBe('Sam, 30 · Oslo');
    expect(all).not.toHaveBeenCalled();
    expect(lookup).toHaveBeenCalledExactlyOnceWith('guest');
    store.updateTicketList(1, { ...ticket, title: 'Updated' });
    TestBed.tick();
    expect(view.ticketCodeView().eventLine).toBe('Updated');
    expect(qr).toHaveBeenCalledOnce();
    expect(view.ticketQrImageUrl()).toBe('img');
  });

  it('does not stop a replacement camera when the old play promise settles', async () => {
    const { view, video, attach, getUserMedia, frames, stop } = camera();
    const first = deferred<void>();
    video.play.mockReturnValueOnce(first.promise);
    attach();
    await vi.waitFor(() => expect(video.play).toHaveBeenCalledOnce());
    view.toggleTicketScannerCamera();
    const newerStop = vi.fn();
    getUserMedia.mockResolvedValueOnce({ getTracks: () => [{ stop: newerStop }] });
    view.toggleTicketScannerCamera();
    await vi.waitFor(() => expect(frames.size).toBe(1));
    first.resolve();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(stop).toHaveBeenCalledOnce();
    expect(newerStop).not.toHaveBeenCalled();
    expect(frames.size).toBe(1);
    view.ngOnDestroy();
    expect(newerStop).toHaveBeenCalledOnce();
    expect(video.srcObject).toBeNull();
  });

  it('does not request the fallback camera after closing during a permission prompt', async () => {
    const { view, attach, getUserMedia } = camera();
    const permission = deferred<MediaStream>();
    getUserMedia.mockReturnValueOnce(permission.promise);
    attach();
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledOnce());
    view.closeTicketScanPopup();
    permission.reject(new Error('closed'));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it('only shows the newest QR code, hides it on check-in and keeps the anonymous fallback', async () => {
    const { store, view, lookup, qr } = setup();
    expect(view.visible()).toBe(false);
    expect(view.ticketCodeView().eventLine).toBe('');
    expect(view.ticketScannerView().eventLine).toBe('');
    lookup.mockReturnValue(null);
    const first = deferred<string>();
    qr.mockReturnValueOnce(first.promise);
    store.openTicketCode(ticket, ' ');
    TestBed.tick();
    expect(view.visible()).toBe(true);
    expect(view.ticketScanPopupModel()).toMatchObject({ title: 'asset.ticket.title', height: 'full', bodyLayout: 'fill' });
    expect(view.ticketCodeView().personLine).toContain('Ticket Holder');
    expect(qr).toHaveBeenCalledWith(ticket.scanCode);
    store.openTicketCode(ticket, 'new');
    TestBed.tick();
    first.resolve('old');
    await Promise.resolve();
    expect(view.ticketQrImageUrl()).toBe('img');
    store.updateTicketList(1, { ...ticket, usedAtIso: ticket.dateIso });
    TestBed.tick();
    expect(view.ticketScanPopupModel().title).toBe('asset.ticket.checked.in');
    expect(view.ticketQrImageUrl()).toBe('');
    view.ticketScanPopupModel().onClose(new Event('click'));
    expect(view.visible()).toBe(false);
  });

  it('rejects late QR failures and discards results after close', async () => {
    const { view, qr, store } = setup();
    const first = deferred<string>();
    qr.mockReturnValueOnce(first.promise);
    store.openTicketCode(ticket, 'old');
    TestBed.tick();
    store.openTicketCode(ticket, 'new');
    TestBed.tick();
    first.reject(new Error('old'));
    await Promise.resolve();
    expect(view.ticketQrImageUrl()).toBe('img');
    qr.mockRejectedValueOnce(new Error('error'));
    store.openTicketCode(ticket, 'bad');
    TestBed.tick();
    await Promise.resolve();
    expect(view.ticketQrImageUrl()).toBe('');
    store.openTicketCode(ticket, 'last');
    TestBed.tick();
    store.closeTicketScan();
    await Promise.resolve();
    expect(view.ticketQrImageUrl()).toBe('');
  });

  it('waits for frames and for a pending detection, then validates one code and saves the scaled image on success', async () => {
    const { store, video, attach, getUserMedia, validate, frame, frames, detect, view, stop, lookup } = camera();
    const result = deferred<unknown>();
    validate.mockReturnValueOnce(result.promise);
    const drawImage = vi.fn();
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as any);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('photo');
    const detection = deferred<unknown[]>();
    detect.mockReturnValueOnce(detection.promise).mockResolvedValueOnce([{}, { rawValue: ' ' }, { rawValue: ' code ' }]);
    expect(view.ticketScanPopupModel()).toMatchObject({ title: 'asset.ticket.scan.title', height: 'auto' });
    attach();
    attach();
    await vi.waitFor(() => expect(frames.size).toBe(1));
    expect(getUserMedia).toHaveBeenCalledOnce();
    video.readyState = 1;
    frame();
    expect(detect).not.toHaveBeenCalled();
    video.readyState = 4;
    frame();
    expect(frames.size).toBe(0);
    detection.resolve([]);
    await Promise.resolve();
    frame();
    await Promise.resolve();
    expect(stop).toHaveBeenCalledOnce();
    expect(canvas).toHaveBeenCalledWith('2d');
    expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 960, 540);
    expect(validate).toHaveBeenCalledExactlyOnceWith({ code: 'code', userId: 'host' });
    expect(store.ticketScannerState()).toBe('validating');
    expect(view.ticketScannerLastFrameUrl()).toBe('');
    view.toggleTicketScannerCamera(new Event('click'));
    expect(getUserMedia).toHaveBeenCalledOnce();
    result.resolve({ valid: true, reason: 'valid', ticket: {
      holderUserId: 'guest', holderName: 'Sam', holderAge: 30, holderCity: 'Oslo', holderRole: 'Member', eventTitle: 'Walk'
    } });
    await Promise.resolve();
    expect(store.ticketScannerState()).toBe('valid');
    expect(view.ticketScannerLastFrameUrl()).toBe('photo');
    expect(view.ticketScannerView().initials).toBe('S');
    expect(lookup).toHaveBeenCalledWith('guest');
    view.onTicketScannerVideoElementChange(null);
    expect(view.ticketScannerLastFrameUrl()).toBe('');
  });

  it.each([
    [{ valid: false, reason: 'expired' }, 'invalid'],
    [{ valid: true, reason: 'valid', ticket: null }, 'error'],
    [{ valid: false, reason: 'valid' }, 'error'],
    [new Error('offline'), 'error']
  ] as const)('clears the snapshot when validation returns %j', async (response, state) => {
    const { attach, video, view, validate, detect, frames, frame, store } = camera();
    video.videoWidth = 0;
    detect.mockResolvedValueOnce([{ rawValue: 'code' }]);
    if (response instanceof Error) validate.mockRejectedValueOnce(response);
    else validate.mockResolvedValueOnce(response);
    attach();
    await vi.waitFor(() => expect(frames.size).toBe(1));
    frame();
    await vi.waitFor(() => expect(store.ticketScannerState()).toBe(state));
    expect(view.ticketScannerLastFrameUrl()).toBe('');
    expect(store.ticketScannerResult()).toBeNull();
  });


  it('connects the video element, camera toggle and translated scanner results to the scanner view', () => {
    setup();
    const fixture = TestBed.createComponent(AssetTicketScannerPopupComponent);
    const child = fixture.componentInstance as any;
    const emit = vi.spyOn(child.videoElementChange, 'emit');
    const toggle = vi.fn();
    fixture.componentRef.setInput('toggleCamera', toggle);
    fixture.detectChanges();
    expect(emit).toHaveBeenCalledWith(fixture.nativeElement.querySelector('video'));
    expect(child.resultMessage()).toBe('asset.ticket.scan.prompt');
    expect(child.cameraToggleMenuItems()[0]).toMatchObject({ checked: false, icon: 'videocam_off' });
    fixture.componentRef.setInput('state', 'reading');
    expect(child.cameraToggleMenuItems()[0]).toMatchObject({ checked: true, icon: 'videocam' });
    const sourceEvent = new Event('click');
    child.onCameraToggle({ sourceEvent });
    expect(toggle).toHaveBeenCalledWith(sourceEvent);
    fixture.componentRef.setInput('state', 'validating');
    expect(child.cameraToggleMenuItems()[0].disabled).toBe(true);
    fixture.componentRef.setInput('state', 'valid');
    expect(child.resultMessage()).toBe('asset.ticket.scan.accepted');
    fixture.componentRef.setInput('state', 'error');
    expect(child.resultMessage()).toBe('asset.ticket.scan.error');
    fixture.componentRef.setInput('state', 'invalid');
    for (const [reason, suffix] of Object.entries({
      already_used: 'already.used', not_authorized: 'not.authorized', expired: 'expired', revoked: 'revoked',
      event_unavailable: 'event.unavailable', invalid_code: 'invalid'
    })) {
      fixture.componentRef.setInput('reason', reason);
      expect(child.resultMessage()).toBe('asset.ticket.scan.' + suffix);
    }
    fixture.destroy();
    expect(emit).toHaveBeenLastCalledWith(null);
  });


  it.each(['permission', 'playback', 'unsupported', 'construction', 'detect'])(
    'reports %s failures, releasing any active stream', async failure => {
      const { attach, getUserMedia, video, detect, frame, frames, stop, store } = camera();
      if (failure === 'permission') getUserMedia.mockRejectedValue(new Error('permission denied'));
      if (failure === 'playback') video.play.mockRejectedValue(new Error('play failed'));
      if (failure === 'unsupported') vi.stubGlobal('BarcodeDetector', undefined);
      if (failure === 'construction') vi.stubGlobal('BarcodeDetector', class { constructor() { throw new Error('unsupported'); } });
      if (failure === 'detect') detect.mockRejectedValue(new Error('detect failed'));
      attach();
      if (failure === 'detect') {
        await vi.waitFor(() => expect(frames.size).toBe(1));
        frame();
      }
      await vi.waitFor(() => expect(store.ticketScannerState()).toBe('error'));
      expect(frames.size).toBe(0);
      expect(stop).toHaveBeenCalledTimes(failure === 'permission' ? 0 : 1);
      expect(video.srcObject).toBeNull();
    });

  it('uses the generic camera and detector when format constraints fail and discards late detections', async () => {
    const { attach, getUserMedia, view, validate, frame, frames } = camera();
    getUserMedia.mockRejectedValueOnce(new Error('no environment camera'));
    const result = deferred<unknown[]>();
    vi.stubGlobal('BarcodeDetector', class {
      constructor(options?: unknown) { if (options) throw new Error('unsupported'); }
      detect = () => result.promise;
    });
    attach();
    await vi.waitFor(() => expect(frames.size).toBe(1));
    expect(getUserMedia).toHaveBeenLastCalledWith({ video: true, audio: false });
    frame();
    view.toggleTicketScannerCamera();
    result.resolve([{ rawValue: 'code' }]);
    await Promise.resolve();
    expect(validate).not.toHaveBeenCalled();
    expect(frames.size).toBe(0);
  });

  it('releases a stream granted after closing without starting playback', async () => {
    const { attach, stop, view, video, stream, getUserMedia } = camera();
    const result = deferred<unknown>();
    getUserMedia.mockReturnValueOnce(result.promise);
    attach();
    view.closeTicketScanPopup();
    result.resolve(stream);
    await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());
    expect(video.play).not.toHaveBeenCalled();
  });

  it.each(['resolve', 'reject'])('ignores a late validation %s after the user closes', async outcome => {
    const { store, view, attach, validate, video, detect, frames, frame } = camera();
    const validation = deferred<unknown>();
    validate.mockReturnValueOnce(validation.promise);
    detect.mockResolvedValueOnce([{ rawValue: 'ticket' }]);
    video.videoHeight = 0;
    attach();
    await vi.waitFor(() => expect(frames.size).toBe(1));
    frame();
    await Promise.resolve();
    view.closeTicketScanPopup();
    if (outcome === 'reject') validation.reject(new Error('offline'));
    else validation.resolve({ valid: false, reason: 'expired' });
    await Promise.resolve();
    expect(store.ticketScannerState()).toBe('idle');
    expect(store.ticketScannerReason()).toBeNull();
  });

  it('stays usable when device or canvas APIs are missing', async () => {
    const { view, attach, store, video, frames } = camera();
    expect(view.captureTicketScannerFrame()).toBe('');
    view.toggleTicketScannerCamera();
    view.toggleTicketScannerCamera();
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    attach();
    await vi.waitFor(() => expect(store.ticketScannerState()).toBe('error'));
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValueOnce(null)
      .mockImplementationOnce(() => { throw new Error('canvas denied'); });
    expect(view.captureTicketScannerFrame()).toBe('');
    expect(view.captureTicketScannerFrame()).toBe('');
    expect(canvas).toHaveBeenCalledTimes(2);
    video.pause.mockImplementationOnce(() => { throw new Error('missing pause'); });
    view.onTicketScannerVideoElementChange(null);
    expect(frames.size).toBe(0);
  });


  it('renders the open code and removes the popup after closing', async () => {
    const { fixture, store } = setup(true);
    store.openTicketCode(ticket, 'code');
    fixture!.detectChanges();
    await fixture!.whenStable();
    expect(fixture!.nativeElement.querySelector('app-asset-ticket-code-popup')).toBeTruthy();
    store.closeTicketScan();
    fixture!.detectChanges();
    expect(fixture!.nativeElement.querySelector('app-popup')).toBeNull();
  });

  it('ignores a queued animation frame from before the scanner was paused', async () => {
    const { frames, attach, view, detect } = camera();
    attach();
    await vi.waitFor(() => expect(frames.size).toBe(1));
    const tick = [...frames.values()][0];
    view.toggleTicketScannerCamera();
    tick(0);
    expect(detect).not.toHaveBeenCalled();
    expect(frames.size).toBe(0);
  });
});
