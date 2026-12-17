import { Injectable } from '@angular/core';
import { environment } from '../../environments/environment';
import { AnalyticsArgs, AnalyticsEventName, REPORTING_HOST } from '../model/analytics-events';
import { EventParams, EventQueue } from '../model/event-queue';

/**
 * Google Analytics, through the framework-agnostic Firebase JS SDK (which
 * replaced @angular/fire, whose Angular peer range blocked the upgrades).
 *
 * Every event is typed in `model/analytics-events.ts`, and `docs/analytics.md`
 * is the list with what each is for. Three things this does that the SDK
 * alone does not:
 *
 * - **Only app.pmksplus.com reports.** Every deploy is a production build, so
 *   without this each branch preview and deploy preview counted as students in
 *   the live property. Anywhere else each event goes to `console.debug`, which
 *   is how to check one on a preview.
 * - **Events wait for the SDK** (`EventQueue`), rather than being dropped.
 * - **The SDK waits for the app.** Firebase and the gtag script it fetches
 *   come to about 180 kB, so they are not downloaded until the first drawing
 *   is on screen and the browser is idle (`startWhenIdle`); on a slow phone
 *   connection they used to share the line with the app itself.
 * - **The page is reported as `/`.** A shared mechanism is the query string,
 *   up to a thousand characters of somebody's drawing, and GA would otherwise
 *   record it as the page's address.
 */
@Injectable({
  providedIn: 'root',
})
export class AnalyticsService {
  private readonly queue = new EventQueue();

  private started = false;

  constructor() {
    if (window.location.hostname !== REPORTING_HOST) {
      this.started = true;
      this.queue.connect((name, params) => console.debug('[analytics]', name, params ?? {}));
    }
  }

  /**
   * Load the SDK once the browser has nothing more urgent to do. Called when
   * the first drawing is on screen; events reported before then are queued.
   */
  startWhenIdle(): void {
    if (this.started) return;
    this.started = true;
    const idle =
      window.requestIdleCallback ?? ((callback: () => void) => window.setTimeout(callback, 2000));
    idle(() => void this.connectFirebase());
  }

  private async connectFirebase(): Promise<void> {
    try {
      const [{ initializeApp }, firebase] = await Promise.all([
        import('firebase/app'),
        import('firebase/analytics'),
      ]);
      // Unavailable in some contexts (blocked cookies, unsupported browsers);
      // the app must not break because of tracking, and the queue must not grow.
      const supported = await firebase.isSupported();
      if (!supported) {
        this.queue.connect(() => undefined);
        return;
      }
      const analytics = firebase.initializeAnalytics(initializeApp(environment.firebase), {
        config: { page_location: `${window.location.origin}/` },
      });
      // Registered as a user-scoped custom dimension, so a change in behavior can
      // be read against the release that made it.
      firebase.setUserProperties(analytics, { app_version: environment.appVersion });
      this.queue.connect((name, params) => firebase.logEvent(analytics, name, params));
    } catch {
      this.queue.connect(() => undefined);
    }
  }

  /** Report an event. Before the SDK is ready it waits. */
  track<K extends AnalyticsEventName>(name: K, ...args: AnalyticsArgs<K>): void {
    this.queue.push(name, args[0] as EventParams | undefined);
  }

  /** Report an event once per visit for each set of parameters. */
  trackOnce<K extends AnalyticsEventName>(name: K, ...args: AnalyticsArgs<K>): void {
    this.queue.pushOnce(name, args[0] as EventParams | undefined);
  }
}
