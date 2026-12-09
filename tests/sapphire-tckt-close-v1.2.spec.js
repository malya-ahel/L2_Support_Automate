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
 * Stops the run when the sign-in prompt is showing: saves a screenshot, closes the
 * browser, and throws. The script never answers the prompt.
 */
async function stopForSignIn(page) {
  await page.screenshot({ path: 'manual-session-sign-in-required.png', fullPage: true }).catch(() => {});
  const url = page.url();
  console.log('Sign-in prompt is showing. Run stopped and browser closed. Nothing was closed.');
  throw new Error(`Sign-in prompt appeared; run stopped and browser closed. URL: ${url}. Screenshot: manual-session-sign-in-required.png`);
}

/**
 * Closes the "Already signed in" popup (Ok only, never Sign Out) if it is showing.
 */
async function dismissSessionPopup(page) {
  if (/\/ITSM\/setSessionData\.do/i.test(page.url())) {
    await fail(page, 'manual-security-verification-required',
      'The session redirected to Security Details. Complete any required account verification manually before rerunning.');
  }

  for (let attempt = 0; attempt < 25; attempt++) {
    const signInPrompt = await findVisible(page,
      s => s.getByText(/Do you want to Sign-In/i), 500);
    if (signInPrompt) {
      // The prompt can flash during page load. Re-check before stopping.
      await page.waitForTimeout(2000);
      const stillThere = await findVisible(page,
        s => s.getByText(/Do you want to Sign-In/i), 500);
      if (stillThere) {
        const box = await stillThere.loc.boundingBox().catch(() => null);
        const viewport = page.viewportSize() ||
          await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
        if (intersectsViewport(box, viewport)) {
          console.log('Sign-in match details:', {
            frameUrl: stillThere.scope.url(),
            frameName: stillThere.scope.name(),
            box,
          });
          await stopForSignIn(page);
        }
        console.log('Ignoring off-screen sign-in text match:', {
          frameUrl: stillThere.scope.url(),
          box,
        });
      } else {
        console.log('Sign-in prompt went away on re-check; continuing.');
      }
    }

    const popup = await findVisible(page, s => s.getByText(/Already signed in/i), 500);
    if (!popup) return;

    const popupText = await popup.loc.evaluate(el => (el.innerText || el.textContent || '').trim().slice(0, 200)).catch(() => '');
    console.log(`Dismissing the "Already signed in" popup with Ok (attempt ${attempt + 1}). Popup text: ${JSON.stringify(popupText)}`);
    const ok = await findVisible(page, s =>
      s.getByRole('button', { name: /^\s*ok\s*$/i })
        .or(s.getByText(/^\s*Ok\s*$/)),
      3000
    );
    if (!ok) {
      await fail(page, 'already-signed-in-popup',
        'The "Already signed in" popup appeared, but its Ok button was not found.');
    }
    // A real mouse click first; the script-level click doesn't always trigger the page handler.
    try {
      await ok.loc.click({ timeout: 3000 });
    } catch (err) {
      await clickByScript(ok.loc);
    }
    await page.waitForTimeout(1500);
    // If the popup is still showing, focus its Ok button and press Enter.
    if (await findVisible(page, s => s.getByText(/Already signed in/i), 500)) {
      console.log('Popup still showing; focusing Ok and pressing Enter.');
      await ok.loc.focus().catch(() => {});
      await page.keyboard.press('Enter').catch(() => {});
      await page.waitForTimeout(1500);
    }
  }

  const promptRemains = await findVisible(page,
    s => s.getByText(/Do you want to Sign-In|Already signed in/i), 1000);
  if (promptRemains) {
    // Still showing after all attempts: give the operator up to 2 minutes to click Ok in the browser.
    // Sign Out is never clicked by this script.
    console.log('Popup did not clear by itself. Click Ok on it in the browser window (not Sign Out). Waiting up to 2 minutes...');
    const pauseDeadline = Date.now() + 120000;
    while (Date.now() < pauseDeadline) {
      await page.waitForTimeout(2000);
      if (!(await findVisible(page, s => s.getByText(/Already signed in/i), 500))) {
        console.log('Popup cleared; continuing.');
        return;
      }
    }
    try {
      const remaining = await findVisible(page, s => s.getByText(/Already signed in/i), 500);
      if (remaining) {
        const html = await remaining.loc.evaluate(el => el.outerHTML.slice(0, 3000)).catch(() => '');
        fs.writeFileSync('session-popup-dump.html', html);
        console.log('Saved the popup HTML to session-popup-dump.html');
      }
    } catch (err) { /* ignore */ }
    await fail(page, 'session-popup-not-dismissed',
      'The session popup remained visible after repeated attempts to dismiss it.');
  }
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
  await closeFilterPanel(page);
  await dismissSessionPopup(page);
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

  // Scroll the page and every scrollable list to the bottom, then wait for rows to render.
  // Retry several times: the list loads its rows lazily as it scrolls.
  for (let attempt = 1; attempt <= 8; attempt++) {
    for (const frame of page.frames()) {
      await frame.evaluate(() => {
        const scroller = document.scrollingElement || document.documentElement;
        scroller.scrollTop = scroller.scrollHeight;
        document.querySelectorAll('body *').forEach(el => {
          if (el.scrollHeight > el.clientHeight + 8 && /(auto|scroll)/i.test(getComputedStyle(el).overflowY)) {
            el.scrollTop = el.scrollHeight;
          }
        });
      }).catch(() => {});
    }
    await page.waitForTimeout(2500);
    await waitForTicketListReady(page);
    const afterScroll = await getTicketRows(page);
    if (afterScroll?.rows.some(row => !currentTicketNos.has(row.ticketNo))) {
      console.log(`Scrolling loaded more tickets (attempt ${attempt}, ${afterScroll.rows.length} ticket(s) found).`);
      return true;
    }
    console.log(`Scroll attempt ${attempt}: no new tickets yet.`);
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

  let next = null;
  for (const frame of page.frames()) {
    const candidates = frame.locator(nextSelector).filter({ visible: true });
    const count = await candidates.count().catch(() => 0);
    for (let i = 0; i < count; i++) {
      const loc = candidates.nth(i);
      if (await loc.isVisible().catch(() => false)) {
        next = { loc };
        break;
      }
    }
    if (next) break;
  }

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
        cls: String(el.className).slice(0, 60),
        value: (('value' in el ? el.value : el.textContent) || '').slice(0, 60)
      }))
    })).catch(() => null);
    if (!info) continue;
    if (info.stateLinks.length || info.entryBoxes.length) {
      console.log(`Frame ${scope.url()}:`);
      if (info.stateLinks.length) console.table(info.stateLinks);
      if (info.entryBoxes.length) console.table(info.entryBoxes);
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

  const control = await findReasonControl(reasonForm);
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

/**
 * Finds the frame whose body is the CKEditor editing area (class "cke_editable").
 */
async function findEditorFrame(page) {
  for (const frame of page.frames()) {
    const isEditor = await frame.evaluate(() =>
      !!document.body && (
        document.body.classList.contains('cke_editable') ||
        document.body.isContentEditable ||
        !!document.querySelector('[contenteditable="true"].cke_editable')
      )
    ).catch(() => false);
    if (isEditor) return frame;
  }
  return null;
}

/** Finds a visible plain Comment textarea, including in nested frames. */
async function findPlainComment(page) {
  for (const scope of page.frames()) {
    const plain = scope.locator('#stateComment');
    if (await plain.isVisible().catch(() => false)) return plain;
  }
  return null;
}

/** Reads the comment text and checks the "Please provide Comment" warning. */
async function commentIsOk(page, readText) {
  const text = ((await readText().catch(() => '')) || '').trim();
  const warningShown = await page.getByText(/Please provide Comment/i)
    .filter({ visible: true }).count();
  return { text, warningShown: warningShown > 0, ok: text === COMMENT_TEXT && warningShown === 0 };
}

/**
 * Types COMMENT_TEXT into the Resolved dialog's Comment field.
 * The dialog can take a few seconds to build its editor, so this waits up to
 * 8 seconds for the CKEditor body. If the editor never appears, it uses the
 * plain Comment textarea (#stateComment) when that is visible.
 * Returns true only when the text is in the box and the warning is gone.
 */
async function enterComment(page) {
  await dismissSessionPopup(page);

  const start = Date.now();
  let editorFrame = null;
  while (Date.now() - start < 15000 && !editorFrame) {
    editorFrame = await findEditorFrame(page);
    if (!editorFrame) {
      await dismissSessionPopup(page);
      await page.waitForTimeout(500);
    }
  }

  if (editorFrame) {
    const body = editorFrame.locator('body');
    await body.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.insertText(COMMENT_TEXT);
    await page.waitForTimeout(300);

    // Sync CKEditor so the underlying textarea holds the text too
    await editorFrame.evaluate(() => {
      if (window.CKEDITOR && CKEDITOR.instances) {
        Object.values(CKEDITOR.instances).forEach(ed => ed.updateElement());
      }
    }).catch(() => {});
    await page.waitForTimeout(300);

    const result = await commentIsOk(page, () => body.innerText());
    const hidden = await page.evaluate(() => {
      const ta = document.querySelector('#stateComment');
      return ta ? ta.value.trim() : '';
    }).catch(() => '');
    console.log(`CKEditor reads "${result.text}", textarea reads "${hidden}", warning visible: ${result.warningShown}`);
    return result.ok;
  }

  const plain = await findPlainComment(page);
  if (plain) {
    await plain.fill(COMMENT_TEXT);
    await plain.evaluate(el => {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.blur();
    });
    await page.waitForTimeout(300);
    const result = await commentIsOk(page, () => plain.inputValue());
    console.log(`Plain textarea reads "${result.text}", warning visible: ${result.warningShown}`);
    return result.ok;
  }

  console.log('Neither the CKEditor body nor #stateComment is visible after 8 seconds.');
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

/** Selects "My Open Request" from the Applied Filter list. */
async function openMyOpenRequests(page) {
  await dismissSessionPopup(page);

  const find = () => findVisible(page, s => s.getByText(/My\s*Open\s*Request/i), 2000);

  let option = await find();
  if (!option) {
    const currentFilter = await findVisible(page, s =>
      s.locator('#configuredFiltersList .filterGroupTitle')
        .filter({ hasText: /My\s*Resolved\s*Request/i }),
      10000
    );
    if (currentFilter) {
      await currentFilter.loc.click();
      option = await find();
    }
  }
  if (!option) {
    // After a ticket closes, the filter panel may be missing. Reload the list once.
    console.log('Filter panel not found, reloading the ticket list.');
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.waitForTimeout(3000);
    await dismissSessionPopup(page);
    option = await find();
  }

  if (!option) {
    // Reloading can leave the filter navigation closed. Re-enter IT Helpdesk,
    // then try the Applied Filter list again.
    await page.mouse.move(5, 300);
    const processes = await findVisible(page,
      s => s.getByText(/^\s*Processes\s*$/i), 15000);
    if (processes) {
      await processes.loc.hover();
      await processes.loc.click();
      const helpdesk = await findVisible(page,
        s => s.getByText(/^\s*IT\s*Helpdesk\s*$/i), 15000);
      if (helpdesk) {
        await helpdesk.loc.click();
        await page.waitForLoadState('domcontentloaded');
        await page.waitForTimeout(3000);
        await dismissSessionPopup(page);
        option = await find();
      }
    }
  }
  if (!option) await fail(page, 'no-open-option', '"My Open Request" option not found, even after reloading.');

  await option.loc.click();
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(3000);
}

async function runResolution(page) {
  if (!PASSWORD) throw new Error('Please set the ITSM_PASS environment variable');

  // 1. Login
  await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });
  await page.locator('#userName').fill(USERNAME);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#loginId').click();

  // Wait for the login page to go away before continuing
  const leftLogin = await page.waitForFunction(
    () => !document.querySelector('#userName'),
    null,
    { timeout: 30000 }
  ).then(() => true).catch(() => false);
  if (!leftLogin) {
    await fail(page, 'login-failed', 'Still on the login page after submitting. Check credentials or any error message on screen.');
  }
  await page.waitForLoadState('domcontentloaded');
  await dismissSessionPopup(page);

  // 2. Hover the left panel, then Processes -> IT Helpdesk (searched in every frame)
  await page.mouse.move(5, 300);
  const processes = await findVisible(page,
    s => s.getByText(/^\s*Processes\s*$/i), 30000);
  if (!processes) await fail(page, 'no-processes', 'Processes menu not found on the main page or in any frame.');
  await processes.loc.hover();
  await processes.loc.click();

  const helpdesk = await findVisible(page,
    s => s.getByText(/^\s*IT\s*Helpdesk\s*$/i), 15000);
  if (!helpdesk) await fail(page, 'no-helpdesk', 'IT Helpdesk menu item not found.');
  await helpdesk.loc.click();

  // 3. Select "My Open Request"
  await openMyOpenRequests(page);

  // 4. Resolve only violated tickets whose Submitted and Last updated dates are both
  //    older than AGE_MONTHS, one at a time.
  //    The list is re-read before each ticket because it changes after each close.
  const handled = new Set();
  const skipped = [];
  let resolvedCount = 0;

  console.log(`Age rule: Submitted and Last updated must be before ${fmtDate(CUTOFF)} (${AGE_MONTHS} months ago).`);
  console.log(`Ticket resolution limit: ${MAX_RESOLVE} successfully closed ticket(s).`);
  while (resolvedCount < MAX_RESOLVE) {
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
      if (!(err instanceof SkipTicket)) throw err;
      skipped.push(next.ticketNo);
      console.log(`Skipping ${next.ticketNo}: ${err.message}`);
      await page.keyboard.press('Escape').catch(() => {});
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
