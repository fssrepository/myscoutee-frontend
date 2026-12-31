import { DestroyRef, Directive, ElementRef, inject } from '@angular/core';

@Directive({ selector: '[appLauncherMotion]' })
export class LauncherMotionDirective {
  private readonly positions = new WeakMap<HTMLElement, { top: number; motion?: Animation }>();

  constructor() {
    const rail = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const observer = new MutationObserver(() => this.update(rail));
    observer.observe(rail, { subtree: true, childList: true, attributeFilter: ['class', 'style'] });
    inject(DestroyRef).onDestroy(() => observer.disconnect());
  }

  private update(rail: HTMLElement): void {
    // Collision detection measures the drag host. Only move its visual child.
    for (const host of rail.querySelectorAll<HTMLElement>('app-floating-launcher > app-menu')) {
      const face = host.querySelector<HTMLElement>(':scope > .app-menu');
      if (!face?.animate) continue;
      const previous = this.positions.get(host);
      const top = host.getBoundingClientRect().top;
      if (host.classList.contains('app-menu-host--dragging') || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        previous?.motion?.cancel();
        this.positions.delete(host);
        continue;
      }
      if (previous?.top === top) continue;
      const next: { top: number; motion?: Animation } = { top };
      if (previous) {
        const offset = previous.motion?.playState === 'running' ? face.getBoundingClientRect().top - top : 0;
        previous.motion?.cancel();
        next.motion = face.animate([
          { translate: `0 ${previous.top - top + offset}px` }, { translate: '0 0' }
        ], { duration: 180, easing: 'ease-out' });
      }
      this.positions.set(host, next);
    }
  }
}
