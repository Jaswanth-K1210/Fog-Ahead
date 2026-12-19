// The whole product on this laptop: node scripts/integration.mjs
// Starts the real backend (fake AWS, fake Telegram, fake Bedrock), the built website and the web build of the app.
// Runs every trip three times through the screens, compares the rounds and writes screenshots to docs/screens.
// Needs .venv and node_modules (scripts/check.py makes them) and the internet, for Open-Meteo.
import { chromium } from '@playwright/test';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join } from 'node:path';

process.chdir(join(import.meta.dirname, '..'));
const ROUNDS = 3;
const SCREENS = 'docs/screens';
const PY = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';
const LAN = Object.entries(networkInterfaces()).filter(([name]) => !/^(vEthernet|docker|br-|utun)/i.test(name))
  .flatMap(([, all]) => all).find((a) => a.family === 'IPv4' && !a.internal)?.address ?? '127.0.0.1';
const LIVE = `http://${LAN}:8787`;   // the address a phone would use
const STOPPED = 'http://127.0.0.1:8788'; // the clock stands at 30 December 2025, 06:15
const secret = randomBytes(16).toString('hex');
const started = [];
const expectThat = (ok, what) => { if (!ok) throw new Error(what); };

function backend(...args) {
  const child = spawn(PY, ['scripts/local.py', ...args], {
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1', FOGAHEAD_TELEGRAM_SECRET: secret },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  started.push(() => child.kill());
  const server = { log: '' };
  child.stdout.setEncoding('utf8').on('data', (text) => { server.log += text; });
  return server;
}

async function until(what, seconds, ready) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) {
    const got = await ready();
    if (got) return got;
  }
  throw new Error(`waited ${seconds} s for ${what}`);
}

/** Serves a built single-page site. Any unknown path gets index.html. */
async function serve(folder, port) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json' };
  const server = createServer((req, res) => {
    const path = join(folder, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const file = extname(path) && existsSync(path) ? path : join(folder, 'index.html');
    res.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream');
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  started.push(() => server.close());
  return `http://localhost:${port}`;
}

function build(what, cwd, args, env) {
  const done = spawnSync(process.execPath, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8' });
  expectThat(done.status === 0, `${what} did not build:\n${done.stdout}${done.stderr}`);
}

async function call(base, method, path, body, headers = {}) {
  const res = await fetch(base + path, { method, body: body && JSON.stringify(body), headers });
  const text = await res.text();
  expectThat(res.ok, `${method} ${path} gave ${res.status}: ${text}`);
  return text && JSON.parse(text);
}

const telegramStart = (base, id, chat, code) =>
  call(base, 'POST', '/telegram', { update_id: id, message: { chat: { id: chat }, text: `/start ${code}` } },
    { 'x-telegram-bot-api-secret-token': secret });
const at = (r, time) => r.options.find((o) => o.depart.includes(`T${time}`));

/** Every answer must reach the screen: the numbers come from the response, the words from the page. */
async function checkOnPage(page, click) {
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/check') && r.request().method() === 'POST', { timeout: 40_000 }), click()]);
  expectThat(response.ok(), `/check gave ${response.status()}: ${await response.text()}`);
  return response.json();
}
const brief = (r) => ({
  route: r.route.name, km: r.route.km, approximate: r.route.approximate, replay: r.forecast.replay, source: r.forecast.source,
  fog_km: r.fog_km, unknown_km: r.unknown_km,
});
async function noUnsafeWords(page) {
  expectThat(!/\bsafe\b/i.test(await page.locator('body').innerText()), 'the page says "safe"');
}

async function website(context, url, round, shots) {
  const out = {};
  const page = await context.newPage();
  await page.goto(url);
  const submit = () => page.getByRole('button', { name: 'Check this trip' }).click();
  const explained = () => page.getByTestId('explanation').getByText('[Local fake of Bedrock]').waitFor();

  let r = await checkOnPage(page, submit);
  await page.getByRole('heading', { name: /Greater Noida to Agra by car/ }).waitFor();
  await explained();
  const slider = page.getByRole('slider');
  const says = [];
  await slider.focus();
  for (const steps of [0, 6, 2]) { // 06:00, 09:00, 10:00
    for (let i = 0; i < steps; i++) await page.keyboard.press('ArrowRight');
    says.push(await slider.getAttribute('aria-valuetext'));
  }
  out.replay = { ...brief(r), fog: Object.fromEntries(['06:00', '09:00', '10:00'].map((t) => [t, at(r, t).fog_km])), slider: says, best: r.best_leave.depart };
  expectThat(out.replay.fog['06:00'] > 0 && out.replay.fog['09:00'] > 0 && out.replay.fog['10:00'] === 0, 'the replay tells another story');
  await noUnsafeWords(page);
  if (shots) await shots(page, 'web-replay', () => page.evaluate(() => document.fonts.ready));

  await page.getByLabel('Live, leaving from now').check();
  r = await checkOnPage(page, submit);
  await page.getByTestId('source').first().getByText('Live forecast').waitFor();
  expectThat(r.forecast.made_at && !r.forecast.replay, 'the live answer has no forecast time');
  out.live = brief(r);
  await explained();
  if (shots) await shots(page, 'web-live');

  await page.getByLabel('From').first().fill('Noida Sector 18');
  await page.getByLabel('To', { exact: true }).first().fill('Connaught Place');
  await page.getByText('Two-wheeler', { exact: true }).first().click();
  r = await checkOnPage(page, submit);
  await page.getByText(/Coldest on the ride: feels like/).waitFor();
  out.two_wheeler = brief(r);
  expectThat(await page.locator('.stone').last().isVisible(), 'the end of the road has no kilometre stone on a phone');
  await explained();
  if (shots) await shots(page, 'web-two-wheeler');

  await page.getByRole('link', { name: 'Saved commutes' }).click();
  const form = page.getByRole('form', { name: 'Save a commute' });
  await form.getByLabel('From').fill('Greater Noida');
  await form.getByLabel('To', { exact: true }).fill('Agra');
  await form.getByRole('button', { name: 'Save commute' }).click();
  const code = await until('the Telegram code', 10, async () => (await page.locator('body').innerText()).match(/\/start ([A-Z0-9]{12})/)?.[1]);
  if (shots) await shots(page, 'web-commutes');
  await telegramStart(LIVE, round, 100 + round, code);
  await page.getByRole('button', { name: 'Check the connection' }).click();
  await page.getByText('Telegram connected.').waitFor();
  page.on('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete Greater Noida to Agra' }).click();
  await page.getByText('Commute deleted.').waitFor();
  out.commute = 'saved, connected to Telegram, deleted';
  await page.close();
  return out;
}

async function app(context, url, round, shots) {
  const out = {};
  const page = await context.newPage();
  await page.goto(url);
  const button = (name) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
  let r = await checkOnPage(page, () => button('Replay 30 Dec 2025, Greater Noida to Agra').click());
  await page.getByText(/^Leaving at 06:00, arriving at/).waitFor();
  await page.getByText(/\[Local fake of Bedrock\]/).waitFor();
  if (shots) await shots(page, 'app-replay-0600');
  await button(/^Show the .* trip$/).click();
  out.replay = { ...brief(r), best: await page.getByText(/^Leaving at 10:00, arriving at/).innerText() };
  await noUnsafeWords(page);
  if (shots) await shots(page, 'app-replay-1000');

  await button('Save this commute').click();
  await page.getByText('Usual leave time').or(page.getByLabel('Usual leave time')).first().waitFor();
  if (shots) await shots(page, 'app-save');
  await button('Save commute').click();
  await page.getByRole('button', { name: /^Delete Greater Noida to Agra/ }).filter({ visible: true }).waitFor();
  if (shots) await shots(page, 'app-commutes');
  const remove = page.getByRole('button', { name: /^Delete Greater Noida to Agra/ }).filter({ visible: true });
  await remove.click();
  await remove.first().click();
  await remove.waitFor({ state: 'detached' });
  out.commute = 'saved and deleted';

  await page.goto(url);
  await page.getByLabel('From').fill('Noida Sector 18');
  await page.getByLabel('To', { exact: true }).fill('Connaught Place');
  await page.getByRole('radio', { name: 'Two-wheeler' }).click();
  r = await checkOnPage(page, () => button('Check the fog').click());
  await page.getByText('Cold while riding').waitFor();
  out.two_wheeler = brief(r);
  if (shots) await shots(page, 'app-two-wheeler');
  await page.close();
  return out;
}

/** A commute 45 minutes before its leave time, on a morning that had fog. The alert job runs every minute. */
async function alert(server, round) {
  const key = { 'x-fogahead-key': randomBytes(32).toString('hex') };
  const made = await call(STOPPED, 'POST', '/commutes',
    { from: 'Greater Noida', to: 'Agra', mode: 'car', leave_time: '07:00', days: ['tue'], language: round % 2 ? 'en' : 'hi' }, key);
  const chat = 500 + round;
  await telegramStart(STOPPED, round, chat, made.telegram.code);
  const title = `[fake Telegram] to chat ${chat}: ${round % 2 ? 'Fog expected' : 'कोहरे का अनुमान'}`;
  const text = await until('the alert', 75, () => {
    const from = server.log.indexOf(title);
    const lines = from < 0 ? [] : server.log.slice(from).split(/\r?\n/);
    return lines.length > 2 && lines.slice(0, 2).join('\n');
  });
  await call(STOPPED, 'DELETE', `/commutes/${made.id}`, undefined, key);
  console.log(text);
  return { sent: true, km: text.match(/[\d.]+(?= km| किमी)/)[0] };
}

async function main() {
  mkdirSync(SCREENS, { recursive: true });
  console.log(`Live backend on ${LIVE}, replay-clock backend on ${STOPPED}`);
  backend('--host', LAN);
  const stopped = backend('--port', '8788', '--clock', '2025-12-30T06:15');
  build('website', 'web', ['../node_modules/vite/bin/vite.js', 'build', '--outDir', '../.tmp/integration-web', '--emptyOutDir'], { VITE_API_URL: LIVE });
  build('app', 'mobile', ['../node_modules/expo/bin/cli', 'export', '--platform', 'web', '--clear', '--output-dir', '../.tmp/integration-app'], { FOGAHEAD_API_URL: LIVE });
  const webUrl = await serve('.tmp/integration-web', 4320);
  const appUrl = await serve('.tmp/integration-app', 4321);
  for (const base of [LIVE, STOPPED]) await until(base, 60, () => fetch(`${base}/health`).then((r) => r.ok, () => false));

  const browser = await chromium.launch();
  started.push(() => browser.close());
  const shotsAt = (widths, height) => async (page, name, before) => {
    for (const width of widths) {
      await page.setViewportSize({ width, height });
      await before?.();
      await page.waitForTimeout(400);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      expectThat(wide <= width, `${name} is ${wide} px wide at ${width} px`);
      await page.screenshot({ path: `${SCREENS}/${name}-${width}.png`, fullPage: true });
    }
  };
  const rounds = [];
  for (let round = 1; round <= ROUNDS; round++) {
    console.log(`\n== round ${round}`);
    const problems = [];
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, timezoneId: 'Asia/Kolkata' });
    context.setDefaultTimeout(20_000);
    context.on('weberror', (e) => problems.push(e.error().message));
    context.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
    const result = {
      website: await website(context, webUrl, round, round === 1 && shotsAt([1440, 375], 900)),
      app: await app(context, appUrl, 50 + round, round === 1 && shotsAt([375], 812)),
      alert: await alert(stopped, round),
    };
    await context.close();
    expectThat(!problems.length, `errors in the browser:\n${problems.join('\n')}`);
    console.log(JSON.stringify(result, null, 1));
    rounds.push(JSON.stringify(result));
  }
  expectThat(new Set(rounds).size === 1, 'the rounds differ');
  console.log(`\nALL ${ROUNDS} ROUNDS GAVE THE SAME RESULT`);
}

try {
  await main();
} catch (error) {
  console.error(`FAILED: ${error.message}`);
  process.exitCode = 1;
} finally {
  for (const stop of started.reverse()) await stop();
}
