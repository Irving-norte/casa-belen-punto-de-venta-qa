import type { Page } from '@playwright/test'
import { expect, test } from '@/fixtures'
import { NOMBRE_BASE_DE_DATOS } from '@/constants'
import { instalarNotificaciones, notificacionesEnviadas, permisoActual } from '@/utils'

/**
 * AV — Avisos de apartados en la tablet: una notificación del sistema por cada
 * apartado, con su título y los días que faltan para la entrega. Salen al
 * guardar el apartado y como recordatorio una vez al día. Son solo un
 * recordatorio: no cambian ventas, pagos ni el corte.
 *
 * El navegador de pruebas no muestra notificaciones: una `Notification` de
 * prueba anota lo que la app manda (src/utils/notificaciones.ts). La
 * notificación de verdad, la del panel de Android, es el caso manual MA-05.
 */

const base = { precio: 800, anticipo: { forma: 'Efectivo' as const, monto: 300 } }
const FECHA = '[a-zé]{3} \\d{1,2} [a-z]{3}'

/** Mueve la entrega de un apartado (por folio) a `dias` desde hoy, directo en la base. */
async function moverEntrega(page: Page, folio: number, dias: number): Promise<void> {
  await page.evaluate(
    ([nombre, f, d]) =>
      new Promise<void>((resolver, rechazar) => {
        const abrir = indexedDB.open(nombre as string)
        abrir.onerror = () => rechazar(abrir.error)
        abrir.onsuccess = () => {
          const db = abrir.result
          const tx = db.transaction('apartados', 'readwrite')
          const almacen = tx.objectStore('apartados')
          const todos = almacen.getAll()
          todos.onsuccess = () => {
            const a = todos.result.find((x: { folio: number }) => x.folio === f)
            const fecha = new Date()
            fecha.setDate(fecha.getDate() + (d as number))
            a.fechaEntrega = new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate(), 12).getTime()
            almacen.put(a)
          }
          tx.oncomplete = () => {
            db.close()
            resolver()
          }
        }
      }),
    [NOMBRE_BASE_DE_DATOS, folio, dias] as const,
  )
}

test.describe('Avisos de apartados', () => {
  test('AV-01 Al guardar un apartado la tablet manda una notificación con su título y los días que faltan', async ({
    app, cajaAbierta, page,
  }) => {
    void cajaAbierta
    const { apartados } = app
    await instalarNotificaciones(page, 'granted')

    await app.navegacion.ir('Apartados')
    await expect(apartados.invitacionAvisos).toHaveCount(0)
    await apartados.crear({ ...base, titulo: 'Cirio de boda', cliente: 'Ana López', entrega: 'En 3 días' })

    await expect.poll(() => notificacionesEnviadas(page)).toHaveLength(1)
    const [aviso] = await notificacionesEnviadas(page)
    expect(aviso!.titulo).toBe('Cirio de boda')
    expect(aviso!.cuerpo).toMatch(new RegExp(`^Faltan 3 días · entrega ${FECHA}$`))
    // Una etiqueta propia del apartado: avisar de nuevo lo reemplaza, no lo apila.
    expect(aviso!.etiqueta).toMatch(/^apartado-.+/)
    // Tocarla lleva al apartado.
    expect(aviso!.ruta).toBe(`#/apartados/${aviso!.etiqueta.replace('apartado-', '')}`)
    // Ni el cliente ni el teléfono ni el dinero salen en la notificación (se ve con la tablet bloqueada).
    expect(JSON.stringify(aviso)).not.toMatch(/Ana|López|\$/)
  })

  test('AV-02 Una notificación por apartado, cada una con sus días: mañana, en 7 días, hoy y vencido', async ({
    app, cajaAbierta, page,
  }) => {
    void cajaAbierta
    const { apartados } = app
    await instalarNotificaciones(page, 'granted')
    await app.navegacion.ir('Apartados')
    for (const [titulo, entrega] of [
      ['Velas de regalo', 'Mañana'],
      ['Kit de aromas', 'En 1 semana'],
      ['Cirio de boda', 'En 3 días'],
    ] as const) {
      await apartados.crear({ ...base, titulo, cliente: 'Ana López', entrega })
      await app.navegacion.ir('Apartados')
    }

    await expect.poll(() => notificacionesEnviadas(page)).toHaveLength(3)
    const avisos = await notificacionesEnviadas(page)
    expect(avisos.map((a) => a.titulo)).toEqual(['Velas de regalo', 'Kit de aromas', 'Cirio de boda'])
    expect(new Set(avisos.map((a) => a.etiqueta)).size).toBe(3)
    expect(avisos[0]!.cuerpo).toMatch(new RegExp(`^Entrega mañana · ${FECHA}$`))
    expect(avisos[1]!.cuerpo).toMatch(new RegExp(`^Faltan 7 días · entrega ${FECHA}$`))
    expect(avisos[2]!.cuerpo).toMatch(new RegExp(`^Faltan 3 días · entrega ${FECHA}$`))

    await test.step('Al cambiar la fecha el apartado avisa con la fecha nueva', async () => {
      await app.navegacion.ir('Apartados')
      await apartados.fila('A-0003').click()
      await page.getByRole('button', { name: 'Cambiar fecha' }).click()
      const hoy = await page.evaluate(() => {
        const f = new Date()
        return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
      })
      await apartados.dialogo.raiz.getByLabel('Día de entrega').fill(hoy)
      await apartados.dialogo.boton('Guardar fecha').click()
      await expect.poll(async () => (await notificacionesEnviadas(page)).length).toBe(4)
      const ultimo = (await notificacionesEnviadas(page))[3]!
      expect(ultimo.titulo).toBe('Cirio de boda')
      expect(ultimo.cuerpo).toMatch(new RegExp(`^Entrega hoy · ${FECHA}$`))
      expect(ultimo.etiqueta).toBe(avisos[2]!.etiqueta)
    })
  })

  test('AV-03 Sin permiso la tablet no avisa, pero el apartado se guarda igual; el permiso se activa con un toque', async ({
    app, cajaAbierta, page,
  }) => {
    void cajaAbierta
    const { apartados } = app
    await instalarNotificaciones(page, 'default')

    await test.step('La lista ofrece activar los avisos', async () => {
      await app.navegacion.ir('Apartados')
      await expect(apartados.invitacionAvisos).toContainText('Una notificación por apartado')
    })

    await test.step('Guardar sin permiso no falla ni avisa, y el detalle vuelve a ofrecerlos', async () => {
      await apartados.crear({ ...base, titulo: 'Cirio de boda', cliente: 'Ana López', entrega: 'En 3 días' })
      await expect(apartados.folio).toContainText('A-0001')
      expect(await notificacionesEnviadas(page)).toHaveLength(0)
      await expect(apartados.invitacionAvisos).toBeVisible()
    })

    await test.step('Activarlos desde el detalle avisa de ese apartado y quita la invitación', async () => {
      await apartados.activarAvisos.click()
      await expect(apartados.invitacionAvisos).toHaveCount(0)
      expect(await permisoActual(page)).toBe('granted')
      await expect.poll(async () => (await notificacionesEnviadas(page)).map((a) => a.titulo)).toEqual(['Cirio de boda'])
    })
  })

  test('AV-04 Con los avisos bloqueados en la tablet la app lo dice y explica dónde se activan', async ({
    app, cajaAbierta, page,
  }) => {
    void cajaAbierta
    const { apartados } = app
    await instalarNotificaciones(page, 'denied')
    await app.navegacion.ir('Apartados')
    await expect(apartados.avisosBloqueados).toContainText('Ajustes de Android')
    await expect(apartados.invitacionAvisos).toHaveCount(0)
    await apartados.crear({ ...base, titulo: 'Cirio de boda', cliente: 'Ana López', entrega: 'Mañana' })
    await expect(apartados.folio).toContainText('A-0001')
    expect(await notificacionesEnviadas(page)).toHaveLength(0)
  })

  test('AV-05 Recordatorio diario: al abrir la app avisa lo que se entrega en una semana o ya venció, una sola vez al día', async ({
    app, cajaAbierta, page,
  }) => {
    void cajaAbierta
    const { apartados } = app
    await instalarNotificaciones(page, 'granted')
    await app.navegacion.ir('Apartados')
    for (const [titulo, entrega] of [
      ['Cirio de boda', 'En 3 días'],
      ['Pedido lejano', 'En 1 semana'],
      ['Kit de aromas', 'Mañana'],
    ] as const) {
      await apartados.crear({ ...base, titulo, cliente: 'Ana López', entrega })
      await app.navegacion.ir('Apartados')
    }
    await moverEntrega(page, 2, 20)
    await moverEntrega(page, 3, -2)
    await expect.poll(async () => (await notificacionesEnviadas(page)).length).toBe(3)

    await test.step('Misma jornada: abrir la app otra vez no repite nada', async () => {
      await page.reload()
      await expect(app.navegacion.cajaAbierta).toBeVisible()
      await page.waitForTimeout(500)
      expect(await notificacionesEnviadas(page)).toHaveLength(3)
    })

    await test.step('Al día siguiente avisa el que vence en 3 días y el vencido; el de 20 días no', async () => {
      await page.evaluate(() => {
        const clave = Object.keys(localStorage).find((k) => k.endsWith(':avisos-apartados-enviados'))!
        const enviados = JSON.parse(localStorage.getItem(clave)!) as Record<string, string>
        for (const id of Object.keys(enviados)) enviados[id] = '2000-01-01'
        localStorage.setItem(clave, JSON.stringify(enviados))
        sessionStorage.setItem('__notificaciones', '[]')
      })
      await page.reload()
      await expect.poll(async () => (await notificacionesEnviadas(page)).length).toBe(2)
      const avisos = await notificacionesEnviadas(page)
      // Del más vencido al más lejano.
      expect(avisos.map((a) => a.titulo)).toEqual(['Kit de aromas', 'Cirio de boda'])
      expect(avisos[0]!.cuerpo).toMatch(new RegExp(`^Vencido hace 2 días · era para el ${FECHA}$`))
      expect(avisos[1]!.cuerpo).toMatch(new RegExp(`^Faltan 3 días · entrega ${FECHA}$`))
    })

    await test.step('Un apartado entregado o cancelado deja de avisar', async () => {
      await app.navegacion.ir('Apartados')
      await apartados.abrir('A-0003')
      await apartados.cancelar.click()
      await apartados.dialogo.raiz.getByTestId('cancelar-motivo').fill('Ya no lo quiere')
      await apartados.dialogo.boton('Sí, cancelar').click()
      await expect(apartados.canceladoAviso).toBeVisible()
      await page.evaluate(() => {
        const clave = Object.keys(localStorage).find((k) => k.endsWith(':avisos-apartados-enviados'))!
        localStorage.setItem(clave, '{}')
        sessionStorage.setItem('__notificaciones', '[]')
      })
      await page.reload()
      await expect.poll(async () => (await notificacionesEnviadas(page)).map((a) => a.titulo)).toEqual(['Cirio de boda'])
    })
  })

  test('AV-06 Los avisos no cambian ningún total: el corte y las ventas del día son los mismos con o sin avisos', async ({
    app, cajaAbierta, page,
  }) => {
    void cajaAbierta
    const { apartados } = app
    await instalarNotificaciones(page, 'granted')

    await app.navegacion.ir('Apartados')
    await apartados.crear({ ...base, titulo: 'Cirio de boda', cliente: 'Ana López', entrega: 'Mañana' })
    await expect.poll(async () => (await notificacionesEnviadas(page)).length).toBe(1)

    await test.step('Con el aviso enviado, el corte cuenta solo el anticipo', async () => {
      await app.navegacion.ir('Corte')
      await expect(app.corte.renglon('ventas')).toHaveText('0')
      await expect(app.corte.renglon('totalVendido')).toHaveText('$0')
      await expect(app.corte.renglon('anticiposRecibidos')).toHaveText('$300')
      await expect(app.corte.renglon('esperado')).toHaveText('$800')
      await app.navegacion.ir('Ventas del día')
      await expect(app.ventas.resumen).toContainText('0 ventas')
    })

    await test.step('Una venta normal suma solo lo suyo, aunque el recordatorio esté activo', async () => {
      await app.navegacion.ir('Vender')
      await app.vender.categoria('Velas de punta').click()
      await page.getByTestId('producto').filter({ hasText: 'Vela de punta chica' }).click()
      await app.vender.cobrar.click()
      await app.cobrar.pagar({ forma: 'Efectivo', entregado: 17 })
      await app.cobrar.terminarVenta()
      await app.navegacion.ir('Corte')
      await expect(app.corte.renglon('ventas')).toHaveText('1')
      await expect(app.corte.renglon('totalVendido')).toHaveText('$17')
      await expect(app.corte.renglon('anticiposRecibidos')).toHaveText('$300')
      await expect(app.corte.renglon('esperado')).toHaveText('$817')
    })

    await test.step('Recordar de nuevo (otro día) tampoco mueve nada', async () => {
      await page.evaluate(() => {
        const clave = Object.keys(localStorage).find((k) => k.endsWith(':avisos-apartados-enviados'))!
        localStorage.setItem(clave, '{}')
      })
      await page.reload()
      await expect.poll(async () => (await notificacionesEnviadas(page)).length).toBe(2)
      await app.navegacion.ir('Corte')
      await expect(app.corte.renglon('totalVendido')).toHaveText('$17')
      await expect(app.corte.renglon('anticiposRecibidos')).toHaveText('$300')
      await expect(app.corte.renglon('esperado')).toHaveText('$817')
    })
  })
})

test.describe('Avisos de apartados con el service worker de verdad', () => {
  test.use({ serviceWorkers: 'allow' })

  test('AV-07 La notificación sale por el service worker, se actualiza sin apilarse y se quita al cancelar el apartado', async ({
    app, cajaAbierta, page, context, baseURL,
  }) => {
    void cajaAbierta
    const { apartados } = app
    await context.grantPermissions(['notifications'], { origin: new URL(baseURL!).origin })
    await page.reload()
    await page.evaluate(() => navigator.serviceWorker.ready)
    await expect(app.navegacion.cajaAbierta).toBeVisible()

    const mostradas = () =>
      page.evaluate(async () => {
        const sw = await navigator.serviceWorker.getRegistration()
        const lista = await sw!.getNotifications()
        return lista.map((n) => ({ titulo: n.title, cuerpo: n.body, etiqueta: n.tag, ruta: (n.data as { ruta: string }).ruta }))
      })

    await app.navegacion.ir('Apartados')
    await apartados.crear({ ...base, titulo: 'Cirio de boda', cliente: 'Ana López', entrega: 'En 3 días' })
    await expect.poll(mostradas).toHaveLength(1)
    const [aviso] = await mostradas()
    expect(aviso).toMatchObject({ titulo: expect.stringContaining('Cirio de boda'), cuerpo: expect.stringMatching(/^Faltan 3 días/) })
    expect(aviso!.ruta).toMatch(/^#\/apartados\/.+/)

    await test.step('El script que abre el apartado al tocar la notificación se carga con el service worker', async () => {
      const sw = await page.evaluate(() => fetch('sw.js').then((r) => r.text()))
      expect(sw).toContain('avisos-sw.js')
      const propio = await page.evaluate(() => fetch('avisos-sw.js').then((r) => r.text()))
      expect(propio).toContain('notificationclick')
    })

    await test.step('Cambiar la fecha reemplaza la notificación (misma etiqueta)', async () => {
      await page.getByRole('button', { name: 'Cambiar fecha' }).click()
      const manana = await page.evaluate(() => {
        const f = new Date()
        f.setDate(f.getDate() + 1)
        return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
      })
      await apartados.dialogo.raiz.getByLabel('Día de entrega').fill(manana)
      await apartados.dialogo.boton('Guardar fecha').click()
      await expect.poll(async () => (await mostradas())[0]?.cuerpo ?? '').toMatch(/^Entrega mañana/)
      expect(await mostradas()).toHaveLength(1)
    })

    await test.step('Al cancelar el apartado la notificación se retira de la tablet', async () => {
      await apartados.cancelar.click()
      await apartados.dialogo.raiz.getByTestId('cancelar-motivo').fill('Ya no lo quiere')
      await apartados.dialogo.boton('Sí, cancelar').click()
      await expect(apartados.canceladoAviso).toBeVisible()
      await expect.poll(mostradas).toHaveLength(0)
    })
  })
})
