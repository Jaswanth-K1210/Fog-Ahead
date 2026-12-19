import { BANDS, type Band, type Point } from '@fogahead/shared';
import { replayFixture } from '@fogahead/shared/replay';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { checkTrip, OPENING_TRIP } from './api';
import App from './App';
import { daysInWords } from './Commutes';
import { BAND_ICONS } from './icons';
import { advice, coldest, duration, milestones, stretches, timeOn } from './trip';

const point = (km: number, band: Band, visibility_m: number | null, feels_like_c: number | null = null): Point =>
  ({ km, band, visibility_m, feels_like_c, temp_c: null, wind_kmh: null, eta: '2025-12-30T06:00:00+05:30' });

test('opens on the replay, with its label, source and best time', () => {
  const html = renderToStaticMarkup(<App />);
  expect(html).toContain('Greater Noida to Agra by car');
  expect(html).toContain('Replay of an archived forecast');
  expect(html).toContain(replayFixture.forecast.source);
  expect(html).toContain('Leave at 10:00');
  expect(html).toContain('4 hours later than leaving at 06:00');
  expect(html).not.toMatch(/\bsafe/i);
});

test('every band is drawn with the icon that the shared package names', () => {
  for (const [band, Icon] of Object.entries(BAND_ICONS))
    expect(renderToStaticMarkup(<Icon />)).toContain(`lucide-${BANDS[band as Band].icon}`);
});

test('a stretch is as bad as its worse end, and missing data is never clear', () => {
  const s = stretches([
    point(0, 'clear', 5000), point(5, 'clear', 4000), point(10, 'no_forecast', null),
    point(15, 'dense', 100), point(20, 'dense', 60), point(25, 'clear', 2000),
  ]);
  expect(s.map((x) => [x.band, x.from.km, x.to.km, x.lowest_m, x.gap])).toEqual([
    ['clear', 0, 5, 4000, false],
    ['no_forecast', 5, 10, 4000, true],
    ['dense', 10, 25, 60, true],
  ]);
});

test('the stretches agree with fog_km for every departure of the replay', () => {
  for (const o of replayFixture.options) {
    const km = stretches(o.points).filter((s) => s.band.endsWith('dense')).reduce((sum, s) => sum + s.to.km - s.from.km, 0);
    expect(km).toBeCloseTo(o.fog_km, 5);
  }
});

test('a long route gets at most five milestones, with both ends', () => {
  const points = Array.from({ length: 101 }, (_, i) => point(i * 5, 'clear', 2000));
  expect(milestones(points).map((p) => p.km)).toEqual([0, 125, 250, 375, 500]);
});

test('advice covers no best time, the first departure and fog at every time', () => {
  const first = replayFixture.options[0];
  expect(advice({ ...replayFixture, best_leave: null }).title).toBe('No best time to leave');
  expect(advice({ ...replayFixture, best_leave: first }).detail).toContain('No later departure with a full forecast has less');
  expect(advice({ ...replayFixture, best_leave: { ...first, fog_km: 0 } }).detail).toBe('No dense fog expected on the way. You arrive at 08:12.');
});

test('durations, other days and the coldest point', () => {
  expect([duration(1_800_000), duration(5_400_000), duration(3_660_000)]).toEqual(['30 minutes', '1 hour 30 minutes', '1 hour 1 minute']);
  expect(timeOn('2025-12-31T00:40:00+05:30', '2025-12-30T23:00:00+05:30')).toBe('00:40 on 31 Dec 2025');
  expect(coldest([point(0, 'clear', 1, 4), point(5, 'clear', 1, null), point(10, 'clear', 1, 0)])?.km).toBe(10);
  expect(coldest([point(0, 'clear', 1)])).toBeNull();
});

test('without a server only the bundled replay is answered', async () => {
  expect(await checkTrip(OPENING_TRIP, '')).toBe(replayFixture);
  await expect(checkTrip({ ...OPENING_TRIP, mode: 'two_wheeler' }, '')).rejects.toMatchObject({ code: 'no_server' });
});

test('days are read out in week order', () => {
  expect(daysInWords(['fri', 'mon', 'tue', 'wed', 'thu'])).toBe('Monday to Friday');
  expect(daysInWords(['sun', 'mon'])).toBe('Monday, Sunday');
  expect(daysInWords(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])).toBe('every day');
});
