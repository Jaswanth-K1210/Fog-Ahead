import { ApiError, type Band, type CheckRequest, type Day, type Mode, type Option, type Point } from '@fogahead/shared';

/** The trip screen's URL: /trip?from=..&to=..&mode=car&replay=2025-12-30 */
export type TripParams = { from: string; to: string; mode: Mode; replay?: string };

export const EXAMPLE: TripParams = { from: 'Greater Noida', to: 'Agra', mode: 'car', replay: '2025-12-30' };

/** What is wrong with the two places, or null. The same rules as /check in CONTRACT.md. */
export function placeError(from: string, to: string): string | null {
  const [a, b] = [from.trim(), to.trim()];
  if (a.length < 2 || a.length > 100) return 'Enter the place you start from.';
  if (b.length < 2 || b.length > 100) return 'Enter the place you are going to.';
  if (a.toLowerCase() === b.toLowerCase()) return 'Choose two different places.';
  return null;
}

/** The params come from a URL, so anything can be in them. null when they are not a trip. */
export function toRequest(p: Record<string, unknown>): CheckRequest | null {
  const { from, to, mode, replay } = p;
  if (typeof from !== 'string' || typeof to !== 'string' || placeError(from, to)) return null;
  if (mode !== 'car' && mode !== 'two_wheeler') return null;
  const trip = { from: from.trim(), to: to.trim(), mode } as const;
  if (replay === undefined) return trip;
  if (typeof replay !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(replay)) return null;
  // 5 hours, because fog that starts at 06:00 often outlasts the default window of 3.
  return { ...trip, replay_date: replay, depart: `${replay}T06:00:00+05:30`, window_hours: 5 };
}

const WORST_FIRST: Band[] = ['very_dense', 'dense', 'no_forecast', 'moderate', 'light', 'clear'];

export interface Stretch {
  band: Band;
  from: Point;
  to: Point;
  lowest_m: number | null;
}

/**
 * Neighbouring parts of the route with the same band, joined. A part takes the worse band of its two ends, so
 * dense parts add up to the API's fog_km, and a part with a missing end is never shown as clear or light.
 */
export function stretches(points: Point[]): Stretch[] {
  const out: Stretch[] = [];
  for (let i = 1; i < points.length; i++) {
    const [from, to] = [points[i - 1]!, points[i]!];
    const band = WORST_FIRST.find((b) => b === from.band || b === to.band)!;
    const known = [from.visibility_m, to.visibility_m].filter((v) => v !== null);
    const last = out[out.length - 1];
    if (last?.band === band) {
      last.to = to;
      if (last.lowest_m !== null) known.push(last.lowest_m);
      last.lowest_m = known.length ? Math.min(...known) : null;
    } else out.push({ band, from, to, lowest_m: known.length ? Math.min(...known) : null });
  }
  return out;
}

/** The point where riding feels coldest, or null when no point has a value. */
export const coldest = (points: Point[]) =>
  points.reduce<Point | null>(
    (min, p) => (p.feels_like_c !== null && (min === null || p.feels_like_c < min.feels_like_c!) ? p : min), null);

/** "4 hours", "1 hour 30 minutes" */
export function duration(fromIso: string, toIso: string) {
  const total = Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 60_000);
  const unit = (n: number, name: string) => (n ? `${n} ${name}${n === 1 ? '' : 's'}` : '');
  return [unit(Math.floor(total / 60), 'hour'), unit(total % 60, 'minute')].filter(Boolean).join(' ') || '0 minutes';
}

export const sameTime = (a: string, b: string) => Date.parse(a) === Date.parse(b);

export const fogText = (o: Pick<Option, 'fog_km' | 'unknown_km'>) => {
  const km = (n: number) => `${n > 0 && n < 1 ? 'under 1' : Math.round(n)} km`;
  return `${km(o.fog_km)} in dense fog${o.unknown_km > 0 ? `, ${km(o.unknown_km)} with no forecast` : ''}`;
};

/** Yesterday in IST as YYYY-MM-DD, the last day that can be replayed. */
export const yesterday = (now = Date.now()) => new Date(now + (5.5 - 24) * 3_600_000).toISOString().slice(0, 10);

/** What to tell the user about a failed call. */
export const errorText = (e: unknown, fallback = 'The answer could not be read. Try again.') =>
  e instanceof ApiError ? e.message : fallback;

export const DAYS: { value: Day; label: string; short: string }[] = [
  { value: 'mon', label: 'Monday', short: 'Mon' }, { value: 'tue', label: 'Tuesday', short: 'Tue' },
  { value: 'wed', label: 'Wednesday', short: 'Wed' }, { value: 'thu', label: 'Thursday', short: 'Thu' },
  { value: 'fri', label: 'Friday', short: 'Fri' }, { value: 'sat', label: 'Saturday', short: 'Sat' },
  { value: 'sun', label: 'Sunday', short: 'Sun' },
];

export const daysText = (days: Day[]) =>
  days.length === DAYS.length ? 'Every day' : DAYS.filter((d) => days.includes(d.value)).map((d) => d.short).join(', ');
