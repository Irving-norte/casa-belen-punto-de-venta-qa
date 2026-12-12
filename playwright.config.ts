import { defineConfig, devices } from '@playwright/test'
import {
  PUERTO_LOCAL,
  RUTA_BASE_QA,
  TABLET_8_7_HORIZONTAL,
  TABLET_8_7_VERTICAL,
  TABLET_HORIZONTAL,
  urlDePruebas,
} from './src/constants'

/**
 * A dónde apuntan las pruebas: ver urlDePruebas() en src/constants/entorno.ts.
 * Con QA_SITIO_LOCAL=<carpeta> se sirve una app ya construida desde esa carpeta
 * (debe contener casa-belen-punto-de-venta-qa/ y apps-script/).
 */
const sitioLocal = process.env.QA_SITIO_LOCAL
const urlLocal = `http://127.0.0.1:${PUERTO_LOCAL}${RUTA_BASE_QA}`
const baseURL = urlDePruebas()
const enCI = !!process.env.CI

export default defineConfig({
  testDir: './tests',
  timeout: 90_000,
  expect: { timeout: 7_000 },
  fullyParallel: true,
  forbidOnly: enCI,
  retries: enCI ? 1 : 0,
  workers: enCI ? 2 : undefined,
  reporter: [['list'], ['html', { open: 'never' }]],

  use: {
    baseURL,
    locale: 'es-MX',
    timezoneId: 'America/Mexico_City',
    // Sin service worker: cada prueba carga la versión publicada, sin caché.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    // PW_SIN_VIDEO=1 para equipos sin el ffmpeg de Playwright.
    video: process.env.PW_SIN_VIDEO ? 'off' : 'retain-on-failure',
    screenshot: 'only-on-failure',
  },

  projects: [
    {
      name: 'tablet-horizontal',
      // Todo menos TB: esos corren a los tamaños de la tablet de 8.7".
      testIgnore: /tests\/tablet\//,
      use: {
        ...devices['Desktop Chrome'],
        viewport: TABLET_HORIZONTAL,
        hasTouch: true,
        // Chrome del sistema si se indica (p. ej. sin navegadores de Playwright instalados).
        launchOptions: process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {},
      },
    },
    // Tablet de 8.7" (Galaxy Tab A11): caso apretado, horizontal y vertical.
    {
      name: 'tablet-8-7-horizontal',
      testMatch: /tests\/tablet\//,
      use: {
        ...devices['Desktop Chrome'],
        viewport: TABLET_8_7_HORIZONTAL,
        hasTouch: true,
        launchOptions: process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {},
      },
    },
    {
      name: 'tablet-8-7-vertical',
      testMatch: /tests\/tablet\//,
      use: {
        ...devices['Desktop Chrome'],
        viewport: TABLET_8_7_VERTICAL,
        hasTouch: true,
        launchOptions: process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {},
      },
    },
  ],

  webServer: sitioLocal
    ? {
        // Servidor en Node (sin Python): funciona igual en Windows.
        command: `node scripts/servidor-local.mjs "${sitioLocal}" ${PUERTO_LOCAL}`,
        url: urlLocal,
        reuseExistingServer: !enCI,
        timeout: 30_000,
      }
    : undefined,
})
