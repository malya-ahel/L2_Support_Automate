# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: sapphire-tckt-close-v1.2.spec.js >> Resolve non-violated tickets only
- Location: tests\sapphire-tckt-close-v1.2.spec.js:1098:1

# Error details

```
Error: A sign-in prompt appeared. Complete session verification manually; automation did not choose Yes or No. URL: https://itsmhd.apollohospitals.com/ITSM/viewTicketList.do?isHomePageClick=yes. Screenshot: manual-session-sign-in-required.png
```

# Page snapshot

```yaml
- generic [active] [ref=f1e1]:
  - generic [ref=f1e2]:
    - link "x" [ref=f1e3] [cursor=pointer]:
      - /url: javascript:void(0)
    - generic [ref=f1e5]:
      - generic [ref=f1e6]:
        - heading "Hey, 1500298 !" [level=1] [ref=f1e7]
        - paragraph [ref=f1e8]: Do you want to Sign-In?
      - generic [ref=f1e9]:
        - button "Yes" [ref=f1e10] [cursor=pointer]
        - button "No" [ref=f1e11] [cursor=pointer]
  - generic [ref=f1e13]:
    - list [ref=f1e14]:
      - listitem [ref=f1e15]:
        - link "" [ref=f1e16] [cursor=pointer]:
          - /url: javascript:void(0)
      - listitem [ref=f1e19]:
        - link "J" [ref=f1e20] [cursor=pointer]:
          - /url: javascript:void(0)
      - listitem [ref=f1e23]:
        - link "B" [ref=f1e24] [cursor=pointer]:
          - /url: javascript:void(0)
      - listitem [ref=f1e27]:
        - link "C" [ref=f1e28] [cursor=pointer]:
          - /url: javascript:void(0)
      - listitem [ref=f1e31]:
        - link "D" [ref=f1e32] [cursor=pointer]:
          - /url: javascript:void(0)
      - listitem [ref=f1e35]:
        - link "F" [ref=f1e36] [cursor=pointer]:
          - /url: javascript:void(0)
      - listitem [ref=f1e39]:
        - link "I" [ref=f1e40] [cursor=pointer]:
          - /url: javascript:void(0)
      - listitem [ref=f1e43]:
        - link "" [ref=f1e44] [cursor=pointer]:
          - /url: javascript:void(0)
    - link "Pin Panel" [ref=f1e48] [cursor=pointer]:
      - /url: javascript:void(0)
  - link "Filter" [ref=f1e50] [cursor=pointer]:
    - /url: javascript:void(0)
  - banner [ref=f1e56]:
    - generic [ref=f1e57]:
      - link "Sapphire" [ref=f1e59] [cursor=pointer]:
        - /url: viewTicketList.do
      - generic [ref=f1e60]:
        - generic [ref=f1e61]:
          - heading [level=1] [ref=f1e62]:
            - strong [ref=f1e63]: Hello MALYA BANTA JENA - 1500298,
            - text: how can I help you today?
          - paragraph [ref=f1e64]: Got a request to be fulfilled? report an incident? I have got you covered, let me help you out.
        - generic [ref=f1e65]:
          - link [ref=f1e66] [cursor=pointer]:
            - /url: javascript:void(0)
          - textbox "Tell me, your request/incident" [ref=f1e67]
      - generic [ref=f1e68]:
        - generic [ref=f1e69]:
          - navigation:
            - list:
              - listitem [ref=f1e70]:
                - link [ref=f1e71] [cursor=pointer]:
                  - /url: "#"
                  - text: Create New
                  - strong [ref=f1e72]: +
              - listitem
              - listitem
        - link "M1" [ref=f1e74] [cursor=pointer]:
          - /url: javascript:void(0)
  - text: X
  - textbox [ref=f1e77]
```

# Test source

```ts
  1   | const { test, expect } = require('@playwright/test');
  2   | 
  3   | const LOGIN_URL =
  4   |   process.env.ITSM_URL ||
  5   |   'https://itsmhd.apollohospitals.com/SapphireIMS/LoginPage.do';
  6   | const USERNAME = process.env.ITSM_USER || '1500298';
  7   | const PASSWORD = process.env.ITSM_PASS;
  8   | const CONFIRM_RESOLVE = process.env.CONFIRM_RESOLVE === 'yes';
  9   | const DRY_RUN = !CONFIRM_RESOLVE;
  10  | 
  11  | // Safety cap: the most tickets one run will resolve
  12  | const MAX_RESOLVE = parseInt(process.env.MAX_RESOLVE || '50', 10);
  13  | 
  14  | // Ticket formats include SR-10-26-19426 and INC-12-26-00577.
  15  | const TICKET_RE = /\b(?:SR|INC)-\d{2}-\d{2}-\d{5}\b/i;
  16  | 
  17  | // Text typed into the Comment area of the Resolved dialog
  18  | const COMMENT_TEXT = 'Issue Resolved';
  19  | 
  20  | // Violated SLA: reason form values
  21  | const VIOLATION_REASON = 'Other';
  22  | const VIOLATION_TEXT = 'Issue Resolved as per SLA';
  23  | 
  24  | // Form label of the reason field. The prompt text also contains "reason for violation",
  25  | // so elements containing "Please enter" are excluded wherever this is used.
  26  | const REASON_FIELD_LABEL_RE = /Reason for violation/i;
  27  | const PROMPT_TEXT_RE = /Please enter/i;
  28  | 
  29  | const STATUS_TRIGGER_RE = /Work in Progress/i;
  30  | 
  31  | // The Resolved option in the "Submit as:" dropdown
  32  | const RESOLVED_LINK = 'a.changeMulltiState[title="Resolved"][data-stateid="54"]';
  33  | 
  34  | // Serial, and no retries: a retry would repeat closes that already happened
  35  | test.describe.configure({ mode: 'serial', retries: 0 });
  36  | 
  37  | /** Thrown when a ticket can't be acted on (for example, no Submit control). The run continues. */
  38  | class SkipTicket extends Error {}
  39  | 
  40  | /** True only for a real "Violated" SLA, not "Not Violated". */
  41  | function isViolated(text) {
  42  |   return /\bviolated\b/i.test(text.replace(/not\s+violated/gi, ''));
  43  | }
  44  | 
  45  | /** True only when the row explicitly identifies the SLA as "Not Violated". */
  46  | function isNotViolated(text) {
  47  |   return /\bnot\s+violated\b/i.test(text);
  48  | }
  49  | 
  50  | /**
  51  |  * Finds the first visible match for `build` in the main page or any frame.
  52  |  * Polls until found or the timeout expires. Returns { scope, loc } or null.
  53  |  * `build` receives a Page or Frame and must return a Locator.
  54  |  */
  55  | async function findVisible(page, build, timeout = 10000) {
  56  |   const deadline = Date.now() + timeout;
  57  |   while (true) {
  58  |     for (const scope of page.frames()) {
  59  |       const loc = build(scope).filter({ visible: true }).first();
  60  |       if (await loc.isVisible().catch(() => false)) {
  61  |         return { scope, loc };
  62  |       }
  63  |     }
  64  |     if (Date.now() >= deadline) return null;
  65  |     await page.waitForTimeout(250);
  66  |   }
  67  | }
  68  | 
  69  | /**
  70  |  * Clicks an element by scrolling it into view and calling click() on it directly.
  71  |  * Used where Playwright's normal click waits on "outside of the viewport".
  72  |  */
  73  | async function clickByScript(loc) {
  74  |   await loc.evaluate(el => {
  75  |     el.scrollIntoView({ block: 'center', inline: 'center' });
  76  |     el.click();
  77  |   });
  78  | }
  79  | 
  80  | /** Saves a screenshot and throws a readable error. */
  81  | async function fail(page, name, message) {
  82  |   const file = `${name}.png`;
  83  |   await page.screenshot({ path: file, fullPage: true }).catch(() => {});
> 84  |   throw new Error(`${message} URL: ${page.url()}. Screenshot: ${file}`);
      |         ^ Error: A sign-in prompt appeared. Complete session verification manually; automation did not choose Yes or No. URL: https://itsmhd.apollohospitals.com/ITSM/viewTicketList.do?isHomePageClick=yes. Screenshot: manual-session-sign-in-required.png
  85  | }
  86  | 
  87  | /**
  88  |  * Closes the "Already signed in" popup (Ok only, never Sign Out) if it is showing.
  89  |  */
  90  | async function dismissSessionPopup(page) {
  91  |   if (/\/ITSM\/setSessionData\.do/i.test(page.url())) {
  92  |     await fail(page, 'manual-security-verification-required',
  93  |       'The session redirected to Security Details. Complete any required account verification manually before rerunning.');
  94  |   }
  95  | 
  96  |   for (let attempt = 0; attempt < 4; attempt++) {
  97  |     const signInPrompt = await findVisible(page,
  98  |       s => s.getByText(/Do you want to Sign-In/i), 500);
  99  |     if (signInPrompt) {
  100 |       await fail(page, 'manual-session-sign-in-required',
  101 |         'A sign-in prompt appeared. Complete session verification manually; automation did not choose Yes or No.');
  102 |     }
  103 | 
  104 |     const popup = await findVisible(page, s => s.getByText(/Already signed in/i), 500);
  105 |     if (!popup) return;
  106 | 
  107 |     console.log('Dismissing the "Already signed in" popup with Ok.');
  108 |     const ok = await findVisible(page, s =>
  109 |       s.getByRole('button', { name: /^\s*ok\s*$/i })
  110 |         .or(s.getByText(/^\s*Ok\s*$/)),
  111 |       3000
  112 |     );
  113 |     if (!ok) {
  114 |       await fail(page, 'already-signed-in-popup',
  115 |         'The "Already signed in" popup appeared, but its Ok button was not found.');
  116 |     }
  117 |     await clickByScript(ok.loc);
  118 |     await page.waitForTimeout(500);
  119 |   }
  120 | 
  121 |   const promptRemains = await findVisible(page,
  122 |     s => s.getByText(/Do you want to Sign-In|Already signed in/i), 1000);
  123 |   if (promptRemains) {
  124 |     await fail(page, 'session-popup-not-dismissed',
  125 |       'The session popup remained visible after repeated attempts to dismiss it.');
  126 |   }
  127 | }
  128 | 
  129 | /** Waits for the application's ticket-list overlay to finish loading. */
  130 | async function waitForTicketListReady(page) {
  131 |   for (const frame of page.frames()) {
  132 |     const loader = frame.locator('#loader');
  133 |     if (!(await loader.count().catch(() => 0))) continue;
  134 | 
  135 |     const hidden = await loader.waitFor({ state: 'hidden', timeout: 15000 })
  136 |       .then(() => true)
  137 |       .catch(() => false);
  138 |     if (!hidden) {
  139 |       await fail(page, 'ticket-list-loading',
  140 |         'The ticket-list loading overlay remained visible; pagination was not attempted.');
  141 |     }
  142 |   }
  143 | }
  144 | 
  145 | /**
  146 |  * Finds one entry per ticket in the list, in whichever frame holds it.
  147 |  * Each entry is limited to that ticket's row.
  148 |  */
  149 | async function getTicketRows(page) {
  150 |   for (const frame of page.frames()) {
  151 |     const texts = await frame.evaluate((reSrc) => {
  152 |       const norm = s => (s || '').replace(/[\u2010-\u2015\u2212]/g, '-');
  153 |       const countIn = el => (norm(el.textContent).match(new RegExp(reSrc, 'gi')) || []).length;
  154 | 
  155 |       document.querySelectorAll('[data-qa-row]')
  156 |         .forEach(e => e.removeAttribute('data-qa-row'));
  157 | 
  158 |       const results = [];
  159 |       const seen = new Set();
  160 | 
  161 |       document.querySelectorAll('body *').forEach(el => {
  162 |         if (!new RegExp(reSrc, 'i').test(norm(el.textContent))) return;
  163 |         if (Array.from(el.children).some(c => countIn(c) > 0)) return;
  164 | 
  165 |         let row = el;
  166 |         while (row.parentElement && countIn(row.parentElement) === 1) {
  167 |           row = row.parentElement;
  168 |         }
  169 |         if (seen.has(row) || row.getClientRects().length === 0) return;
  170 | 
  171 |         seen.add(row);
  172 |         const ticketNo = (norm(el.textContent).match(new RegExp(reSrc, 'i')) || [])[0];
  173 |         row.setAttribute('data-qa-row', String(results.length));
  174 |         results.push({
  175 |           ticketNo,
  176 |           text: norm(row.textContent).replace(/\s+/g, ' ').trim().slice(0, 3000)
  177 |         });
  178 |       });
  179 | 
  180 |       return results;
  181 |     }, TICKET_RE.source).catch(() => []);
  182 | 
  183 |     if (texts.length) {
  184 |       const marked = frame.locator('[data-qa-row]');
```