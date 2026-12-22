import { defineConfig, devices } from '@playwright/test';

const launchOptions = { executablePath: process.env.CHROMIUM_PATH };

export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: 'http://localhost:3000', launchOptions, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], launchOptions } },
    { name: 'phone', use: { ...devices['Pixel 7'], launchOptions } },
  ],
  webServer: { command: 'npm start', url: 'http://localhost:3000/api/health', reuseExistingServer: !process.env.CI },
});
