const { test, expect } = require('@playwright/test');

const LOGIN_URL =
  process.env.ITSM_URL ||
  'https://itsmhd.apollohospitals.com/SapphireIMS/LoginPage.do';
const USERNAME = process.env.ITSM_USER || '1023992';
const PASSWORD = process.env.ITSM_PASS;

// Return the first visible locator from a list of candidates, or null
async function firstVisible(candidates) {
  for (const loc of candidates) {
    const el = loc.first();
    if (await el.isVisible().catch(() => false)) return el;
  }
  return null;
}

test('ITSM Login Verification', async ({ page }) => {
  if (!PASSWORD) throw new Error('Please set the ITSM_PASS environment variable');

  // Login
  await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });
  await page.locator('#userName').fill(USERNAME);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#loginId').click();
  await page.waitForLoadState('networkidle');
  await expect(page).not.toHaveURL(/LoginPage/i);

  // 1. Click "Processes" in the left panel
  const processes = await firstVisible([
    page.getByText(/^\s*Processes\s*$/i),
    page.getByText(/^\s*Process\s*$/i),
    page.getByRole('link', { name: /process/i }),
    page.locator('a, span, div, li').filter({ hasText: /^\s*Processes\s*$/i }),
  ]);

  if (!processes) {
    const visibleText = await page.evaluate(() =>
      [...document.querySelectorAll('a, span, li, div')]
        .filter(el => el.children.length === 0 && el.offsetParent !== null)
        .map(el => el.textContent.trim())
        .filter(Boolean)
        .slice(0, 80)
    );
    throw new Error('Processes menu not found. Visible text: ' + JSON.stringify(visibleText));
  }

  await processes.click();

  // 2. Click the visible "IT Helpdesk" submenu item
  const helpDesk = page
    .locator('span')
    .filter({ hasText: /^\s*IT\s*Helpdesk\s*$/i })
    .filter({ visible: true })
    .first();

  // If the submenu did not open on click, try hovering over Processes
  if (!(await helpDesk.isVisible().catch(() => false))) {
    await processes.hover();
  }

  await helpDesk.waitFor({ state: 'visible', timeout: 30000 });

  try {
    await helpDesk.click({ timeout: 5000 });
  } catch {
    // Fallback if an overlay blocks the pointer
    await helpDesk.dispatchEvent('click');
  }

  console.log('IT Helpdesk clicked');

  // Keep the browser open so you can see the result (remove when done)
  await page.waitForTimeout(15000);
});