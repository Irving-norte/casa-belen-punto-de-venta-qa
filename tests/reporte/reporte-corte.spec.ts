import { FONDO_INICIAL, TEXTOS, urlDePruebas } from '@/constants'
import { VENTAS_GENERAL } from '@/data'
import { expect, test } from '@/fixtures/hoja'
import type { Pantallas } from '@/fixtures'
import { registrarVenta } from '@/flows'
import type { VentaEsperada } from '@/types'
import { diaCorto, formatear } from '@/utils'
import { CORREO_DUENA, ERROR_SIN_PERMISO_DE_CORREO, appServidaLocalmente, hayAppsScript } from '@/utils/hoja-simulada'

/**
 * RC — Reporte del corte por correo. Al recibir el corte, la hoja arma el
 * reporte y lo manda a su cuenta dueña; la tablet lo muestra en «Último
 * corte» y permite reenviarlo. La hoja es la simulada: el correo nunca sale
 * (MailApp simulado, ver hoja.correos).
 */

const VG_03 = VENTAS_GENERAL.find((c) => c.id === 'VG-03')!

/** Venta VG-03 (transferencia de $700) y cierre de caja contando `contado` en efectivo. */
async function venderYCerrar(app: Pantallas, contado: number): Promise<VentaEsperada> {
  const venta = await registrarVenta(app, VG_03, null, { imprimirTicket: false, revisarVentasDelDia: false })
  await cerrarCaja(app, contado)
  return venta
}

async function cerrarCaja(app: Pantallas, contado: number): Promise<void> {
  await test.step(`Cerrar la caja contando ${formatear(contado)}`, async () => {
    await app.navegacion.ir('Corte')
    await app.corte.teclado.teclear(contado)
    await app.corte.cerrarCaja()
    await expect(app.apertura.titulo).toBeVisible()
  })
}

/** Renglón del correo para una línea de la venta: «2 × Pigmento líquido 10 ml · Rojo — $90». */
function renglonDeProducto(l: VentaEsperada['lineas'][number]): string {
  return `${l.cantidad} × ${l.nombre}${l.variante ? ` · ${l.variante}` : ''} — ${formatear(l.cantidad * l.precio)}`
}

test.describe('Reporte del corte por correo', () => {
  test.skip(
    !appServidaLocalmente(urlDePruebas()) || !hayAppsScript(),
    'Necesita la app servida localmente y su Apps Script: npm run sitio:local y npm run test:local',
  )

  test('RC-01 Al cerrar la caja, el reporte sale solo y se ve en Último corte', async ({
    app, hoja, page, hojaVinculada, cajaAbierta,
  }) => {
    void hojaVinculada
    void cajaAbierta
    const venta = await venderYCerrar(app, FONDO_INICIAL)

    await test.step('La hoja manda el reporte y la tablet dice cuándo', async () => {
      await expect(app.apertura.reporteEstado).toHaveText(TEXTOS.reporte.enviadoHoy)
      await expect(app.apertura.botonReporte()).toHaveText('Reenviar')
      expect(hoja.correos).toHaveLength(1)
    })

    await test.step('El correo: a la dueña de la hoja, con asunto, ventas, productos y corte', async () => {
      const correo = hoja.correos[0]!
      expect(correo.para).toBe(CORREO_DUENA)
      expect(correo.asunto).toBe(`[PRUEBAS] Corte ${diaCorto(Date.now())} · ${formatear(venta.total)} · Diferencia $0`)
      const texto = correo.texto.split('\n')
      expect(texto).toEqual(expect.arrayContaining([
        'Sin alertas.',
        `1 venta · Total vendido ${formatear(venta.total)}`,
        'Efectivo: $0',
        `Transferencia: ${formatear(venta.total)}`,
        ...venta.lineas.map(renglonDeProducto),
        'Sin gastos.',
        `Fondo inicial: ${formatear(FONDO_INICIAL)}`,
        'Diferencia: Sin diferencia',
        'Nada por reabastecer.',
      ]))
    })

    await test.step('La hoja anota cuándo se mandó', async () => {
      const anotado = hoja.renglones('Cortes')[0]!['Reporte enviado'] as Date
      expect(Object.prototype.toString.call(anotado)).toBe('[object Date]')
    })

    await test.step('Al volver a abrir la app sigue diciendo que se envió (y no se manda otro)', async () => {
      await page.reload()
      await expect(app.apertura.reporteEstado).toHaveText(TEXTOS.reporte.enviadoHoy)
      await expect(app.navegacion.estadoHoja).toHaveText('Hoja al día')
      expect(hoja.correos).toHaveLength(1)
    })
  })

  test('RC-02 Reenviar pide confirmación y avisa «Correo enviado exitosamente»', async ({
    app, hoja, page, hojaVinculada, cajaAbierta,
  }) => {
    void hojaVinculada
    void cajaAbierta
    await venderYCerrar(app, FONDO_INICIAL)
    await expect(app.apertura.reporteEstado).toHaveText(TEXTOS.reporte.enviadoHoy)
    const confirmar = page.getByRole('dialog', { name: TEXTOS.reporte.confirmarTitulo })
    const exito = page.getByRole('dialog', { name: TEXTOS.reporte.exito })

    await test.step('Cancelar no manda nada', async () => {
      await app.apertura.botonReporte('Reenviar').click()
      await expect(confirmar).toBeVisible()
      await expect(confirmar.locator('p')).toHaveText(TEXTOS.reporte.confirmarTexto)
      await confirmar.getByRole('button', { name: 'Cancelar', exact: true }).click()
      await expect(confirmar).toHaveCount(0)
      expect(hoja.correos).toHaveLength(1)
    })

    await test.step('Reenviar manda otro correo igual y avisa', async () => {
      await app.apertura.botonReporte('Reenviar').click()
      await confirmar.getByRole('button', { name: 'Reenviar', exact: true }).click()
      await expect(exito).toBeVisible()
      // Solo el título y «Aceptar», sin más texto.
      await expect(exito).toHaveText(`${TEXTOS.reporte.exito}×Aceptar`)
      expect(hoja.correos).toHaveLength(2)
      expect(hoja.correos[1]!.asunto).toBe(hoja.correos[0]!.asunto)
      expect(hoja.peticiones.filter((p) => p.accion === 'reporte')).toHaveLength(1)
    })

    await test.step('Aceptar cierra el aviso; sigue «Reporte enviado»', async () => {
      await exito.getByRole('button', { name: 'Aceptar', exact: true }).click()
      await expect(exito).toHaveCount(0)
      await expect(app.apertura.reporteEstado).toHaveText(TEXTOS.reporte.enviadoHoy)
    })
  })

  test('RC-03 Si el correo falla, la tablet dice por qué y se puede volver a intentar', async ({
    app, hoja, page, hojaVinculada, cajaAbierta,
  }) => {
    void hojaVinculada
    void cajaAbierta
    hoja.fallarSiguienteCorreo('Servicio invocado demasiadas veces en un día: email.')
    await venderYCerrar(app, FONDO_INICIAL - 20)
    const enviar = app.apertura.botonReporte('Enviar reporte')
    const exito = page.getByRole('dialog', { name: TEXTOS.reporte.exito })

    await test.step('Se ve el motivo y el botón para enviarlo', async () => {
      await expect(app.apertura.reporteEstado).toHaveText(
        `${TEXTOS.reporte.noSeEnvio}Servicio invocado demasiadas veces en un día: email.`,
      )
      await expect(enviar).toBeVisible()
      expect(hoja.correos).toHaveLength(0)
    })

    await test.step('Con el script anterior de la hoja, pide actualizarlo', async () => {
      await page.route(hoja.url, async (ruta) => {
        const cuerpo = JSON.parse(ruta.request().postData() ?? '{}') as { accion?: string }
        if (cuerpo.accion !== 'reporte') return ruta.continue()
        await ruta.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify({ ok: false, version: 1, error: 'datos', mensaje: 'Acción desconocida: reporte' }),
        })
      })
      await enviar.click()
      await expect(app.apertura.reporteError).toHaveText(TEXTOS.reporte.actualizarScript)
      await page.unroute(hoja.url)
    })

    await test.step('Sin el permiso de correo en la hoja, dice qué hacer', async () => {
      hoja.fallarSiguienteCorreo(ERROR_SIN_PERMISO_DE_CORREO)
      await enviar.click()
      await expect(app.apertura.reporteError).toHaveText(`No se pudo enviar el correo: ${TEXTOS.reporte.faltaPermiso}`)
      expect(hoja.correos).toHaveLength(0)
    })

    await test.step('Al reintentar sale, con el faltante en las alertas', async () => {
      await enviar.click()
      await expect(exito).toBeVisible()
      expect(hoja.correos).toHaveLength(1)
      expect(hoja.correos[0]!.asunto).toMatch(/ · Diferencia -\$20$/)
      expect(hoja.correos[0]!.texto.split('\n')).toContain(
        `• Faltante en caja: $20 (se esperaban ${formatear(FONDO_INICIAL)} y se contaron ${formatear(FONDO_INICIAL - 20)}).`,
      )
      await exito.getByRole('button', { name: 'Aceptar', exact: true }).click()
      await expect(app.apertura.reporteEstado).toHaveText(TEXTOS.reporte.enviadoHoy)
      await expect(app.apertura.reporteError).toHaveCount(0)
    })
  })

  test('RC-04 Sin internet el reporte espera, y sale solo al volver la conexión', async ({
    app, hoja, context, hojaVinculada, cajaAbierta,
  }) => {
    void hojaVinculada
    void cajaAbierta
    await registrarVenta(app, VG_03, null, { imprimirTicket: false, revisarVentasDelDia: false })
    await expect(app.navegacion.estadoHoja).toHaveText('Hoja al día')

    await test.step('Se va el internet y se cierra la caja', async () => {
      await context.setOffline(true)
      await cerrarCaja(app, FONDO_INICIAL)
      await expect(app.apertura.reporteEstado).toHaveText(TEXTOS.reporte.esperaCorte)
      await expect(app.apertura.botonReporte()).toHaveCount(0)
      expect(hoja.correos).toHaveLength(0)
    })

    await test.step('Vuelve el internet: sube el corte y sale el reporte', async () => {
      await context.setOffline(false)
      await expect(app.apertura.reporteEstado).toHaveText(TEXTOS.reporte.enviadoHoy)
      expect(hoja.correos).toHaveLength(1)
    })
  })

  test('RC-05 Sin hoja vinculada, Último corte explica cómo recibir el reporte', async ({ app, cajaAbierta }) => {
    void cajaAbierta
    await cerrarCaja(app, FONDO_INICIAL)
    await expect(app.apertura.reporteEstado).toHaveText(TEXTOS.reporte.sinVincular)
    await expect(app.apertura.botonReporte()).toHaveCount(0)
  })
})
