const { test } = require('@playwright/test');

const LOGIN_URL =
  process.env.ITSM_URL ||
  'https://itsmhd.apollohospitals.com/SapphireIMS/LoginPage.do';

test('probe menu location', async ({ page }) => {
  await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });
  await page.locator('#userName').fill(process.env.ITSM_USER || '1023992');
  await page.locator('#password').fill(process.env.ITSM_PASS);
  await page.locator('#loginId').click();
  await page.waitForTimeout(8000);

  console.log('Main URL:', page.url());
  for (const f of page.frames()) {
    const hits = await f.evaluate(() =>
      [...document.querySelectorAll('*')]
        .filter(e => e.children.length === 0 && /process/i.test(e.textContent || ''))
        .slice(0, 20)
        .map(e => ({ tag: e.tagName, text: e.textContent.trim().slice(0, 60), cls: e.className }))
    ).catch(e => `error: ${e.message}`);
    console.log('Frame:', f.url(), JSON.stringify(hits, null, 2));
  }
  await page.waitForTimeout(15000);
});