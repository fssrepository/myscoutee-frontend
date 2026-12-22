import { computed, input, AfterViewInit, Component, ElementRef, EventEmitter, Input, OnDestroy, Output, ViewChild, ChangeDetectionStrategy } from '@angular/core';

import { AppMenuComponent, I18nPipe, type AppMenuItem, type AppMenuItemSelectEvent } from '@fssrepository/myscoutee-components';

import type * as AssetContracts from '../../../shared/core/contracts/assets/asset.interface';

@Component({
  selector: 'app-asset-ticket-scanner-popup',
  standalone: true,
  imports: [AppMenuComponent, I18nPipe],
  templateUrl: './asset-ticket-scanner-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './asset-ticket-scanner-popup.component.scss'
})
export class AssetTicketScannerPopupComponent implements AfterViewInit, OnDestroy {
  readonly state = input<'idle' | 'reading' | 'validating' | 'valid' | 'invalid' | 'error'>('idle');
  @Input() result: AssetContracts.TicketScanPayloadDTO | null = null;
  readonly reason = input<AssetContracts.AssetTicketValidationReason | null>(null);
  @Input() avatarUrl = '';
  @Input() initials = '';
  @Input() personLine = '';
  @Input() roleBadgeLabel = '';
  @Input() eventLine = '';
  @Input() dateLine = '';
  @Input() lastFrameUrl = '';
  @Input({ required: true }) toggleCamera!: (event?: Event) => void;

  @Output() readonly videoElementChange = new EventEmitter<HTMLVideoElement | null>();

  @ViewChild('ticketScannerVideo') private ticketScannerVideoRef?: ElementRef<HTMLVideoElement>;

  ngAfterViewInit(): void {
    this.videoElementChange.emit(this.ticketScannerVideoRef?.nativeElement ?? null);
  }

  ngOnDestroy(): void {
    this.videoElementChange.emit(null);
  }

  protected readonly cameraEnabled = computed<boolean>(() => {
    return this.state() === 'reading';
  });

  protected readonly cameraToggleMenuItems = computed<readonly AppMenuItem<'ticket-camera-toggle'>[]>(() => {
    const enabled = this.cameraEnabled();
    return [{
      id: 'ticket-camera-toggle',
      label: enabled ? 'asset.ticket.scan.camera.on' : 'asset.ticket.scan.camera.off',
      ariaLabel: enabled ? 'asset.ticket.scan.camera.turn.off' : 'asset.ticket.scan.camera.turn.on',
      icon: enabled ? 'videocam' : 'videocam_off',
      kind: 'toggle',
      layout: 'pill',
      surface: 'tinted',
      palette: enabled ? 'green' : 'red',
      active: enabled,
      checked: enabled,
      showToggleIndicator: true,
      closeOnSelect: false,
      disabled: this.state() === 'validating'
    }];
  });

  protected onCameraToggle(event: AppMenuItemSelectEvent<'ticket-camera-toggle'>): void {
    this.toggleCamera(event.sourceEvent);
  }

  protected readonly resultMessage = computed<string>(() => {
    if (this.state() === 'valid') {
      return 'asset.ticket.scan.accepted';
    }
    if (this.state() === 'invalid') {
      switch (this.reason()) {
        case 'already_used':
          return 'asset.ticket.scan.already.used';
        case 'not_authorized':
          return 'asset.ticket.scan.not.authorized';
        case 'expired':
          return 'asset.ticket.scan.expired';
        case 'revoked':
          return 'asset.ticket.scan.revoked';
        case 'event_unavailable':
          return 'asset.ticket.scan.event.unavailable';
        default:
          return 'asset.ticket.scan.invalid';
      }
    }
    if (this.state() === 'error') {
      return 'asset.ticket.scan.error';
    }
    return 'asset.ticket.scan.prompt';
  });
}
