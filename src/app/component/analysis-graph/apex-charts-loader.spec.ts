import type ApexCharts from 'apexcharts';
import { loadApexCharts } from './apex-charts-loader';

describe('loadApexCharts', () => {
  let originalApexCharts: typeof ApexCharts | undefined;
  const chartWindow = window as unknown as { ApexCharts?: typeof ApexCharts };

  beforeEach(() => {
    originalApexCharts = chartWindow.ApexCharts;
    chartWindow.ApexCharts = undefined;
    document.head
      .querySelectorAll('script[src$="apexcharts.min.js"]')
      .forEach((script) => script.remove());
  });

  afterEach(() => {
    chartWindow.ApexCharts = originalApexCharts;
    document.head
      .querySelectorAll('script[src$="apexcharts.min.js"]')
      .forEach((script) => script.remove());
  });

  it('clears the cached load and retries when a script loads without registering ApexCharts', async () => {
    const first = loadApexCharts();
    const firstScript = document.head.querySelector<HTMLScriptElement>(
      'script[src$="apexcharts.min.js"]'
    );
    expect(firstScript).not.toBeNull();
    firstScript!.dispatchEvent(new Event('load'));
    await expect(first).rejects.toThrow('The chart renderer did not load.');
    expect(document.head.querySelector('script[src$="apexcharts.min.js"]')).toBeNull();

    const fakeCtor = {} as unknown as typeof ApexCharts;
    const second = loadApexCharts();
    const secondScript = document.head.querySelector<HTMLScriptElement>(
      'script[src$="apexcharts.min.js"]'
    );
    expect(secondScript).not.toBeNull();
    chartWindow.ApexCharts = fakeCtor;
    secondScript!.dispatchEvent(new Event('load'));
    await expect(second).resolves.toBe(fakeCtor);
  });
});
