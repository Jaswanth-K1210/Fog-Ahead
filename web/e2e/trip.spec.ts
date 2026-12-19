import { readFileSync } from 'node:fs';
import type { CheckResult } from '@fogahead/shared';
import { expect, type Page, test } from '@playwright/test';

const replay = (): CheckResult =>
  JSON.parse(readFileSync(new URL('../../packages/shared/fixtures/replay-2025-12-30.json', import.meta.url), 'utf8'));
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

/** Answers POST /check and returns the request bodies that were sent. */
async function answer(page: Page, status: number, body: unknown) {
  const sent: unknown[] = [];
  await page.route('http://api.test/check', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    sent.push(route.request().postDataJSON());
    await route.fulfill({ status, json: body, headers: cors });
  });
  return sent;
}

const stretches = (page: Page) => page.getByRole('list', { name: /^The road if you leave/ }).getByRole('listitem');
const road = (page: Page) =>
  page.getByTestId('road').locator('[data-band]').evaluateAll((parts) => parts.map((p) => p.getAttribute('data-band')));

test('moving the replay from 06:00 to 10:00 takes the road from fog to clear', async ({ page }) => {
  const sent = await answer(page, 200, replay());
  await page.goto('/');
  await page.getByRole('button', { name: 'Check this trip' }).click();
  await expect(page.getByRole('heading', { name: /Greater Noida to Agra by car/ })).toBeFocused();
  expect(sent).toEqual([{
    from: 'Greater Noida', to: 'Agra', mode: 'car',
    replay_date: '2025-12-30', depart: '2025-12-30T06:00:00+05:30', window_hours: 5,
  }]);

  const slider = page.getByRole('slider');
  await expect(slider).toHaveAttribute('aria-valuetext', '06:00, 162 km in dense fog');
  await expect(stretches(page)).toHaveText([/Dense fog.*km 0 to 162.*06:00 to 08:12.*60 m/]);
  expect(new Set(await road(page))).toEqual(new Set(['dense']));

  await slider.focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', '09:00, 150 km in dense fog');
  // Leaving at 9 does not help: only two short gaps open up.
  expect((await road(page)).filter((band) => band !== 'dense')).toHaveLength(3);

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', '10:00, No dense fog expected');
  await expect(page.getByTestId('summary')).toHaveText('No dense fog expected, arriving at 12:12');
  // One point still has 440 m, so a short part of the road is moderate fog.
  await expect(stretches(page)).toHaveText([/^Clear.*km 0 to 65/, /^Moderate fog.*km 65 to 75.*440 m/, /^Clear.*km 75 to 162/]);
  expect(new Set(await road(page))).toEqual(new Set(['clear', 'moderate']));

  await expect(page.getByTestId('advice')).toContainText('Leave at 10:00');
  await expect(page.getByTestId('advice')).toContainText('4 hours later than leaving at 06:00');
  await expect(page.getByTestId('source').first()).toContainText('Replay of an archived forecast for 30 Dec 2025');
  expect(await page.locator('body').innerText()).not.toMatch(/\bsafe/i);
});

test('a live two-wheeler trip shows feels-like cold, missing data and the forecast time', async ({ page }) => {
  // Made-up weather for this test only.
  const r = replay();
  r.mode = 'two_wheeler';
  r.forecast = { source: 'Test source', made_at: '2026-01-05T05:58:00+05:30', replay: false };
  Object.assign(r.options[0], { fog_km: 98, unknown_km: 53 });
  Object.assign(r.options[0].points[0], { temp_c: 7.6, wind_kmh: 4.6, feels_like_c: 2.5 });
  Object.assign(r.options[0].points.at(-1)!, { visibility_m: null, band: 'no_forecast' });
  const sent = await answer(page, 200, r);

  await page.goto('/');
  await page.getByText('Two-wheeler', { exact: true }).click();
  await page.getByLabel('Live, leaving from now').check();
  await expect(page.getByText('You changed the trip.')).toBeVisible();
  await page.getByRole('button', { name: 'Check this trip' }).click();

  await expect(page.getByText('Coldest on the ride: feels like 2.5 °C at 0 km, 06:00. The air is 7.6 °C.')).toBeVisible();
  expect(sent).toEqual([{ from: 'Greater Noida', to: 'Agra', mode: 'two_wheeler' }]);
  await expect(page.getByTestId('summary')).toContainText('98 km in dense fog, 53 km with no forecast');
  await expect(page.getByTestId('source')).toContainText('Live forecast');
  await expect(page.getByTestId('source')).toContainText('Fetched at 05:58, 5 Jan 2026');
  await page.getByText('Forecast at each point of the route').click();
  await expect(page.getByRole('row').last()).toContainText('No forecast');
});

test('a failed check shows the reason instead of an old road, and can be tried again', async ({ page }) => {
  await answer(page, 502, { error: { code: 'upstream', message: 'The weather service did not answer.' } });
  await page.goto('/');
  const check = page.getByRole('button', { name: 'Check this trip' });
  await check.click();
  await expect(page.getByRole('alert')).toHaveText('The weather service did not answer.');
  await expect(page.getByRole('slider')).toHaveCount(0);
  await page.unrouteAll();
  await answer(page, 200, replay());
  await check.click();
  await expect(page.getByRole('slider')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

for (const width of [320, 375, 1440]) {
  test(`nothing runs off the page at ${width} px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: info.outputPath('0600.png'), fullPage: true });
    await page.getByRole('button', { name: 'Show 10:00 on the road' }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: info.outputPath('1000.png'), fullPage: true });
  });
}
