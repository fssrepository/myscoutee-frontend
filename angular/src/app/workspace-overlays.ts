import { LANDING_EXPLANATION_GUIDE } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/landing-explanation-guide';
import { NgComponentOutlet } from '@angular/common';
import { Component, DestroyRef, ErrorHandler, Injector, Type, effect, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { GUIDE_CONTEXT, PopupComponent, IndicatorComponent } from '@fssrepository/myscoutee-components';
import { AppSetupStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-setup.store';
import { PaymentAuthorizationService } from './shared/core/base/services/payments/payment-authorization.service';
import { POPUP_ADAPTERS, POPUP_ADAPTER } from './shared/ui/context/popup-adapter-loaders';

@Component({
  selector: 'app-workspace-overlays',
  imports: [NgComponentOutlet, PopupComponent, IndicatorComponent],
  templateUrl: './workspace-overlays.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: ':host { display: contents; }'
})
export class WorkspaceOverlays {
  private readonly initializationErrors = inject(ErrorHandler);
  protected readonly setup = inject(AppSetupStore);
  protected readonly paymentAuthorization = inject(PaymentAuthorizationService);
  protected readonly setupInjector = Injector.create({
    parent: inject(Injector),
    providers: [{ provide: GUIDE_CONTEXT, useExisting: LANDING_EXPLANATION_GUIDE }]
  });
  protected readonly setupPopupComponent = signal<Type<unknown> | null>(null);
  protected readonly paymentPopupComponent = signal<Type<unknown> | null>(null);
  private readonly popupAdapters = inject(POPUP_ADAPTERS);
  private readonly popupDestroyRef = inject(DestroyRef);

  constructor() {
    effect(() => {
      if (!this.setup.isOpen() || this.setupPopupComponent()) return;
      void this.popupAdapters.load(POPUP_ADAPTER.APP_SETUP).then(module => {
        if (!this.popupDestroyRef.destroyed) this.setupPopupComponent.set(module.AppSetupPopupComponent);
      }).catch(error => this.initializationErrors.handleError(error));
    });
    effect(() => {
      if (!this.paymentAuthorization.waitingSurface() || this.paymentPopupComponent()) return;
      void this.popupAdapters.load(POPUP_ADAPTER.PAYMENT_AUTHORIZATION).then(module => {
        if (!this.popupDestroyRef.destroyed) this.paymentPopupComponent.set(module.PaymentAuthorizationPopupComponent);
      }).catch(error => this.initializationErrors.handleError(error));
    });
  }
}
