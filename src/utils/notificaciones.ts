import type { Page } from '@playwright/test'

/** Una notificación como la dejó la app en la tablet. */
export interface NotificacionVista {
  titulo: string
  cuerpo: string
  etiqueta: string
  ruta: string
}

type Permiso = 'default' | 'granted' | 'denied'

/**
 * Sustituye `Notification` por una que solo anota lo que la app manda (el
 * navegador de pruebas no muestra notificaciones). El permiso y el registro
 * sobreviven a recargar la página. Recarga la página para que aplique: la base
 * de datos de la app no se toca.
 *
 * `respuesta` es lo que contesta la persona cuando la app pide el permiso.
 */
export async function instalarNotificaciones(
  page: Page,
  permiso: Permiso,
  respuesta: Exclude<Permiso, 'default'> = 'granted',
): Promise<void> {
  await page.addInitScript(
    ([inicial, contesta]) => {
      if (!localStorage.getItem('__permiso')) localStorage.setItem('__permiso', inicial as string)
      const leer = (): unknown[] => JSON.parse(sessionStorage.getItem('__notificaciones') ?? '[]')
      class Falsa {
        static get permission() {
          return localStorage.getItem('__permiso')
        }
        static async requestPermission() {
          localStorage.setItem('__permiso', contesta as string)
          return contesta
        }
        onclick: (() => void) | null = null
        constructor(titulo: string, opciones: { body?: string; tag?: string; data?: { ruta?: string } } = {}) {
          const todas = leer()
          todas.push({ titulo, cuerpo: opciones.body ?? '', etiqueta: opciones.tag ?? '', ruta: opciones.data?.ruta ?? '' })
          sessionStorage.setItem('__notificaciones', JSON.stringify(todas))
        }
        close() {}
      }
      Object.defineProperty(window, 'Notification', { value: Falsa, configurable: true, writable: true })
    },
    [permiso, respuesta] as const,
  )
  await page.reload()
}

/**
 * Todo lo que la app ha mandado a la tablet en esta sesión, en orden. La app de
 * QA antepone «[QA] » al título para distinguirla de la de la tienda; aquí se
 * quita para comparar solo el título del pedido.
 */
export async function notificacionesEnviadas(page: Page): Promise<NotificacionVista[]> {
  const todas = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__notificaciones') ?? '[]') as NotificacionVista[])
  return todas.map((n) => ({ ...n, titulo: n.titulo.replace(/^\[QA\] /, '') }))
}

export function permisoActual(page: Page): Promise<string> {
  return page.evaluate(() => localStorage.getItem('__permiso') ?? '')
}
