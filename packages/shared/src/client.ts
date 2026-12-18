import type {
  ApiErrorBody, CheckRequest, CheckResult, Commute, CommuteRequest, Explanation, Language,
} from './types';

export class ApiError extends Error {
  /** 0 means that no answer arrived: offline or timed out. */
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export interface ClientOptions {
  /** The caller's private commute key. Only the /commutes calls send it. */
  key?: string;
  timeoutMs?: number;
}

export function createClient(baseUrl: string, { key, timeoutMs = 30_000 }: ClientOptions = {}) {
  const base = baseUrl.replace(/\/+$/, '');

  async function call<T>(method: string, path: string, body?: unknown, withKey = false): Promise<T> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (withKey && key) headers['x-fogahead-key'] = key;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    try {
      const res = await fetch(base + path, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: abort.signal,
      });
      const text = await res.text();
      let data: unknown;
      try {
        data = text ? JSON.parse(text) : undefined;
      } catch {
        throw new ApiError(res.status, 'bad_response', 'The server sent an answer that could not be read.');
      }
      if (!res.ok) {
        // API Gateway's own errors (429, 503) do not use our error shape.
        const error = (data as Partial<ApiErrorBody> | undefined)?.error;
        throw new ApiError(res.status, error?.code ?? 'http_error', error?.message ?? `The server answered ${res.status}.`);
      }
      return data as T;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(0, 'network', 'Could not reach FogAhead. Check your connection and try again.');
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    health: () => call<{ ok: true }>('GET', '/health'),
    check: (request: CheckRequest) => call<CheckResult>('POST', '/check', request),
    explain: (result: CheckResult, language: Language) =>
      // The points of the other departures are not needed, and would make the body much larger.
      call<Explanation>('POST', '/explain', {
        result: { ...result, options: result.options.map(({ points: _, ...rest }) => rest) }, language,
      }),
    saveCommute: (commute: CommuteRequest) => call<Commute>('POST', '/commutes', commute, true),
    listCommutes: async () => (await call<{ commutes: Commute[] }>('GET', '/commutes', undefined, true)).commutes,
    deleteCommute: (id: string) => call<void>('DELETE', `/commutes/${encodeURIComponent(id)}`, undefined, true),
  };
}

export type FogAheadClient = ReturnType<typeof createClient>;
