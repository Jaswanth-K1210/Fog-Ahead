import {
  ApiError, type CheckRequest, type CheckResult, type CommuteRequest, createClient, type Language,
} from '@fogahead/shared';
import { replayFixture } from '@fogahead/shared/replay';

/** The trip the page opens on. Its answer is bundled, so it shows at once and without a server. */
export const OPENING_TRIP: CheckRequest = {
  from: 'Greater Noida', to: 'Agra', mode: 'car',
  replay_date: '2025-12-30', depart: '2025-12-30T06:00:00+05:30', window_hours: 5,
};

export const sameTrip = (a: CheckRequest, b: CheckRequest) =>
  a.from.toLowerCase() === b.from.toLowerCase() && a.to.toLowerCase() === b.to.toLowerCase() &&
  a.mode === b.mode && a.replay_date === b.replay_date;

export async function checkTrip(
  request: CheckRequest, apiUrl: string | undefined = import.meta.env.VITE_API_URL,
): Promise<CheckResult> {
  if (apiUrl) return createClient(apiUrl).check(request);
  if (sameTrip(request, OPENING_TRIP)) return replayFixture;
  throw new ApiError(0, 'no_server',
    'This copy of the site is not connected to a server. It can only show Greater Noida to Agra by car on 30 Dec 2025.');
}

const API_URL: string | undefined = import.meta.env.VITE_API_URL;

function client(key?: string) {
  if (!API_URL) throw new ApiError(0, 'no_server', 'This copy of the site is not connected to a server.');
  return createClient(API_URL, { key });
}

export const explain = async (result: CheckResult, language: Language) => client().explain(result, language);

// There is no sign-in: this random key is the only way to the commutes saved in this browser.
const KEY = 'fogahead-key';

function commuteKey(create: boolean): string | null {
  try {
    const old = localStorage.getItem(KEY);
    if (old || !create) return old;
    const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(KEY, key);
    return key;
  } catch {
    throw new ApiError(0, 'no_storage', 'This browser does not let the site keep data, so commutes cannot be saved in it.');
  }
}

/** A browser without a key has never saved anything, so there is nothing to ask the server. */
export async function listCommutes() {
  const key = commuteKey(false);
  const api = client(key ?? undefined);
  return key ? api.listCommutes() : [];
}

export async function saveCommute(commute: CommuteRequest) {
  client(); // Do not make a key when there is no server.
  return client(commuteKey(true)!).saveCommute(commute);
}

export async function deleteCommute(id: string) {
  try {
    await client(commuteKey(false) ?? undefined).deleteCommute(id);
  } catch (e) {
    // Already gone, for example deleted in another tab.
    if (!(e instanceof ApiError && e.code === 'not_found')) throw e;
  }
}
