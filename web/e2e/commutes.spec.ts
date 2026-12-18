import { readFileSync } from 'node:fs';
import type { Commute, Explanation } from '@fogahead/shared';
import { expect, type Page, type Route, test } from '@playwright/test';

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const reply = (route: Route, status: number, json?: unknown) =>
  route.fulfill(json === undefined ? { status, headers: cors } : { status, json, headers: cors });
const failure = { error: { code: 'internal', message: 'The server had a fault.' } };

/** A small fake of the /commutes endpoints in CONTRACT.md. */
async function fakeCommutes(page: Page) {
  const api = { saved: [] as Commute[], keys: new Set<string | undefined>(), posted: [] as unknown[], failNext: false };
  await page.route('http://api.test/explain', (route) => reply(route, 500, failure));
  await page.route(/^http:\/\/api\.test\/commutes/, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return reply(route, 204);
    api.keys.add(request.headers()['x-fogahead-key']);
    if (api.failNext) {
      api.failNext = false;
      return reply(route, 500, failure);
    }
    if (request.method() === 'GET') return reply(route, 200, { commutes: api.saved });
    if (request.method() === 'DELETE') {
      api.saved = api.saved.filter((c) => !request.url().endsWith(`/${c.id}`));
      return reply(route, 204);
    }
    api.posted.push(request.postDataJSON());
    const id = `c_${api.posted.length}`;
    const commute: Commute = {
      ...request.postDataJSON(), id, created_at: '2026-12-18T20:00:00+05:30',
      telegram: { linked: false, code: `CODE${api.posted.length}`, url: `https://t.me/example_bot?start=CODE${api.posted.length}` },
    };
    api.saved.push(commute);
    return reply(route, 201, commute);
  });
  return api;
}

async function fillAndSave(page: Page) {
  const form = page.getByRole('form', { name: 'Save a commute' });
  await form.getByLabel('From').fill('Greater Noida');
  await form.getByLabel('To', { exact: true }).fill('Agra');
  await form.getByRole('button', { name: 'Save commute' }).click();
}
const saved = (page: Page) => page.getByRole('list', { name: 'Saved commutes' }).locator('> li');

test('saves a commute, shows it with its Telegram code, links it and deletes it', async ({ page }) => {
  const api = await fakeCommutes(page);
  await page.goto('/');
  await page.getByRole('link', { name: 'Saved commutes' }).click();
  await expect(page.getByText('None yet.')).toBeVisible();
  expect(api.keys.size).toBe(0);

  const form = page.getByRole('form', { name: 'Save a commute' });
  await form.getByText('Two-wheeler').click();
  await form.getByLabel('Leave at, India time').fill('06:30');
  await form.getByLabel('Friday').uncheck();
  await form.getByText('हिन्दी').click();
  await fillAndSave(page);

  await expect(saved(page)).toHaveCount(1);
  await expect(saved(page)).toContainText('Leaves at 06:30, Monday, Tuesday, Wednesday, Thursday, by two-wheeler. Messages in Hindi.');
  await expect(saved(page)).toContainText('/start CODE1');
  await expect(page.getByRole('heading', { name: 'Greater Noida to Agra', exact: true })).toBeFocused();
  await expect(page.getByRole('link', { name: 'Open the FogAhead bot in Telegram' })).toHaveAttribute('href', 'https://t.me/example_bot?start=CODE1');
  expect(api.posted).toEqual([{
    from: 'Greater Noida', to: 'Agra', mode: 'two_wheeler', leave_time: '06:30', days: ['mon', 'tue', 'wed', 'thu'], language: 'hi',
  }]);

  // The same key after a reload, so the commute is still there.
  await page.reload();
  await expect(saved(page)).toHaveCount(1);
  expect(api.keys.size).toBe(1);
  expect([...api.keys][0]).toMatch(/^[A-Za-z0-9_-]{32,128}$/);

  const check = page.getByRole('button', { name: 'Check the connection' });
  await check.click();
  await expect(page.getByText('Not connected yet.')).toBeVisible();
  api.saved[0].telegram = { linked: true, code: null, url: null };
  await check.click();
  await expect(page.getByText('Telegram connected.')).toBeVisible();
  await expect(page.getByText('/start')).toHaveCount(0);
  expect(await page.locator('body').innerText()).not.toMatch(/\bsafe/i);

  page.on('dialog', (dialog) => dialog.accept());
  api.failNext = true;
  await page.getByRole('button', { name: 'Delete Greater Noida to Agra' }).click();
  await expect(page.getByRole('alert')).toHaveText('Not deleted: The server had a fault.');
  await page.getByRole('button', { name: 'Delete Greater Noida to Agra' }).click();
  await expect(page.getByText('Commute deleted.')).toBeVisible();
  await expect(saved(page)).toHaveCount(0);
});

test('a failed save keeps what was typed, and a failed list can be loaded again', async ({ page }) => {
  const api = await fakeCommutes(page);
  await page.goto('/#/commutes');
  await expect(page.getByText('None yet.')).toBeVisible();
  api.failNext = true;
  await fillAndSave(page);
  await expect(page.getByRole('alert')).toHaveText('The server had a fault.');
  await expect(page.getByRole('form').getByLabel('From')).toHaveValue('Greater Noida');
  await page.getByRole('button', { name: 'Save commute' }).click();
  await expect(saved(page)).toHaveCount(1);
  await expect(page.getByRole('alert')).toHaveCount(0);

  // Development mode loads the list twice on arrival, so the fault stays until it is taken away.
  const broken = (route: Route) => reply(route, 500, failure);
  await page.route('http://api.test/commutes', broken);
  await page.reload();
  await expect(page.getByRole('alert')).toHaveText('The server had a fault.');
  await expect(page.getByText('None yet.')).toHaveCount(0);
  await page.unroute('http://api.test/commutes', broken);
  await page.getByRole('button', { name: 'Load saved commutes again' }).click();
  await expect(saved(page)).toHaveCount(1);
});

test('a save whose answer is lost shows the list again instead of inviting a second copy', async ({ page }) => {
  const api = await fakeCommutes(page);
  await page.goto('/#/commutes');
  await expect(page.getByText('None yet.')).toBeVisible();
  await page.route('http://api.test/commutes', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    api.saved.push({
      ...route.request().postDataJSON(), id: 'c_lost', created_at: '2026-12-18T20:00:00+05:30',
      telegram: { linked: false, code: 'LOST', url: null },
    });
    await route.abort();
  });
  await fillAndSave(page);
  await expect(page.getByRole('alert')).toContainText('It may have been saved already');
  await expect(saved(page)).toHaveCount(1);
  await expect(saved(page)).toContainText('This server has no link to it yet.');
});

test('a slow list, save and explanation say so', async ({ page }) => {
  await fakeCommutes(page);
  await page.clock.install();
  // Never answered.
  await page.route('http://api.test/**', () => {});
  await page.addInitScript(() => localStorage.setItem('fogahead-key', 'k'.repeat(32)));
  await page.goto('/');
  await expect(page.getByText('Writing the explanation.')).toBeVisible();
  await page.clock.runFor(6100);
  await expect(page.getByText('Still writing the explanation.')).toBeVisible();

  await page.getByRole('link', { name: 'Saved commutes' }).click();
  await expect(page.getByText('Loading your saved commutes.')).toBeVisible();
  await fillAndSave(page);
  await expect(page.getByText('Saving the commute.')).toBeVisible();
  await page.clock.runFor(6100);
  await expect(page.getByText('Still loading.')).toBeVisible();
  await expect(page.getByText('Still saving.')).toBeVisible();
});

test('explains the result in English and Hindi, says who worded it, and can be tried again', async ({ page }, info) => {
  // Test texts only. The real ones come from the server.
  const texts: Record<string, Explanation> = {
    en: { text: 'Leave at 10:00 to miss the dense fog.', language: 'en', source: 'bedrock' },
    hi: { text: '10:00 बजे निकलें।', language: 'hi', source: 'template' },
  };
  let up = false;
  const asked: { result: { options: object[] }; language: string }[] = [];
  await page.route('http://api.test/explain', (route) => {
    if (route.request().method() === 'OPTIONS') return reply(route, 204);
    asked.push(route.request().postDataJSON());
    return up ? reply(route, 200, texts[asked.at(-1)!.language]) : reply(route, 500, failure);
  });
  await page.goto('/');
  const box = page.getByTestId('explanation');
  await expect(box).toContainText('No explanation: The server had a fault. The answer above does not depend on it.');
  await expect(page.getByTestId('advice')).toContainText('Leave at 10:00');

  up = true;
  await box.getByRole('button', { name: 'Try the explanation again' }).click();
  await expect(box).toContainText(texts.en.text);
  await expect(box).toContainText('Worded by AI (Amazon Bedrock)');

  await box.getByText('हिन्दी').click();
  await expect(box.locator('p[lang=hi]')).toHaveText(texts.hi.text);
  await expect(box).toContainText('Standard wording, because the AI explanation is not available now.');
  await box.screenshot({ path: info.outputPath('explanation.png') });
  const count = asked.length;
  await box.getByText('English').click();
  await expect(box).toContainText(texts.en.text);
  expect(asked).toHaveLength(count);

  const fixture = JSON.parse(readFileSync(new URL('../../packages/shared/fixtures/replay-2025-12-30.json', import.meta.url), 'utf8'));
  expect(asked[0].result).toMatchObject({ best_leave: fixture.best_leave, fog_km: fixture.fog_km });
  expect(asked[0].result.options[0]).not.toHaveProperty('points');
});

for (const width of [320, 375, 1440]) {
  test(`the commutes page fits at ${width} px`, async ({ page }, info) => {
    await fakeCommutes(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/#/commutes');
    await fillAndSave(page);
    await expect(saved(page)).toHaveCount(1);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: info.outputPath('commutes.png'), fullPage: true });
  });
}
