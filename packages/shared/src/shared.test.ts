// Run by the web workspace's vitest.
import { afterEach, expect, test, vi } from 'vitest';
import { ApiError, BANDS, createClient, formatDate, formatKm, formatTime } from './index';
import { replayFixture } from './replay';

afterEach(() => vi.unstubAllGlobals());
const answer = (status: number, body: string | null) => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(body, { status }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

test('times and dates are IST whatever the input offset', () => {
  expect(formatTime('2025-12-30T00:30:00Z')).toBe('06:00');
  expect(formatTime('2025-12-30T06:00:00+05:30')).toBe('06:00');
  expect(formatDate('2025-12-29T20:00:00Z')).toBe('30 Dec 2025');
  expect(formatKm(150.6)).toBe('151 km');
});

test('every band in the fixture has its own label, colour and icon', () => {
  for (const o of replayFixture.options) for (const p of o.points) expect(BANDS[p.band]).toBeDefined();
  for (const k of ['label', 'colour', 'icon'] as const)
    expect(new Set(Object.values(BANDS).map((b) => b[k])).size).toBe(Object.keys(BANDS).length);
});

test('client joins the base URL and sends the key only for commutes', async () => {
  const fetch = answer(200, '{"commutes":[]}');
  const api = createClient('http://x/', { key: 'k' });
  expect(await api.listCommutes()).toEqual([]);
  expect(fetch.mock.calls[0]).toMatchObject(['http://x/commutes', { headers: { 'x-fogahead-key': 'k' } }]);
  await api.health();
  expect(fetch.mock.calls[1]![1].headers).toEqual({});
});

test('explain leaves out the points of the other departures', async () => {
  const fetch = answer(200, '{}');
  await createClient('http://x').explain(replayFixture, 'en');
  const sent = JSON.parse(fetch.mock.calls[0]![1].body as string);
  expect(sent.result.points).toHaveLength(replayFixture.points.length);
  expect(sent.result.options[0]).not.toHaveProperty('points');
});

test('delete accepts an empty 204', async () => {
  answer(204, null);
  await expect(createClient('http://x', { key: 'k' }).deleteCommute('a')).resolves.toBeUndefined();
});

test.each([
  [400, '{"error":{"code":"invalid_request","message":"m"}}', 'invalid_request'],
  [429, '{"message":"Too Many Requests"}', 'http_error'],
  [502, '<html>', 'bad_response'],
])('a %i answer becomes an ApiError', async (status, body, code) => {
  answer(status, body);
  const error = await createClient('http://x').health().catch((e) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ status, code });
});

test('no connection becomes an ApiError with status 0', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('failed'); }));
  await expect(createClient('http://x').health()).rejects.toMatchObject({ status: 0, code: 'network' });
});
