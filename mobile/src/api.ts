import { ApiError, createClient, type CheckRequest, type CheckResult } from '@fogahead/shared';
import { replayFixture } from '@fogahead/shared/replay';
import Constants from 'expo-constants';
import { EXAMPLE, toRequest } from './trip';

const apiUrl: string = Constants.expoConfig?.extra?.apiUrl ?? '';
export const api = createClient(apiUrl);

/** Without a server address the app still shows the one trip that is stored in it. */
export async function check(request: CheckRequest): Promise<CheckResult> {
  if (apiUrl) return api.check(request);
  if (JSON.stringify(request) === JSON.stringify(toRequest(EXAMPLE))) return replayFixture;
  throw new ApiError(0, 'no_server',
    'This copy of the app has no FogAhead server. Only the stored example, 30 December 2025 from Greater Noida to Agra by car, works without one.');
}
