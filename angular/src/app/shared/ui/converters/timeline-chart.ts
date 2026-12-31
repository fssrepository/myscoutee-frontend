import { signal } from '@angular/core';

export function chartTone(value: { tone?: string | null }): string {
  const tone = value.tone?.trim() ?? '';
  return ['blue', 'green', 'gold', 'red', 'purple', 'slate'].includes(tone) ? 'is-' + tone : 'is-slate';
}

/** The SVG plots the interval from x=12 to x=288 in a 300-unit viewBox. */
export function timelineChart<P extends { dateKey: string }, K extends string>(
  points: readonly P[],
  metrics: readonly { key: K; labelKey: string; tone: string }[],
  value: (point: P, key: K) => number,
  marker: K,
  scale: 'per-series' | 'shared'
) {
  const timeline = points.map((point, index) => ({
    ...point, index, x: Math.round(12 + index * 276 / Math.max(1, points.length - 1)), y: 0
  }));
  const lines = metrics.map(metric => {
    const values = points.map(point => Math.max(0, Number(value(point, metric.key)) || 0));
    return { metric, values, max: Math.max(1, ...values) };
  });
  const sharedMax = Math.max(1, ...lines.map(line => line.max));
  const series = lines.map(({ metric, values, max }) => {
    const domain = scale === 'shared' ? sharedMax : max;
    const coordinates = timeline.map((point, index) => {
      const y = Math.round(94 - values[index] * 72 / domain);
      if (metric.key === marker) point.y = y;
      return `${point.x},${y}`;
    });
    return { ...metric, toneClass: chartTone(metric), points: coordinates.join(' ') };
  });
  return { timeline, series, byDate: new Map(timeline.map(point => [point.dateKey, point])) };
}

function timelinePointer<P>(event: PointerEvent, points: readonly P[]): P | undefined {
  const target = event.currentTarget as SVGSVGElement | null;
  if (!target || !points.length) return undefined;
  const bounds = target.getBoundingClientRect();
  const x = (event.clientX - bounds.left) * 300 / Math.max(1, bounds.width);
  const fraction = Math.min(1, Math.max(0, (x - 12) / 276));
  return points[Math.round(fraction * (points.length - 1))];
}

export class TimelineCursor<P> {
  readonly selected = signal<P | null>(null);
  readonly dragging = signal(false);

  start(event: PointerEvent, points: readonly P[]): void {
    if (!points.length) return;
    this.dragging.set(true);
    this.move(event, points);
    const target = event.currentTarget as SVGSVGElement | null;
    target?.setPointerCapture?.(event.pointerId);
  }

  move(event: PointerEvent, points: readonly P[]): void {
    const point = timelinePointer(event, points);
    if (point) this.selected.set(point);
    if (this.dragging()) event.preventDefault();
  }

  end(event?: PointerEvent): void {
    if (!this.dragging()) return;
    this.dragging.set(false);
    const target = event?.currentTarget as SVGSVGElement | null;
    if (event && target?.hasPointerCapture?.(event.pointerId)) {
      target.releasePointerCapture(event.pointerId);
    }
  }
}
