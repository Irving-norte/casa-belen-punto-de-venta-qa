import type { Page } from '@playwright/test'
import { expect, test } from '@/fixtures'
import { sembrarApartados } from '@/utils'

/**
 * CA — Campana de entregas urgentes: en el encabezado, con la caja abierta, el
 * número de apartados abiertos con entrega vencida, de hoy o de los próximos
 * 7 días; al tocarla, la lista (título y fecha). Solo lee los datos locales:
 * no toca abonos, ventas ni el corte, y funciona sin internet.
 */

const hoyMas = (page: Page, dias: number): Promise<string> =>
  page.evaluate((d) => {
    const f = new Date()
    f.setDate(f.getDate() + d)
    return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
  }, dias)

test.describe('Campana de entregas urgentes', () => {
  test('CA-01 Sin caja abierta no hay campana; con la caja abierta está en todas las pantallas, sin número ni entregas', async ({
    app,
  }) => {
    const { campana, navegacion } = app

    await test.step('Antes de abrir la caja no se muestra', async () => {
      await expect(app.apertura.titulo).toBeVisible()
      await expect(campana.boton).toHaveCount(0)
    })

    await test.step('Con la caja abierta aparece, sin número', async () => {
      await app.apertura.abrirCaja(500)
      await expect(navegacion.cajaAbierta).toBeVisible()
      await expect(campana.boton).toBeVisible()
      await expect(campana.boton).toHaveAccessibleName('Notificaciones: sin entregas urgentes')
      await expect(campana.numero).toHaveCount(0)
    })

    await test.step('Sigue visible al cambiar de pantalla', async () => {
      for (const seccion of ['Ventas del día', 'Apartados', 'Gastos', 'Corte', 'Vender'] as const) {
        await navegacion.ir(seccion)
        await expect(campana.boton, `La campana debe verse en ${seccion}`).toBeVisible()
      }
    })

    await test.step('Sin urgentes, el menú lo dice', async () => {
      await campana.abrir()
      await expect(campana.sinUrgentes).toHaveText('No hay entregas urgentes')
      await expect(campana.renglones).toHaveCount(0)
      await expect(campana.boton).toHaveAttribute('aria-expanded', 'true')
    })
  })

  test('CA-02 Cuenta solo los abiertos que vencieron, son de hoy o caen en 7 días, ordenados por fecha, con título y fecha', async ({
    app,
    cajaAbierta,
    page,
  }) => {
    void cajaAbierta
    const { campana, apartados } = app

    await test.step('Hay apartados vencidos, de hoy, en el límite de 7 días, lejanos, entregados y cancelados', async () => {
      await sembrarApartados(page, [
        { titulo: 'Límite de 7 días', dias: 7 },
        { titulo: 'Más de una semana', dias: 8 },
        { titulo: 'Entrega de hoy', dias: 0 },
        { titulo: 'Ya vencido', dias: -3 },
        { titulo: 'Ya entregado', dias: 1, estado: 'entregado' },
        { titulo: 'Cancelado', dias: 1, estado: 'cancelado' },
        { titulo: 'En 3 días', dias: 3 },
      ])
    })

    await test.step('El número es de 4 y no baja al abrir el menú', async () => {
      await expect(campana.numero).toHaveText('4')
      await expect(campana.boton).toHaveAccessibleName('Notificaciones: 4 entregas urgentes')
      await campana.abrir()
      await expect(campana.renglones).toHaveCount(4)
      await expect(campana.numero).toHaveText('4')
    })

    await test.step('Del más próximo al más lejano, solo título y fecha de entrega', async () => {
      expect(await campana.titulos()).toEqual(['Ya vencido', 'Entrega de hoy', 'En 3 días', 'Límite de 7 días'])
      const hoy = campana.renglones.nth(1)
      await expect(hoy).toContainText(/Entrega \p{L}{3,4} \d{1,2} \p{L}{3}/u)
      await expect(hoy).not.toContainText('Cliente de prueba')
      await expect(hoy).not.toContainText('$')
    })

    await test.step('Cada renglón mide 56 px', async () => {
      for (const i of [0, 1, 2, 3]) {
        expect((await campana.renglones.nth(i).boundingBox())!.height).toBe(56)
      }
    })

    await test.step('Tocar un renglón abre el apartado y cierra el menú', async () => {
      await campana.renglones.nth(2).click()
      await expect(page).toHaveURL(/#\/apartados\/sembrado-\d+$/)
      await expect(apartados.tituloDetalle).toHaveText('En 3 días')
      await expect(campana.menu).toHaveCount(0)
      await expect(campana.numero).toHaveText('4')
    })
  })

  test('CA-03 El número sube al registrar un apartado urgente y baja al cancelarlo; uno lejano no cuenta', async ({
    app,
    cajaAbierta,
    page,
  }) => {
    void cajaAbierta
    const { campana, apartados, navegacion } = app
    const datos = (titulo: string, entrega: Parameters<typeof apartados.crear>[0]['entrega']) => ({
      titulo,
      cliente: 'Ana López',
      anticipo: { forma: 'Efectivo' as const, monto: 100 },
      entrega,
    })

    await test.step('Dos apartados urgentes suben el número a 2', async () => {
      await navegacion.ir('Apartados')
      await apartados.crear(datos('Cirios para boda', 'Mañana'))
      await expect(campana.numero).toHaveText('1')
      await navegacion.ir('Apartados')
      await apartados.crear(datos('Recuerdos de bautizo', 'En 1 semana'))
      await expect(campana.numero).toHaveText('2')
    })

    await test.step('Uno para dentro de un mes no cuenta', async () => {
      await navegacion.ir('Apartados')
      await apartados.crear(datos('Pedido lejano', { fecha: await hoyMas(page, 30) }))
      await expect(campana.numero).toHaveText('2')
    })

    await test.step('Al cancelar uno, el número baja a 1 y sale del menú', async () => {
      await campana.abrir()
      await campana.renglones.filter({ hasText: 'Cirios para boda' }).click()
      await apartados.cancelar.click()
      await apartados.dialogo.raiz.getByTestId('cancelar-motivo').fill('El cliente ya no lo quiere')
      await apartados.dialogo.boton('Sí, cancelar').click()
      await expect(apartados.canceladoAviso).toBeVisible()
      await expect(campana.numero).toHaveText('1')
      await campana.abrir()
      expect(await campana.titulos()).toEqual(['Recuerdos de bautizo'])
    })
  })

  test('CA-04 La campana solo lee: abrirla y navegar no cambia el corte', async ({ app, cajaAbierta, page }) => {
    void cajaAbierta
    const { campana, apartados, corte, navegacion } = app
    await navegacion.ir('Apartados')
    await apartados.crear({
      titulo: 'Cirio de bautizo', precio: 600, cliente: 'Ana López',
      anticipo: { forma: 'Efectivo', monto: 200 }, entrega: 'Mañana',
    })
    await navegacion.ir('Corte')
    await expect(corte.titulo).toBeVisible()
    const antes = await page.getByRole('main').innerText()

    await campana.abrir()
    await campana.renglones.first().click()
    await expect(apartados.saldo).toBeVisible()
    await expect(apartados.dejado).toContainText('$200')
    await expect(apartados.saldo).toContainText('$400')
    await navegacion.ir('Corte')
    await expect(corte.titulo).toBeVisible()
    expect(await page.getByRole('main').innerText()).toBe(antes)
  })

  test('CA-05 El menú se cierra al tocar fuera, con Escape y al cambiar de pantalla; con muchos renglones se desplaza dentro', async ({
    app,
    cajaAbierta,
    page,
  }) => {
    void cajaAbierta
    const { campana, navegacion } = app
    await sembrarApartados(
      page,
      Array.from({ length: 14 }, (_, i) => ({ titulo: `Pedido ${String(i + 1).padStart(2, '0')}`, dias: i % 8 })),
    )
    await expect(campana.numero).toHaveText('14')

    await test.step('Con muchos renglones el menú cabe en la pantalla y se desplaza por dentro', async () => {
      await campana.abrir()
      const caja = (await campana.menu.boundingBox())!
      expect(caja.y + caja.height).toBeLessThanOrEqual(page.viewportSize()!.height)
      const { alto, contenido } = await campana.menu.evaluate((e) => ({ alto: e.clientHeight, contenido: e.scrollHeight }))
      expect(contenido).toBeGreaterThan(alto)
      await campana.menu.evaluate((e) => e.scrollTo(0, e.scrollHeight))
      await expect(campana.renglones.last()).toBeInViewport()
    })

    await test.step('Tocar la campana otra vez lo cierra', async () => {
      await campana.boton.click()
      await expect(campana.menu).toHaveCount(0)
    })

    await test.step('Tocar fuera lo cierra', async () => {
      await campana.abrir()
      await page.getByRole('main').click({ position: { x: 30, y: 200 } })
      await expect(campana.menu).toHaveCount(0)
    })

    await test.step('Escape lo cierra y deja el foco en la campana', async () => {
      await campana.abrir()
      await page.keyboard.press('Escape')
      await expect(campana.menu).toHaveCount(0)
      await expect(campana.boton).toBeFocused()
    })

    await test.step('Cambiar de pantalla lo cierra; el número sigue igual', async () => {
      await campana.abrir()
      await navegacion.ir('Gastos')
      await expect(campana.menu).toHaveCount(0)
      await expect(campana.numero).toHaveText('14')
    })
  })

  test('CA-06 Sin internet la lista sale de los datos locales', async ({ app, cajaAbierta, page, context }) => {
    void cajaAbierta
    const { campana } = app
    await sembrarApartados(page, [{ titulo: 'Sin internet', dias: 2 }])
    await context.setOffline(true)
    await page.evaluate(() => window.dispatchEvent(new Event('offline')))
    await expect(campana.numero).toHaveText('1')
    await campana.abrir()
    expect(await campana.titulos()).toEqual(['Sin internet'])
    await context.setOffline(false)
  })

  test('CA-07 Si la app queda abierta de un día para otro, la lista se actualiza sola', async ({ app, cajaAbierta, page }) => {
    void cajaAbierta
    const { campana } = app

    await test.step('Son las 11:59 p. m.: uno a 8 días (aún no urgente) y otro a 3', async () => {
      const t = await page.evaluate(() => {
        const d = new Date()
        d.setHours(23, 59, 0, 0)
        return d.getTime()
      })
      await page.clock.install({ time: t })
      await sembrarApartados(page, [
        { titulo: 'A 8 días', dias: 8 },
        { titulo: 'A 3 días', dias: 3 },
      ])
      await expect(campana.numero).toHaveText('1')
    })

    await test.step('Pasa la medianoche con la app abierta: el de 8 días ya es urgente', async () => {
      await page.clock.runFor(120_000)
      await expect(campana.numero).toHaveText('2')
      await campana.abrir()
      expect(await campana.titulos()).toEqual(['A 3 días', 'A 8 días'])
    })
  })

  test('CA-08 Si la tablet estuvo dormida y despierta otro día, la lista se actualiza al volver', async ({
    app,
    cajaAbierta,
    page,
  }) => {
    void cajaAbierta
    const { campana } = app
    await page.clock.install({ time: Date.now() })
    await sembrarApartados(page, [{ titulo: 'A 8 días', dias: 8 }])
    await expect(campana.boton).toBeVisible()
    await expect(campana.numero).toHaveCount(0)

    // La tablet "duerme": el reloj avanza un día y una hora sin que corran los temporizadores.
    await page.clock.setSystemTime(Date.now() + 25 * 3600_000)
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(campana.numero).toHaveText('1')
  })
})
