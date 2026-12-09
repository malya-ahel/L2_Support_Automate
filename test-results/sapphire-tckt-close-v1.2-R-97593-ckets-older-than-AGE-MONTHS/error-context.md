# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: sapphire-tckt-close-v1.2.spec.js >> Resolve violated tickets older than AGE_MONTHS
- Location: tests\sapphire-tckt-close-v1.2.spec.js:1450:1

# Error details

```
Error: Could not find the ticket list Next-page control. Remaining pages were not checked. URL: https://itsmhd.apollohospitals.com/ITSM/viewTicketList.do?changeProject=yes&projectId=3. Screenshot: ticket-next-page-not-found.png
```

# Test source

```ts
  77  |     // Day first (dd/mm/yyyy), the usual order in India
  78  |     return new Date(+m[3], +m[2] - 1, +m[1]);
  79  |   }
  80  |   if ((m = t.match(/^(\d{1,2})[- ]([A-Za-z]{3,9})[- ,]+(\d{4})/))) {
  81  |     const mon = MONTH_INDEX[m[2].slice(0, 3).toLowerCase()];
  82  |     return mon === undefined ? null : new Date(+m[3], mon, +m[1]);
  83  |   }
  84  |   if ((m = t.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/))) {
  85  |     const mon = MONTH_INDEX[m[1].slice(0, 3).toLowerCase()];
  86  |     return mon === undefined ? null : new Date(+m[3], mon, +m[2]);
  87  |   }
  88  |   return null;
  89  | }
  90  | 
  91  | /** Formats a Date as YYYY-MM-DD using local time (for logs). */
  92  | function fmtDate(d) {
  93  |   if (!d) return 'unknown';
  94  |   return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  95  | }
  96  | 
  97  | /**
  98  |  * Reads a ticket row's SLA state and dates.
  99  |  * eligible = Violated, and both Submitted and Last updated are before CUTOFF.
  100 |  */
  101 | // The list shows Last Updated as relative text, e.g. "42 Minutes ago" or "3 Months ago".
  102 | // Matches single and combined units: "3 Hours ago", "12 Month & 14 Days ago", "1 Year & 2 Months ago"
  103 | const RELATIVE_UPDATED_RE = /Last\s*Updated\s*:?\s*((?:\d+\s*(?:minute|hour|day|week|month|year)s?\s*(?:&|and|,)?\s*)+)ago/i;
  104 | const UNIT_DAYS = { minute: 1 / 1440, hour: 1 / 24, day: 1, week: 7, month: 30, year: 365 };
  105 | 
  106 | /** Age in days of a relative "Last Updated" value, or null if there is none. */
  107 | function relativeUpdatedAgeDays(text) {
  108 |   const m = text.match(RELATIVE_UPDATED_RE);
  109 |   if (!m) return null;
  110 |   let days = 0;
  111 |   for (const part of m[1].matchAll(/(\d+)\s*(minute|hour|day|week|month|year)s?/gi)) {
  112 |     days += parseInt(part[1], 10) * UNIT_DAYS[part[2].toLowerCase()];
  113 |   }
  114 |   return days;
  115 | }
  116 | 
  117 | /**
  118 |  * Reads a ticket row's SLA state and dates.
  119 |  * eligible = Violated, Submitted before CUTOFF, and Last updated before CUTOFF.
  120 |  * A relative Last updated ("N Months ago") counts as old only when clearly past the
  121 |  * cutoff (31 days per month), so a borderline "3 Months ago" is never closed.
  122 |  */
  123 | function describeRow(text) {
  124 |   const submitted = parseTicketDate((text.match(SUBMITTED_RE) || [])[1]);
  125 |   const updated = parseTicketDate((text.match(UPDATED_RE) || [])[1]);
  126 |   const updatedAgeDays = relativeUpdatedAgeDays(text);
  127 |   const violated = isViolated(text);
  128 |   const submittedOld = !!submitted && submitted < CUTOFF;
  129 |   const updatedOld = updated
  130 |     ? updated < CUTOFF
  131 |     : updatedAgeDays !== null && updatedAgeDays >= AGE_MONTHS * 31;
  132 |   return { violated, submitted, updated, updatedAgeDays, eligible: violated && submittedOld && updatedOld };
  133 | }
  134 | 
  135 | /**
  136 |  * Finds the first visible match for `build` in the main page or any frame.
  137 |  * Polls until found or the timeout expires. Returns { scope, loc } or null.
  138 |  * `build` receives a Page or Frame and must return a Locator.
  139 |  */
  140 | async function findVisible(page, build, timeout = 10000) {
  141 |   const deadline = Date.now() + timeout;
  142 |   while (true) {
  143 |     for (const scope of page.frames()) {
  144 |       const loc = build(scope).filter({ visible: true }).first();
  145 |       if (await loc.isVisible().catch(() => false)) {
  146 |         return { scope, loc };
  147 |       }
  148 |     }
  149 |     if (Date.now() >= deadline) return null;
  150 |     await page.waitForTimeout(250);
  151 |   }
  152 | }
  153 | 
  154 | function intersectsViewport(box, viewport) {
  155 |   return !!box &&
  156 |     box.x < viewport.width &&
  157 |     box.x + box.width > 0 &&
  158 |     box.y < viewport.height &&
  159 |     box.y + box.height > 0;
  160 | }
  161 | 
  162 | /**
  163 |  * Clicks an element by scrolling it into view and calling click() on it directly.
  164 |  * Used where Playwright's normal click waits on "outside of the viewport".
  165 |  */
  166 | async function clickByScript(loc) {
  167 |   await loc.evaluate(el => {
  168 |     el.scrollIntoView({ block: 'center', inline: 'center' });
  169 |     el.click();
  170 |   });
  171 | }
  172 | 
  173 | /** Saves a screenshot and throws a readable error. */
  174 | async function fail(page, name, message) {
  175 |   const file = `${name}.png`;
  176 |   await page.screenshot({ path: file, fullPage: true }).catch(() => {});
> 177 |   throw new Error(`${message} URL: ${page.url()}. Screenshot: ${file}`);
      |         ^ Error: Could not find the ticket list Next-page control. Remaining pages were not checked. URL: https://itsmhd.apollohospitals.com/ITSM/viewTicketList.do?changeProject=yes&projectId=3. Screenshot: ticket-next-page-not-found.png
  178 | }
  179 | 
  180 | /**
  181 |  * Stops the run when the sign-in prompt is showing: saves a screenshot, closes the
  182 |  * browser, and throws. The script never answers the prompt.
  183 |  */
  184 | async function stopForSignIn(page) {
  185 |   await page.screenshot({ path: 'manual-session-sign-in-required.png', fullPage: true }).catch(() => {});
  186 |   const url = page.url();
  187 |   console.log('Sign-in prompt is showing. Run stopped and browser closed. Nothing was closed.');
  188 |   throw new Error(`Sign-in prompt appeared; run stopped and browser closed. URL: ${url}. Screenshot: manual-session-sign-in-required.png`);
  189 | }
  190 | 
  191 | /**
  192 |  * Closes the "Already signed in" popup (Ok only, never Sign Out) if it is showing.
  193 |  */
  194 | async function dismissSessionPopup(page) {
  195 |   if (/\/ITSM\/setSessionData\.do/i.test(page.url())) {
  196 |     await fail(page, 'manual-security-verification-required',
  197 |       'The session redirected to Security Details. Complete any required account verification manually before rerunning.');
  198 |   }
  199 | 
  200 |   for (let attempt = 0; attempt < 25; attempt++) {
  201 |     const signInPrompt = await findVisible(page,
  202 |       s => s.getByText(/Do you want to Sign-In/i), 500);
  203 |     if (signInPrompt) {
  204 |       // The prompt can flash during page load. Re-check before stopping.
  205 |       await page.waitForTimeout(2000);
  206 |       const stillThere = await findVisible(page,
  207 |         s => s.getByText(/Do you want to Sign-In/i), 500);
  208 |       if (stillThere) {
  209 |         const box = await stillThere.loc.boundingBox().catch(() => null);
  210 |         const viewport = page.viewportSize() ||
  211 |           await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  212 |         if (intersectsViewport(box, viewport)) {
  213 |           console.log('Sign-in match details:', {
  214 |             frameUrl: stillThere.scope.url(),
  215 |             frameName: stillThere.scope.name(),
  216 |             box,
  217 |           });
  218 |           await stopForSignIn(page);
  219 |         }
  220 |         console.log('Ignoring off-screen sign-in text match:', {
  221 |           frameUrl: stillThere.scope.url(),
  222 |           box,
  223 |         });
  224 |       } else {
  225 |         console.log('Sign-in prompt went away on re-check; continuing.');
  226 |       }
  227 |     }
  228 | 
  229 |     const popup = await findVisible(page, s => s.getByText(/Already signed in/i), 500);
  230 |     if (!popup) return;
  231 | 
  232 |     const popupText = await popup.loc.evaluate(el => (el.innerText || el.textContent || '').trim().slice(0, 200)).catch(() => '');
  233 |     console.log(`Dismissing the "Already signed in" popup with Ok (attempt ${attempt + 1}). Popup text: ${JSON.stringify(popupText)}`);
  234 |     const ok = await findVisible(page, s =>
  235 |       s.getByRole('button', { name: /^\s*ok\s*$/i })
  236 |         .or(s.getByText(/^\s*Ok\s*$/)),
  237 |       3000
  238 |     );
  239 |     if (!ok) {
  240 |       await fail(page, 'already-signed-in-popup',
  241 |         'The "Already signed in" popup appeared, but its Ok button was not found.');
  242 |     }
  243 |     // A real mouse click first; the script-level click doesn't always trigger the page handler.
  244 |     try {
  245 |       await ok.loc.click({ timeout: 3000 });
  246 |     } catch (err) {
  247 |       await clickByScript(ok.loc);
  248 |     }
  249 |     await page.waitForTimeout(1500);
  250 |     // If the popup is still showing, focus its Ok button and press Enter.
  251 |     if (await findVisible(page, s => s.getByText(/Already signed in/i), 500)) {
  252 |       console.log('Popup still showing; focusing Ok and pressing Enter.');
  253 |       await ok.loc.focus().catch(() => {});
  254 |       await page.keyboard.press('Enter').catch(() => {});
  255 |       await page.waitForTimeout(1500);
  256 |     }
  257 |   }
  258 | 
  259 |   const promptRemains = await findVisible(page,
  260 |     s => s.getByText(/Do you want to Sign-In|Already signed in/i), 1000);
  261 |   if (promptRemains) {
  262 |     // Still showing after all attempts: give the operator up to 2 minutes to click Ok in the browser.
  263 |     // Sign Out is never clicked by this script.
  264 |     console.log('Popup did not clear by itself. Click Ok on it in the browser window (not Sign Out). Waiting up to 2 minutes...');
  265 |     const pauseDeadline = Date.now() + 120000;
  266 |     while (Date.now() < pauseDeadline) {
  267 |       await page.waitForTimeout(2000);
  268 |       if (!(await findVisible(page, s => s.getByText(/Already signed in/i), 500))) {
  269 |         console.log('Popup cleared; continuing.');
  270 |         return;
  271 |       }
  272 |     }
  273 |     try {
  274 |       const remaining = await findVisible(page, s => s.getByText(/Already signed in/i), 500);
  275 |       if (remaining) {
  276 |         const html = await remaining.loc.evaluate(el => el.outerHTML.slice(0, 3000)).catch(() => '');
  277 |         fs.writeFileSync('session-popup-dump.html', html);
```