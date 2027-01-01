import { Chart } from 'chart.js/auto';

/**
 * Aligns every Chart.js chart with the brand: body font and ink-soft text.
 * Call once at bootstrap, before any chart is created.
 */
export function configureChartDefaults(): void {
  Chart.defaults.font.family = "'Outfit', system-ui, sans-serif";

  const ink = getComputedStyle(document.documentElement).getPropertyValue('--color-ink-soft').trim();
  if (ink) {
    Chart.defaults.color = ink;
  }
}
