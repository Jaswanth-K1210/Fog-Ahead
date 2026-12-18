import { type Band, type CheckResult, formatDate, formatTime, type Point } from '@fogahead/shared';

// Worst first. A known fog beats a missing forecast, and a missing forecast is never shown as clear.
const WORST_FIRST: Band[] = ['very_dense', 'dense', 'no_forecast', 'moderate', 'light', 'clear'];

/** The same rule as fog_km: a stretch is as bad as its worse end. */
export const worse = (a: Band, b: Band) => WORST_FIRST.find((band) => band === a || band === b)!;

export interface Stretch {
  band: Band;
  from: Point;
  to: Point;
  /** Lowest known visibility in the stretch. null when none is known. */
  lowest_m: number | null;
  /** True when a point in it has no forecast. */
  gap: boolean;
}

/** Joins neighbouring parts of the route that have the same band. */
export function stretches(points: Point[]): Stretch[] {
  const out: Stretch[] = [];
  points.slice(1).forEach((to, i) => {
    const from = points[i];
    const band = worse(from.band, to.band);
    const known = [from.visibility_m, to.visibility_m].filter((v) => v !== null);
    const gap = known.length < 2;
    const last = out.at(-1);
    if (last?.band === band) {
      if (last.lowest_m !== null) known.push(last.lowest_m);
      last.to = to;
      last.gap ||= gap;
      last.lowest_m = known.length ? Math.min(...known) : null;
    } else {
      out.push({ band, from, to, gap, lowest_m: known.length ? Math.min(...known) : null });
    }
  });
  return out;
}

/** Up to five points spread along the route, so that their labels have room. */
export function milestones(points: Point[]): Point[] {
  const end = points.at(-1)!.km;
  const nearest = (km: number) =>
    points.reduce((best, p) => (Math.abs(p.km - km) < Math.abs(best.km - km) ? p : best));
  return [...new Set([0, 0.25, 0.5, 0.75, 1].map((part) => nearest(end * part)))];
}

export function duration(ms: number) {
  const minutes = Math.round(ms / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h && `${h} ${h === 1 ? 'hour' : 'hours'}`, m && `${m} ${m === 1 ? 'minute' : 'minutes'}`]
    .filter(Boolean).join(' ') || '0 minutes';
}

/** "00:40", or "00:40 on 31 Dec 2025" when that is another day than the trip's first departure. */
export const timeOn = (iso: string, tripStart: string) =>
  formatDate(iso) === formatDate(tripStart) ? formatTime(iso) : `${formatTime(iso)} on ${formatDate(iso)}`;

/** The best time to leave and what it costs, in words. */
export function advice(r: CheckResult): { title: string; detail: string } {
  const first = r.options[0];
  const best = r.best_leave;
  if (!best) {
    return {
      title: 'No best time to leave',
      detail: 'Part of the forecast is missing for every departure, so they cannot be compared.',
    };
  }
  const km = `${Math.round(best.fog_km)} km`;
  const title = `Leave at ${timeOn(best.depart, r.depart)}`;
  const arrive = `You arrive at ${timeOn(best.arrive, r.depart)}`;
  const fog = best.fog_km > 0 ? `${km} in dense fog, the least of the times checked.` : 'No dense fog expected on the way.';
  if (best.depart !== first.depart) {
    const later = duration(Date.parse(best.arrive) - Date.parse(first.arrive));
    return { title, detail: `${fog} ${arrive}, ${later} later than leaving at ${formatTime(first.depart)}.` };
  }
  return {
    title,
    detail: `${fog} ${arrive}.${best.fog_km > 0 ? ' No later departure with a full forecast has less.' : ''}`,
  };
}

/** The coldest point of the ride by feels-like temperature, or null when none is known. */
export const coldest = (points: Point[]) =>
  points.reduce<Point | null>(
    (low, p) => (p.feels_like_c !== null && (low === null || p.feels_like_c < low.feels_like_c!) ? p : low), null);
