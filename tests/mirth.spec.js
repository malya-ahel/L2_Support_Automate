// Mirth Connect synthetic health check.
//  1) API check: log in, read channel states.
//  2) UI check: open the web dashboard, log in like a user, confirm it shows the same channels.
// Only test names / channel counts go to Teams. Screenshots stay on this machine.
const { test, expect, request } = require('@playwright/test');

const BASE = process.env.MIRTH_BASE || 'https://127.0.0.1:8443';
const API = `${BASE}/api`;
// Address of the web dashboard page. Confirm it in your browser and override if different.
const LOGIN_URL = process.env.MIRTH_LOGIN_URL || `${BASE}/webadmin/Index.action`;
const UI_URL = process.env.MIRTH_UI_URL || `${BASE}/webadmin/DashboardStatistics.action`;
const USER = process.env.MIRTH_USER;
const PASS = process.env.MIRTH_PASS;
const HOOK = process.env.TEAMS_WEBHOOK;
const HEADERS = { Accept: 'application/json', 'X-Requested-With': 'OpenAPI' };

const asList = (x) => (Array.isArray(x) ? x : x == null ? [] : [x]);

async function apiChannels() {
  if (!USER || !PASS) throw new Error('Set MIRTH_USER and MIRTH_PASS');
  const ctx = await request.newContext({ ignoreHTTPSErrors: true, extraHTTPHeaders: HEADERS });
  const login = await ctx.post(`${API}/users/_login`, { form: { username: USER, password: PASS } });
  expect(login.ok(), 'API login HTTP status').toBeTruthy();
  expect(await login.text(), 'API login result').toContain('SUCCESS');
  const res = await ctx.get(`${API}/channels/statuses`);
  expect(res.ok(), 'channel statuses HTTP status').toBeTruthy();
  const body = await res.json();
  await ctx.dispose();
  return asList(body?.list?.dashboardStatus).map((s) => ({ name: s.name, state: s.state }));
}

async function notifyTeams(title, lines) {
  if (!HOOK) return console.log(`[no TEAMS_WEBHOOK] ${title}: ${lines.join(' | ')}`);
  const card = {
    type: 'message',
    attachments: [{
      contentType: 'application/vnd.microsoft.card.adaptive',
      content: {
        $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
        type: 'AdaptiveCard', version: '1.4',
        body: [
          { type: 'TextBlock', text: title, weight: 'Bolder', color: 'Attention', wrap: true },
          ...lines.map((text) => ({ type: 'TextBlock', text, wrap: true })),
        ],
      },
    }],
  };
  await fetch(HOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(card) });
}

// Alert on final failure only (after retries). Message holds the test name, never page content.
test.afterEach(async ({}, testInfo) => {
  const failed = testInfo.status !== testInfo.expectedStatus;
  const finalAttempt = testInfo.retry >= testInfo.project.retries;
  if (failed && finalAttempt) {
    await notifyTeams('Mirth health check failed', [`Test: ${testInfo.title}`, 'Screenshot saved locally on the monitor host.']);
  }
});

test('API: login works and every channel is STARTED', async () => {
  const channels = await apiChannels();
  expect(channels.length, 'number of channels returned').toBeGreaterThan(0);
  const notStarted = channels.filter((c) => c.state !== 'STARTED').map((c) => `${c.name}=${c.state}`);
  expect(notStarted, `channels not started: ${notStarted.join(', ')}`).toEqual([]);
});

test('UI: dashboard login works and lists the same channels as the API', async ({ page }) => {
  const channels = await apiChannels();

  // 1) Web Dashboard sign-in page (recorded: /webadmin/Index.action)
  await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Username').or(page.locator('input[name*="user" i]')).first().fill(USER);
  await page.locator('input[type="password"]').first().fill(PASS);
  await page.getByRole('button', { name: /^sign in$/i })
    .or(page.locator('input[type="submit"], button[type="submit"]')).first().click();
  await page.waitForLoadState('networkidle');

  try {
    // 2) Still on the sign-in form with an error = credentials rejected by the dashboard
    const stillOnLogin = (await page.locator('input[type="password"]').count()) > 0;
    expect(stillOnLogin, 'dashboard sign-in was rejected (still on sign-in page)').toBeFalsy();

    // 3) Open the statistics page; the "Error connecting to Server" banner means not authenticated
    await page.goto(UI_URL, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Error connecting to Server'), 'dashboard not authenticated')
      .toBeHidden({ timeout: 15_000 });

    // 4) Every channel the API reports must appear in the dashboard table
    for (const c of channels) {
      await expect(page.locator('body'), `dashboard should list channel ${c.name}`)
        .toContainText(c.name, { timeout: 15_000 });
    }
  } finally {
    // Sign out so hourly runs don't pile up open sessions
    await page.getByText('Logout', { exact: true }).click({ timeout: 3_000 }).catch(() => {});
  }
});
