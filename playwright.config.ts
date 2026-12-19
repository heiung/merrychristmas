import { defineConfig, devices } from '@playwright/test';
import {
  DEFAULT_E2E_BASE_URL,
  DEFAULT_E2E_PORT,
  SOFTWARE_WEBGL_LAUNCH_ARGS,
} from './tests/e2e/helpers/sessions';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // Keep a single worker because SwiftShader software WebGL renders on CPU
  workers: 1,
  timeout: 90_000,
  expect: {
    timeout: 30_000,
  },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: DEFAULT_E2E_BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    launchOptions: {
      args: [...SOFTWARE_WEBGL_LAUNCH_ARGS],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
      },
    },
  ],
  webServer: {
    command: `node ./node_modules/vite/bin/vite.js --host 127.0.0.1 --port ${DEFAULT_E2E_PORT} --strictPort`,
    url: DEFAULT_E2E_BASE_URL,
    // Always boot a fresh dev server so ENABLE_TEST_CLOCK=1 and LOCAL_DB_DIR=memory are guaranteed
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      SUPABASE_URL: '',
      SUPABASE_SERVICE_ROLE_KEY: '',
      ENABLE_TEST_CLOCK: '1',
      LOCAL_DB_DIR: 'memory',
    },
  },
});
