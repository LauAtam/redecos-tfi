export type DeadlineUrgency = 'calm' | 'soon' | 'now';

export interface GroupDeadline {
  label: string;
  urgency: DeadlineUrgency;
  /** Tailwind classes for the pill, following the 4-tone status doctrine. */
  toneClass: string;
}

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

const TONE_BY_URGENCY: Record<DeadlineUrgency, string> = {
  calm: 'bg-surface-muted text-ink-soft',
  soon: 'bg-amber-50 text-warning',
  now: 'bg-danger-soft text-danger-deep',
};

/**
 * Buy groups close at the end of the local day. Red is reserved for the last
 * hour so it keeps meaning "act now"; earlier it stays neutral or amber.
 */
export function groupDeadline(now: Date = new Date()): GroupDeadline {
  const endOfDay = new Date(now);
  endOfDay.setHours(23, 59, 59, 999);
  const diffMs = endOfDay.getTime() - now.getTime();

  if (diffMs <= 0) {
    return { label: 'Cierra ahora', urgency: 'now', toneClass: TONE_BY_URGENCY.now };
  }

  const hours = Math.floor(diffMs / HOUR_MS);
  const minutes = Math.floor((diffMs % HOUR_MS) / MINUTE_MS);
  const urgency: DeadlineUrgency = diffMs < HOUR_MS ? 'now' : diffMs < 3 * HOUR_MS ? 'soon' : 'calm';

  return {
    label: `Cierra en ${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')} Hs`,
    urgency,
    toneClass: TONE_BY_URGENCY[urgency],
  };
}
