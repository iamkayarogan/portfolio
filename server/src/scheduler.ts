import type { Logger } from './log.js';
import type { Tracker } from './tracker.js';

export const HOLDINGS_INTERVAL_MS = 15 * 60_000;
export const PRICE_INTERVAL_MS = 60_000;

/**
 * Timed work. Holdings sync runs for as long as the process does. Price
 * refresh runs only while at least one dashboard is open.
 */
export class Scheduler {
  private timers: NodeJS.Timeout[] = [];
  private busy = false;

  constructor(
    private readonly tracker: Tracker,
    private readonly log: Logger,
  ) {}

  start(): void {
    this.timers.push(
      setInterval(() => void this.run(() => this.tracker.syncAll()), HOLDINGS_INTERVAL_MS),
      setInterval(() => {
        if (this.tracker.listenerCount === 0) return;
        void this.run(() => this.tracker.refreshPrices());
      }, PRICE_INTERVAL_MS),
    );
  }

  stop(): void {
    this.timers.forEach(clearInterval);
    this.timers = [];
  }

  /** Runs one piece of work, then revalues. Overlapping runs are skipped. */
  private async run(work: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await work();
      this.tracker.revalue();
    } catch (err) {
      this.log.error('scheduled work failed', err);
    } finally {
      this.busy = false;
    }
  }
}
