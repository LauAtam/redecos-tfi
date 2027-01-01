import { groupDeadline } from './group-deadline.util';

describe('groupDeadline', () => {
  const at = (h: number, m: number, s = 0) => new Date(2026, 0, 15, h, m, s, 0);

  it('reports a calm, neutral deadline when many hours remain', () => {
    const d = groupDeadline(at(10, 0));
    expect(d.label).toBe('Cierra en 13:59 Hs');
    expect(d.urgency).toBe('calm');
    expect(d.toneClass).toBe('bg-surface-muted text-ink-soft');
  });

  it('switches to attention under three hours', () => {
    const d = groupDeadline(at(21, 30));
    expect(d.label).toBe('Cierra en 02:29 Hs');
    expect(d.urgency).toBe('soon');
    expect(d.toneClass).toBe('bg-amber-50 text-warning');
  });

  it('keeps the attention tone right at the three hour boundary', () => {
    const d = groupDeadline(at(21, 0));
    expect(d.label).toBe('Cierra en 02:59 Hs');
    expect(d.urgency).toBe('soon');
  });

  it('turns critical in the last hour', () => {
    const d = groupDeadline(at(23, 10));
    expect(d.label).toBe('Cierra en 00:49 Hs');
    expect(d.urgency).toBe('now');
    expect(d.toneClass).toBe('bg-danger-soft text-danger-deep');
  });

  it('says it closes now once the day is over', () => {
    const end = new Date(2026, 0, 15, 23, 59, 59, 999);
    const d = groupDeadline(end);
    expect(d.label).toBe('Cierra ahora');
    expect(d.urgency).toBe('now');
  });

  it('defaults to the current time', () => {
    expect(groupDeadline().label).toMatch(/^(Cierra en \d{2}:\d{2} Hs|Cierra ahora)$/);
  });
});
