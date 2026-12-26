import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// A fresh household and its own rate-limit window; never seed a running stand.
if (process.env.E2E_BASE_URL) throw new Error('Unset E2E_BASE_URL for isolated mobile tests');

export default defineConfig({
  ...base,
  testDir: './tests/mobile',
  projects: [{ name: 'mobile-pair', use: { browserName: 'chromium' } }],
  timeout: 100_000,
});
