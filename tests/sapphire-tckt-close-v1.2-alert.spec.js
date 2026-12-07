const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

// ---- Owner alert settings ----
// Alert: violated SLA, submitted more than this many months ago, still open.
const ALERT_MIN_AGE_MONTHS = 3;
// Poll the open list every 10 minutes, for up to 2 hours, after alerting.
const POLL_INTERVAL_MS = 10 * 60 * 1000;
const POLL_MAX_MS = 2 * 60 * 60 * 1000;
// Remembers which tickets were already alerted, so each ticket gets only one alert.
const ALERT_STATE_FILE = path.join(__dirname, '..', 'alerts-sent.json');
// Owner email, keyed by the employee number shown after "Supported by".
// Set OWNER_EMAIL_1023992 in the environment (for example: $env:OWNER_EMAIL_1023992 = "name@apollo...").
const OWNER_EMAILS = {
  '1023992': process.env.OWNER_EMAIL_1023992 || '',
};


const LOGIN_URL =
  process.env.ITSM_URL ||
  'https://itsmhd.apollohospitals.com/SapphireIMS/LoginPage.do';
const USERNAME = process.env.ITSM_USER || '1500298';
const PASSWORD = process.env.ITSM_PASS;
const CONFIRM_RESOLVE = process.env.CONFIRM_RESOLVE === 'yes';
const DRY_RUN = !CONFIRM_RESOLVE;
// Sends owner alerts and runs the poll. Separate from CONFIRM_RESOLVE, so alerts can be sent without closing tickets.
const SEND_ALERTS = process.env.SEND_ALERTS === 'yes';

// Safety cap: the most tickets one run will resolve
const MAX_RESOLVE = parseInt(process.env.MAX_RESOLVE || '50', 10);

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

/** True only for a real "Violated" SLA, not "Not Violated". */
function isViolated(text) {
  return /\bviolated\b/i.test(text.replace(/not\s+violated/gi, ''));
}

/** True only when the row explicitly identifies the SLA as "Not Violated". */
function isNotViolated(text) {
  return /\bnot\s+violated\b/i.test(text);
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
 * Closes the "Already signed in" popup (Ok only, never Sign Out) if it is showing.
 */
async function dismissSessionPopup(page) {
  if (/\/ITSM\/setSessionData\.do/i.test(page.url())) {
    await fail(page, 'manual-security-verification-required',
      'The session redirected to Security Details. Complete any required account verification manually before rerunning.');
  }

  for (let attempt = 0; attempt < 4; attempt++) {
    // Prompt-like text can flash while ITSM is still loading. Only stop if it is still
    // there after two rechecks, 3 seconds apart.
    const signInPrompt = await findVisible(page,
      s => s.getByText(/Do you want to Sign-In/i), 500);
    if (signInPrompt) {
      let confirmed = true;
      for (let i = 0; i < 2 && confirmed; i++) {
        await page.waitForTimeout(3000);
        confirmed = !!(await findVisible(page,
          s => s.getByText(/Do you want to Sign-In/i), 500));
      }
      if (confirmed) {
        await fail(page, 'manual-session-sign-in-required',
          'A sign-in prompt appeared and stayed on screen. Complete session verification manually; automation did not choose Yes or No.');
      }
      console.log('Sign-in-like text disappeared while the page loaded. Continuing.');
    }

    const popup = await findVisible(page, s => s.getByText(/Already signed in/i), 500);
    if (!popup) return;

    console.log('Dismissing the "Already signed in" popup with Ok.');
    const ok = await findVisible(page, s =>
      s.getByRole('button', { name: /^\s*ok\s*$/i })
        .or(s.getByText(/^\s*Ok\s*$/)),
      3000
    );
    if (!ok) {
      await fail(page, 'already-signed-in-popup',
        'The "Already signed in" popup appeared, but its Ok button was not found.');
    }
    await clickByScript(ok.loc);
    await page.waitForTimeout(500);
  }

  const promptRemains = await findVisible(page,
    s => s.getByText(/Do you want to Sign-In|Already signed in/i), 1000);
  if (promptRemains) {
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
          violated: isViolated(t.text),
          notViolated: isNotViolated(t.text),
          locator: marked.nth(i)
        }))
      };
    }
  }
  return null;
}

/** Advances to the next ticket-list page, failing rather than silently stopping if pagination is unknown. */
async function advanceToNextTicketPage(page, currentRows) {
  await dismissSessionPopup(page);
  await waitForTicketListReady(page);

  const currentTicketNos = new Set(currentRows.map(row => row.ticketNo));
  for (const frame of page.frames()) {
    await frame.evaluate(() => {
      const row = document.querySelector('[data-qa-row]');
      let ancestor = row ? row.parentElement : null;
      while (ancestor && ancestor !== document.body) {
        const style = window.getComputedStyle(ancestor);
        if (ancestor.scrollHeight > ancestor.clientHeight + 8 &&
            /(auto|scroll)/i.test(style.overflowY)) {
          ancestor.scrollTop = ancestor.scrollHeight;
          return;
        }
        ancestor = ancestor.parentElement;
      }
      const scroller = document.scrollingElement || document.documentElement;
      scroller.scrollTop = scroller.scrollHeight;
    }).catch(() => {});
  }
  await page.waitForTimeout(500);
  await dismissSessionPopup(page);
  await waitForTicketListReady(page);

  const afterScroll = await getTicketRows(page);
  if (afterScroll?.rows.some(row => !currentTicketNos.has(row.ticketNo))) {
    console.log(`Scrolling loaded more tickets (${afterScroll.rows.length} ticket(s) found).`);
    return true;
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
 * Picks the next non-violated ticket to handle.
 * Any eligible ticket without a visible Submit as control is marked handled and recorded in `skipped`.
 */
async function nextTicketToResolve(rows, handled, skipped) {
  const pending = rows.filter(r => r.notViolated && !handled.has(r.ticketNo));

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
 * The mouse down/up/click event method is tried first, since it is the one that worked.
 */
async function pressPromptYes(page, yes, ticketNo) {
  const attempts = [
    ['mouse down, up and click events', async () => {
      await yes.loc.evaluate(el => {
        el.scrollIntoView({ block: 'center' });
        for (const type of ['mousedown', 'mouseup', 'click']) {
          el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
        }
      });
    }],
    ['mouse click at centre', async () => {
      await yes.loc.scrollIntoViewIfNeeded().catch(() => {});
      await page.waitForTimeout(300);
      const b = await yes.loc.boundingBox();
      if (!b) throw new Error('no bounding box');
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    }],
    ['element.click()', async () => clickByScript(yes.loc)],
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
 *   2. "Reason for violation (...)" form -> choose "Other", enter the reason, click Update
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

  const reasonForm = await pressPromptYes(page, yes, ticketNo);
  if (!reasonForm) {
    await dumpReasonTexts(page, ticketNo);
    await fail(page, `${ticketNo}-yes-failed`,
      'Yes did not open the reason form by any method. See the "Yes button" and "Visible reason text" sections in the log.');
  }

  // 3. Choose "Other"
  const chosen = await chooseReasonOther(page, reasonForm, ticketNo);
  if (!chosen) {
    await fail(page, `${ticketNo}-no-other`,
      `"${VIOLATION_REASON}" could not be selected. See the "Reason area" table and the candidates line in the log, and ${ticketNo}-reason-dropdown.png.`);
  }
  await page.waitForTimeout(500);

  // 4. Enter the required reason detail.
  let detail = reasonForm.scope.getByPlaceholder(/Enter Reason Here/i).first();
  if (!(await detail.isVisible().catch(() => false))) {
    detail = reasonForm.scope.locator('textarea:visible').last();
  }
  if (!(await detail.isVisible().catch(() => false))) {
    await fail(page, `${ticketNo}-no-reason-text`,
      'The "Enter Reason Here" text box was not visible after selecting Other.');
  }
  await detail.fill(VIOLATION_TEXT);
  const typed = (await detail.inputValue().catch(async () =>
    detail.innerText().catch(() => '')
  )).trim();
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
  await dismissSessionPopup(page);
  let row = await relocateRow(page, ticketNo);
  if (!row) {
    await openMyOpenRequests(page);
    row = await relocateRow(page, ticketNo);
  }
  if (!row) {
    await fail(page, `${ticketNo}-row-after-reason`,
      'Ticket row was not found after saving the violation reason.');
  }

  await row.locator.scrollIntoViewIfNeeded().catch(() => {});
  const submitText = row.locator.getByText(/^\s*Submit as:/i)
    .filter({ visible: true }).first();
  if (!(await submitText.waitFor({ state: 'visible', timeout: 8000 })
    .then(() => true).catch(() => false))) {
    await fail(page, `${ticketNo}-submit-after-reason`,
      'Submit as control was not visible after saving the violation reason.');
  }

  const submitButton = submitText.locator(
    'xpath=ancestor-or-self::*[self::button or @role="button" or contains(@class,"dropdown") or contains(@class,"btn")][1]'
  );
  const target = (await submitButton.count()) ? submitButton.first() : submitText;
  const box = await target.boundingBox();
  await target.click({
    position: { x: Math.max((box?.width ?? 10) - 8, 1), y: Math.max((box?.height ?? 10) / 2, 1) }
  });

  const resolved = await findVisible(page, scope => scope.locator(RESOLVED_LINK), 10000);
  if (!resolved) {
    await dumpDiagnostics(page, `${ticketNo} Resolved option missing after reason update`);
    await fail(page, `${ticketNo}-resolved-after-reason`,
      'Resolved option did not appear after saving the violation reason.');
  }
  await resolved.loc.click();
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


/** Date from "Submitted Time yyyy-mm-dd" in the row text, or null. */
function parseSubmittedDate(text) {
  const m = /Submitted Time\s*(\d{4}-\d{2}-\d{2})/i.exec(text || '');
  return m ? new Date(`${m[1]}T00:00:00`) : null;
}

/** True when the date is earlier than `months` months before today. */
function isOlderThanMonths(date, months) {
  if (!date) return false;
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - months);
  return date < cutoff;
}

/** { name, id } from "Supported by Name - 1234567" in the row text, or null. */
function parseSupportedBy(text) {
  const m = /Supported by\s+(.+?)\s*-\s*(\d{5,})/i.exec(text || '');
  return m ? { name: m[1].trim(), id: m[2] } : null;
}

/** Violated SLA, submitted more than ALERT_MIN_AGE_MONTHS ago, still in the open list. */
function isAlertCandidate(row) {
  return row.violated && isOlderThanMonths(parseSubmittedDate(row.text), ALERT_MIN_AGE_MONTHS);
}

function loadAlertState() {
  try {
    return JSON.parse(fs.readFileSync(ALERT_STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function saveAlertState(state) {
  fs.writeFileSync(ALERT_STATE_FILE, JSON.stringify(state, null, 2));
}

/** Sends one email to the ticket owner. Needs SMTP_HOST, SMTP_USER, SMTP_PASS (and optional SMTP_PORT, SMTP_SECURE, ALERT_FROM). */
async function sendOwnerAlert(row, owner, to) {
  const nodemailer = require('nodemailer');
  // Login is optional: an internal relay usually needs no username or password.
  if (!process.env.SMTP_HOST) throw new Error('SMTP_HOST is not set.');
  const useLogin = !!process.env.SMTP_USER;
  if (useLogin && !process.env.SMTP_PASS) throw new Error('SMTP_USER is set but SMTP_PASS is not.');
  if (!useLogin && !process.env.ALERT_FROM) throw new Error('Without SMTP_USER, set ALERT_FROM to the sender address.');

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '25', 10),
    secure: process.env.SMTP_SECURE === 'true',
    ...(useLogin ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } } : {}),
    tls: { rejectUnauthorized: process.env.SMTP_ALLOW_SELF_SIGNED === 'true' ? false : true },
  });
  const submitted = parseSubmittedDate(row.text);
  const submittedText = submitted ? submitted.toISOString().slice(0, 10) : 'unknown';
  await transporter.sendMail({
    from: process.env.ALERT_FROM || process.env.SMTP_USER,
    to,
    subject: `ACTION: please close ${row.ticketNo} (violated SLA, open over ${ALERT_MIN_AGE_MONTHS} months)`,
    text:
      `Ticket ${row.ticketNo} is still open in ITSM My Open Request.\n` +
      `SLA status: Violated\n` +
      `Submitted: ${submittedText}\n` +
      `Supported by: ${owner.name} - ${owner.id}\n\n` +
      `Please close this ticket in ITSM.\n`,
  });
}

/** Collects the ticket numbers in My Open Request across all pages. */
async function collectOpenTicketNos(page) {
  const open = new Set();
  let found = await getTicketRows(page);
  while (found && found.rows.length) {
    found.rows.forEach(r => open.add(r.ticketNo));
    if (!(await advanceToNextTicketPage(page, found.rows))) break;
    found = await getTicketRows(page);
  }
  return open;
}

/**
 * Checks every 10 minutes, for up to 2 hours, whether the alerted tickets have left
 * My Open Request. Stops early once all of them are closed. Does not send new alerts.
 */
async function pollAlertedTickets(page, ticketNos) {
  const pending = new Set(ticketNos);
  const startedAt = Date.now();
  console.log(`Polling ${pending.size} alerted ticket(s) every ${POLL_INTERVAL_MS / 60000} min for up to ${POLL_MAX_MS / 3600000} hours.`);

  while (pending.size && Date.now() - startedAt < POLL_MAX_MS) {
    await page.waitForTimeout(POLL_INTERVAL_MS);
    await openMyOpenRequests(page);
    const open = await collectOpenTicketNos(page);
    for (const t of [...pending]) {
      if (!open.has(t)) {
        console.log(`${t}: no longer in My Open Request (closed).`);
        pending.delete(t);
      }
    }
    console.log(`Poll: ${pending.size} alerted ticket(s) still open.`);
  }

  if (pending.size) {
    console.log(`Polling ended. Still open after the poll window: ${[...pending].join(', ')}`);
  } else {
    console.log('All alerted tickets have left My Open Request.');
  }
}

test('Resolve non-violated tickets only', async ({ page }) => {
  test.setTimeout(4 * 60 * 60 * 1000); // room for the 2-hour poll window // up to 20 minutes for a full list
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

  // 4. Resolve only non-violated tickets, one at a time.
  //    The list is re-read before each ticket because it changes after each close.
  const handled = new Set();
  const skipped = [];
  let resolvedCount = 0;
  const alertsSent = loadAlertState();
  const alertCandidates = new Map();

  console.log(`Ticket resolution limit: ${MAX_RESOLVE} successfully closed ticket(s).`);
  while (resolvedCount < MAX_RESOLVE) {
    const found = await getTicketRows(page);
    if (!found || found.rows.length === 0) {
      console.log('No tickets left in My Open Request.');
      break;
    }

    for (const row of found.rows) {
      if (isAlertCandidate(row) && !alertsSent[row.ticketNo]) {
        alertCandidates.set(row.ticketNo, row);
      }
    }

    const nonViolatedCount = found.rows.filter(row => row.notViolated).length;
    const ignoredCount = found.rows.length - nonViolatedCount;
    console.log(
      `Fetched ${found.rows.length} open ticket(s): ${nonViolatedCount} non-violated, ` +
      `${ignoredCount} not explicitly non-violated (ignored).`
    );

    const next = await nextTicketToResolve(found.rows, handled, skipped);
    if (!next) {
      if (await advanceToNextTicketPage(page, found.rows)) continue;
      console.log('No more eligible tickets in My Open Request.');
      break;
    }

    handled.add(next.ticketNo);
    console.log(`Ticket ${handled.size}: ${next.ticketNo} (${next.violated ? 'violated' : 'not violated'})`);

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

  // ---- Owner alerts and polling ----
  const alerted = [];
  for (const [ticketNo, row] of alertCandidates) {
    const owner = parseSupportedBy(row.text);
    if (!owner) {
      console.log(`${ticketNo}: "Supported by" not found on the row. No alert sent.`);
      continue;
    }
    const to = OWNER_EMAILS[owner.id];
    if (!to) {
      console.log(`${ticketNo}: no email set for ${owner.name} - ${owner.id}. Set OWNER_EMAIL_${owner.id}. No alert sent.`);
      continue;
    }
    if (!SEND_ALERTS) {
      console.log(`${ticketNo}: would alert ${to} (SEND_ALERTS is not "yes", nothing sent).`);
      continue;
    }
    await sendOwnerAlert(row, owner, to);
    alertsSent[ticketNo] = { sentAt: new Date().toISOString(), to };
    saveAlertState(alertsSent);
    alerted.push(ticketNo);
    console.log(`${ticketNo}: alert sent to ${to}.`);
  }
  if (alerted.length) {
    await pollAlertedTickets(page, alerted);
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
});