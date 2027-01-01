import { Chart } from 'chart.js/auto';
import { configureChartDefaults } from './chart-defaults.util';

describe('configureChartDefaults', () => {
  let originalFamily: string;
  let originalColor: unknown;

  beforeEach(() => {
    originalFamily = Chart.defaults.font.family as string;
    originalColor = Chart.defaults.color;
    document.documentElement.style.setProperty('--color-ink-soft', '#475569');
  });

  afterEach(() => {
    Chart.defaults.font.family = originalFamily;
    Chart.defaults.color = originalColor as string;
    document.documentElement.style.removeProperty('--color-ink-soft');
  });

  it('uses the brand body font in every chart', () => {
    configureChartDefaults();
    expect(Chart.defaults.font.family).toContain('Outfit');
  });

  it('reads the text color from the ink-soft token', () => {
    configureChartDefaults();
    expect(Chart.defaults.color).toBe('#475569');
  });

  it('keeps the library default color when the token is missing', () => {
    spyOn(window, 'getComputedStyle').and.returnValue({
      getPropertyValue: () => '',
    } as unknown as CSSStyleDeclaration);
    Chart.defaults.color = '#666';
    configureChartDefaults();
    expect(Chart.defaults.color).toBe('#666');
  });
});
