const { test, expect } = require('@playwright/test');

const LOGIN_URL =
  process.env.ITSM_URL ||
  'https://itsmhd.apollohospitals.com/SapphireIMS/LoginPage.do';
const USERNAME = process.env.ITSM_USER || '1023992';
const PASSWORD = process.env.ITSM_PASS;
const CONFIRM_RESOLVE = process.env.CONFIRM_RESOLVE === 'yes';
const DRY_RUN = !CONFIRM_RESOLVE;

// Ticket format: SR-10-26-19426
const TICKET_RE = /SR-\d{2}-\d{2}-\d{5}/i;

// The Resolved option in the "Submit as:" dropdown
const RESOLVED_LINK = 'a.changeMulltiState[title="Resolved"][data-stateid="54"]';

test.describe.configure({ mode: 'serial' });

/** True only for a real "Violated" SLA, not "Not Violated". */
function isViolated(text) {
  return /\bviolated\b/i.test(text.replace(/not\s+violated/gi, ''));
}

/**
 * Finds one entry per ticket in the list, in whichever frame holds it.
 * Each entry is limited to that ticket's row.
 */
async function getTicketRows(page) {
  for (const frame of page.frames()) {
    const texts = await frame.evaluate((reSrc) => {
      const norm = s => (s || '').replace(/[\u2010-\u2015\u2212]/g, '-');
      const countIn = el => (norm(el.textContent).match(new RegExp(reSrc, 'gi')) || []).length;

      document.querySelectorAll('[data-qa-row]')
        .forEach(e => e.removeAttribute('data-qa-row'));

      const results = [];
      const seen = new Set();

      document.querySelectorAll('body *').forEach(el => {
        if (!new RegExp(reSrc, 'i').test(norm(el.textContent))) return;
        if (Array.from(el.children).some(c => countIn(c) > 0)) return;

        let row = el;
        while (row.parentElement && countIn(row.parentElement) === 1) {
          row = row.parentElement;
        }
        if (seen.has(row) || row.getClientRects().length === 0) return;

        seen.add(row);
        const ticketNo = (norm(el.textContent).match(new RegExp(reSrc, 'i')) || [])[0];
        row.setAttribute('data-qa-row', String(results.length));
        results.push({
          ticketNo,
          text: norm(row.textContent).replace(/\s+/g, ' ').trim().slice(0, 3000)
        });
      });

      return results;
    }, TICKET_RE.source).catch(() => []);

    if (texts.length) {
      const marked = frame.locator('[data-qa-row]');
      return {
        frame,
        rows: texts.map((t, i) => ({
          ticketNo: t.ticketNo,
          text: t.text,
          violated: isViolated(t.text),
          locator: marked.nth(i)
        }))
      };
    }
  }
  return null;
}

/**
 * On the list: click the down arrow of the row's "Submit as:" dropdown,
 * click the Resolved link, type "Resolved" in the comment box, then click Confirm.
 * In dry-run mode it stops once the Resolved link is visible.
 */
async function resolveFromList(page, scope, row) {
  // 1. Find the row's "Submit as:" text and its enclosing button
  const submitText = row.locator.getByText(/^\s*Submit as:/i)
    .filter({ visible: true })
    .first();
  await submitText.waitFor({ state: 'visible', timeout: 10000 });

  const submitBtn = submitText.locator(
    'xpath=ancestor-or-self::*[self::button or @role="button" or contains(@class,"dropdown") or contains(@class,"btn")][1]'
  );
  const target = (await submitBtn.count()) ? submitBtn : submitText;

  // 2. Click the down arrow (about 8px in from the right edge of the button)
  const box = await target.boundingBox();
  if (box) {
    await page.mouse.click(box.x + box.width - 8, box.y + box.height / 2);
  } else {
    await target.click();
  }

  // 3. Wait for the Resolved link in the opened dropdown
  const resolvedLink = scope.locator(RESOLVED_LINK)
    .filter({ visible: true })
    .first();
  await resolvedLink.waitFor({ state: 'visible', timeout: 10000 });

  if (DRY_RUN) {
    console.log(`${row.ticketNo}: Resolved link located. Not clicked because CONFIRM_RESOLVE is not "yes".`);
    await page.keyboard.press('Escape').catch(() => {});
    return false;
  }

  // 4. Click Resolved
  await resolvedLink.click();

  // 5. Type "Resolved" in the comment box
  const comment = scope.locator('textarea:visible').last();
  await comment.waitFor({ state: 'visible', timeout: 10000 });
  await comment.fill('Resolved');

  // 6. Click Confirm
  const confirmBtn = scope.getByRole('button', { name: /^confirm$/i })
    .or(scope.getByText(/^\s*Confirm\s*$/i))
    .filter({ visible: true })
    .first();
  await confirmBtn.waitFor({ state: 'visible', timeout: 10000 });
  await confirmBtn.click();

  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(3000);
  console.log(`${row.ticketNo} resolved with comment "Resolved"`);
  return true;
}

test('Resolve violated SLA ticket and a random non-violated ticket', async ({ page }) => {
  test.setTimeout(240000);
  if (!PASSWORD) throw new Error('Please set the ITSM_PASS environment variable');

  // 1. Login
  await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });
  await page.locator('#userName').fill(USERNAME);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#loginId').click();

  

  // 4. Hover the left panel, then Processes -> IT Helpdesk
  await page.mouse.move(5, 300);
  const processes = page.getByText(/^\s*Processes\s*$/i)
    .filter({ visible: true })
    .first();
  await processes.waitFor({ state: 'visible', timeout: 30000 });
  await processes.hover();
  await processes.click();

  const helpdesk = page.getByText(/^\s*IT\s*Helpdesk\s*$/i)
    .filter({ visible: true })
    .first();
  await helpdesk.waitFor({ state: 'visible', timeout: 15000 });
  await helpdesk.click();

  // 5. Select "My Open Request" from the Applied Filter dropdown
  const openOption = page.getByText(/My\s*Open\s*Request/i)
    .filter({ visible: true })
    .first();

  if (!(await openOption.isVisible().catch(() => false))) {
    const currentFilter = page.locator('#configuredFiltersList .filterGroupTitle')
      .filter({ hasText: /My\s*Resolved\s*Request/i })
      .filter({ visible: true })
      .first();

    await currentFilter.waitFor({ state: 'visible', timeout: 20000 });
    await currentFilter.click();
    await openOption.waitFor({ state: 'visible', timeout: 10000 });
  }

  await openOption.click();
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(3000);

  // 6. Read the ticket list
  let found = await getTicketRows(page);
  if (!found || found.rows.length === 0) {
    await page.screenshot({ path: 'no-rows.png', fullPage: true });
    throw new Error(
      `No ticket rows found in My Open Request. URL: ${page.url()}. Screenshot saved to no-rows.png.`
    );
  }
  console.log(`Found ${found.rows.length} ticket(s) in My Open Request.`);

  // 7. Resolve the first violated ticket (if any)
  const violated = found.rows.find(r => r.violated);
  if (violated) {
    console.log(`Violated ticket ${violated.ticketNo}`);
    await resolveFromList(page, found.frame, violated);

    // Refresh the list, since it may have changed
    await openOption.click().catch(() => {});
    await page.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(3000);
    found = await getTicketRows(page);
  } else {
    console.log('No violated SLA tickets.');
  }

  // 8. Pick a RANDOM ticket whose SLA is NOT violated and resolve it
  const nonViolated = (found?.rows ?? []).filter(r => !r.violated);
  if (nonViolated.length === 0) {
    throw new Error('No non-violated tickets available to resolve.');
  }

  const index = Math.floor(Math.random() * nonViolated.length);
  const pick = nonViolated[index];
  console.log(`Random non-violated ticket ${pick.ticketNo} (${index + 1} of ${nonViolated.length})`);

  await resolveFromList(page, found.frame, pick);
});