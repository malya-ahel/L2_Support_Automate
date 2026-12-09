# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: sapphire-tckt-close-v1.2.spec.js >> Resolve violated tickets older than AGE_MONTHS
- Location: tests\sapphire-tckt-close-v1.2.spec.js:1929:1

# Error details

```
Error: "Other" could not be selected. See the "Reason area" table and the candidates line in the log, and SR-07-25-27580-reason-dropdown.png. URL: https://itsmhd.apollohospitals.com/ITSM/viewTicketList.do?isHomePageClick=yes. Screenshot: SR-07-25-27580-no-other.png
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
      |         ^ Error: "Other" could not be selected. See the "Reason area" table and the candidates line in the log, and SR-07-25-27580-reason-dropdown.png. URL: https://itsmhd.apollohospitals.com/ITSM/viewTicketList.do?isHomePageClick=yes. Screenshot: SR-07-25-27580-no-other.png
  178 | }
  179 | 
  180 | /**
  181 |  * Clears known session prompts and re-authenticates if the app redirects to its login form.
  182 |  * Security-verification pages remain manual; this does not attempt to bypass them.
  183 |  */
  184 | async function dismissSessionPopup(page) {
  185 |   let loginSubmissions = 0;
  186 |   for (let attempt = 0; attempt < 12; attempt++) {
  187 |     if (page.url().match(/\/ITSM\/setSessionData\.do/i)) {
  188 |       await fail(page, 'manual-security-verification-required',
  189 |         'The session redirected to Security Details. Complete the required account verification manually before rerunning.');
  190 |     }
  191 | 
  192 |     const signInPrompt = await findVisible(page,
  193 |       s => s.getByText(/Do you want to Sign-In/i), 500);
  194 |     if (signInPrompt) {
  195 |       const box = await signInPrompt.loc.boundingBox().catch(() => null);
  196 |       const viewport = page.viewportSize() ||
  197 |         await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  198 |       if (!intersectsViewport(box, viewport)) {
  199 |         console.log('Ignoring off-screen sign-in text match:', {
  200 |           frameUrl: signInPrompt.scope.url(),
  201 |           box,
  202 |         });
  203 |       } else {
  204 |         const yes = signInPrompt.scope.getByRole('button', { name: /^\s*yes\s*$/i })
  205 |           .or(signInPrompt.scope.getByText(/^\s*Yes\s*$/i))
  206 |           .filter({ visible: true }).first();
  207 |         const yesVisible = await yes.isVisible().catch(() => false);
  208 |         const yesBox = yesVisible ? await yes.boundingBox().catch(() => null) : null;
  209 |         if (!yesVisible || !intersectsViewport(yesBox, viewport)) {
  210 |           await fail(page, 'sign-in-prompt-no-yes',
  211 |             'The on-screen sign-in confirmation appeared but its on-screen Yes control was not found.');
  212 |         }
  213 |         console.log('Confirming the visible ITSM sign-in prompt with Yes.');
  214 |         try {
  215 |           await yes.click({ timeout: 3000 });
  216 |         } catch (err) {
  217 |           await clickByScript(yes);
  218 |         }
  219 |         await page.waitForTimeout(1000);
  220 |         continue;
  221 |       }
  222 |     }
  223 | 
  224 |     const popup = await findVisible(page, s => s.getByText(/Already signed in/i), 500);
  225 |     if (popup) {
  226 |       const popupBox = await popup.loc.boundingBox().catch(() => null);
  227 |       const viewport = page.viewportSize() ||
  228 |         await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  229 |       if (!intersectsViewport(popupBox, viewport)) {
  230 |         console.log('Ignoring off-screen "Already signed in" text match:', {
  231 |           frameUrl: popup.scope.url(),
  232 |           box: popupBox,
  233 |         });
  234 |       } else {
  235 |         const popupText = await popup.loc.evaluate(el =>
  236 |           (el.innerText || el.textContent || '').trim().slice(0, 200)
  237 |         ).catch(() => '');
  238 |         const ok = popup.scope.getByRole('button', { name: /^\s*ok\s*$/i })
  239 |           .or(popup.scope.getByText(/^\s*Ok\s*$/i))
  240 |           .filter({ visible: true }).first();
  241 |         const okVisible = await ok.isVisible().catch(() => false);
  242 |         const okBox = okVisible ? await ok.boundingBox().catch(() => null) : null;
  243 |         if (!okVisible || !intersectsViewport(okBox, viewport)) {
  244 |           await fail(page, 'already-signed-in-popup',
  245 |             'The on-screen "Already signed in" popup was found, but its on-screen Ok button was not available.');
  246 |         }
  247 |         console.log(`Dismissing "Already signed in" with Ok (attempt ${attempt + 1}). ${JSON.stringify(popupText)}`);
  248 |         try {
  249 |           await ok.click({ timeout: 3000 });
  250 |         } catch (err) {
  251 |           await clickByScript(ok);
  252 |         }
  253 |         let popupDismissed = false;
  254 |         for (let check = 0; check < 10; check++) {
  255 |           await page.waitForTimeout(500);
  256 |           const remainingBox = await popup.loc.boundingBox().catch(() => null);
  257 |           if (!intersectsViewport(remainingBox, viewport)) {
  258 |             popupDismissed = true;
  259 |             break;
  260 |           }
  261 |         }
  262 |         if (!popupDismissed) {
  263 |           await fail(page, 'already-signed-in-popup-not-dismissed',
  264 |             'Clicked Ok, but the on-screen "Already signed in" popup remained visible.');
  265 |         }
  266 |         continue;
  267 |       }
  268 |     }
  269 | 
  270 |     const login = await findVisible(page, s => s.locator('#userName'), 500);
  271 |     if (login) {
  272 |       if (!PASSWORD) throw new Error('ITSM_PASS is required to re-authenticate after session expiry.');
  273 |       if (loginSubmissions >= 2) {
  274 |         await fail(page, 'login-retry-exhausted',
  275 |           'The ITSM login form remained visible after repeated sign-in attempts.');
  276 |       }
  277 | 
```