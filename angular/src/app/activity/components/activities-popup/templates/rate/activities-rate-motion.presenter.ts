import { clampNumber } from '@fssrepository/myscoutee-components';

export function animateActivitiesRateEditorScrollTo(
  scrollElement: HTMLElement,
  targetTop: number,
  slideDurationMs: number,
  onAnimationFrameChange: (frameId: number | null) => void,
  onComplete: () => void
): void {
  const startTop = scrollElement.scrollTop;
  const delta = targetTop - startTop;
  if (Math.abs(delta) <= 0.5 || typeof globalThis.requestAnimationFrame !== 'function' || typeof globalThis.performance === 'undefined') {
    scrollElement.scrollTop = targetTop;
    onComplete();
    return;
  }
  const startTime = globalThis.performance.now();
  const step = (now: number) => {
    const elapsed = now - startTime;
    const progress = Math.min(1, elapsed / slideDurationMs);
    scrollElement.scrollTop = startTop + (delta * activitiesRateEditorLiftEasedProgress(progress));
    if (progress < 1) {
      onAnimationFrameChange(globalThis.requestAnimationFrame(step));
      return;
    }
    onAnimationFrameChange(null);
    scrollElement.scrollTop = targetTop;
    onComplete();
  };
  step(startTime);
}

// The editor uses cubic-bezier(0.22, 1, 0.36, 1). Its x slope is always
// above 0.62, so four Newton steps suffice without a second search.
function activitiesRateEditorLiftEasedProgress(progress: number): number {
  const x = clampNumber(progress, 0, 1);
  let t = x;
  for (let step = 0; step < 4; step++) {
    const error = ((0.58 * t - 0.24) * t + 0.66) * t - x;
    if (Math.abs(error) < 0.0001) break;
    const slope = (1.74 * t - 0.48) * t + 0.66;
    t -= error / slope;
  }
  return 1 - (1 - t) ** 3;
}
