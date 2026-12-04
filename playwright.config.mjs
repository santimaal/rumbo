import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'pruebas',
  // En GitHub además se guarda el informe con la grabación de lo que falle, para verlo descargándolo.
  reporter: process.env.CI ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    trace: process.env.CI ? 'retain-on-failure' : 'off',
    baseURL: 'http://localhost:8766',
    serviceWorkers: 'block',
    locale: 'es-ES',
    // PW_CANAL=msedge o chrome usa el navegador ya instalado en vez del que descarga Playwright.
    channel: process.env.PW_CANAL || undefined,
    // Sin el gesto propio de Chromium para ir atrás, que no existe en la app instalada del iPhone: así solo cuenta el de Rumbo.
    launchOptions: { args: ['--disable-features=OverscrollHistoryNavigation'] },
  },
  webServer: { command: 'npx http-server -p 8766 -c-1 --silent', port: 8766, reuseExistingServer: true },
});
