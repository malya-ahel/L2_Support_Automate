const { test, expect } = require('@playwright/test');
const fs = require('fs');

const LOGIN_URL =
  process.env.ITSM_URL ||
  'https://itsmhd.apollohospitals.com/SapphireIMS/LoginPage.do';
const USERNAME = process.env.ITSM_USER || '1236562';
const PASSWORD = process.env.ITSM_PASS;
const CONFIRM_RESOLVE = process.env.CONFIRM_RESOLVE === 'yes';
const DRY_RUN = !CONFIRM_RESOLVE;

// Safety cap: the most tickets one run will resolve
const MAX_RESOLVE = parseInt(process.env.MAX_RESOLVE || '50', 10);
// Reload the ITSM page after this many closes, to keep the browser responsive
const REFRESH_EVERY = parseInt(process.env.REFRESH_EVERY || '5', 10);

// A ticket is closed only if it is Violated AND both "Submitted" and "Last updated"
// are older than this many months.
const AGE_MONTHS = parseInt(process.env.AGE_MONTHS || '3', 10);

const CUTOFF = (() => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setMonth(d.getMonth() - AGE_MONTHS);
  return d;
})();

// Ticket formats include SR-10-26-19426 and INC-12-26-00577.
const TICKET_RE = /\b(?:SR|INC)-\d{2}-\d{2}-\d{5}\b/i;

// Text typed into the Comment area of the Resolved dialog
const COMMENT_TEXT = 'Issue Resolved';

// Violated SLA: reason form values
const VIOLATION_REASON = 'Other';
const VIOLATION_TEXT = 'Issue Resolved as per SLA';

// Form label of the reason field. The prompt text also contains "reason for violation",
// so elements containing "Please enter" are excluded wherever this is used.
const REASON_FIELD_LABEL_RE = /Reason for violation/i;
const PROMPT_TEXT_RE = /Please enter/i;

const STATUS_TRIGGER_RE = /Work in Progress/i;

// The Resolved option in the "Submit as:" dropdown
const RESOLVED_LINK = 'a.changeMulltiState[title="Resolved"][data-stateid="54"]';

// Serial, and no retries: a retry would repeat closes that already happened
test.describe.configure({ mode: 'serial', retries: 0 });

/** Thrown when a ticket can't be acted on (for example, no Submit control). The run continues. */
class SkipTicket extends Error {}

/** True only for a real "Violated" SLA; "Not Violated" rows are never selected. */
function isViolated(text) {
  return /\bviolated\b/i.test(text.replace(/not\s+violated/gi, ''));
}

const MONTH_INDEX = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

// A date as it may appear in a ticket row: 2026-09-08, 08/09/2026, 08-Sep-2026, Sep 08, 2026
const DATE_TOKEN = String.raw`(\d{4}[-\/]\d{1,2}[-\/]\d{1,2}|\d{1,2}[-\/]\d{1,2}[-\/]\d{4}|\d{1,2}[- ][A-Za-z]{3,9}[- ,]+\d{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})`;

// Labels in the ticket row. These match the expected UI wording; the dry run logs the
// dates it reads so they can be checked before any ticket is closed.
const SUBMITTED_RE = new RegExp(String.raw`Submitted(?:\s+(?:on|date|time))?\s*:?\s*` + DATE_TOKEN, 'i');
const UPDATED_RE = new RegExp(String.raw`(?:Last\s*Updated|Updated\s*(?:on|date|time)?|Last\s*Modified)\s*:?\s*` + DATE_TOKEN, 'i');

/** Converts a date from a ticket row to a local midnight Date, or null if it isn't recognised. */
function parseTicketDate(token) {
  if (!token) return null;
  const t = token.trim();
  let m;
  if ((m = t.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/))) {
    return new Date(+m[1], +m[2] - 1, +m[3]);
  }
  if ((m = t.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/))) {
    // Day first (dd/mm/yyyy), the usual order in India
    return new Date(+m[3], +m[2] - 1, +m[1]);
  }
  if ((m = t.match(/^(\d{1,2})[- ]([A-Za-z]{3,9})[- ,]+(\d{4})/))) {
    const mon = MONTH_INDEX[m[2].slice(0, 3).toLowerCase()];
    return mon === undefined ? null : new Date(+m[3], mon, +m[1]);
  }
  if ((m = t.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/))) {
    const mon = MONTH_INDEX[m[1].slice(0, 3).toLowerCase()];
    return mon === undefined ? null : new Date(+m[3], mon, +m[2]);
  }
  return null;
}

/** Formats a Date as YYYY-MM-DD using local time (for logs). */
function fmtDate(d) {
  if (!d) return 'unknown';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Reads a ticket row's SLA state and dates.
 * eligible = Violated, and both Submitted and Last updated are before CUTOFF.
 */
// The list shows Last Updated as relative text, e.g. "42 Minutes ago" or "3 Months ago".
// Matches single and combined units: "3 Hours ago", "12 Month & 14 Days ago", "1 Year & 2 Months ago"
const RELATIVE_UPDATED_RE = /Last\s*Updated\s*:?\s*((?:\d+\s*(?:minute|hour|day|week|month|year)s?\s*(?:&|and|,)?\s*)+)ago/i;
const UNIT_DAYS = { minute: 1 / 1440, hour: 1 / 24, day: 1, week: 7, month: 30, year: 365 };

/** Age in days of a relative "Last Updated" value, or null if there is none. */
function relativeUpdatedAgeDays(text) {
  const m = text.match(RELATIVE_UPDATED_RE);
  if (!m) return null;
  let days = 0;
  for (const part of m[1].matchAll(/(\d+)\s*(minute|hour|day|week|month|year)s?/gi)) {
    days += parseInt(part[1], 10) * UNIT_DAYS[part[2].toLowerCase()];
  }
  return days;
}

/**
 * Reads a ticket row's SLA state and dates.
 * eligible = Violated, Submitted before CUTOFF, and Last updated before CUTOFF.
 * A relative Last updated ("N Months ago") counts as old only when clearly past the
 * cutoff (31 days per month), so a borderline "3 Months ago" is never closed.
 */
function describeRow(text) {
  const submitted = parseTicketDate((text.match(SUBMITTED_RE) || [])[1]);
  const updated = parseTicketDate((text.match(UPDATED_RE) || [])[1]);
  const updatedAgeDays = relativeUpdatedAgeDays(text);
  const violated = isViolated(text);
  const submittedOld = !!submitted && submitted < CUTOFF;
  const updatedOld = updated
    ? updated < CUTOFF
    : updatedAgeDays !== null && updatedAgeDays >= AGE_MONTHS * 31;
  return { violated, submitted, updated, updatedAgeDays, eligible: violated && submittedOld && updatedOld };
}

/**
 * Finds the first visible match for `build` in the main page or any frame.
 * Polls until found or the timeout expires. Returns { scope, loc } or null.
 * `build` receives a Page or Frame and must return a Locator.
 */
async function findVisible(page, build, timeout = 10000) {
  const deadline = Date.now() + timeout;
  while (true) {
    for (const scope of page.frames()) {
      const loc = build(scope).filter({ visible: true }).first();
      if (await loc.isVisible().catch(() => false)) {
        return { scope, loc };
      }
    }
    if (Date.now() >= deadline) return null;
    await page.waitForTimeout(250);
  }
}

function intersectsViewport(box, viewport) {
  return !!box &&
    box.x < viewport.width &&
    box.x + box.width > 0 &&
    box.y < viewport.height &&
    box.y + box.height > 0;
}

/**
 * Clicks an element by scrolling it into view and calling click() on it directly.
 * Used where Playwright's normal click waits on "outside of the viewport".
 */
async function clickByScript(loc) {
  await loc.evaluate(el => {
    el.scrollIntoView({ block: 'center', inline: 'center' });
    el.click();
  });
}

/** Saves a screenshot and throws a readable error. */
async function fail(page, name, message) {
  const file = `${name}.png`;
  await page.screenshot({ path: file, fullPage: true }).catch(() => {});
  throw new Error(`${message} URL: ${page.url()}. Screenshot: ${file}`);
}

/**
 * Clears known session prompts and re-authenticates if the app redirects to its login form.
 * Security-verification pages remain manual; this does not attempt to bypass them.
 */
async function dismissSessionPopup(page) {
  let loginSubmissions = 0;
  for (let attempt = 0; attempt < 12; attempt++) {
    if (page.url().match(/\/ITSM\/setSessionData\.do/i)) {
      await fail(page, 'manual-security-verification-required',
        'The session redirected to Security Details. Complete the required account verification manually before rerunning.');
    }

    const signInPrompt = await findVisible(page,
      s => s.getByText(/Do you want to Sign-In/i), 500);
    if (signInPrompt) {
      const box = await signInPrompt.loc.boundingBox().catch(() => null);
      const viewport = page.viewportSize() ||
        await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
      if (!intersectsViewport(box, viewport)) {
        console.log('Ignoring off-screen sign-in text match:', {
          frameUrl: signInPrompt.scope.url(),
          box,
        });
      } else {
        const yes = signInPrompt.scope.getByRole('button', { name: /^\s*yes\s*$/i })
          .or(signInPrompt.scope.getByText(/^\s*Yes\s*$/i))
          .filter({ visible: true }).first();
        const yesVisible = await yes.isVisible().catch(() => false);
        const yesBox = yesVisible ? await yes.boundingBox().catch(() => null) : null;
        if (!yesVisible || !intersectsViewport(yesBox, viewport)) {
          await fail(page, 'sign-in-prompt-no-yes',
            'The on-screen sign-in confirmation appeared but its on-screen Yes control was not found.');
        }
        console.log('Confirming the visible ITSM sign-in prompt with Yes.');
        try {
          await yes.click({ timeout: 3000 });
        } catch (err) {
          await clickByScript(yes);
        }
        await page.waitForTimeout(1000);
        continue;
      }
    }

    const popup = await findVisible(page, s => s.getByText(/Already signed in/i), 500);
    if (popup) {
      const popupBox = await popup.loc.boundingBox().catch(() => null);
      const viewport = page.viewportSize() ||
        await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
      if (!intersectsViewport(popupBox, viewport)) {
        console.log('Ignoring off-screen "Already signed in" text match:', {
          frameUrl: popup.scope.url(),
          box: popupBox,
        });
      } else {
        const popupText = await popup.loc.evaluate(el =>
          (el.innerText || el.textContent || '').trim().slice(0, 200)
        ).catch(() => '');
        const ok = popup.scope.getByRole('button', { name: /^\s*ok\s*$/i })
          .or(popup.scope.getByText(/^\s*Ok\s*$/i))
          .filter({ visible: true }).first();
        const okVisible = await ok.isVisible().catch(() => false);
        const okBox = okVisible ? await ok.boundingBox().catch(() => null) : null;
        if (!okVisible || !intersectsViewport(okBox, viewport)) {
          await fail(page, 'already-signed-in-popup',
            'The on-screen "Already signed in" popup was found, but its on-screen Ok button was not available.');
        }
        console.log(`Dismissing "Already signed in" with Ok (attempt ${attempt + 1}). ${JSON.stringify(popupText)}`);
        try {
          await ok.click({ timeout: 3000 });
        } catch (err) {
          await clickByScript(ok);
        }
        let popupDismissed = false;
        for (let check = 0; check < 10; check++) {
          await page.waitForTimeout(500);
          const remainingBox = await popup.loc.boundingBox().catch(() => null);
          if (!intersectsViewport(remainingBox, viewport)) {
            popupDismissed = true;
            break;
          }
        }
        if (!popupDismissed) {
          await fail(page, 'already-signed-in-popup-not-dismissed',
            'Clicked Ok, but the on-screen "Already signed in" popup remained visible.');
        }
        continue;
      }
    }

    const login = await findVisible(page, s => s.locator('#userName'), 500);
    if (login) {
      if (!PASSWORD) throw new Error('ITSM_PASS is required to re-authenticate after session expiry.');
      if (loginSubmissions >= 2) {
        await fail(page, 'login-retry-exhausted',
          'The ITSM login form remained visible after repeated sign-in attempts.');
      }

      const password = login.scope.locator('#password');
      const submit = login.scope.locator('#loginId');
      if (!(await password.isVisible().catch(() => false)) ||
          !(await submit.isVisible().catch(() => false))) {
        await fail(page, 'login-form-incomplete',
          'The login page appeared, but its password field or submit control was not available.');
      }

      console.log(`Submitting ITSM credentials after session expiry (attempt ${loginSubmissions + 1}).`);
      await login.loc.fill(USERNAME);
      await password.fill(PASSWORD);
      await submit.click();
      loginSubmissions++;
      await page.waitForTimeout(1000);

      const loginError = await findVisible(page,
        s => s.getByText(/invalid (?:user(?:name)?|password|credentials)|account locked/i), 500);
      if (loginError) {
        await fail(page, 'login-failed',
          'The ITSM site rejected the configured credentials; no ticket actions were attempted.');
      }
      continue;
    }

    const expired = await findVisible(page,
      s => s.getByText(/session (?:has )?expired|please sign[ -]?in again/i), 500);
    if (expired) {
      console.log('Session-expired message detected; returning to the ITSM login page.');
      await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });
      continue;
    }
    return;
  }

  await fail(page, 'session-recovery-exhausted',
    'Could not clear the ITSM session prompt or restore the login session after 12 recovery steps.');
}

/** Waits for the application's ticket-list overlay to finish loading. */
async function waitForTicketListReady(page) {
  for (const frame of page.frames()) {
    const loader = frame.locator('#loader');
    if (!(await loader.count().catch(() => 0))) continue;

    const hidden = await loader.waitFor({ state: 'hidden', timeout: 15000 })
      .then(() => true)
      .catch(() => false);
    if (!hidden) {
      await fail(page, 'ticket-list-loading',
        'The ticket-list loading overlay remained visible; pagination was not attempted.');
    }
  }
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

        let row = el.closest('li.lst-ticket, .slick-row');
        if (!row) {
          row = el;
          while (row.parentElement && countIn(row.parentElement) === 1) {
            row = row.parentElement;
          }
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
          ...describeRow(t.text),
          locator: marked.nth(i)
        }))
      };
    }
  }
  return null;
}

/** Reads the total from the list header, e.g. "345 Ticket(s) in My Queue". Null if not found. */
async function readListTotal(page) {
  for (const frame of page.frames()) {
    const text = await frame.evaluate(() => (document.body ? document.body.innerText : ''))
      .catch(() => '');
    const m = text.match(/(\d[\d,]*)\s+Ticket\(s\)/i);
    if (m) return parseInt(m[1].replace(/,/g, ''), 10);
  }
  return null;
}

/** Advances to the next ticket-list page, failing rather than silently stopping if pagination is unknown. */
/** Closes the Applied Filter panel if it is open, so it stops covering the ticket list. */
async function closeFilterPanel(page) {
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(500);
  for (let attempt = 0; attempt < 3; attempt++) {
    const panelOpen = await findVisible(page, s => s.locator('#filtersForm1 #public'), 1000);
    if (!panelOpen) return;
    console.log('Filter panel is still open; clicking the Applied Filter label to close it.');
    // The panel opens from the "My Open Request" label, so clicking that label again closes it.
    const trigger = await findVisible(page, s => s.getByText(/^\s*My Open Request\s*$/i), 2000);
    if (trigger) {
      await trigger.loc.click().catch(() => {});
    }
    await page.waitForTimeout(800);
  }
}

async function advanceToNextTicketPage(page, currentRows) {
  await dismissSessionPopup(page);
  await openHelpdeskList(page);
  await openMyOpenRequests(page);
  await closeFilterPanel(page);
  await waitForTicketListReady(page);

  const currentTicketNos = new Set(currentRows.map(row => row.ticketNo));
  const lastRow = currentRows[currentRows.length - 1];
  if (lastRow) await lastRow.locator.scrollIntoViewIfNeeded().catch(() => {});
  const rowBox = lastRow ? await lastRow.locator.boundingBox().catch(() => null) : null;
  const viewport = page.viewportSize() ||
    await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const wheelX = rowBox
    ? Math.max(0, Math.min(viewport.width - 1, rowBox.x + Math.min(rowBox.width / 2, 120)))
    : Math.floor(viewport.width / 2);
  const wheelY = rowBox
    ? Math.max(0, Math.min(viewport.height - 1, rowBox.y + rowBox.height / 2))
    : Math.floor(viewport.height * 0.75);
  await page.mouse.move(wheelX, wheelY);

  // Drive both the window and nested list scrollers; some list views only load on wheel events.
  let unchangedScrolls = 0;
  let previousScrollState = '';
  for (let attempt = 1; attempt <= 20 && unchangedScrolls < 8; attempt++) {
    for (const frame of page.frames()) {
      await frame.evaluate(() => {
        const list = document.querySelector('#mainContentDiv');
        const candidates = new Set([document.scrollingElement || document.documentElement]);
        for (let el = list; el; el = el.parentElement) candidates.add(el);

        for (const el of candidates) {
          if (el.scrollHeight > el.clientHeight + 8) {
            el.scrollTop = el.scrollHeight - el.clientHeight;
          }
          el.dispatchEvent(new Event('scroll', { bubbles: true }));
        }
        window.dispatchEvent(new Event('scroll'));
      }).catch(() => {});
    }
    await page.mouse.wheel(0, Math.max(500, Math.floor(viewport.height * 0.85))).catch(() => {});
    await page.waitForTimeout(1000);
    await dismissSessionPopup(page);
    if (!await isTicketListView(page)) {
      await openMyOpenRequests(page);
    }
    await waitForTicketListReady(page);
    const afterScroll = await getTicketRows(page);
    if (afterScroll?.rows.some(row => !currentTicketNos.has(row.ticketNo))) {
      console.log(`Scrolling loaded more tickets (attempt ${attempt}, ${afterScroll.rows.length} ticket(s) found).`);
      return true;
    }
    console.log(`Scroll attempt ${attempt}: no new tickets yet.`);
    const scrollState = await Promise.all(page.frames().map(frame => frame.evaluate(() => {
      const list = document.querySelector('#mainContentDiv');
      const elements = new Set([document.scrollingElement || document.documentElement]);
      for (let el = list; el; el = el.parentElement) elements.add(el);
      return Array.from(elements).map(el => [
        el.id || el.tagName,
        el.scrollTop,
        el.scrollHeight,
        el.clientHeight,
        getComputedStyle(el).overflowY
      ]);
    }).catch(() => [])));
    const currentScrollState = JSON.stringify(scrollState);
    unchangedScrolls = currentScrollState === previousScrollState ? unchangedScrolls + 1 : 0;
    previousScrollState = currentScrollState;
  }

  const nextSelector = [
    'a[aria-label*="next" i]',
    'button[aria-label*="next" i]',
    '[role="button"][aria-label*="next" i]',
    'a[title*="next" i]',
    'button[title*="next" i]',
    'input[title*="next" i]',
    '[role="button"][title*="next" i]',
    'a[rel="next" i]',
    'a[id*="next" i]',
    'button[id*="next" i]',
    '[class*="pagination" i] [class*="next" i]',
    '[class*="pager" i] [class*="next" i]',
    'a:has-text("Next")',
    'button:has-text("Next")'
  ].join(',');

  const findNextControl = async () => {
    for (const frame of page.frames()) {
      const candidates = frame.locator(nextSelector).filter({ visible: true });
      const count = await candidates.count().catch(() => 0);
      for (let i = 0; i < count; i++) {
        const loc = candidates.nth(i);
        if (await loc.isVisible().catch(() => false)) return { loc };
      }
    }
    return null;
  };

  let next = await findNextControl();

  if (!next) {
    const total = await readListTotal(page);
    console.log(`List header reports ${total ?? 'unknown'} ticket(s); ${currentRows.length} row(s) were read on this view.`);
    try {
      fs.writeFileSync('ticket-list-dump.html', await page.content());
      console.log('Saved the ticket list HTML to ticket-list-dump.html');
    } catch (err) {
      console.log('Could not save ticket-list-dump.html: ' + err.message.split('\n')[0]);
    }
    console.log('--- Ticket-list navigation diagnostics ---');
    for (const frame of page.frames()) {
      const details = await frame.evaluate(() => {
        const visible = el => el.getClientRects().length > 0;
        const scrollContainers = Array.from(document.querySelectorAll('body *'))
          .filter(el => el.scrollHeight > el.clientHeight + 8)
          .slice(0, 20)
          .map(el => ({
            tag: el.tagName,
            id: el.id,
            className: String(el.className || '').slice(0, 100),
            scrollTop: el.scrollTop,
            scrollHeight: el.scrollHeight,
            clientHeight: el.clientHeight
          }));
        const controls = Array.from(document.querySelectorAll(
          'a, button, [role="button"], input[type="button"], input[type="submit"]'
        )).filter(el => visible(el) && !el.closest('[data-qa-row]'))
          .slice(-40)
          .map(el => ({
            tag: el.tagName,
            id: el.id,
            className: String(el.className || '').slice(0, 100),
            title: el.getAttribute('title'),
            ariaLabel: el.getAttribute('aria-label'),
            rel: el.getAttribute('rel'),
            text: (el.innerText || el.value || '').trim().slice(0, 50)
          }));
        return { scrollContainers, controls };
      }).catch(() => null);
      if (details) console.log(`Frame ${frame.url()}: ${JSON.stringify(details)}`);
    }
    console.log('--- end navigation diagnostics ---');
    await fail(page, 'ticket-next-page-not-found',
      'Could not find the ticket list Next-page control. Remaining pages were not checked.');
  }

  const disabled = await next.loc.evaluate(el =>
    el.matches(':disabled') ||
    el.getAttribute('aria-disabled') === 'true' ||
    !!el.closest('[aria-disabled="true"], .disabled, [class~="disabled"]')
  ).catch(() => false);
  if (disabled) {
    console.log('Reached the final ticket-list page.');
    return false;
  }

  await next.loc.click();

  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    await page.waitForTimeout(300);
    const updated = await getTicketRows(page);
    if (updated?.rows.some(row => !currentTicketNos.has(row.ticketNo))) {
      console.log(`Advanced to another ticket-list page (${updated.rows.length} ticket(s) found).`);
      return true;
    }
  }

  await fail(page, 'ticket-next-page-no-change',
    'Clicked the ticket list Next-page control, but the visible ticket rows did not change.');
}

/**
 * Looks the ticket up again by its number. The list re-renders after each change,
 * so the locator saved before the change may no longer point at the row.
 */
async function relocateRow(page, ticketNo) {
  const found = await getTicketRows(page);
  if (!found) return null;
  return found.rows.find(r => r.ticketNo === ticketNo) || null;
}

/** Finds the row's Work in Progress action, used when Submit as is unavailable. */
async function findStatusTrigger(rowLocator) {
  const candidates = rowLocator.getByText(STATUS_TRIGGER_RE).filter({ visible: true });
  const count = await candidates.count().catch(() => 0);
  for (let i = 0; i < count; i++) {
    const el = candidates.nth(i);
    const clickable = el.locator(
      'xpath=ancestor-or-self::*[self::button or self::a or @role="button" or contains(@class,"dropdown") or contains(@class,"btn")][1]'
    );
    if (await clickable.count().catch(() => 0)) {
      return { loc: clickable.first() };
    }
  }
  return null;
}

/**
 * Picks the next eligible ticket to handle (violated, submitted and last updated over
 * AGE_MONTHS ago). Other tickets are left alone and are not recorded as skipped.
 * Any eligible ticket without a visible Submit as control is marked handled and recorded in `skipped`.
 */
async function nextTicketToResolve(rows, handled, skipped) {
  const pending = rows.filter(r => r.eligible && !handled.has(r.ticketNo));

  for (const r of pending) {
    await r.locator.scrollIntoViewIfNeeded().catch(() => {});
    const hasSubmit = await r.locator.getByText(/^\s*Submit as:/i)
      .filter({ visible: true }).count();
    if (hasSubmit > 0) return r;

    handled.add(r.ticketNo);
    skipped.push(r.ticketNo);
    console.log(`Skipping ${r.ticketNo}: no visible "Submit as:" control.`);
  }
  return null;
}

/**
 * Logs every Resolved-style state link and every visible text-entry box,
 * on the page and in each frame, so a wrong selector or wrong frame is visible.
 */
async function dumpDiagnostics(page, label) {
  console.log(`--- Diagnostics: ${label} ---`);
  for (const scope of page.frames()) {
    const info = await scope.evaluate(() => ({
      stateLinks: Array.from(document.querySelectorAll('a.changeMulltiState')).map(a => ({
        title: a.getAttribute('title'),
        stateId: a.getAttribute('data-stateid'),
        visible: a.getClientRects().length > 0,
        text: (a.textContent || '').trim().slice(0, 60)
      })),
      entryBoxes: Array.from(
        document.querySelectorAll('textarea, input[type="text"], [contenteditable="true"]')
      ).filter(el => el.getClientRects().length > 0).map(el => ({
        tag: el.tagName,
        id: el.id,
        name: el.getAttribute('name'),
        placeholder: el.getAttribute('placeholder'),
        ariaLabel: el.getAttribute('aria-label'),
        cls: String(el.className).slice(0, 60),
        value: (('value' in el ? el.value : el.textContent) || '').slice(0, 60)
      })),
      editorDocument: document.body ? {
        bodyClass: String(document.body.className || ''),
        bodyEditable: document.body.isContentEditable,
        designMode: document.designMode
      } : null
    })).catch(() => null);
    const owner = await scope.frameElement().catch(() => null);
    const ownerInfo = owner
      ? await owner.evaluate(el => ({
        id: el.id || '',
        name: el.getAttribute('name') || '',
        title: el.getAttribute('title') || '',
        className: String(el.className || '')
      })).catch(() => null)
      : null;
    if (!info) continue;
    const isEditorFrame = info.editorDocument &&
      (info.editorDocument.bodyEditable || info.editorDocument.designMode === 'on' ||
        /cke|editor|comment|rich.?text/i.test(info.editorDocument.bodyClass));
    const editorOwner = ownerInfo &&
      /cke|editor|comment|rich.?text/i.test(
        `${ownerInfo.id} ${ownerInfo.name} ${ownerInfo.title} ${ownerInfo.className}`
      );
    if (info.stateLinks.length || info.entryBoxes.length || isEditorFrame || editorOwner) {
      console.log(`Frame ${scope.url()} owner=${JSON.stringify(ownerInfo)}:`);
      if (info.stateLinks.length) console.table(info.stateLinks);
      if (info.entryBoxes.length) console.table(info.entryBoxes);
      if (isEditorFrame) console.log(`Editor document: ${JSON.stringify(info.editorDocument)}`);
    }
  }
  console.log('--- end diagnostics ---');
}

/**
 * Logs every visible element whose own text mentions "reason" (short text only),
 * on the page and in each frame. Used when the reason form doesn't appear.
 */
async function dumpReasonTexts(page, ticketNo) {
  console.log(`--- Visible "reason" text for ${ticketNo} ---`);
  for (const scope of page.frames()) {
    const items = await scope.evaluate(() => Array.from(document.querySelectorAll('*'))
      .filter(el => el.children.length === 0 && el.getClientRects().length > 0 &&
        /reason/i.test(el.textContent || ''))
      .slice(0, 20)
      .map(el => ({
        tag: el.tagName,
        cls: String(el.className).slice(0, 50),
        text: (el.textContent || '').trim().slice(0, 80)
      }))).catch(() => []);
    if (items.length) {
      console.log(`Frame ${scope.url()}:`);
      console.table(items);
    }
  }
  console.log('--- end visible "reason" text ---');
}

/**
 * Logs every visible element between the form label and about 200px below it,
 * so the actual dropdown is visible in the log if the choice fails.
 */
async function dumpReasonArea(page, ticketNo) {
  const info = await page.evaluate(({ labelSrc, promptSrc }) => {
    const labelRe = new RegExp(labelSrc, 'i');
    const promptRe = new RegExp(promptSrc, 'i');
    const labelEl = Array.from(document.querySelectorAll('*'))
      .filter(el => el.getClientRects().length > 0 &&
        labelRe.test(el.textContent || '') && !promptRe.test(el.textContent || ''))
      .filter(el => Array.from(el.children).every(c => !labelRe.test(c.textContent || '')))
      .pop();
    if (!labelEl) return null;
    const lr = labelEl.getBoundingClientRect();
    return Array.from(document.querySelectorAll('*'))
      .filter(el => {
        const r = el.getBoundingClientRect();
        return el.getClientRects().length > 0 && r.width > 0 &&
          r.top >= lr.top - 10 && r.top <= lr.bottom + 200 &&
          el.children.length <= 2;
      })
      .slice(0, 40)
      .map(el => {
        const r = el.getBoundingClientRect();
        return {
          tag: el.tagName,
          cls: String(el.className).slice(0, 50),
          text: (el.textContent || '').trim().slice(0, 40),
          top: Math.round(r.top),
          left: Math.round(r.left),
          width: Math.round(r.width),
          height: Math.round(r.height)
        };
      });
  }, { labelSrc: REASON_FIELD_LABEL_RE.source, promptSrc: PROMPT_TEXT_RE.source }).catch(() => null);

  console.log(`--- Reason area for ${ticketNo} ---`);
  if (info) console.table(info);
  else console.log('Reason field label not found on the page.');
  console.log('--- end reason area ---');
}

/**
 * Finds the visible reason control below its label, including custom dropdowns.
 * Returns an element handle so clicking targets the actual toggle, not its wrapper.
 */
async function findReasonControl(reasonForm) {
  const handle = await reasonForm.loc.evaluateHandle(label => {
    const labelRect = label.getBoundingClientRect();
    const selectors = [
      'select',
      'button',
      '[role="combobox"]',
      '[role="button"]',
      '[aria-haspopup]',
      '.dropdown-toggle',
      '[tabindex]',
      '[class*="select"]',
      '[class*="drop"]'
    ].join(',');

    const rank = candidates => candidates.sort((a, b) => {
      const score = el => {
        const rect = el.getBoundingClientRect();
        const tagScore = el.tagName === 'SELECT' || el.tagName === 'BUTTON' ||
          el.getAttribute('role') === 'combobox' ||
          el.getAttribute('role') === 'button' ? 0 : 1;
        return tagScore * 1000 + Math.abs(rect.top - labelRect.bottom);
      };
      return score(a) - score(b);
    });

    let container = label.parentElement;
    for (let depth = 0; container && depth < 6; depth++, container = container.parentElement) {
      const candidates = rank(Array.from(container.querySelectorAll(selectors))
        .filter(el => {
          const rect = el.getBoundingClientRect();
          return el.getClientRects().length > 0 &&
            rect.width >= 100 && rect.height >= 20 && rect.height <= 100 &&
            rect.top >= labelRect.bottom - 5 &&
            rect.top <= labelRect.bottom + 180;
        }));
      if (candidates.length) return candidates[0];
    }

    return null;
  });
  return handle.asElement();
}

/**
 * Chooses VIOLATION_REASON. Tries, in order:
 *   1. Select the matching option in a native <select>.
 *   2. Click the custom dropdown, then choose its visible "Other" option.
 * Returns true when the option was chosen.
 */
async function chooseReasonOther(page, reasonForm, ticketNo) {
  await reasonForm.loc.scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(300);

  let control = await findReasonControl(reasonForm);
  if (!control) {
    console.log('Reason field is not visible yet; trying to expand its section.');
    await reasonForm.loc.click().catch(err => {
      console.log(`Could not click the reason section label: ${err.message.split('\n')[0]}`);
    });
    await page.waitForTimeout(300);
    control = await findReasonControl(reasonForm);
  }
  if (!control) {
    console.log('No reason dropdown control found below the form label.');
    await dumpReasonArea(page, ticketNo);
    await page.screenshot({ path: `${ticketNo}-reason-dropdown.png`, fullPage: true }).catch(() => {});
    return false;
  }

  if (await control.evaluate(el => el.tagName === 'SELECT').catch(() => false)) {
    const optionValue = await control.evaluate((el, reason) => {
      const option = Array.from(el.options).find(item =>
        new RegExp(`^\\s*${reason}\\s*$`, 'i').test(item.textContent || '')
      );
      return option ? option.value : null;
    }, VIOLATION_REASON);
    if (optionValue !== null) {
      await control.selectOption(optionValue);
      const selected = await control.evaluate(el =>
        (el.selectedOptions[0]?.textContent || '').trim()
      );
      if (/^other$/i.test(selected)) {
        console.log(`Selected "${selected}" in the reason dropdown.`);
        return true;
      }
    }
  }

  await control.click();
  const option = reasonForm.scope.getByText(/^\s*other\s*$/i)
    .filter({ visible: true }).first();
  const optionVisible = await option.waitFor({ state: 'visible', timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  if (optionVisible) {
    await option.click();
    await page.waitForTimeout(300);
    console.log(`Selected "${VIOLATION_REASON}" from the reason dropdown.`);
    return true;
  }

  await dumpReasonArea(page, ticketNo);
  await page.screenshot({ path: `${ticketNo}-reason-dropdown.png`, fullPage: true }).catch(() => {});
  return false;
}

/** Logs the Yes button's HTML, position and attributes, so we can see what it really is. */
async function dumpYesButton(yes, ticketNo) {
  const info = await yes.loc.evaluate(el => {
    const r = el.getBoundingClientRect();
    return {
      tag: el.tagName,
      id: el.id,
      cls: String(el.className),
      type: el.getAttribute('type'),
      onclick: el.getAttribute('onclick'),
      formId: el.form ? el.form.id : null,
      rect: { top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height) },
      html: el.outerHTML.slice(0, 300)
    };
  }).catch(() => null);
  console.log(`--- Yes button for ${ticketNo} ---`);
  console.log(JSON.stringify(info, null, 2));
  console.log('--- end Yes button ---');
}

/** Waits for the reason form label (not the prompt text). Returns the match or null. */
function waitForReasonForm(page, ms) {
  return findVisible(page,
    s => s.getByText(REASON_FIELD_LABEL_RE).filter({ hasNotText: PROMPT_TEXT_RE }), ms);
}

/**
 * Presses the Yes button by several methods. After each one, checks whether the
 * reason form opened (not whether the prompt disappeared). Returns the form match or null.
 */
async function pressPromptYes(page, yes, ticketNo) {
  const attempts = [
    ['mouse click at centre', async () => {
      await yes.loc.scrollIntoViewIfNeeded().catch(() => {});
      await page.waitForTimeout(300);
      const b = await yes.loc.boundingBox();
      if (!b) throw new Error('no bounding box');
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    }],
    ['element.click()', async () => clickByScript(yes.loc)],
    ['mouse down and up events', async () => {
      await yes.loc.evaluate(el => {
        el.scrollIntoView({ block: 'center' });
        for (const type of ['mousedown', 'mouseup', 'click']) {
          el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
        }
      });
    }],
    ['focus and Enter key', async () => {
      await yes.loc.focus();
      await page.keyboard.press('Enter');
    }],
  ];

  for (const [name, run] of attempts) {
    try {
      await run();
    } catch (err) {
      console.log(`${ticketNo}: Yes via ${name} could not run: ${err.message.split('\n')[0]}`);
      continue;
    }
    const form = await waitForReasonForm(page, 4000);
    if (form) {
      console.log(`${ticketNo}: reason form opened after Yes (${name}).`);
      return form;
    }
    console.log(`${ticketNo}: Yes via ${name} did not open the reason form.`);
  }
  return null;
}

/**
 * Handles the violation form shown for violated SLA tickets:
 *   1. "Please enter the reason for violation for SLA(s)" -> press Yes until the reason form opens
 *   2. "Reason for violation (...)" form -> choose "Other", type VIOLATION_TEXT, click Update
 * Returns false if the violation prompt doesn't appear.
 */
async function handleViolationReason(page, ticketNo) {
  const prompt = await findVisible(page,
    s => s.getByText(/Please enter the reason for violation/i), 5000);
  if (!prompt) {
    console.log(`${ticketNo}: no violation prompt shown.`);
    return false;
  }

  console.log(`${ticketNo}: SLA violation prompt shown. Clicking Yes.`);
  const yes = await findVisible(page, s =>
    s.getByRole('button', { name: /^\s*yes\s*$/i })
      .or(s.getByText(/^\s*Yes\s*$/i)),
    5000
  );
  if (!yes) await fail(page, `${ticketNo}-no-yes`, 'Yes button not found on the violation prompt.');
  await dumpYesButton(yes, ticketNo);

  const reasonLabel = await pressPromptYes(page, yes, ticketNo);
  if (!reasonLabel) {
    await dumpReasonTexts(page, ticketNo);
    await fail(page, `${ticketNo}-yes-failed`,
      'Yes did not open the reason form by any method. See the "Yes button" and "Visible reason text" sections in the log.');
  }

  // 3. Choose "Other"
  const chosen = await chooseReasonOther(page, reasonLabel, ticketNo);
  if (!chosen) {
    await fail(page, `${ticketNo}-no-other`,
      `"${VIOLATION_REASON}" could not be selected. See the "Reason area" table and the candidates line in the log, and ${ticketNo}-reason-dropdown.png.`);
  }
  await page.waitForTimeout(500);

  // 4. Type the reason text into the reason box under "Reason for violation".
  const textBox = await findReasonTextBox(page);
  if (!textBox) await fail(page, `${ticketNo}-no-reason-text`, 'Reason text box not found.');
  console.log(`${ticketNo}: reason box found by ${textBox.how}.`);
  await textBox.loc.click();
  await textBox.loc.fill('').catch(() => {});
  await textBox.loc.pressSequentially(VIOLATION_TEXT, { delay: 30 });
  await textBox.loc.press('Tab').catch(() => {});
  await page.waitForTimeout(500);
  const typed = await readFieldText(textBox.loc);
  if (typed !== VIOLATION_TEXT) {
    await fail(page, `${ticketNo}-reason-text-mismatch`,
      `Reason text reads "${typed}", expected "${VIOLATION_TEXT}".`);
  }

  // 5. Click Update
  const update = await findVisible(page, s =>
    s.getByRole('button', { name: /^\s*update\s*$/i })
      .or(s.getByText(/^\s*Update\s*$/i)),
    10000
  );
  if (!update) await fail(page, `${ticketNo}-no-update`, 'Update button not found.');
  await clickByScript(update.loc);
  await page.waitForTimeout(1500);

  console.log(`${ticketNo}: violation reason set to "${VIOLATION_REASON}" with text "${VIOLATION_TEXT}".`);
  return true;
}
/**
 * Finds the reason text box under "Reason for violation". Tries the "Enter Reason" placeholder
 * first, then any visible textarea, then any editable area. Returns { loc, how } or null.
 */
async function findReasonTextBox(page) {
  const picks = [
    ['placeholder "Enter Reason"', s => s.locator('[placeholder*="Enter Reason" i]')],
    ['textarea', s => s.locator('textarea')],
    ['editable area', s => s.locator('[contenteditable="true"]')],
  ];
  for (const [how, pick] of picks) {
    const found = await findVisible(page, pick, 3000);
    if (found) return { loc: found.loc, how };
  }
  return null;
}

/** Reads the text in a textarea, input or editable element, trimmed. */
async function readFieldText(loc) {
  const value = await loc.evaluate(el =>
    el.value !== undefined ? el.value : (el.innerText || el.textContent || '')
  ).catch(() => '');
  return String(value).trim();
}

/** Finds a visible editable target in any frame, including CKEditor and designMode frames. */
async function findEditorTarget(page) {
  const commentLabel = await findVisible(page,
    scope => scope.getByText(/^\s*Comment\s*\*?\s*$/i),
    500
  );
  if (commentLabel) {
    const labelBox = await commentLabel.loc.boundingBox().catch(() => null);
    if (labelBox) {
      let closest = null;
      for (const frame of page.frames()) {
        if (frame.parentFrame() !== commentLabel.scope) continue;
        const owner = await frame.frameElement().catch(() => null);
        if (!owner) continue;
        const box = await owner.boundingBox().catch(() => null);
        if (!box || box.width < 200 || box.height < 60) continue;

        const gap = box.y - (labelBox.y + labelBox.height);
        const overlapsLabel = box.x < labelBox.x + labelBox.width + 160 &&
          box.x + box.width > labelBox.x - 100;
        if (!overlapsLabel || gap < -20 || gap > 500) continue;

        const score = gap + Math.abs(box.x - labelBox.x) / 4;
        if (!closest || score < closest.score) closest = { frame, score };
      }
      if (closest) {
        const loc = closest.frame.locator('body');
        if (await loc.isVisible().catch(() => false)) {
          return {
            frame: closest.frame,
            loc,
            how: 'iframe positioned beneath the Comment label',
            frameInfo: null
          };
        }
      }
    }
  }

  for (const frame of page.frames()) {
    const isEditableDocument = await frame.evaluate(() =>
      !!document.body && (
        document.body.classList.contains('cke_editable') ||
        document.body.isContentEditable ||
        document.designMode === 'on' ||
        !!document.querySelector('[contenteditable="true"]')
      )
    ).catch(() => false);
    const frameElement = await frame.frameElement().catch(() => null);
    const frameInfo = frameElement
      ? await frameElement.evaluate(el => ({
        id: el.id || '',
        name: el.getAttribute('name') || '',
        title: el.getAttribute('title') || '',
        className: String(el.className || '')
      })).catch(() => null)
      : null;
    const frameLabel = frameInfo
      ? `${frameInfo.id} ${frameInfo.name} ${frameInfo.title} ${frameInfo.className}`
      : '';
    const isNamedEditorFrame = /cke|editor|comment|rich.?text/i.test(frameLabel);
    if (!isEditableDocument && !isNamedEditorFrame) continue;

    const editors = [
      '[contenteditable="true"][aria-label*="comment" i]',
      '[contenteditable="true"][id*="comment" i]',
      '[contenteditable="true"][name*="comment" i]',
      'body.cke_editable',
      '[contenteditable="true"].cke_editable',
      '[role="textbox"][contenteditable="true"]',
      '[contenteditable="true"]',
      'body'
    ];
    for (const selector of editors) {
      const loc = frame.locator(selector).filter({ visible: true }).first();
      if (await loc.isVisible().catch(() => false)) {
        return { frame, loc, how: selector, frameInfo };
      }
    }
  }
  return null;
}

/** Finds a visible Comment field by ID, accessible label, or comment-specific attributes. */
async function findPlainComment(page) {
  const selectors = [
    '#stateComment',
    'textarea[id*="comment" i], textarea[name*="comment" i], textarea[placeholder*="comment" i], textarea[aria-label*="comment" i]',
    'input[type="text"][id*="comment" i], input[type="text"][name*="comment" i], input[type="text"][placeholder*="comment" i], input[type="text"][aria-label*="comment" i]',
    '[role="textbox"][aria-label*="comment" i], [contenteditable="true"][aria-label*="comment" i], [contenteditable="true"][id*="comment" i], [contenteditable="true"][name*="comment" i]'
  ];
  for (const scope of page.frames()) {
    const labeled = [
      ['accessible label', () => scope.getByLabel(/comment/i)],
      ['textbox role', () => scope.getByRole('textbox', { name: /comment/i })]
    ];
    for (const [how, build] of labeled) {
      const loc = build().filter({ visible: true }).first();
      if (await loc.isVisible().catch(() => false)) return { loc, how };
    }
    for (const selector of selectors) {
      const loc = scope.locator(selector).filter({ visible: true }).first();
      if (await loc.isVisible().catch(() => false)) return { loc, how: selector };
    }

    const unlabeled = scope.locator('textarea, input[type="text"], [role="textbox"], [contenteditable="true"]')
      .filter({ visible: true });
    const count = await unlabeled.count().catch(() => 0);
    for (let i = 0; i < count; i++) {
      const loc = unlabeled.nth(i);
      const inCommentContext = await loc.evaluate(el => {
        for (let parent = el.parentElement, depth = 0;
          parent && parent !== document.body && depth < 6;
          parent = parent.parentElement, depth++) {
          const text = parent.innerText || parent.textContent || '';
          if (text.length <= 800 && /\bcomment\b/i.test(text)) return true;
        }
        return false;
      }).catch(() => false);
      if (inCommentContext) return { loc, how: 'field inside a Comment-labeled section' };
    }
  }
  return null;
}

/** Syncs comment editors and reads the associated submitted field as plain text. */
async function syncAndReadSubmittedComment(page) {
  for (const frame of page.frames()) {
    const state = await frame.evaluate(expectedText => {
      const toText = value => {
        const container = document.createElement('div');
        container.innerHTML = String(value || '');
        return (container.innerText || container.textContent || '')
          .replace(/\u00a0/g, ' ').trim();
      };
      const hasCommentLabel = field => {
        const attributes = [
          field.id,
          field.getAttribute('name'),
          field.getAttribute('placeholder'),
          field.getAttribute('aria-label'),
          field.getAttribute('title')
        ].join(' ');
        if (/comment/i.test(attributes)) return true;
        return Array.from(document.querySelectorAll('label')).some(label =>
          (field.id && label.htmlFor === field.id) ||
          (label.contains(field) && /comment/i.test(label.innerText || label.textContent || ''))
        ) || (() => {
          for (let parent = field.parentElement, depth = 0;
            parent && parent !== document.body && depth < 6;
            parent = parent.parentElement, depth++) {
            const text = parent.innerText || parent.textContent || '';
            if (text.length <= 800 && /\bcomment\b/i.test(text)) return true;
          }
          return false;
        })();
      };

      const editors = window.CKEDITOR && window.CKEDITOR.instances;
      if (editors) {
        const instances = Object.values(editors);
        const matching = instances.filter(editor => {
          const source = editor.element && editor.element.$;
          return /comment/i.test(editor.name || '') ||
            (source && (source.id === 'stateComment' || hasCommentLabel(source)));
        });
        const candidates = matching.length ? matching
          : instances.length === 1 ? instances : [];
        const values = [];
        for (const editor of candidates) {
          const source = editor.element && editor.element.$;
          if (source && typeof editor.updateElement === 'function') {
            editor.updateElement();
            const value = source.value !== undefined ? source.value : source.innerText;
            values.push(toText(value));
          }
        }
        const matchingValue = values.find(value => value === expectedText);
        if (matchingValue !== undefined) return matchingValue;
      }

      const fields = Array.from(document.querySelectorAll(
        '#stateComment, textarea, input[type="text"], [role="textbox"], [contenteditable="true"]'
      ));
      const matchingFields = fields.filter(field =>
        field.id === 'stateComment' || hasCommentLabel(field)
      );
      const values = matchingFields.map(field =>
        toText(field.value !== undefined ? field.value : field.innerText || field.textContent)
      );
      const matchingValue = values.find(value => value === expectedText);
      if (matchingValue !== undefined) return matchingValue;
      if (values.length === 1) return values[0];
      return null;
    }, COMMENT_TEXT).catch(() => null);
    if (state !== null) return state;
  }
  return null;
}

/** Replaces the visible editor text, falling back to keyboard input if fill is unsupported. */
async function typeCommentInto(loc) {
  try {
    await loc.fill(COMMENT_TEXT, { timeout: 3000 });
  } catch (err) {
    console.log(`Comment fill() fallback: ${err.message.split('\n')[0]}`);
  }
  if (await readFieldText(loc) === COMMENT_TEXT) return true;

  try {
    await loc.click({ timeout: 3000 });
  } catch (err) {
    await clickByScript(loc);
  }
  await loc.press('Control+A').catch(() => {});
  await loc.pressSequentially(COMMENT_TEXT, { delay: 25 });
  return (await readFieldText(loc)) === COMMENT_TEXT;
}

/** Uses a real pointer/keyboard action inside an editor iframe as a final fallback. */
async function typeCommentAtEditorCoordinates(page, target) {
  const owner = await target.frame.frameElement().catch(() => null);
  if (!owner) return false;
  const box = await owner.boundingBox().catch(() => null);
  if (!box || box.width < 200 || box.height < 60) return false;

  const x = Math.min(box.x + 24, box.x + box.width - 8);
  const y = Math.min(box.y + 24, box.y + box.height - 8);
  await page.mouse.click(x, y);
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText(COMMENT_TEXT);
  await page.waitForTimeout(300);
  return (await readFieldText(target.loc)) === COMMENT_TEXT;
}

/** Sets CKEditor data through its owning page instance when the frame can be mapped. */
async function setCommentThroughCkEditor(page, target) {
  const parent = target.frame.parentFrame();
  if (!parent) return null;

  const owner = await target.frame.frameElement().catch(() => null);
  const identity = owner
    ? await owner.evaluate(el => ({
      id: el.id || '',
      name: el.getAttribute('name') || '',
      title: el.getAttribute('title') || ''
    })).catch(() => null)
    : null;
  if (!identity) return null;

  return parent.evaluate(({ identity, text }) => {
    const ckeditor = window.CKEDITOR;
    if (!ckeditor || !ckeditor.instances) return null;

    const instances = Object.values(ckeditor.instances);
    const ownsFrame = editor => {
      const container = editor.container && editor.container.$;
      const iframe = container && container.querySelector('iframe');
      return !!iframe && (
        (identity.id && iframe.id === identity.id) ||
        (identity.name && iframe.getAttribute('name') === identity.name) ||
        (identity.title && iframe.getAttribute('title') === identity.title)
      );
    };
    let editor = instances.find(ownsFrame);
    if (!editor) {
      const named = instances.filter(instance => {
        const source = instance.element && instance.element.$;
        const sourceName = source
          ? `${source.id || ''} ${source.getAttribute('name') || ''}`
          : '';
        return /comment/i.test(`${instance.name || ''} ${sourceName}`);
      });
      if (named.length === 1) editor = named[0];
      else if (instances.length === 1) editor = instances[0];
    }
    if (!editor || typeof editor.setData !== 'function') return null;

    return new Promise(resolve => {
      let completed = false;
      const finish = () => {
        if (completed) return;
        completed = true;
        if (typeof editor.updateElement === 'function') editor.updateElement();
        const source = editor.element && editor.element.$;
        const toText = value => {
          const container = document.createElement('div');
          container.innerHTML = String(value || '');
          return (container.innerText || container.textContent || '')
            .replace(/\u00a0/g, ' ').trim();
        };
        resolve({
          editorText: toText(editor.getData()),
          submittedText: toText(source && source.value)
        });
      };
      editor.setData(text, finish);
      setTimeout(finish, 5000);
    });
  }, { identity, text: COMMENT_TEXT }).catch(() => null);
}

/** Reads the comment text and checks the "Please provide Comment" warning. */
async function commentIsOk(page, readText) {
  const text = ((await readText().catch(() => '')) || '').trim();
  let warningShown = false;
  for (const frame of page.frames()) {
    const count = await frame.getByText(/Please provide Comment/i)
      .filter({ visible: true }).count().catch(() => 0);
    if (count > 0) {
      warningShown = true;
      break;
    }
  }
  return { text, warningShown, ok: text === COMMENT_TEXT && !warningShown };
}

/**
 * Types COMMENT_TEXT into the Resolved dialog's Comment field.
 * The dialog can take a few seconds to build its editor. If the editor never
 * appears, it uses the plain Comment textarea (#stateComment) when visible.
 * Returns true only when the text is in the submitted field and the warning is gone.
 */
async function enterComment(page) {
  await dismissSessionPopup(page);

  const plain = await findPlainComment(page);
  if (plain) {
    console.log(`Comment field found via ${plain.how}.`);
    const typed = await typeCommentInto(plain.loc);
    await plain.loc.evaluate(el => {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.blur();
    });
    await page.waitForTimeout(300);
    const result = await commentIsOk(page, () => readFieldText(plain.loc));
    const submittedValue = await syncAndReadSubmittedComment(page);
    console.log(`Plain comment field reads "${result.text}", submitted value reads "${submittedValue ?? 'missing'}", warning visible: ${result.warningShown}`);
    if (typed && result.ok && submittedValue === COMMENT_TEXT) return true;
  }

  const start = Date.now();
  let editor = null;
  while (Date.now() - start < 15000 && !editor) {
    editor = await findEditorTarget(page);
    if (!editor) {
      await dismissSessionPopup(page);
      await page.waitForTimeout(500);
    }
  }

  if (editor) {
    console.log(`Comment editor found in frame ${editor.frame.url()} via ${editor.how}.`);
    const apiResult = await setCommentThroughCkEditor(page, editor);
    if (apiResult) {
      console.log(`CKEditor API reads "${apiResult.editorText}", submitted field reads "${apiResult.submittedText}".`);
    } else {
      console.log('No CKEditor instance matched the editing frame; using direct editor input.');
    }
    let typed = !!apiResult &&
      apiResult.editorText === COMMENT_TEXT &&
      apiResult.submittedText === COMMENT_TEXT;
    if (!typed) typed = await typeCommentInto(editor.loc);
    if (!typed) {
      console.log('Editor text was not confirmed after fill/keyboard input; trying a pointer click inside the editor frame.');
      typed = await typeCommentAtEditorCoordinates(page, editor);
    }
    const submittedValue = await syncAndReadSubmittedComment(page);
    const result = await commentIsOk(page, () => readFieldText(editor.loc));
    console.log(`Editable field reads "${result.text}", submitted value reads "${submittedValue ?? 'missing'}", warning visible: ${result.warningShown}`);
    return typed && result.ok && submittedValue === COMMENT_TEXT;
  }

  console.log('No editable frame or labeled comment field was found after 15 seconds.');
  return false;
}

/** Re-applies Resolved after the violation reason has been saved. */
async function reselectResolvedAfterViolation(page, ticketNo) {
  console.log(`${ticketNo}: reason saved. Waiting for the page to settle before choosing Resolved again.`);
  await page.waitForTimeout(2000);
  await dismissSessionPopup(page);

  // After Update the page may already show the Submit as menu with Resolved listed.
  // If the menu is not open, open it from the ticket row (or the ticket page).
  let resolved = await findVisible(page, s => s.locator(RESOLVED_LINK), 1500);
  if (!resolved) {
    console.log(`${ticketNo}: reopening the Submit as dropdown.`);
    const row = await relocateRow(page, ticketNo).catch(() => null);
    const scope = row ? row.locator : page;
    const submitText = scope.getByText(/^\s*Submit as:/i).filter({ visible: true }).first();
    const found = await submitText.waitFor({ state: 'visible', timeout: 8000 })
      .then(() => true).catch(() => false);
    if (!found) {
      await dumpDiagnostics(page, `${ticketNo} Submit as not visible after reason update`);
      await fail(page, `${ticketNo}-submit-after-reason`,
        'Submit as control was not visible after saving the violation reason.');
    }
    const submitBtn = submitText.locator(
      'xpath=ancestor-or-self::*[self::button or @role="button" or contains(@class,"dropdown") or contains(@class,"btn")][1]'
    );
    const target = (await submitBtn.count()) ? submitBtn.first() : submitText;
    const box = await target.boundingBox();
    await target.click({
      position: { x: Math.max((box?.width ?? 10) - 8, 1), y: Math.max((box?.height ?? 10) / 2, 1) }
    });
    resolved = await findVisible(page, s => s.locator(RESOLVED_LINK), 10000);
  }
  if (!resolved) {
    await dumpDiagnostics(page, `${ticketNo} Resolved option missing after reason update`);
    await fail(page, `${ticketNo}-resolved-after-reason`,
      'Resolved option did not appear after saving the violation reason.');
  }
  await resolved.loc.click();
  console.log(`${ticketNo}: Resolved selected again after the reason update.`);
  await page.waitForTimeout(1000);
  await dismissSessionPopup(page);
}

/**
 * Advances a violated ticket through its Work in Progress panel before resolving it.
 * The SLA prompt can appear on the first click; if so, save the required reason and
 * reopen the panel before confirming the status change.
 */
async function advanceThroughWorkInProgress(page, row) {
  if (DRY_RUN) {
    console.log(`${row.ticketNo}: Work in Progress action found, but not clicked in dry-run mode.`);
    throw new SkipTicket('Work in Progress transition not attempted in dry-run mode');
  }

  let current = row;
  let trigger = await findStatusTrigger(current.locator);
  if (!trigger) throw new SkipTicket('Work in Progress control is no longer visible');
  await clickByScript(trigger.loc);
  await page.waitForTimeout(800);

  let confirm = await findVisible(page, scope =>
    scope.getByRole('button', { name: /^\s*confirm\s*$/i })
      .or(scope.getByText(/^\s*Confirm\s*$/i)),
    1500
  );
  if (!confirm) {
    const reasonUpdated = await handleViolationReason(page, row.ticketNo);
    if (!reasonUpdated) {
      throw new SkipTicket('Work in Progress panel did not open and no SLA reason prompt appeared');
    }

    confirm = await findVisible(page, scope =>
      scope.getByRole('button', { name: /^\s*confirm\s*$/i })
        .or(scope.getByText(/^\s*Confirm\s*$/i)),
      1500
    );
    if (!confirm) {
      current = await relocateRow(page, row.ticketNo);
      if (!current) {
        await openMyOpenRequests(page);
        current = await relocateRow(page, row.ticketNo);
      }
      trigger = current ? await findStatusTrigger(current.locator) : null;
      if (!trigger) throw new SkipTicket('Work in Progress control missing after saving SLA reason');
      await clickByScript(trigger.loc);
    }
  }

  confirm = await findVisible(page, scope =>
    scope.getByRole('button', { name: /^\s*confirm\s*$/i })
      .or(scope.getByText(/^\s*Confirm\s*$/i)),
    10000
  );
  if (!confirm) {
    await dumpDiagnostics(page, `${row.ticketNo} Work in Progress Confirm not found`);
    throw new SkipTicket('Work in Progress Confirm button did not appear');
  }

  const entered = await enterComment(page);
  if (!entered) {
    await dumpDiagnostics(page, `${row.ticketNo} Work in Progress comment not entered`);
    throw new SkipTicket('Could not enter the required Work in Progress comment');
  }
  if (await syncAndReadSubmittedComment(page) !== COMMENT_TEXT) {
    throw new SkipTicket('Required comment was not present in the submitted field before confirmation');
  }
  await confirm.loc.click();
  await confirm.loc.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  if (await confirm.loc.isVisible().catch(() => false)) {
    throw new SkipTicket('Work in Progress panel remained open after Confirm');
  }

  await page.waitForTimeout(1500);
  current = await relocateRow(page, row.ticketNo);
  if (!current) {
    await openMyOpenRequests(page);
    current = await relocateRow(page, row.ticketNo);
  }
  if (!current) throw new SkipTicket('ticket row not found after Work in Progress confirmation');
  console.log(`${row.ticketNo}: Work in Progress confirmed; continuing to Resolved.`);
  return current;
}

/**
 * Resolves one ticket from the list.
 *   A. Open "Submit as:" and select Resolved.
 *   B. For violated tickets, answer the SLA prompt, then select Resolved again.
 *   C. Type COMMENT_TEXT in the Comment area and click Confirm.
 * In dry-run mode nothing is clicked on the ticket; it stops once the Resolved link
 * is located and returns false.
 * Throws SkipTicket if the row has no usable control.
 */
async function resolveFromList(page, row) {
  // Submit as -> Resolved. If the control is missing, reload the list once.
  let current = row;
  let submitText = null;
  for (let attempt = 1; attempt <= 2 && !submitText; attempt++) {
    if (attempt === 2) {
      console.log(`${row.ticketNo}: Submit as not visible. Reloading the list and finding the row again.`);
      await openMyOpenRequests(page);
      current = await relocateRow(page, row.ticketNo);
      if (!current) throw new SkipTicket('row not found after reloading the list');
    }
    await current.locator.scrollIntoViewIfNeeded().catch(() => {});
    const candidate = current.locator.getByText(/^\s*Submit as:/i)
      .filter({ visible: true })
      .first();
    const ok = await candidate.waitFor({ state: 'visible', timeout: 8000 })
      .then(() => true)
      .catch(() => false);
    if (ok) submitText = candidate;
  }
  if (!submitText && row.violated) {
    const trigger = await findStatusTrigger(current.locator);
    if (trigger) {
      console.log(`${row.ticketNo}: no Submit as control; using Work in Progress before Resolved.`);
      current = await advanceThroughWorkInProgress(page, current);
      const candidate = current.locator.getByText(/^\s*Submit as:/i)
        .filter({ visible: true })
        .first();
      const ok = await candidate.waitFor({ state: 'visible', timeout: 10000 })
        .then(() => true)
        .catch(() => false);
      if (ok) submitText = candidate;
    }
  }
  if (!submitText) {
    await page.screenshot({ path: `${row.ticketNo}-no-submit.png`, fullPage: true }).catch(() => {});
    throw new SkipTicket('no visible "Submit as:" control after 15 seconds');
  }

  const submitBtn = submitText.locator(
    'xpath=ancestor-or-self::*[self::button or @role="button" or contains(@class,"dropdown") or contains(@class,"btn")][1]'
  );
  const target = (await submitBtn.count()) ? submitBtn.first() : submitText;

  const box = await target.boundingBox();
  const width = box ? box.width : 0;
  await target.click({
    position: { x: Math.max(width - 8, 1), y: Math.max((box?.height ?? 10) / 2, 1) }
  });

  const resolved = await findVisible(page, s => s.locator(RESOLVED_LINK), 10000);
  if (!resolved) {
    await dumpDiagnostics(page, `${row.ticketNo} Resolved link not found`);
    await fail(page, `${row.ticketNo}-dropdown`,
      `Resolved option did not appear for ${row.ticketNo}.`);
  }

  if (DRY_RUN) {
    console.log(`${row.ticketNo}: Resolved link located. Not clicked because CONFIRM_RESOLVE is not "yes".`);
    await page.keyboard.press('Escape').catch(() => {});
    return false;
  }

  await resolved.loc.click();
  await page.waitForTimeout(1000);
  await dismissSessionPopup(page);

  // The SLA reason form appears after selecting Resolved.
  if (row.violated) {
    const reasonUpdated = await handleViolationReason(page, row.ticketNo);
    if (reasonUpdated) await reselectResolvedAfterViolation(page, row.ticketNo);
  }

  // Comment, then Confirm
  const entered = await enterComment(page);
  if (!entered) {
    await dumpDiagnostics(page, `${row.ticketNo} comment not entered`);
    await fail(page, `${row.ticketNo}-comment`,
      `Could not type "${COMMENT_TEXT}" into the Comment area. Ticket NOT confirmed.`);
  }

  const confirm = await findVisible(page, s =>
    s.getByRole('button', { name: /^confirm$/i })
      .or(s.getByText(/^\s*Confirm\s*$/i)),
    10000
  );
  if (!confirm) {
    await dumpDiagnostics(page, `${row.ticketNo} Confirm not found`);
    await fail(page, `${row.ticketNo}-confirm`, 'Confirm button did not appear.');
  }
  if (await syncAndReadSubmittedComment(page) !== COMMENT_TEXT) {
    await dumpDiagnostics(page, `${row.ticketNo} submitted comment missing before Confirm`);
    await fail(page, `${row.ticketNo}-comment-missing`,
      'The comment was not present in the submitted form field. Ticket was NOT confirmed.');
  }
  await confirm.loc.click();

  await confirm.loc.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  if (await confirm.loc.isVisible().catch(() => false)) {
    await fail(page, `${row.ticketNo}-not-closed`,
      'Clicked Confirm but the dialog is still open. Ticket may not be resolved.');
  }

  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(3000);
  console.log(`${row.ticketNo} resolved with comment "${COMMENT_TEXT}"`);
  return true;
}

async function isTicketListView(page) {
  for (const frame of page.frames()) {
    if (await frame.locator('#configuredFiltersList').count().catch(() => 0)) return true;
  }
  return false;
}

async function openHelpdeskList(page, force = false) {
  await dismissSessionPopup(page);
  if (!force && await isTicketListView(page)) return;

  await page.mouse.move(5, 300);
  const processes = await findVisible(page,
    s => s.getByText(/^\s*Processes\s*$/i), 15000);
  if (!processes) await fail(page, 'no-processes',
    'Processes menu was not available after restoring the ITSM session.');
  await processes.loc.hover();
  await processes.loc.click();

  const helpdesk = await findVisible(page,
    s => s.getByText(/^\s*IT\s*Helpdesk\s*$/i), 15000);
  if (!helpdesk) await fail(page, 'no-helpdesk',
    'IT Helpdesk menu item was not available after opening Processes.');
  await helpdesk.loc.click();

  const list = await findVisible(page, s => s.locator('#configuredFiltersList'), 20000);
  if (!list) await fail(page, 'ticket-list-not-open',
    'IT Helpdesk opened, but its ticket list did not load.');
  await dismissSessionPopup(page);
}

/** Selects and verifies the actual "My Open Request" saved-filter entry. */
async function openMyOpenRequests(page) {
  const presetPattern = /^\s*My\s*Open\s*Request(?:\s*\([\d,]+\))?\s*$/i;
  const findPreset = () => findVisible(page, s =>
    s.locator('#configuredFiltersList .filterGroupLst > li > a')
      .filter({ hasText: presetPattern }),
    1000
  );
  const isFilterMenuOpen = async () => {
    for (const frame of page.frames()) {
      const links = frame.locator('#configuredFiltersList .filterGroupLst > li > a')
        .filter({ visible: true });
      if (await links.count().catch(() => 0)) return true;
    }
    return false;
  };
  const findTitle = () => findVisible(page,
    s => s.locator('#configuredFiltersList .filterGroupTitle'), 1000);
  const applied = () => findVisible(page, s =>
    s.locator('#configuredFiltersList .filterGroupTitle')
      .filter({ hasText: presetPattern }),
    500
  );

  const clickFilterTrigger = async build => {
    const trigger = await findVisible(page, build, 750);
    if (!trigger) return null;
    try {
      await trigger.loc.click({ timeout: 2000 });
    } catch (err) {
      console.log(`Filter trigger click retried with DOM click: ${err.message.split('\n')[0]}`);
      await clickByScript(trigger.loc);
    }
    await page.waitForTimeout(250);
    return findPreset();
  };

  const locateOrOpenPreset = async () => {
    let option = await findPreset();
    if (option) return { option, alreadySelected: false };

    const title = await findTitle();
    if (title) {
      const current = (await title.loc.innerText().catch(() => '')).trim();
      if (presetPattern.test(current)) return { option: null, alreadySelected: true };
    }

    const triggers = [
      s => s.locator('#configuredFiltersList .filterGroupTitle'),
      s => s.locator('#configuredFiltersList .innerFilterStat.appliedFilter'),
      s => s.getByText(/^\s*Select Filter\s*$/i),
      s => s.locator('#sdFilterSetIcLnk')
    ];
    let menuOpen = await isFilterMenuOpen();
    for (const build of triggers) {
      if (menuOpen) break;
      option = await clickFilterTrigger(build);
      if (option) return { option, alreadySelected: false };
      menuOpen = await isFilterMenuOpen();
    }

    if (menuOpen) {
      for (const selector of ['#public', '#private']) {
        const accessTab = await findVisible(page, s => s.locator(selector), 750);
        if (!accessTab) continue;
        try {
          await accessTab.loc.click({ timeout: 2000 });
        } catch (err) {
          console.log(`Filter access-tab click retried with DOM click: ${err.message.split('\n')[0]}`);
          await clickByScript(accessTab.loc);
        }
        option = await findPreset();
        if (option) return { option, alreadySelected: false };
      }
    }
    return { option: null, alreadySelected: false };
  };

  for (let attempt = 0; attempt < 3; attempt++) {
    await dismissSessionPopup(page);
    await openHelpdeskList(page);

    const selection = await locateOrOpenPreset();
    if (selection.alreadySelected) return;
    if (selection.option) {
      await selection.option.loc.click();
      await waitForTicketListReady(page);
      if (await applied()) {
        console.log('Verified the My Open Request filter is applied.');
        return;
      }
      await dismissSessionPopup(page);
    }

    if (attempt === 0) {
      console.log('My Open Request was not selectable; reloading and restoring the ticket list.');
      await page.reload({ waitUntil: 'domcontentloaded' });
    } else if (attempt === 1) {
      console.log('Retrying filter selection after reopening IT Helpdesk.');
      await openHelpdeskList(page, true);
    }
  }

  for (const frame of page.frames()) {
    const choices = await frame.evaluate(() => ({
      titles: Array.from(document.querySelectorAll('#configuredFiltersList .filterGroupTitle'))
        .map(el => ({ text: (el.textContent || '').trim(), visible: el.getClientRects().length > 0 })),
      presets: Array.from(document.querySelectorAll('#configuredFiltersList .filterGroupLst > li > a'))
        .map(el => ({ text: (el.textContent || '').trim(), visible: el.getClientRects().length > 0 }))
    })).catch(() => null);
    if (choices) console.log(`Filter diagnostic ${frame.url()}: ${JSON.stringify(choices)}`);
  }
  await fail(page, 'no-open-option',
    '"My Open Request" could not be opened or verified after restoring the session and retrying the filter menu.');
}

async function runResolution(page) {
  if (!PASSWORD) throw new Error('Please set the ITSM_PASS environment variable');

  // 1. Login, including any known session-conflict prompt.
  await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });
  await dismissSessionPopup(page);

  // 2. Re-enter IT Helpdesk if the login flow redirected to the home page.
  await openHelpdeskList(page);

  // 3. Select "My Open Request"
  await openMyOpenRequests(page);

  // 4. Resolve only violated tickets whose Submitted and Last updated dates are both
  //    older than AGE_MONTHS, one at a time.
  //    The list is re-read before each ticket because it changes after each close.
  const handled = new Set();
  const skipped = [];
  let resolvedCount = 0;
  let lastRefreshAt = 0;

  console.log(`Age rule: Submitted and Last updated must be before ${fmtDate(CUTOFF)} (${AGE_MONTHS} months ago).`);
  console.log(`Ticket resolution limit: ${MAX_RESOLVE} successfully closed ticket(s).`);
  while (resolvedCount < MAX_RESOLVE) {
    await dismissSessionPopup(page);
    await openMyOpenRequests(page);
    const found = await getTicketRows(page);
    if (!found || found.rows.length === 0) {
      console.log('No tickets left in My Open Request.');
      break;
    }

    const eligibleCount = found.rows.filter(row => row.eligible).length;
    console.log(
      `Fetched ${found.rows.length} open ticket(s): ${eligibleCount} eligible, ` +
      `${found.rows.length - eligibleCount} ignored.`
    );
    for (const row of found.rows) {
      const updatedText = row.updated ? fmtDate(row.updated)
        : row.updatedAgeDays === null ? 'unreadable'
        : Math.round(row.updatedAgeDays) + ' days ago';
      console.log(`  row ${row.ticketNo}: violated=${row.violated} submitted=${fmtDate(row.submitted)} ` +
        `last-updated=${updatedText} eligible=${row.eligible}`);
    }
    const unreadable = found.rows.filter(row => row.violated && (!row.submitted ||
      (!row.updated && row.updatedAgeDays === null))).length;
    if (unreadable) {
      console.log(`WARNING: ${unreadable} violated ticket(s) had no readable Submitted or Last updated date and were ignored.`);
    }

    const next = await nextTicketToResolve(found.rows, handled, skipped);
    if (!next) {
      if (await advanceToNextTicketPage(page, found.rows)) continue;
      console.log('No more eligible tickets in My Open Request.');
      break;
    }

    handled.add(next.ticketNo);
    console.log(
      `Ticket ${handled.size}: ${next.ticketNo} (violated, submitted ${fmtDate(next.submitted)}, ` +
      `last updated ${next.updated ? fmtDate(next.updated) : `about ${Math.round(next.updatedAgeDays)} days ago`})`
    );

    try {
      if (await resolveFromList(page, next)) resolvedCount++;
    } catch (err) {
      if (err instanceof SkipTicket) {
        skipped.push(next.ticketNo);
        console.log(`Skipping ${next.ticketNo}: ${err.message}`);
        await page.keyboard.press('Escape').catch(() => {});
      } else {
        const loginForm = await findVisible(page, s => s.locator('#userName'), 500);
        let sessionPrompt = await findVisible(page,
          s => s.getByText(/Do you want to Sign-In|Already signed in/i), 500);
        if (sessionPrompt) {
          const promptBox = await sessionPrompt.loc.boundingBox().catch(() => null);
          const viewport = page.viewportSize() ||
            await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
          if (!intersectsViewport(promptBox, viewport)) {
            console.log('Ignoring off-screen session text while classifying the interrupted action:', {
              frameUrl: sessionPrompt.scope.url(),
              box: promptBox,
            });
            sessionPrompt = null;
          }
        }
        const loginRoute = page.frames().some(frame => /LoginPage\.do/i.test(frame.url()));
        if (!loginForm && !sessionPrompt && !loginRoute) throw err;

        console.log(`${next.ticketNo}: session interrupted the action; recovering and checking the open list without retrying this ticket.`);
        await dismissSessionPopup(page);
        await openMyOpenRequests(page);
        skipped.push(next.ticketNo);
        console.log(`${next.ticketNo}: outcome may be partial; it will not be retried automatically to avoid duplicate state changes.`);
      }
    }

    if (resolvedCount - lastRefreshAt >= REFRESH_EVERY && resolvedCount < MAX_RESOLVE) {
      lastRefreshAt = resolvedCount;
      console.log(`Refreshing the ITSM page after ${resolvedCount} close(s) to keep it responsive.`);
      await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
      await page.waitForTimeout(3000);
      await dismissSessionPopup(page);
      await waitForTicketListReady(page);
    }

    await openMyOpenRequests(page);
  }

  if (resolvedCount >= MAX_RESOLVE) {
    console.log(`Stopped at MAX_RESOLVE=${MAX_RESOLVE}; open tickets may remain.`);
  }

  console.log(DRY_RUN
    ? `Dry run finished. Checked ${handled.size} ticket(s). Nothing was closed.`
    : `Finished. Resolved ${resolvedCount} ticket(s).`);
  if (skipped.length) {
    console.log(`Skipped ${skipped.length} ticket(s): ${skipped.join(', ')}`);
  }
  if (!DRY_RUN && skipped.length) {
    await fail(page, 'tickets-skipped',
      `${skipped.length} ticket(s) could not be resolved: ${skipped.join(', ')}`);
  }
}

/** Closes every browser session opened by this run. The script does not log out of ITSM. */
async function endSession(page, context, browser) {
  try {
    for (const c of browser.contexts()) {
      await c.close().catch(() => {});
    }
    await browser.close().catch(() => {});
    console.log('All browser sessions closed.');
  } catch (err) {
    console.log('Browser close failed: ' + err.message.split('\n')[0]);
  }
}

test('Resolve violated tickets older than AGE_MONTHS', async ({ page, context, browser }) => {
  test.setTimeout(1200000); // up to 20 minutes for a full list
  try {
    await runResolution(page);
  } finally {
    await endSession(page, context, browser);
  }
});
