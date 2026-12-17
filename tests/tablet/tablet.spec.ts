import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@/fixtures'
import { instalarNotificaciones } from '@/utils'

/**
 * TB — La app en la tablet de 8.7" (caso apretado: 960×540 horizontal y 540×960
 * vertical; ver TABLET_8_7_HORIZONTAL). Se corren solo en los proyectos
 * `tablet-8-7-*`. Se cuida que el camino de la venta quepa sin desplazar la
 * página, que nada se salga de lado y que los botones principales sean grandes.
 */

const horizontal = (nombre: string) => nombre.endsWith('horizontal')

/** El elemento queda completo dentro de lo que se ve de la pantalla. */
async function dentroDeLaPantalla(page: Page, elemento: Locator, etiqueta: string): Promise<void> {
  await expect(elemento, `${etiqueta} debe verse`).toBeVisible()
  const caja = (await elemento.boundingBox())!
  const { width, height } = page.viewportSize()!
  expect(caja.x, `${etiqueta}: se sale por la izquierda`).toBeGreaterThanOrEqual(-0.5)
  expect(caja.y, `${etiqueta}: se sale por arriba`).toBeGreaterThanOrEqual(-0.5)
  expect(caja.x + caja.width, `${etiqueta}: se sale por la derecha`).toBeLessThanOrEqual(width + 0.5)
  expect(caja.y + caja.height, `${etiqueta}: queda abajo, hay que desplazar para llegar`).toBeLessThanOrEqual(height + 0.5)
}

/** La página no se puede mover de lado. */
async function sinDesplazamientoHorizontal(page: Page, pantalla: string): Promise<void> {
  const { ancho, visible } = await page.evaluate(() => ({
    ancho: document.documentElement.scrollWidth,
    visible: document.documentElement.clientWidth,
  }))
  expect(ancho, `${pantalla}: la página es más ancha que la pantalla`).toBeLessThanOrEqual(visible)
}

async function alMenos44(elemento: Locator, etiqueta: string): Promise<void> {
  const caja = (await elemento.boundingBox())!
  expect(caja.height, `${etiqueta}: muy bajito para el dedo`).toBeGreaterThanOrEqual(44)
}

async function agregarVelas(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Velas de punta', exact: true }).click()
  for (const vela of ['chica', 'mediana', 'grande']) {
    await page.getByTestId('producto').filter({ hasText: `Vela de punta ${vela}` }).click()
  }
  await expect(page.getByTestId('total-venta')).toHaveText('$58')
}

test.describe('Tablet de 8.7"', () => {
  test('TB-01 Abrir caja: el botón se ve sin desplazarse y la página no se sale de lado', async ({ app, page }, testInfo) => {
    await expect(app.apertura.titulo).toBeVisible()
    await sinDesplazamientoHorizontal(page, 'Abrir caja')
    if (horizontal(testInfo.project.name)) await dentroDeLaPantalla(page, app.apertura.abrir, 'Abrir caja')
    await alMenos44(app.apertura.abrir, 'Abrir caja')
    await app.apertura.teclado.teclear(500)
    await expect(app.apertura.teclado.visor).toHaveText('$500')
  })

  test('TB-02 Vender: encabezado compacto y la venta con su total y «Cobrar» completos en pantalla', async ({
    app,
    cajaAbierta,
    page,
  }, testInfo) => {
    void cajaAbierta
    await agregarVelas(page)
    await sinDesplazamientoHorizontal(page, 'Vender')
    await expect(app.vender.lineas).toHaveCount(3)

    if (horizontal(testInfo.project.name)) {
      await test.step('El encabezado cabe en un renglón (no se come el alto)', async () => {
        const encabezado = (await page.getByRole('banner').boundingBox())!
        expect(encabezado.height).toBeLessThan(56)
      })
      await test.step('Las tres líneas del carrito, el total y Cobrar se ven sin desplazar', async () => {
        for (let i = 0; i < 3; i++) await dentroDeLaPantalla(page, app.vender.lineas.nth(i), `Línea ${i + 1} del carrito`)
        await dentroDeLaPantalla(page, app.vender.total, 'Total')
        await dentroDeLaPantalla(page, app.vender.cobrar, 'Cobrar')
      })
      await test.step('Las categorías van en un solo renglón con desplazamiento, y la elegida se ve', async () => {
        const fila = page.getByRole('button', { name: 'Velas de punta', exact: true })
        await dentroDeLaPantalla(page, fila, 'Categoría elegida')
        const sinDesplazar = await page.getByRole('button', { name: 'Variables', exact: true }).evaluate((b) => b.parentElement!.scrollWidth > b.parentElement!.clientWidth)
        expect(sinDesplazar).toBe(true)
      })
    }
    await alMenos44(app.vender.cobrar, 'Cobrar')
  })

  test('TB-03 Cobrar: el teclado, el monto y «Registrar pago» caben sin desplazar; se termina la venta', async ({
    app,
    cajaAbierta,
    page,
  }, testInfo) => {
    void cajaAbierta
    await agregarVelas(page)
    await app.vender.cobrar.click()
    await expect(app.cobrar.titulo).toBeVisible()
    await sinDesplazamientoHorizontal(page, 'Cobrar')

    if (horizontal(testInfo.project.name)) {
      await test.step('Todo el cobro se ve a la vez', async () => {
        await dentroDeLaPantalla(page, app.cobrar.forma('Efectivo'), 'Forma de pago')
        await dentroDeLaPantalla(page, app.cobrar.teclado.visor, 'Monto recibido')
        await dentroDeLaPantalla(page, app.cobrar.teclado.tecla('0'), 'Tecla 0')
        await dentroDeLaPantalla(page, app.cobrar.teclado.borrar, 'Borrar')
        await dentroDeLaPantalla(page, app.cobrar.registrar('Efectivo'), 'Registrar pago')
        await dentroDeLaPantalla(page, app.cobrar.falta, 'Cuánto falta')
      })
    }
    await alMenos44(app.cobrar.registrar('Efectivo'), 'Registrar pago')
    await alMenos44(app.cobrar.teclado.tecla('5'), 'Tecla del teclado')

    await test.step('Pagar $100 en efectivo, ver el cambio y terminar', async () => {
      await app.cobrar.pagar({ forma: 'Efectivo', entregado: 100 })
      await expect(app.cobrar.cambio).toHaveText('$42')
      await alMenos44(app.cobrar.terminar, 'Terminar venta')
      await app.cobrar.terminarVenta()
    })

    await test.step('El ticket: imprimir y nueva venta a la vista', async () => {
      await expect(page.getByRole('button', { name: /Imprimir ticket/ })).toBeVisible()
      await sinDesplazamientoHorizontal(page, 'Ticket')
      if (horizontal(testInfo.project.name)) {
        await dentroDeLaPantalla(page, page.getByRole('button', { name: /Imprimir ticket/ }), 'Imprimir ticket')
        await dentroDeLaPantalla(page, page.getByRole('button', { name: 'Nueva venta' }), 'Nueva venta')
      }
    })
  })

  test('TB-04 Producto de precio capturado: el teclado y «Agregar» caben en la ventana', async ({ app, cajaAbierta, page }, testInfo) => {
    void cajaAbierta
    await app.vender.categoria('Variables').click()
    await page.getByTestId('producto').filter({ hasText: 'Cirio' }).first().click()
    const ventana = page.getByRole('dialog', { name: 'Cirio' })
    await expect(ventana).toBeVisible()
    if (horizontal(testInfo.project.name)) {
      await dentroDeLaPantalla(page, ventana, 'Ventana del precio')
      await dentroDeLaPantalla(page, ventana.getByRole('button', { name: 'Agregar', exact: true }), 'Agregar')
    }
    await sinDesplazamientoHorizontal(page, 'Ventana del precio')
  })

  test('TB-05 Ventas del día, Gastos, Corte y Sincronización no se salen de lado', async ({ app, cajaAbierta, page }) => {
    void cajaAbierta
    for (const seccion of ['Ventas del día', 'Gastos', 'Corte'] as const) {
      await app.navegacion.ir(seccion)
      await expect(page.getByRole('main')).toBeVisible()
      await sinDesplazamientoHorizontal(page, seccion)
    }
    await app.navegacion.estadoHoja.click()
    await expect(page.getByTestId('medida-pantalla')).toBeVisible()
    await sinDesplazamientoHorizontal(page, 'Sincronización')
  })

  test('TB-06 Apartados: la lista y el alta en tres pasos no se salen de lado y los botones son grandes', async ({
    app,
    cajaAbierta,
    page,
  }, testInfo) => {
    void cajaAbierta
    const { apartados } = app
    await app.navegacion.ir('Apartados')
    await expect(apartados.titulo).toBeVisible()
    await sinDesplazamientoHorizontal(page, 'Apartados')
    await alMenos44(apartados.nuevo, 'Nuevo apartado')
    if (horizontal(testInfo.project.name)) {
      await dentroDeLaPantalla(page, apartados.nuevo, 'Nuevo apartado')
      await dentroDeLaPantalla(page, apartados.buscar, 'Buscador')
    }

    await apartados.nuevo.click()
    await apartados.llenarPedido({ titulo: 'Cirio de boda', precio: 800 })
    await sinDesplazamientoHorizontal(page, 'Alta · pedido')
    await alMenos44(apartados.siguiente, 'Siguiente')
    await apartados.siguiente.click()
    await apartados.llenarCliente({ cliente: 'Ana López', telefono: '5512345678' })
    await sinDesplazamientoHorizontal(page, 'Alta · cliente')
    await apartados.siguiente.click()

    await test.step('Paso 3: teclado, fechas, resumen y «Registrar» a la vez', async () => {
      await apartados.llenarAnticipo({ anticipo: { forma: 'Efectivo', monto: 300 }, entrega: 'Mañana' })
      await sinDesplazamientoHorizontal(page, 'Alta · anticipo')
      await alMenos44(apartados.registrar, 'Registrar apartado')
      await alMenos44(apartados.teclado.tecla('5'), 'Tecla del teclado')
      if (horizontal(testInfo.project.name)) {
        await dentroDeLaPantalla(page, apartados.formaAnticipo('Efectivo'), 'Forma de pago del anticipo')
        await dentroDeLaPantalla(page, apartados.teclado.tecla('0'), 'Tecla 0')
        await dentroDeLaPantalla(page, apartados.atajoFecha('Mañana'), 'Fecha de entrega')
        await dentroDeLaPantalla(page, apartados.resumen, 'Resumen')
        await dentroDeLaPantalla(page, apartados.registrar, 'Registrar apartado')
      }
    })
  })

  test('TB-07 Apartados: el detalle y la entrega (cobro del saldo) caben en la tablet', async ({ app, cajaAbierta, page }, testInfo) => {
    void cajaAbierta
    const { apartados, cobrar } = app
    await app.navegacion.ir('Apartados')
    await apartados.crear({
      titulo: 'Cirio de boda', precio: 800, cliente: 'Ana López',
      anticipo: { forma: 'Efectivo', monto: 300 }, entrega: 'En 3 días',
    })

    await test.step('Detalle: entregar, abonar y cancelar al alcance, sin salirse de lado', async () => {
      await sinDesplazamientoHorizontal(page, 'Detalle del apartado')
      await alMenos44(apartados.entregarBoton, 'Entregar y cobrar saldo')
      await alMenos44(apartados.abonar, 'Agregar abono')
      if (horizontal(testInfo.project.name)) {
        await dentroDeLaPantalla(page, apartados.entregarBoton, 'Entregar y cobrar saldo')
        await dentroDeLaPantalla(page, apartados.abonar, 'Agregar abono')
        await dentroDeLaPantalla(page, apartados.cancelar, 'Cancelar apartado')
      }
    })

    await test.step('Entrega: con el anticipo aplicado, el cobro del saldo se ve completo', async () => {
      await apartados.entregarBoton.click()
      await expect(cobrar.titulo).toBeVisible()
      await sinDesplazamientoHorizontal(page, 'Entrega')
      await alMenos44(cobrar.registrar('Efectivo'), 'Registrar pago')
      if (horizontal(testInfo.project.name)) {
        await dentroDeLaPantalla(page, cobrar.forma('Efectivo'), 'Forma de pago')
        await dentroDeLaPantalla(page, cobrar.teclado.tecla('0'), 'Tecla 0')
        await dentroDeLaPantalla(page, cobrar.registrar('Efectivo'), 'Registrar pago')
        await dentroDeLaPantalla(page, cobrar.falta, 'Cuánto falta')
      }
      await cobrar.pagar({ forma: 'Efectivo', entregado: 500 })
      await alMenos44(apartados.entregarYTerminar, 'Entregar y terminar')
    })
  })
  test('TB-08 Avisos de apartados: la invitación a activarlos cabe en la lista y en el detalle y el botón se toca con el dedo', async ({
    app,
    cajaAbierta,
    page,
  }, testInfo) => {
    void cajaAbierta
    const { apartados } = app
    await instalarNotificaciones(page, 'default')

    await test.step('Lista de apartados', async () => {
      await app.navegacion.ir('Apartados')
      await expect(apartados.invitacionAvisos).toBeVisible()
      await sinDesplazamientoHorizontal(page, 'Apartados con la invitación a los avisos')
      await alMenos44(apartados.activarAvisos, 'Activar avisos')
      if (horizontal(testInfo.project.name)) {
        await dentroDeLaPantalla(page, apartados.activarAvisos, 'Activar avisos')
        await dentroDeLaPantalla(page, apartados.nuevo, 'Nuevo apartado')
        await dentroDeLaPantalla(page, apartados.buscar, 'Buscador')
      }
    })

    await test.step('Detalle del apartado recién guardado', async () => {
      await apartados.crear({
        titulo: 'Cirio de boda', cliente: 'Ana López', precio: 800, anticipo: { forma: 'Efectivo', monto: 300 }, entrega: 'En 3 días',
      })
      await expect(apartados.invitacionAvisos).toBeVisible()
      await sinDesplazamientoHorizontal(page, 'Detalle con la invitación a los avisos')
      await alMenos44(apartados.activarAvisos, 'Activar avisos')
      await alMenos44(apartados.entregarBoton, 'Entregar y cobrar saldo')
      if (horizontal(testInfo.project.name)) await dentroDeLaPantalla(page, apartados.entregarBoton, 'Entregar y cobrar saldo')
    })
  })
})
