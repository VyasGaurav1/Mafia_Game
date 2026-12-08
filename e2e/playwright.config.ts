import { defineConfig, devices } from '@playwright/test';

const port = process.env.MAFIA_TEST_PORT || '4173';
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: './tests',
  timeout: 90000,
  workers: 2,
  use: { baseURL, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'Mobile Chrome', use: { ...devices['Pixel 5'] } },
    { name: 'Mobile Safari', use: { ...devices['iPhone 12'] } }
  ],
  webServer: {
    command: 'npm --prefix .. run build && npm --prefix ../server start',
    url: `${baseURL}/api/health`,
    timeout: 120000,
    env: {
      NODE_ENV: 'production', PORT: port, JWT_SECRET: 'local-browser-test-secret-no-production-use',
      CSP_UPGRADE_INSECURE_REQUESTS: 'false', MONGODB_URI: '', CORS_ORIGIN: 'http://localhost:5173', VITE_SOCKET_URL: '', VITE_API_URL: ''
    }
  }
});
