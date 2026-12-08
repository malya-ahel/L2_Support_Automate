# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: sapphire-tckt-close-v1.2.spec.js >> Resolve violated tickets older than AGE_MONTHS
- Location: tests\sapphire-tckt-close-v1.2.spec.js:1417:1

# Error details

```
Error: mouse.move: Target page, context or browser has been closed
```

# Test source

```ts
  269 |       await fail(page, 'ticket-list-loading',
  270 |         'The ticket-list loading overlay remained visible; pagination was not attempted.');
  271 |     }
  272 |   }
  273 | }
  274 | 
  275 | /**
  276 |  * Finds one entry per ticket in the list, in whichever frame holds it.
  277 |  * Each entry is limited to that ticket's row.
  278 |  */
  279 | async function getTicketRows(page) {
  280 |   for (const frame of page.frames()) {
  281 |     const texts = await frame.evaluate((reSrc) => {
  282 |       const norm = s => (s || '').replace(/[\u2010-\u2015\u2212]/g, '-');
  283 |       const countIn = el => (norm(el.textContent).match(new RegExp(reSrc, 'gi')) || []).length;
  284 | 
  285 |       document.querySelectorAll('[data-qa-row]')
  286 |         .forEach(e => e.removeAttribute('data-qa-row'));
  287 | 
  288 |       const results = [];
  289 |       const seen = new Set();
  290 | 
  291 |       document.querySelectorAll('body *').forEach(el => {
  292 |         if (!new RegExp(reSrc, 'i').test(norm(el.textContent))) return;
  293 |         if (Array.from(el.children).some(c => countIn(c) > 0)) return;
  294 | 
  295 |         let row = el;
  296 |         while (row.parentElement && countIn(row.parentElement) === 1) {
  297 |           row = row.parentElement;
  298 |         }
  299 |         if (seen.has(row) || row.getClientRects().length === 0) return;
  300 | 
  301 |         seen.add(row);
  302 |         const ticketNo = (norm(el.textContent).match(new RegExp(reSrc, 'i')) || [])[0];
  303 |         row.setAttribute('data-qa-row', String(results.length));
  304 |         results.push({
  305 |           ticketNo,
  306 |           text: norm(row.textContent).replace(/\s+/g, ' ').trim().slice(0, 3000)
  307 |         });
  308 |       });
  309 | 
  310 |       return results;
  311 |     }, TICKET_RE.source).catch(() => []);
  312 | 
  313 |     if (texts.length) {
  314 |       const marked = frame.locator('[data-qa-row]');
  315 |       return {
  316 |         frame,
  317 |         rows: texts.map((t, i) => ({
  318 |           ticketNo: t.ticketNo,
  319 |           text: t.text,
  320 |           ...describeRow(t.text),
  321 |           locator: marked.nth(i)
  322 |         }))
  323 |       };
  324 |     }
  325 |   }
  326 |   return null;
  327 | }
  328 | 
  329 | /** Reads the total from the list header, e.g. "345 Ticket(s) in My Queue". Null if not found. */
  330 | async function readListTotal(page) {
  331 |   for (const frame of page.frames()) {
  332 |     const text = await frame.evaluate(() => (document.body ? document.body.innerText : ''))
  333 |       .catch(() => '');
  334 |     const m = text.match(/(\d[\d,]*)\s+Ticket\(s\)/i);
  335 |     if (m) return parseInt(m[1].replace(/,/g, ''), 10);
  336 |   }
  337 |   return null;
  338 | }
  339 | 
  340 | /** Advances to the next ticket-list page, failing rather than silently stopping if pagination is unknown. */
  341 | /** Closes the Applied Filter panel if it is open, so it stops covering the ticket list. */
  342 | async function closeFilterPanel(page) {
  343 |   await page.keyboard.press('Escape').catch(() => {});
  344 |   await page.waitForTimeout(500);
  345 |   const panelOpen = await findVisible(page,
  346 |     s => s.locator('#filtersForm1 #public'), 1000);
  347 |   if (panelOpen) {
  348 |     console.log('Filter panel is still open; it may cover the ticket list.');
  349 |   }
  350 | }
  351 | 
  352 | async function advanceToNextTicketPage(page, currentRows) {
  353 |   await closeFilterPanel(page);
  354 |   await dismissSessionPopup(page);
  355 |   await waitForTicketListReady(page);
  356 | 
  357 |   const currentTicketNos = new Set(currentRows.map(row => row.ticketNo));
  358 |   const lastRow = currentRows[currentRows.length - 1];
  359 |   if (lastRow) await lastRow.locator.scrollIntoViewIfNeeded().catch(() => {});
  360 |   const rowBox = lastRow ? await lastRow.locator.boundingBox().catch(() => null) : null;
  361 |   const viewport = page.viewportSize() ||
  362 |     await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  363 |   const wheelX = rowBox
  364 |     ? Math.max(0, Math.min(viewport.width - 1, rowBox.x + Math.min(rowBox.width / 2, 120)))
  365 |     : Math.floor(viewport.width / 2);
  366 |   const wheelY = rowBox
  367 |     ? Math.max(0, Math.min(viewport.height - 1, rowBox.y + rowBox.height / 2))
  368 |     : Math.floor(viewport.height * 0.75);
> 369 |   await page.mouse.move(wheelX, wheelY);
      |                    ^ Error: mouse.move: Target page, context or browser has been closed
  370 | 
  371 |   // Scroll the page and every scrollable list to the bottom, then wait for rows to render.
  372 |   // Retry several times: the list loads its rows lazily as it scrolls.
  373 |   for (let attempt = 1; attempt <= 8; attempt++) {
  374 |     for (const frame of page.frames()) {
  375 |       await frame.evaluate(() => {
  376 |         const scroller = document.scrollingElement || document.documentElement;
  377 |         scroller.scrollTop = scroller.scrollHeight;
  378 |         document.querySelectorAll('body *').forEach(el => {
  379 |           if (el.scrollHeight > el.clientHeight + 8 && /(auto|scroll)/i.test(getComputedStyle(el).overflowY)) {
  380 |             el.scrollTop = el.scrollHeight;
  381 |           }
  382 |         });
  383 |       }).catch(() => {});
  384 |     }
  385 |     await page.waitForTimeout(2500);
  386 |     await waitForTicketListReady(page);
  387 |     const afterScroll = await getTicketRows(page);
  388 |     if (afterScroll?.rows.some(row => !currentTicketNos.has(row.ticketNo))) {
  389 |       console.log(`Scrolling loaded more tickets (attempt ${attempt}, ${afterScroll.rows.length} ticket(s) found).`);
  390 |       return true;
  391 |     }
  392 |     console.log(`Scroll attempt ${attempt}: no new tickets yet.`);
  393 |   }
  394 | 
  395 |   const nextSelector = [
  396 |     'a[aria-label*="next" i]',
  397 |     'button[aria-label*="next" i]',
  398 |     '[role="button"][aria-label*="next" i]',
  399 |     'a[title*="next" i]',
  400 |     'button[title*="next" i]',
  401 |     'input[title*="next" i]',
  402 |     '[role="button"][title*="next" i]',
  403 |     'a[rel="next" i]',
  404 |     'a[id*="next" i]',
  405 |     'button[id*="next" i]',
  406 |     '[class*="pagination" i] [class*="next" i]',
  407 |     '[class*="pager" i] [class*="next" i]',
  408 |     'a:has-text("Next")',
  409 |     'button:has-text("Next")'
  410 |   ].join(',');
  411 | 
  412 |   let next = null;
  413 |   for (const frame of page.frames()) {
  414 |     const candidates = frame.locator(nextSelector).filter({ visible: true });
  415 |     const count = await candidates.count().catch(() => 0);
  416 |     for (let i = 0; i < count; i++) {
  417 |       const loc = candidates.nth(i);
  418 |       if (await loc.isVisible().catch(() => false)) {
  419 |         next = { loc };
  420 |         break;
  421 |       }
  422 |     }
  423 |     if (next) break;
  424 |   }
  425 | 
  426 |   if (!next) {
  427 |     const total = await readListTotal(page);
  428 |     console.log(`List header reports ${total ?? 'unknown'} ticket(s); ${currentRows.length} row(s) were read on this view.`);
  429 |     try {
  430 |       fs.writeFileSync('ticket-list-dump.html', await page.content());
  431 |       console.log('Saved the ticket list HTML to ticket-list-dump.html');
  432 |     } catch (err) {
  433 |       console.log('Could not save ticket-list-dump.html: ' + err.message.split('\n')[0]);
  434 |     }
  435 |     console.log('--- Ticket-list navigation diagnostics ---');
  436 |     for (const frame of page.frames()) {
  437 |       const details = await frame.evaluate(() => {
  438 |         const visible = el => el.getClientRects().length > 0;
  439 |         const scrollContainers = Array.from(document.querySelectorAll('body *'))
  440 |           .filter(el => el.scrollHeight > el.clientHeight + 8)
  441 |           .slice(0, 20)
  442 |           .map(el => ({
  443 |             tag: el.tagName,
  444 |             id: el.id,
  445 |             className: String(el.className || '').slice(0, 100),
  446 |             scrollTop: el.scrollTop,
  447 |             scrollHeight: el.scrollHeight,
  448 |             clientHeight: el.clientHeight
  449 |           }));
  450 |         const controls = Array.from(document.querySelectorAll(
  451 |           'a, button, [role="button"], input[type="button"], input[type="submit"]'
  452 |         )).filter(el => visible(el) && !el.closest('[data-qa-row]'))
  453 |           .slice(-40)
  454 |           .map(el => ({
  455 |             tag: el.tagName,
  456 |             id: el.id,
  457 |             className: String(el.className || '').slice(0, 100),
  458 |             title: el.getAttribute('title'),
  459 |             ariaLabel: el.getAttribute('aria-label'),
  460 |             rel: el.getAttribute('rel'),
  461 |             text: (el.innerText || el.value || '').trim().slice(0, 50)
  462 |           }));
  463 |         return { scrollContainers, controls };
  464 |       }).catch(() => null);
  465 |       if (details) console.log(`Frame ${frame.url()}: ${JSON.stringify(details)}`);
  466 |     }
  467 |     console.log('--- end navigation diagnostics ---');
  468 |     await fail(page, 'ticket-next-page-not-found',
  469 |       'Could not find the ticket list Next-page control. Remaining pages were not checked.');
```