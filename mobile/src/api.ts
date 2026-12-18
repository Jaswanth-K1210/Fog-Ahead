import { ApiError, createClient, type CheckRequest, type CheckResult, type Explanation, type Language } from '@fogahead/shared';
import { replayFixture } from '@fogahead/shared/replay';
import Constants from 'expo-constants';
import { commuteKey } from './key';
import { EXAMPLE, toRequest } from './trip';

const apiUrl: string = Constants.expoConfig?.extra?.apiUrl ?? '';
export const api = createClient(apiUrl);

const noServer = () => new ApiError(0, 'no_server',
  'This copy of the app has no FogAhead server. Only the stored example, 30 December 2025 from Greater Noida to Agra by car, works without one.');

/** Without a server address the app still shows the one trip that is stored in it. */
export async function check(request: CheckRequest): Promise<CheckResult> {
  if (apiUrl) return api.check(request);
  if (JSON.stringify(request) === JSON.stringify(toRequest(EXAMPLE))) return replayFixture;
  throw noServer();
}

export async function explain(result: CheckResult, language: Language): Promise<Explanation> {
  if (!apiUrl) throw noServer();
  return api.explain(result, language);
}

/** The client for the /commutes calls, with this phone's private key. */
export async function commuteApi() {
  if (!apiUrl) throw noServer();
  return createClient(apiUrl, { key: await commuteKey() });
}
