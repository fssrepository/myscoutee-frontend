import { computed, input, Component, Input, inject, ChangeDetectionStrategy } from '@angular/core';

import { I18nService } from '../../../shared/core';
import { I18nPipe } from '@fssrepository/myscoutee-components';

import type * as AssetContracts from '../../../shared/core/contracts/assets/asset.interface';

@Component({
  selector: 'app-asset-ticket-code-popup',
  standalone: true,
  imports: [I18nPipe],
  templateUrl: './asset-ticket-code-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './asset-ticket-code-popup.component.scss'
})
export class AssetTicketCodePopupComponent {
  private readonly i18n = inject(I18nService);

  readonly selectedTicketRow = input<AssetContracts.AssetTicketDTO | null>(null);
  @Input() avatarUrl = '';
  @Input() initials = '';
  @Input() personLine = '';
  @Input() roleBadgeLabel = '';
  @Input() eventLine = '';
  @Input() dateLine = '';
  @Input() qrImageUrl = '';

  protected readonly checkedInAtLabel = computed<string>(() => {
    this.i18n.revision();
    const usedAtIso = `${this.selectedTicketRow()?.usedAtIso ?? ''}`.trim();
    if (!usedAtIso) {
      return '';
    }
    const parsed = new Date(usedAtIso);
    if (Number.isNaN(parsed.getTime())) {
      return usedAtIso;
    }
    return parsed.toLocaleString(this.i18n.currentLanguage());
  });
}
