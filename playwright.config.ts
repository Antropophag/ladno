import { defineConfig, devices } from '@playwright/test';
import { baseURL } from './tests/e2e/origin';

export default defineConfig({
  testDir: './tests/e2e',
  outputDir: '.data/e2e/results',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: [['list'], ['html', { outputFolder: '.data/e2e/report', open: 'never' }]],
  use: {
    baseURL,
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'webkit', use: { ...devices['Desktop Safari'] },
      // A server can be bootstrapped only once. The second household runs on a fresh server.
      testIgnore: process.env.E2E_SHARED_SERVER ? '**/scenarios.spec.ts' : [],
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: './tests/e2e/start-server.sh',
        url: `${baseURL}/api/health`,
        timeout: 120_000,
        reuseExistingServer: false,
        stdout: 'pipe',
        stderr: 'pipe',
      },
});
