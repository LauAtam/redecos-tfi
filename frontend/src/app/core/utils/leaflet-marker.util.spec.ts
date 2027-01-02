import { REDECO_MARKER_ICON, toCoord } from './leaflet-marker.util';

describe('leaflet-marker.util', () => {
  it('defines the shared Redeco SVG marker icon', () => {
    expect(REDECO_MARKER_ICON.options.iconSize).toEqual([32, 42]);
    expect(REDECO_MARKER_ICON.options.html).toContain('var(--color-brand)');
  });

  it('coerces numbers and numeric strings to coordinates while rejecting invalid values', () => {
    expect(toCoord(-31.4201)).toBe(-31.4201);
    expect(toCoord(0)).toBe(0);
    expect(toCoord('-64.188800')).toBe(-64.1888);
    expect(toCoord('   ')).toBeNull();
    expect(toCoord('')).toBeNull();
    expect(toCoord('abc')).toBeNull();
    expect(toCoord(NaN)).toBeNull();
    expect(toCoord(Infinity)).toBeNull();
    expect(toCoord(null)).toBeNull();
    expect(toCoord(undefined)).toBeNull();
  });
});
