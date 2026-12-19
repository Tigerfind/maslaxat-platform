const { defineConfig, devices } = require('@playwright/test');
const os = require('os');
const path = require('path');

const backendDir = path.resolve(__dirname, '../backend/api');
// Порты можно сменить, чтобы e2e шли рядом с запущенным демо (3100/3101)
const WEB = process.env.E2E_WEB_PORT || '3100';
const API = process.env.E2E_API_PORT || '3101';
const uploadDir = path.join(os.tmpdir(), 'emaslaxat-e2e-uploads');

const disabledSecrets = {
  DATABASE_URL: '', DB_SSL: '0', ANTHROPIC_API_KEY: '', PAYME_KEY: '', PAYME_MERCHANT_ID: '',
  GOOGLE_CLIENT_ID: '', TELEGRAM_BOT_TOKEN: '', TELEGRAM_BOT_USERNAME: '',
  SMS_PROVIDER: '', ESKIZ_EMAIL: '', ESKIZ_PASSWORD: '', PLAYMOBILE_URL: '',
  VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '', SOCKET_REDIS: '0', RUN_SEED: '0',
  SENTRY_DSN: '', RATE_LIMIT_MAX: '100000', AUTH_RATE_LIMIT_MAX: '100000',
};

module.exports = defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['line'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  timeout: 30000,
  expect: { timeout: 10000 },
  use: {
    baseURL: `http://127.0.0.1:${WEB}`,
    trace: 'retain-on-failure', screenshot: 'only-on-failure', video: 'retain-on-failure',
    serviceWorkers: 'block',
  },
  projects: [{
    name: 'chromium',
    use: {
      ...devices['Desktop Chrome'],
      launchOptions: {
        args: [
          '--use-fake-ui-for-media-stream',
          '--use-fake-device-for-media-stream',
          '--autoplay-policy=no-user-gesture-required',
          '--disable-features=WebRtcHideLocalIpsWithMdns',
        ],
      },
    },
  }],
  webServer: [
    {
      command: 'node src/scripts/prepareE2E.js && node src/server.js',
      cwd: backendDir,
      url: `http://127.0.0.1:${API}/api/health`,
      timeout: 600000,
      reuseExistingServer: false,
      env: {
        ...process.env, ...disabledSecrets,
        E2E_ALLOW_DB_RESET: '1', NODE_ENV: 'test', PORT: API,
        DB_HOST: '127.0.0.1', DB_PORT: process.env.DB_PORT || '5432', DB_NAME: 'emaslaxat_e2e',
        DB_USER: process.env.E2E_DB_USER || process.env.USER || 'macbook', DB_PASSWORD: process.env.E2E_DB_PASSWORD || '',
        JWT_SECRET: 'playwright-e2e-local-secret', CORS_ORIGINS: `http://127.0.0.1:${WEB}`,
        OAUTH_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 4).toString('base64'),
        FRONTEND_URL: `http://127.0.0.1:${WEB}`, UPLOAD_DIR: uploadDir,
        REDIS_URL: 'redis://127.0.0.1:1', SMTP_HOST: '127.0.0.1', SMTP_PORT: '1',
      },
    },
    {
      command: 'npm run build:prod && npm run preview -- --host 127.0.0.1 --port ' + WEB,
      cwd: __dirname,
      url: `http://127.0.0.1:${WEB}`,
      timeout: 600000,
      reuseExistingServer: false,
      env: {
        ...process.env, CI: 'true',
        VITE_API_URL: `http://127.0.0.1:${API}/api`, VITE_SENTRY_DSN: '',
      },
    },
  ],
});
