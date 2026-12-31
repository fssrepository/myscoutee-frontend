// Use a single paint for the score bar and its card. A second edit replaces
// only its own pulse, so the first timeout cannot clear the new score.
export class ActivitiesRateBlink {
  private readonly pulses = new Map<string, { timer?: ReturnType<typeof setTimeout> }>();
  private latestId = '';

  constructor(
    private readonly afterPaint: (task: () => void) => void,
    private readonly refresh: (id: string) => void
  ) {}

  get barActive(): boolean {
    return this.active(this.latestId);
  }

  active(id: string): boolean {
    return this.pulses.get(id)?.timer !== undefined;
  }

  trigger(id: string): void {
    clearTimeout(this.pulses.get(id)?.timer);
    const pulse: { timer?: ReturnType<typeof setTimeout> } = {};
    this.latestId = id;
    this.pulses.set(id, pulse);
    this.refresh(id);
    this.afterPaint(() => {
      if (this.pulses.get(id) !== pulse) return;
      pulse.timer = setTimeout(() => {
        this.pulses.delete(id);
        this.refresh(id);
      }, 420);
      this.refresh(id);
    });
  }

  destroy(): void {
    this.pulses.forEach(pulse => clearTimeout(pulse.timer));
    this.pulses.clear();
  }
}
