import { ApiError, type CheckRequest, type CheckResult, createClient } from '@fogahead/shared';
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
