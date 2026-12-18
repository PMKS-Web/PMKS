import type ApexCharts from 'apexcharts';

declare global {
  interface Window {
    ApexCharts?: typeof ApexCharts;
  }
}

/**
 * Where `angular.json` copies the ApexCharts browser bundle.
 *
 * The bundle is a plain script rather than an `import()`: the dev server serves
 * a dynamically imported package through Vite's dependency optimizer, and
 * Safari can keep that URL across a rebuild and get a 504 "Outdated Optimize
 * Dep", leaving every graph blank. A static file has no such URL.
 */
const APEX_CHARTS_URL = 'vendor/apexcharts.min.js';

let loading: Promise<typeof ApexCharts> | undefined;

/**
 * The chart renderer, fetched the first time a graph needs it.
 *
 * It is a fifth of what the app used to download before showing anything, and
 * only the two analysis modes draw a graph, so it no longer loads with the app.
 * A renderer already on `window` (a spec's fake, or an earlier load) is used as is.
 */
export function loadApexCharts(): Promise<typeof ApexCharts> {
  if (window.ApexCharts) return Promise.resolve(window.ApexCharts);
  loading ??= new Promise<typeof ApexCharts>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = APEX_CHARTS_URL;
    script.async = true;
    script.onload = () => {
      if (window.ApexCharts) {
        resolve(window.ApexCharts);
        return;
      }
      script.remove();
      loading = undefined;
      reject(new Error('The chart renderer did not load.'));
    };
    script.onerror = () => {
      script.remove();
      loading = undefined;
      reject(new Error('The chart renderer could not be downloaded.'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * Fetch the renderer once the app has nothing else to do, so the first graph
 * opens without a wait. Skipped when the reader has asked to save data: they
 * will fetch it on the first graph instead.
 */
export function prefetchApexChartsWhenIdle(): void {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData) return;
  const idle =
    window.requestIdleCallback ?? ((callback: () => void) => window.setTimeout(callback, 3000));
  idle(() => void loadApexCharts().catch(() => undefined));
}
