import { DestroyRef, Directive, ElementRef, inject } from '@angular/core';
import { scheduleAfterPaint } from '@fssrepository/myscoutee-components';

@Directive({ selector: '[appPanelScroll]' })
export class PanelScrollDirective {
  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    let cancel: (() => void) | undefined;
    // Keep each panel's scroll origin through touch scrolling and nested toggles.
    const origins = new WeakMap<HTMLElement, number>();
    const behavior = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
    // Menu buttons stop bubbling. Capture the user's toggle, never the initial render.
    const onToggle = (event: MouseEvent) => {
      const control = event.target instanceof Element
        ? event.target.closest('button[aria-pressed], input[role="switch"]')
        : null;
      const panel = control?.closest('section');
      if (!panel || panel.closest('[appPanelScroll]') !== host) return;

      cancel?.();
      host.classList.remove('panel-returning');
      if (control?.matches('button[aria-pressed="true"], input:not(:checked)')) {
        const top = origins.get(panel);
        origins.delete(panel);
        if (top !== undefined && host.scrollTop > top) {
          // Don't release the sheet's scroll range in the middle of native scrolling.
          host.classList.add('panel-returning');
          host.scrollTo({ top, behavior: behavior() });
        }
        return;
      }
      origins.set(panel, host.scrollTop);
      // The first paint also resolves the summary cards and their text.
      cancel = scheduleAfterPaint(() => {
        const sheet = panel.querySelector<HTMLElement>(
          ':scope > :is(.panel-slide, .event-slots-panel-body):not([inert], .ui-panel-close)'
        );
        if (!sheet?.isConnected) return;
        // The retained section uses display: contents. Its sheet owns the final box.
        const target = sheet.classList.contains('panel-slide--retained') ? sheet : panel;
        target.scrollIntoView({
          block: 'nearest', inline: 'nearest',
          behavior: behavior()
        });
      });
    };
    host.addEventListener('click', onToggle, true);
    inject(DestroyRef).onDestroy(() => {
      cancel?.();
      host.removeEventListener('click', onToggle, true);
    });
  }
}
