// Playwright config for the Mirth health check.
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests',
  timeout: 90_000,
  retries: 1,                              // one retry avoids alerting on a single blip
  reporter: [['list'], ['json', { outputFile: 'results.json' }]],
  use: {
    ignoreHTTPSErrors: true,               // Mirth uses a self-signed cert by default
    screenshot: 'only-on-failure',         // stays in ./test-results on this machine
    trace: 'off',                          // traces can capture page content; keep off
  },
});
