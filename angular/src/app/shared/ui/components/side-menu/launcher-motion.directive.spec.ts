import { Component, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LauncherMotionDirective } from './launcher-motion.directive';

@Component({
  imports: [LauncherMotionDirective],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <div appLauncherMotion>
      <app-floating-launcher>
        <app-menu><app-menu-palettes/><div class="app-menu"></div></app-menu>
      </app-floating-launcher>
    </div>
  `
})
class LauncherFixture {}

afterEach(() => vi.unstubAllGlobals());

it('animates automatic displacement without moving the measured host or delaying a drag', async () => {
  let reduced = false;
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
  const fixture = TestBed.createComponent(LauncherFixture);
  fixture.detectChanges();
  const host: HTMLElement = fixture.nativeElement.querySelector('app-menu');
  const face = host.querySelector<HTMLElement>('.app-menu')!;
  const cancel = vi.fn();
  face.animate = vi.fn().mockReturnValue({ cancel, playState: 'running' });
  host.animate = vi.fn();
  const move = async (top: number) => {
    host.getBoundingClientRect = () => new DOMRect(0, top, 40, 40);
    host.style.transform = `translateY(${top}px)`;
    await Promise.resolve();
  };
  await move(200);
  expect(face.animate).not.toHaveBeenCalled();
  await move(150);
  expect(face.animate).toHaveBeenCalledWith([{ translate: '0 50px' }, { translate: '0 0' }], expect.anything());
  expect(host.animate).not.toHaveBeenCalled();
  face.getBoundingClientRect = () => new DOMRect(0, 130, 40, 40);
  await move(100);
  expect(face.animate).toHaveBeenLastCalledWith([{ translate: '0 80px' }, { translate: '0 0' }], expect.anything());
  host.classList.add('app-menu-host--dragging');
  await move(75);
  expect(cancel).toHaveBeenCalledTimes(2);
  host.classList.remove('app-menu-host--dragging');
  await move(60);
  reduced = true;
  await move(25);
  expect(face.animate).toHaveBeenCalledTimes(2);
});
