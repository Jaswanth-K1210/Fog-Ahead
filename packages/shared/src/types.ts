// The API types. CONTRACT.md is the reference; change both together.
import type { Band } from './bands';

export type Mode = 'car' | 'two_wheeler';
export type Language = 'en' | 'hi';
export type Day = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface CheckRequest {
  from: string;
  to: string;
  mode: Mode;
  /** ISO 8601 with offset. */
  depart?: string;
  /** YYYY-MM-DD in IST. Uses the archived forecast of that day. */
  replay_date?: string;
  /** How far ahead departures are tried, 1 to 6. The server's default is 3. */
  window_hours?: number;
}

export interface Point {
  km: number;
  eta: string;
  /** null means no forecast, never clear. */
  visibility_m: number | null;
  band: Band;
  temp_c: number | null;
  wind_kmh: number | null;
  feels_like_c: number | null;
}

export interface Leave {
  depart: string;
  fog_km: number;
  arrive: string;
}

export interface Option extends Leave {
  /** km with no forecast at one end or both. */
  unknown_km: number;
  points: Point[];
}

export interface CheckResult extends Option {
  route: { name: string; km: number; approximate: boolean; source: string };
  mode: Mode;
  /** null when no departure has a complete forecast. */
  best_leave: Leave | null;
  options: Option[];
  /** made_at is null when the time is not known. */
  forecast: { source: string; made_at: string | null; replay: boolean };
}

export interface CommuteRequest {
  from: string;
  to: string;
  mode: Mode;
  /** HH:MM in IST. */
  leave_time: string;
  days: Day[];
  language: Language;
}

export interface Commute extends CommuteRequest {
  id: string;
  created_at: string;
  telegram: { linked: boolean; code: string | null; url: string | null };
}

export interface Explanation {
  text: string;
  language: Language;
  source: 'bedrock' | 'template';
}

export interface ApiErrorBody {
  error: { code: string; message: string };
}
