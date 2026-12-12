import { BarraVentas } from '@/components'
import { CONTEOS, MECHERO } from '@/data'
import { rutaDeEnlace } from '@/fixtures/hoja'
import { expect, test } from '@/fixtures/hoja'
import { CATALOGO_INICIAL, urlDePruebas } from '@/constants'
import { appServidaLocalmente, hayAppsScript } from '@/utils/hoja-simulada'
import type { Page } from '@playwright/test'

/**
 * TV — Ventas simultáneas: hasta 3 ventas abiertas a la vez, cada una con su
 * carrito y su cobro, como pestañas. Cada venta se guarda con su propio folio y
 * sube a la hoja (simulada) como cualquier otra.
 */

const CHICA = 'Vela de punta chica' // $17
const MEDIANA = 'Vela de punta mediana' // $19
const GRANDE = 'Vela de punta grande' // $22

async function agregarVela(page: Page, nombre: string): Promise<void> {
  await page.getByRole('button', { name: 'Velas de punta', exact: true }).click()
  await page.getByTestId('producto').filter({ hasText: nombre }).click()
}


test.describe('Ventas simultáneas', () => {
  test.skip(
    !appServidaLocalmente(urlDePruebas()) || !hayAppsScript(),
    'Necesita la app servida localmente y su Apps Script: npm run sitio:local y npm run test:local',
  )

  test('TV-01 Dos ventas a la vez: se arman y se cobran en distinto orden, cada una con su folio, y suben a la hoja', async ({
    app,
    hoja,
    hojaVinculada,
    cajaAbierta,
    page,
  }) => {
    void hojaVinculada
    void cajaAbierta
    const barra = new BarraVentas(page)

    await test.step('Venta 1: una vela chica', async () => {
      await expect(barra.pestanas).toHaveCount(1)
      await agregarVela(page, CHICA)
      await app.vender.esperarTotal(17)
    })

    await test.step('Otra venta: empieza vacía y el catálogo agrega a la pestaña activa', async () => {
      await barra.otra.click()
      await expect(barra.pestanas).toHaveCount(2)
      await expect(barra.pestana(2)).toHaveAttribute('aria-selected', 'true')
      await expect(app.vender.carritoVacio).toBeVisible()
      await agregarVela(page, MEDIANA)
      await agregarVela(page, GRANDE)
      await app.vender.esperarTotal(41)
    })

    await test.step('Cada pestaña conserva su carrito', async () => {
      await barra.pestana(1).click()
      await app.vender.esperarTotal(17)
      await expect(app.vender.lineas).toHaveCount(1)
      await expect(barra.pestana(2)).toContainText('$41')
      await barra.pestana(2).click()
      await app.vender.esperarTotal(41)
      await expect(app.vender.lineas).toHaveCount(2)
    })

    await test.step('Venta 2 pasa a cobrar y registra un pago de tarjeta de $20', async () => {
      await app.vender.cobrar.click()
      await expect(app.cobrar.total).toHaveText('$41')
      await app.cobrar.pagar({ forma: 'Tarjeta', entregado: 20 })
      await expect(app.cobrar.falta).toHaveText('$21')
      await expect(barra.pestana(2)).toContainText('Cobrando · falta $21')
    })

    await test.step('Mientras tanto Venta 1 sigue armándose', async () => {
      await barra.pestana(1).click()
      await expect(app.vender.buscador).toBeVisible()
      await app.vender.esperarTotal(17)
      await agregarVela(page, GRANDE)
      await app.vender.esperarTotal(39)
    })

    await test.step('Venta 2 vuelve con su pago registrado y se termina primero (folio 1)', async () => {
      await barra.pestana(2).click()
      await expect(app.cobrar.titulo).toBeVisible()
      await expect(app.cobrar.pagos).toHaveCount(1)
      await expect(app.cobrar.falta).toHaveText('$21')
      await app.cobrar.pagar({ forma: 'Efectivo', entregado: 50 })
      await expect(app.cobrar.cambio).toHaveText('$29')
      await app.cobrar.terminarVenta()
      await expect(app.ticket.folio).toContainText('Venta #1')
      await expect(app.ticket.total).toHaveText('$41')
    })

    await test.step('Queda la Venta 1 intacta; se cobra después (folio 2)', async () => {
      await app.ticket.nuevaVenta.click()
      await expect(barra.pestanas).toHaveCount(1)
      await expect(barra.pestana(1)).toHaveAttribute('aria-selected', 'true')
      await app.vender.esperarTotal(39)
      await expect(app.vender.lineas).toHaveCount(2)
      await app.vender.cobrar.click()
      await app.cobrar.pagar({ forma: 'Efectivo', entregado: 39 })
      await app.cobrar.terminarVenta()
      await expect(app.ticket.folio).toContainText('Venta #2')
    })

    await test.step('La hoja recibe las dos ventas con sus folios, totales y pagos', async () => {
      await expect.poll(() => hoja.renglones('Ventas').length).toBe(2)
      const ventas = hoja.renglones('Ventas')
      expect(ventas).toEqual([
        expect.objectContaining({ Folio: 1, Total: 41, Tarjeta: 20, Efectivo: 21, Transferencia: 0 }),
        expect.objectContaining({ Folio: 2, Total: 39, Tarjeta: 0, Efectivo: 39, Transferencia: 0 }),
      ])
      expect(hoja.renglones('Pagos').map((p) => [p.Folio, p.Forma, p.Monto])).toEqual([
        [1, 'Tarjeta', 20],
        [1, 'Efectivo', 21],
        [2, 'Efectivo', 39],
      ])
      expect(hoja.renglones('Detalle de ventas').filter((d) => d.Folio === 1).map((d) => d.Producto)).toEqual([MEDIANA, GRANDE])
      expect(hoja.renglones('Detalle de ventas').filter((d) => d.Folio === 2).map((d) => d.Producto)).toEqual([CHICA, GRANDE])
    })

    await test.step('Ventas del día muestra las dos', async () => {
      await app.navegacion.ir('Ventas del día')
      await expect(app.ventas.resumen).toContainText('2 ventas · $80')
      await expect(app.ventas.filas).toHaveCount(2)
    })
    expect(CATALOGO_INICIAL.productos).toBeGreaterThan(0)
  })

  test('TV-02 Hasta 3 pestañas; cerrar con productos pide confirmación y la etiqueta libre se reutiliza', async ({
    app,
    cajaAbierta,
    page,
  }) => {
    void cajaAbierta
    const barra = new BarraVentas(page)

    await test.step('Con una sola venta no hay botón de cerrar pestaña', async () => {
      await expect(barra.cerrar(1)).toHaveCount(0)
    })

    await test.step('Se abren hasta 3 y desaparece «Otra venta»', async () => {
      await barra.otra.click()
      await barra.otra.click()
      await expect(barra.pestanas).toHaveCount(3)
      await expect(barra.otra).toHaveCount(0)
    })

    await test.step('Cerrar una pestaña vacía no pregunta', async () => {
      await barra.cerrar(3).click()
      await expect(barra.dialogo.raiz).toHaveCount(0)
      await expect(barra.pestanas).toHaveCount(2)
      await expect(barra.otra).toBeVisible()
    })

    await test.step('Cerrar una con productos pide confirmación; Cancelar la conserva', async () => {
      await agregarVela(page, MEDIANA) // la activa es la 2 (la 3 se cerró)
      await app.vender.esperarTotal(19)
      await barra.cerrar(2).click()
      await expect(barra.dialogo.raiz).toBeVisible()
      await expect(barra.dialogo.raiz).toContainText('1 pieza(s)')
      await barra.dialogo.boton('Cancelar').click()
      await expect(barra.pestanas).toHaveCount(2)
      await app.vender.esperarTotal(19)
    })

    await test.step('Confirmar la cierra y vuelve a la otra', async () => {
      await barra.cerrar(2).click()
      await barra.dialogo.boton('Sí, cerrar').click()
      await expect(barra.pestanas).toHaveCount(1)
      await expect(barra.pestana(1)).toHaveAttribute('aria-selected', 'true')
    })

    await test.step('La siguiente venta nueva usa la etiqueta libre más baja', async () => {
      await barra.otra.click()
      await expect(barra.pestana(2)).toHaveAttribute('aria-selected', 'true')
      await expect(app.vender.carritoVacio).toBeVisible()
    })
  })

  test('TV-03 Una venta con pagos queda bloqueada: para cambiarla hay que reabrirla, y eso cancela los pagos', async ({
    app,
    cajaAbierta,
    page,
  }) => {
    void cajaAbierta
    const barra = new BarraVentas(page)

    await test.step('Venta 1 con un pago de tarjeta de $5', async () => {
      await agregarVela(page, CHICA)
      await app.vender.cobrar.click()
      await app.cobrar.pagar({ forma: 'Tarjeta', entregado: 5 })
      await expect(app.cobrar.falta).toHaveText('$12')
    })

    await test.step('Ir a «Vender» desde el menú no la deja cambiar: sigue en su cobro', async () => {
      await app.navegacion.ir('Vender')
      await expect(app.cobrar.titulo).toBeVisible()
      await expect(app.cobrar.pagos).toHaveCount(1)
    })

    await test.step('Otra venta se arma sin tocar la primera', async () => {
      await barra.otra.click()
      await agregarVela(page, GRANDE)
      await app.vender.esperarTotal(22)
      await barra.pestana(1).click()
      await expect(app.cobrar.titulo).toBeVisible()
      await expect(app.cobrar.total).toHaveText('$17')
    })

    await test.step('«Reabrir la venta» pide confirmación; Cancelar conserva los pagos', async () => {
      await page.getByRole('button', { name: '← Reabrir la venta' }).click()
      await expect(barra.dialogo.raiz).toContainText('1 pago(s)')
      await barra.dialogo.boton('Cancelar').click()
      await expect(app.cobrar.pagos).toHaveCount(1)
    })

    await test.step('Confirmar cancela el pago y devuelve la venta a armarse', async () => {
      await page.getByRole('button', { name: '← Reabrir la venta' }).click()
      await barra.dialogo.boton('Sí, reabrir').click()
      await app.vender.esperarTotal(17)
      await expect(barra.pestana(1)).not.toContainText('Cobrando')
      await agregarVela(page, MEDIANA)
      await app.vender.esperarTotal(36)
    })
  })

  test('TV-04 Si la app se recarga a media venta, vuelven todas las ventas y sus pagos', async ({ app, cajaAbierta, page }) => {
    void cajaAbierta
    const barra = new BarraVentas(page)
    await agregarVela(page, CHICA)
    await barra.otra.click()
    await agregarVela(page, GRANDE)
    await app.vender.cobrar.click()
    await app.cobrar.pagar({ forma: 'Transferencia', entregado: 10, referencia: 'SPEI 1' })
    await expect(barra.pestana(2)).toContainText('Cobrando · falta $12')

    await page.reload()
    await expect(barra.pestanas).toHaveCount(2)
    await expect(barra.pestana(2)).toHaveAttribute('aria-selected', 'true')
    await expect(barra.pestana(2)).toContainText('Cobrando · falta $12')
    await expect(app.cobrar.pagos).toHaveCount(1)
    await expect(barra.pestana(1)).toContainText('$17')
    await barra.pestana(1).click()
    await app.vender.esperarTotal(17)
  })

  test('TV-05 Las existencias se reparten entre las ventas abiertas: lo que piden todas cuenta contra la misma hoja', async ({
    app,
    hoja,
    cajaAbierta,
    page,
  }) => {
    void cajaAbierta
    await test.step('La hoja cuenta 2 mecheros', async () => {
      for (const { clave, conteo } of Object.values(CONTEOS)) hoja.capturar(clave, { conteo })
      hoja.registrarEntradasYConteos()
      await page.goto(rutaDeEnlace(hoja.vincular('qa').enlace))
      await app.vincular.vincular.click()
      await expect(app.navegacion.estadoHoja).toHaveText('Hoja al día')
      await page.goto('./#/')
    })
    const barra = new BarraVentas(page)
    const aviso = () => app.vender.linea(MECHERO.nombre).getByTestId('linea-sin-existencia')

    await test.step('Venta 1 pide 2 mecheros: alcanza, sin aviso', async () => {
      await app.vender.categoria(MECHERO.categoria).click()
      await app.vender.tarjeta(MECHERO.nombre).click()
      await app.vender.aumentarHasta(MECHERO.nombre, 2)
      await expect(aviso()).toHaveCount(0)
    })

    await test.step('Venta 2 pide 1 más: entre las dos ya no alcanza y avisa', async () => {
      await barra.otra.click()
      await app.vender.categoria(MECHERO.categoria).click()
      await app.vender.tarjeta(MECHERO.nombre).click()
      await expect(aviso()).toHaveText('Según la hoja solo quedan 2')
    })

    await test.step('Venta 1 también avisa, y no bloquea nada', async () => {
      await barra.pestana(1).click()
      await expect(aviso()).toHaveText('Según la hoja solo quedan 2')
      await expect(app.vender.cobrar).toBeEnabled()
    })

    await test.step('Al cerrar Venta 2 el aviso de Venta 1 desaparece', async () => {
      await barra.cerrar(2).click()
      await barra.dialogo.boton('Sí, cerrar').click()
      await expect(aviso()).toHaveCount(0)
    })
  })

  test('TV-06 No se puede cerrar la caja con una venta a medio cobrar; con ventas sin cobrar solo avisa', async ({
    app,
    cajaAbierta,
    page,
  }) => {
    void cajaAbierta
    const barra = new BarraVentas(page)

    await test.step('Una venta sin cobrar solo avisa que se conserva', async () => {
      await agregarVela(page, CHICA)
      await barra.otra.click()
      await agregarVela(page, GRANDE)
      await app.navegacion.ir('Corte')
      await app.corte.teclado.teclear(500)
      await app.corte.cerrar.click()
      await expect(app.corte.dialogo.raiz).toContainText('Hay 2 ventas sin cobrar con 2 producto(s)')
      await expect(app.corte.dialogo.boton('Sí, cerrar')).toBeEnabled()
      await app.corte.dialogo.boton('Cancelar').click()
    })

    await test.step('Con pagos registrados no deja cerrar', async () => {
      await app.navegacion.ir('Vender')
      await app.vender.cobrar.click()
      await app.cobrar.pagar({ forma: 'Tarjeta', entregado: 5 })
      await app.navegacion.ir('Corte')
      await app.corte.teclado.teclear(500)
      await app.corte.cerrar.click()
      await expect(page.getByTestId('corte-venta-cobrandose')).toBeVisible()
      await expect(app.corte.dialogo.boton('Sí, cerrar')).toBeDisabled()
    })
  })
})
