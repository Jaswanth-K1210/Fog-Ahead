import { defineConfig } from '@playwright/test';

const url = 'http://127.0.0.1:4319';

// The API address does not exist. Each test answers it with page.route, so no test leaves this machine.
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: true,
  use: { baseURL: url, trace: 'retain-on-failure' },
  webServer: {
    command: 'npx vite --host 127.0.0.1 --port 4319 --strictPort',
    url,
    env: { VITE_API_URL: 'http://api.test' },
  },
});
