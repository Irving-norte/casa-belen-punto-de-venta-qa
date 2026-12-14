import type { Page } from '@playwright/test'
import { expect, test } from '@/fixtures/hoja'
import { urlDePruebas } from '@/constants'
import { appServidaLocalmente, hayAppsScript, type HojaSimulada } from '@/utils/hoja-simulada'
import { NOMBRE_BASE_DE_DATOS } from '@/constants'

/**
 * AP — Apartados: pedidos con anticipo. Se registran en la tablet (alta en tres
 * pasos), reciben abonos, se entregan cobrando el saldo con el anticipo aplicado
 * o se cancelan (el anticipo se retiene). Todo sube a la hoja (simulada).
 */

const TELEFONO = '5512345678'

/** Todo lo escrito en una pestaña de la hoja, como texto. */
function textoDe(hoja: HojaSimulada, nombre: string): string {
  const p = hoja.libro.getSheetByName(nombre)!
  const n = p.getLastRow()
  return n === 0 ? '' : JSON.stringify(p.getRange(1, 1, n, 26).getValues())
}

/** «2026-12-20» del día de hoy más `dias`, en la hora local del navegador (como la app). */
function diaLocal(page: Page, dias: number): Promise<string> {
  return page.evaluate((d) => {
    const f = new Date()
    f.setDate(f.getDate() + d)
    return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
  }, dias)
}

test.describe('Apartados', () => {
  test.skip(
    !appServidaLocalmente(urlDePruebas()) || !hayAppsScript(),
    'Necesita la app servida localmente y su Apps Script: npm run sitio:local y npm run test:local',
  )

  test('AP-01 Un apartado con anticipo: entra al corte, sube a su pestaña sin duplicarse y el teléfono no sale de ahí', async ({
    app, hoja, hojaVinculada, cajaAbierta, page,
  }) => {
    void hojaVinculada
    void cajaAbierta
    const { apartados } = app

    await test.step('Sin apartados todavía', async () => {
      await app.navegacion.ir('Apartados')
      await expect(apartados.titulo).toBeVisible()
      await expect(apartados.vacio).toHaveText('No hay apartados abiertos.')
    })

    await test.step('Alta en tres pasos: pedido, cliente, anticipo y fecha', async () => {
      await apartados.crear({
        titulo: 'Cirio de boda',
        descripcion: 'Cirio blanco con listón dorado',
        precio: 800,
        cliente: 'Ana López',
        telefono: '55 1234 5678',
        anticipo: { forma: 'Efectivo', monto: 300 },
        entrega: 'En 3 días',
      })
    })

    await test.step('El detalle muestra el folio propio, lo que dejó y el saldo', async () => {
      await expect(apartados.folio).toContainText('A-0001')
      await expect(apartados.tituloDetalle).toHaveText('Cirio de boda')
      await expect(apartados.precioDetalle).toHaveText('$800')
      await expect(apartados.dejado).toHaveText('$300')
      await expect(apartados.saldo).toHaveText('$500')
      await expect(apartados.abonos).toHaveCount(1)
      await expect(apartados.abonos.first()).toContainText('Anticipo · Efectivo')
    })

    await test.step('La lista lo muestra con lo que dejó', async () => {
      await app.navegacion.ir('Apartados')
      await expect(apartados.filas).toHaveCount(1)
      await expect(apartados.fila('A-0001')).toContainText('Cirio de boda')
      await expect(apartados.fila('A-0001')).toContainText('Ana López')
      await expect(apartados.fila('A-0001')).toContainText('$300')
    })

    await test.step('El corte cuenta el anticipo en efectivo y no lo cuenta como venta', async () => {
      await app.navegacion.ir('Corte')
      await expect(app.corte.renglon('ventas')).toHaveText('0')
      await expect(app.corte.renglon('totalVendido')).toHaveText('$0')
      await expect(app.corte.renglon('anticiposRecibidos')).toHaveText('$300')
      await expect(app.corte.renglon('anticiposEfectivo')).toHaveText('$300')
      await expect(app.corte.renglon('masAnticipos')).toHaveText('$300')
      await expect(app.corte.renglon('esperado')).toHaveText('$800')
    })

    await test.step('Sube a la pestaña «Apartados» con su anticipo', async () => {
      await expect.poll(() => hoja.renglones('Apartados').length).toBe(1)
      await expect(app.navegacion.estadoHoja).toHaveText('Hoja al día')
      expect(hoja.renglones('Apartados')).toEqual([
        expect.objectContaining({
          Folio: 'A-0001', Título: 'Cirio de boda', Descripción: 'Cirio blanco con listón dorado', Cliente: 'Ana López',
          Teléfono: TELEFONO, 'Precio acordado': 800, Anticipos: 300, Saldo: 500, Estado: 'Abierto',
        }),
      ])
      expect(hoja.renglones('Abonos de apartados')).toEqual([
        expect.objectContaining({ Folio: 'A-0001', Forma: 'Efectivo', Monto: 300 }),
      ])
    })

    await test.step('Sincronizar otra vez no duplica nada', async () => {
      await app.sincronizacion.abrir()
      await app.sincronizacion.sincronizarAhora.click()
      await expect(app.sincronizacion.pendientes).toHaveText('Nada, todo está en la hoja')
      expect(hoja.renglones('Apartados')).toHaveLength(1)
      expect(hoja.renglones('Abonos de apartados')).toHaveLength(1)
    })

    await test.step('El teléfono solo está en «Apartados»: ni ventas, ni pagos, ni cortes', async () => {
      for (const pestana of hoja.libro.getSheets().map((p) => p.getName())) {
        if (pestana === 'Apartados') continue
        expect(textoDe(hoja, pestana), `El teléfono apareció en «${pestana}»`).not.toContain(TELEFONO)
      }
      // Tampoco se guardó en la venta de la tablet ni se muestra en el comprobante.
      const guardado = await page.evaluate(
        (base) =>
          new Promise<string>((resolver) => {
            const solicitud = indexedDB.open(base)
            solicitud.onsuccess = () => {
              const tx = solicitud.result.transaction('ventas', 'readonly')
              const todo = tx.objectStore('ventas').getAll()
              todo.onsuccess = () => resolver(JSON.stringify(todo.result))
            }
          }),
        NOMBRE_BASE_DE_DATOS,
      )
      expect(guardado).not.toContain(TELEFONO)
    })
  })

  test('AP-02 Un abono se suma a lo dejado, no puede pasar del precio y llega a la hoja', async ({
    app, hoja, hojaVinculada, cajaAbierta,
  }) => {
    void hojaVinculada
    void cajaAbierta
    const { apartados } = app
    await app.navegacion.ir('Apartados')
    await apartados.crear({
      titulo: 'Velas de regalo', precio: 800, cliente: 'Luis Pérez',
      anticipo: { forma: 'Efectivo', monto: 300 }, entrega: 'En 1 semana',
    })

    await test.step('Un abono mayor al saldo se rechaza', async () => {
      await apartados.abonar.click()
      await apartados.formaAbono('Transferencia').click()
      await apartados.dialogo.teclado.teclear(600)
      await apartados.dialogo.boton('Registrar abono').click()
      await expect(apartados.dialogo.alerta).toHaveText('Con ese abono se pasa del precio acordado')
      await apartados.dialogo.teclado.limpiar()
    })

    await test.step('Un abono de $200 por transferencia', async () => {
      await apartados.dialogo.teclado.teclear(200)
      await apartados.dialogo.raiz.getByPlaceholder(/Referencia/).fill('SPEI 9087')
      await apartados.dialogo.boton('Registrar abono').click()
      await expect(apartados.dialogo.raiz).toBeHidden()
      await expect(apartados.dejado).toHaveText('$500')
      await expect(apartados.saldo).toHaveText('$300')
      await expect(apartados.abonos).toHaveCount(2)
      await expect(apartados.abonos.nth(1)).toContainText('Abono · Transferencia · SPEI 9087')
    })

    await test.step('El corte separa lo recibido por forma de pago', async () => {
      await app.navegacion.ir('Corte')
      await expect(app.corte.renglon('anticiposRecibidos')).toHaveText('$500')
      await expect(app.corte.renglon('anticiposEfectivo')).toHaveText('$300')
      await expect(app.corte.renglon('anticiposTransferencia')).toHaveText('$200')
      // Solo el efectivo suma a la caja.
      await expect(app.corte.renglon('esperado')).toHaveText('$800')
    })

    await test.step('La hoja recibe los dos abonos y recalcula anticipos y saldo', async () => {
      await expect.poll(() => hoja.renglones('Abonos de apartados').length).toBe(2)
      expect(hoja.renglones('Abonos de apartados').map((a) => [a.Forma, a.Monto, a.Referencia])).toEqual([
        ['Efectivo', 300, ''],
        ['Transferencia', 200, 'SPEI 9087'],
      ])
      expect(hoja.renglones('Apartados')[0]).toMatchObject({ Anticipos: 500, Saldo: 300 })
    })
  })

  test('AP-03 Entregar: se cobra el saldo con el anticipo aplicado, la venta sube y el corte no cuenta dos veces el efectivo', async ({
    app, hoja, hojaVinculada, cajaAbierta,
  }) => {
    void hojaVinculada
    void cajaAbierta
    const { apartados, cobrar, ticket } = app
    await app.navegacion.ir('Apartados')
    await apartados.crear({
      titulo: 'Cirio de boda', precio: 800, cliente: 'Ana López',
      anticipo: { forma: 'Efectivo', monto: 300 }, entrega: 'Mañana',
    })

    await test.step('«Entregar y cobrar saldo» abre el cobro con el anticipo ya aplicado', async () => {
      await apartados.entregarBoton.click()
      await expect(cobrar.titulo).toBeVisible()
      await expect(cobrar.total).toHaveText('$800')
      await expect(cobrar.pagos).toHaveCount(1)
      await expect(cobrar.pagos.first()).toHaveAttribute('data-forma', 'anticipo')
      await expect(cobrar.pagos.first().getByRole('button', { name: 'Quitar' })).toHaveCount(0)
      await expect(cobrar.falta).toHaveText('$500')
    })

    await test.step('Se cobran $500 con un billete de $600 y se entrega el cambio', async () => {
      await cobrar.pagar({ forma: 'Efectivo', entregado: 600 })
      await expect(cobrar.cambio).toHaveText('$100')
      await apartados.entregarYTerminar.click()
      await expect(ticket.folio).toContainText('Venta #1')
      await expect(ticket.total).toHaveText('$800')
    })

    await test.step('El ticket dice «Anticipo aplicado» y el pedido', async () => {
      const papel = await ticket.textoDeVista()
      expect(papel.some((r) => r.includes('Pedido A-0001: Cirio de boda'))).toBe(true)
      expect(papel.find((r) => r.startsWith('Anticipo aplicado'))).toMatch(/\$300\.00$/)
      expect(papel.find((r) => r.startsWith('Efectivo recibido'))).toMatch(/\$600\.00$/)
      expect(papel.find((r) => r.startsWith('Cambio'))).toMatch(/\$100\.00$/)
    })

    await test.step('El apartado queda entregado y sale de los abiertos', async () => {
      await app.navegacion.ir('Apartados')
      await expect(apartados.vacio).toHaveText('No hay apartados abiertos.')
      await apartados.vista('cerrados').click()
      await expect(apartados.fila('A-0001')).toContainText('Entregado')
      await apartados.abrir('A-0001')
      await expect(apartados.entregado).toContainText('Entregado')
      await expect(apartados.entregarBoton).toHaveCount(0)
      await expect(apartados.abonar).toHaveCount(0)
    })

    await test.step('Ventas del día: una venta de $800 con anticipo + efectivo', async () => {
      await app.navegacion.ir('Ventas del día')
      await expect(app.ventas.resumen).toContainText('1 venta · $800')
      await expect(app.ventas.fila(1)).toContainText('Anticipo + Efectivo')
    })

    await test.step('Corte: total vendido $800, el anticipo aplicado no suma efectivo otra vez', async () => {
      await app.navegacion.ir('Corte')
      await expect(app.corte.renglon('totalVendido')).toHaveText('$800')
      await expect(app.corte.renglon('efectivo')).toHaveText('$500')
      await expect(app.corte.renglon('anticipoAplicado')).toHaveText('$300')
      await expect(app.corte.renglon('anticiposRecibidos')).toHaveText('$300')
      // fondo 500 + ventas en efectivo 500 + anticipos en efectivo 300
      await expect(app.corte.renglon('esperado')).toHaveText('$1,300')
      await app.corte.teclado.teclear(1300)
      await expect(app.corte.diferencia).toHaveText('La caja cuadra exacto.')
      await app.corte.cerrarCaja()
    })

    await test.step('La hoja tiene la venta con su anticipo, sin mover existencias, y el apartado entregado', async () => {
      await expect.poll(() => hoja.renglones('Cortes').length).toBe(1)
      expect(hoja.renglones('Ventas')).toEqual([
        expect.objectContaining({ Folio: 1, Total: 800, Efectivo: 500, Tarjeta: 0, Transferencia: 0, 'Anticipo aplicado': 300 }),
      ])
      expect(hoja.renglones('Pagos').map((p) => [p.Folio, p.Forma, p.Monto])).toEqual([
        [1, 'Anticipo', 300],
        [1, 'Efectivo', 500],
      ])
      expect(hoja.renglones('Detalle de ventas').map((d) => d.Producto)).toEqual(['Pedido A-0001: Cirio de boda'])
      expect(hoja.renglones('Movimientos').filter((m) => m.Tipo === 'Venta')).toEqual([])
      expect(hoja.renglones('Apartados')[0]).toMatchObject({ Estado: 'Entregado', Venta: 1, Anticipos: 300, Saldo: 500 })
      expect(hoja.renglones('Cortes')[0]).toMatchObject({
        'Total vendido': 800, 'Efectivo esperado': 1300, 'Anticipos efectivo': 300, 'Anticipo aplicado': 300,
      })
    })
  })

  test('AP-04 Cancelar pide el motivo, retiene el anticipo y no saca dinero de la caja', async ({
    app, hoja, hojaVinculada, cajaAbierta,
  }) => {
    void hojaVinculada
    void cajaAbierta
    const { apartados } = app
    await app.navegacion.ir('Apartados')
    await apartados.crear({
      titulo: 'Kit de aromas', cliente: 'Marta Ruiz',
      anticipo: { forma: 'Tarjeta', monto: 200, referencia: '4321' }, entrega: 'Mañana',
    })
    await expect(apartados.precioDetalle).toHaveText('Sin fijar')
    await expect(apartados.saldo).toHaveText('—')

    await test.step('Sin motivo no se puede confirmar, y con él el apartado queda cancelado', async () => {
      await apartados.cancelar.click()
      await expect(apartados.dialogo.raiz).toContainText('se queda en el negocio')
      await expect(apartados.dialogo.boton('Sí, cancelar')).toBeDisabled()
      await apartados.dialogo.raiz.getByTestId('cancelar-motivo').fill('El cliente ya no lo quiere')
      await apartados.dialogo.boton('Sí, cancelar').click()
      await expect(apartados.canceladoAviso).toContainText('Cancelado: El cliente ya no lo quiere')
      await expect(apartados.canceladoAviso).toContainText('$200')
      await expect(apartados.cancelar).toHaveCount(0)
      await expect(apartados.entregarBoton).toHaveCount(0)
    })

    await test.step('Pasa a «Entregados y cancelados»', async () => {
      await app.navegacion.ir('Apartados')
      await expect(apartados.vacio).toBeVisible()
      await apartados.vista('cerrados').click()
      await expect(apartados.fila('A-0001')).toContainText('Cancelado')
    })

    await test.step('Corte: anticipo recibido con tarjeta y retenido; la caja no cambia', async () => {
      await app.navegacion.ir('Corte')
      await expect(app.corte.renglon('anticiposTarjeta')).toHaveText('$200')
      await expect(app.corte.renglon('anticiposRetenidos')).toHaveText('$200')
      await expect(app.corte.renglon('totalVendido')).toHaveText('$0')
      await expect(app.corte.renglon('esperado')).toHaveText('$500')
    })

    await test.step('La hoja marca el apartado Cancelado con su motivo', async () => {
      await expect.poll(() => hoja.renglones('Apartados')[0]?.Estado).toBe('Cancelado')
      expect(hoja.renglones('Apartados')[0]).toMatchObject({
        'Motivo de cancelación': 'El cliente ya no lo quiere', Anticipos: 200,
      })
    })

    await test.step('Cerrar la caja sube el corte con el anticipo retenido', async () => {
      await app.corte.teclado.teclear(500)
      await app.corte.cerrarCaja()
      await expect.poll(() => hoja.renglones('Cortes').length).toBe(1)
      expect(hoja.renglones('Cortes')[0]).toMatchObject({
        'Anticipos tarjeta': 200, 'Anticipos retenidos': 200, 'Efectivo esperado': 500, 'Total vendido': 0,
      })
    })
  })

  test('AP-05 Lo que se captura se valida: pasos, teléfono, anticipo y precio', async ({ app, cajaAbierta }) => {
    void cajaAbierta
    const { apartados } = app
    await app.navegacion.ir('Apartados')
    await apartados.nuevo.click()

    await test.step('Paso 1: sin «qué pidió» no avanza; la descripción se corta a 140 letras', async () => {
      await expect(apartados.siguiente).toBeDisabled()
      await apartados.campoDescripcion.fill('x'.repeat(150))
      await expect(apartados.campoDescripcion).toHaveValue('x'.repeat(140))
      await apartados.campoTitulo.fill('Velas de regalo')
      await apartados.campoPrecio.fill('abc')
      await expect(apartados.siguiente).toBeDisabled()
      await apartados.campoPrecio.fill('500')
      await expect(apartados.siguiente).toBeEnabled()
      await apartados.siguiente.click()
    })

    await test.step('Paso 2: el nombre es obligatorio y el teléfono, si se escribe, debe tener 10 dígitos', async () => {
      await expect(apartados.siguiente).toBeDisabled()
      await apartados.campoCliente.fill('Rosa Díaz')
      await apartados.campoTelefono.fill('55 1234 567')
      await expect(app.apartados.siguiente).toBeDisabled()
      await expect(apartados.campoTelefono.page().getByRole('alert')).toHaveText('El teléfono debe tener 10 dígitos.')
      await apartados.campoTelefono.fill('')
      await expect(apartados.siguiente).toBeEnabled()
      await apartados.siguiente.click()
    })

    await test.step('Paso 3: sin anticipo ni fecha no se registra; un anticipo mayor al precio se avisa', async () => {
      await expect(apartados.registrar).toBeDisabled()
      await apartados.atajoFecha('Mañana').click()
      await expect(apartados.registrar).toBeDisabled()
      await apartados.teclado.teclear(600)
      await expect(apartados.registrar).toBeDisabled()
      await expect(apartados.resumen.page().getByRole('alert')).toHaveText('El anticipo no puede ser mayor al precio acordado.')
      await apartados.teclado.limpiar()
      await apartados.teclado.teclear(100)
      await expect(apartados.registrar).toBeEnabled()
      await expect(apartados.resumen).toContainText('Saldo$400')
    })

    await test.step('Atrás conserva lo escrito', async () => {
      await apartados.atras.click()
      await expect(apartados.campoCliente).toHaveValue('Rosa Díaz')
    })
  })

  test('AP-06 Para entregar el precio es obligatorio y no puede ser menor a lo que el cliente ya dejó', async ({
    app, hojaVinculada, cajaAbierta,
  }) => {
    void hojaVinculada
    void cajaAbierta
    const { apartados, cobrar } = app
    await app.navegacion.ir('Apartados')
    await apartados.crear({
      titulo: 'Pedido sin precio', cliente: 'Elena Soto', anticipo: { forma: 'Efectivo', monto: 300 }, entrega: 'En 3 días',
    })

    await test.step('Entregar sin precio pide fijarlo primero', async () => {
      await apartados.entregarBoton.click()
      await expect(app.apartados.dialogo.raiz).toBeHidden()
      await expect(apartados.paso.page().getByText('Para cobrar el saldo falta el precio total del pedido.')).toBeVisible()
      await expect(cobrar.total).toHaveCount(0)
    })

    await test.step('Un precio menor a lo dejado no se acepta', async () => {
      await apartados.teclado.teclear(250)
      await expect(apartados.paso.page().getByRole('alert')).toHaveText('El precio no puede ser menor a lo que el cliente ya dejó.')
      await expect(apartados.paso.page().getByTestId('precio-guardar')).toBeDisabled()
      await apartados.teclado.limpiar()
    })

    await test.step('Con un precio válido aparece el cobro del saldo', async () => {
      await apartados.teclado.teclear(450)
      await apartados.paso.page().getByTestId('precio-guardar').click()
      await expect(cobrar.total).toHaveText('$450')
      await expect(cobrar.falta).toHaveText('$150')
    })

    await test.step('«Volver al apartado» sin pagos regresa al detalle, que ya muestra el precio', async () => {
      await cobrar.titulo.page().getByRole('button', { name: /Volver al apartado/ }).first().click()
      await expect(apartados.precioDetalle).toHaveText('$450')
      await expect(apartados.saldo).toHaveText('$150')
    })
  })

  test('AP-07 La lista se agrupa por fecha de entrega, se puede buscar y muestra lo vencido', async ({
    app, cajaAbierta, page,
  }) => {
    void cajaAbierta
    const { apartados } = app
    await app.navegacion.ir('Apartados')
    const base = { precio: 500, anticipo: { forma: 'Efectivo' as const, monto: 100 } }
    const hoy = await diaLocal(page, 0)
    const lejos = await diaLocal(page, 20)

    await apartados.crear({ ...base, titulo: 'Para hoy', cliente: 'Ana Uno', entrega: { fecha: hoy } })
    await app.navegacion.ir('Apartados')
    await apartados.crear({ ...base, titulo: 'Para mañana', cliente: 'Beto Dos', entrega: 'Mañana' })
    await app.navegacion.ir('Apartados')
    await apartados.crear({ ...base, titulo: 'Para dentro de mucho', cliente: 'Cata Tres', entrega: { fecha: lejos } })
    await app.navegacion.ir('Apartados')
    await apartados.crear({ ...base, titulo: 'Se venció', cliente: 'Dani Cuatro', entrega: 'En 3 días' })

    await test.step('El cuarto se vence (ayer): se cambia en la base y se recarga', async () => {
      await page.evaluate(
        (base) =>
          new Promise<void>((resolver, rechazar) => {
            const abrir = indexedDB.open(base)
            abrir.onerror = () => rechazar(abrir.error)
            abrir.onsuccess = () => {
              const db = abrir.result
              const tx = db.transaction('apartados', 'readwrite')
              const almacen = tx.objectStore('apartados')
              const todos = almacen.getAll()
              todos.onsuccess = () => {
                const a = todos.result.find((x: { folio: number }) => x.folio === 4)
                a.fechaEntrega = Date.now() - 86_400_000
                almacen.put(a)
              }
              tx.oncomplete = () => {
                db.close()
                resolver()
              }
            }
          }),
        NOMBRE_BASE_DE_DATOS,
      )
      await page.reload()
      await app.navegacion.ir('Apartados')
    })

    await test.step('Grupos: vencidos, hoy, esta semana y más adelante, en ese orden', async () => {
      await expect(apartados.grupos).toHaveCount(4)
      await expect(apartados.grupos.evaluateAll((els) => els.map((e) => e.getAttribute('data-grupo')))).resolves.toEqual([
        'vencidos', 'hoy', 'semana', 'despues',
      ])
      await expect(apartados.grupos.nth(0)).toContainText('A-0004')
      await expect(apartados.grupos.nth(0)).toContainText('Vencido')
      await expect(apartados.grupos.nth(1)).toContainText('A-0001')
      await expect(apartados.grupos.nth(2)).toContainText('A-0002')
      await expect(apartados.grupos.nth(3)).toContainText('A-0003')
    })

    await test.step('La búsqueda encuentra por cliente, por pedido y por folio', async () => {
      await apartados.buscar.fill('beto')
      await expect(apartados.filas).toHaveCount(1)
      await expect(apartados.filas.first()).toContainText('Para mañana')
      await apartados.buscar.fill('mucho')
      await expect(apartados.filas).toHaveCount(1)
      await expect(apartados.filas.first()).toContainText('Cata Tres')
      await apartados.buscar.fill('A-0004')
      await expect(apartados.filas).toHaveCount(1)
      await apartados.buscar.fill('nadie')
      await expect(apartados.vacio).toHaveText('No hay apartados con esa búsqueda.')
    })
  })

  test('AP-08 Lo que marca la dueña en «Producción» llega a la tablet', async ({
    app, hoja, hojaVinculada, cajaAbierta,
  }) => {
    void hojaVinculada
    void cajaAbierta
    const { apartados } = app
    await app.navegacion.ir('Apartados')
    await apartados.crear({
      titulo: 'Centro de mesa', precio: 900, cliente: 'Paty Ortiz',
      anticipo: { forma: 'Efectivo', monto: 400 }, entrega: 'En 1 semana',
    })
    await expect.poll(() => hoja.renglones('Apartados').length).toBe(1)
    await expect(apartados.produccion).toHaveCount(0)

    await test.step('«En producción»: la tablet lo muestra en el detalle y en la lista', async () => {
      hoja.editarCelda('Apartados', 'R2', 'En producción')
      await app.sincronizacion.abrir()
      await app.sincronizacion.sincronizarAhora.click()
      await app.navegacion.ir('Apartados')
      await expect(apartados.fila('A-0001')).toContainText('En producción')
    })

    await test.step('«Listo»: se avisa que ya se puede entregar', async () => {
      hoja.editarCelda('Apartados', 'R2', 'Listo')
      await app.sincronizacion.abrir()
      await app.sincronizacion.sincronizarAhora.click()
      await app.navegacion.ir('Apartados')
      await expect(apartados.fila('A-0001')).toContainText('Listo para entregar')
      await apartados.abrir('A-0001')
      await expect(apartados.produccion).toHaveText('Listo para entregar')
    })
  })

  test('AP-09 Sin internet se registra todo y al volver sube en orden: apartado, abono y entrega', async ({
    app, hoja, hojaVinculada, cajaAbierta, context,
  }) => {
    void hojaVinculada
    void cajaAbierta
    const { apartados, cobrar } = app
    await context.setOffline(true)
    await expect(app.navegacion.estadoHoja).toHaveText('Sin internet · se guarda en la tablet')

    await app.navegacion.ir('Apartados')
    await apartados.crear({
      titulo: 'Pedido sin señal', precio: 600, cliente: 'Gaby Mora', telefono: TELEFONO,
      anticipo: { forma: 'Efectivo', monto: 200 }, entrega: 'Mañana',
    })
    await apartados.abonar.click()
    await apartados.formaAbono('Tarjeta').click()
    await apartados.dialogo.teclado.teclear(100)
    await apartados.dialogo.boton('Registrar abono').click()
    await expect(apartados.dejado).toHaveText('$300')
    await apartados.entregarBoton.click()
    await cobrar.pagar({ forma: 'Efectivo', entregado: 300 })
    await apartados.entregarYTerminar.click()
    await expect(app.ticket.folio).toContainText('Venta #1')

    await test.step('Todo espera en la tablet', async () => {
      await expect(app.navegacion.estadoHoja).toHaveText(/^Sin internet · \d+ por subir$/)
      await app.sincronizacion.abrir()
      await expect(app.sincronizacion.pendientes).toHaveText('1 venta · 3 registros de apartados')
      expect(hoja.renglones('Apartados')).toHaveLength(0)
    })

    await test.step('Vuelve el internet: sube sola, sin rechazos y con la entrega ligada a su venta', async () => {
      await context.setOffline(false)
      await expect.poll(() => hoja.renglones('Apartados').length).toBe(1)
      await expect(app.sincronizacion.pendientes).toHaveText('Nada, todo está en la hoja')
      await expect(app.sincronizacion.rechazados).toHaveCount(0)
      expect(hoja.renglones('Apartados')[0]).toMatchObject({ Estado: 'Entregado', Venta: 1, Anticipos: 300, Saldo: 300 })
      expect(hoja.renglones('Abonos de apartados').map((a) => [a.Forma, a.Monto])).toEqual([
        ['Efectivo', 200],
        ['Tarjeta', 100],
      ])
      expect(hoja.renglones('Ventas')).toEqual([expect.objectContaining({ Folio: 1, Total: 600, 'Anticipo aplicado': 300, Efectivo: 300 })])
    })
  })

  test('AP-10 El comprobante se imprime con el cliente y lo dejado, nunca con el teléfono', async ({
    app, impresora, cajaAbierta,
  }) => {
    void cajaAbierta
    const { apartados } = app
    await app.navegacion.ir('Apartados')
    await apartados.crear({
      titulo: 'Cirio de boda', descripcion: 'Con listón dorado', precio: 800, cliente: 'Ana López', telefono: TELEFONO,
      anticipo: { forma: 'Efectivo', monto: 300 }, entrega: 'En 3 días',
    })

    await test.step('Imprimir pide conectar la impresora la primera vez', async () => {
      await expect(apartados.imprimir).toHaveText('Imprimir comprobante')
      await apartados.imprimir.click()
      await expect(app.ticket.panel.aviso.or(app.ticket.panel.raiz)).toBeVisible()
      await app.ticket.panel.buscar.click()
      await expect(app.ticket.panel.raiz).toBeHidden()
      await expect(apartados.impreso).toContainText('Comprobante impreso a las')
      await expect(apartados.errorImpresion).toHaveCount(0)
    })

    await test.step('El papel dice qué dejó y cuánto falta, sin teléfono', async () => {
      expect(impresora.trabajos()).toHaveLength(1)
      const renglones = impresora.ultimo().renglones.map((r) => r.texto)
      const papel = renglones.join('\n')
      expect(renglones.some((r) => r.includes('COMPROBANTE DE APARTADO'))).toBe(true)
      expect(renglones.some((r) => r.startsWith('A-0001'))).toBe(true)
      expect(papel).toContain('Cliente: Ana López')
      expect(papel).toContain('Cirio de boda')
      expect(papel).toContain('Con listón dorado')
      expect(renglones.find((r) => r.startsWith('Precio acordado'))).toMatch(/\$800\.00$/)
      expect(renglones.find((r) => r.startsWith('Falta por pagar'))).toMatch(/\$500\.00$/)
      expect(papel).toContain('El anticipo no es reembolsable.')
      expect(papel).not.toContain(TELEFONO)
      expect(papel).not.toContain('55 1234')
    })

    await test.step('La vista previa de la pantalla es exactamente el papel', async () => {
      const vista = await app.ticket.textoDeVista()
      expect(vista).toEqual(impresora.ultimo().renglones.map((r) => r.texto))
    })
  })

  test('AP-11 Una tablet con datos de antes de los apartados los conserva al actualizarse', async ({ app, page }) => {
    // La base de antes (versión 1 de Dexie = 10 en IndexedDB): se arma a mano sin que la app la abra.
    await page.goto('./icons/marca.png')
    await page.evaluate(async (base) => {
      await new Promise<void>((resolver) => {
        const borrar = indexedDB.deleteDatabase(base)
        borrar.onsuccess = borrar.onerror = borrar.onblocked = () => resolver()
      })
      await new Promise<void>((resolver, rechazar) => {
        const abrir = indexedDB.open(base, 10)
        abrir.onerror = () => rechazar(abrir.error)
        abrir.onupgradeneeded = () => {
          const db = abrir.result
          const cajas = db.createObjectStore('cajas', { keyPath: 'id' })
          for (const i of ['abiertaEn', 'sincronizada']) cajas.createIndex(i, i)
          const ventas = db.createObjectStore('ventas', { keyPath: 'id' })
          for (const i of ['folio', 'cajaId', 'creadaEn', 'sincronizada']) ventas.createIndex(i, i)
          const gastos = db.createObjectStore('gastos', { keyPath: 'id' })
          for (const i of ['cajaId', 'creadoEn', 'sincronizado']) gastos.createIndex(i, i)
          db.createObjectStore('meta', { keyPath: 'clave' })
        }
        abrir.onsuccess = () => {
          const db = abrir.result
          const tx = db.transaction(['cajas', 'ventas', 'meta'], 'readwrite')
          const ahora = Date.now()
          tx.objectStore('cajas').add({ id: 'caja-vieja', abiertaEn: ahora - 3_600_000, fondoInicial: 50_000, sincronizada: 0 })
          tx.objectStore('ventas').add({
            id: 'venta-vieja', folio: 7, cajaId: 'caja-vieja', creadaEn: ahora - 1_800_000, tipoCliente: 'general',
            lineas: [{ productoId: 'x', nombre: 'Vela de punta chica', categoriaId: 'velas', cantidad: 2, precioUnitario: 1700, precioCapturado: false }],
            total: 3400, pagos: [{ forma: 'efectivo', monto: 3400 }], cambio: 0, sincronizada: 0,
          })
          tx.objectStore('meta').put({ clave: 'siguienteFolio', valor: 8 })
          tx.oncomplete = () => {
            db.close()
            resolver()
          }
        }
      })
    }, NOMBRE_BASE_DE_DATOS)

    await test.step('La app abre la base vieja: la caja y la venta siguen ahí', async () => {
      await page.goto('./')
      await expect(app.navegacion.cajaAbierta).toBeVisible()
      await app.navegacion.ir('Ventas del día')
      await expect(app.ventas.resumen).toContainText('1 venta · $34')
      await expect(app.ventas.fila(7)).toBeVisible()
    })

    await test.step('Ya se pueden registrar apartados y el folio de ventas sigue donde iba', async () => {
      await app.navegacion.ir('Apartados')
      await expect(app.apartados.vacio).toBeVisible()
      await app.apartados.crear({
        titulo: 'Pedido nuevo', cliente: 'Nora Vega', anticipo: { forma: 'Efectivo', monto: 100 }, entrega: 'Mañana',
      })
      await expect(app.apartados.folio).toContainText('A-0001')
      await app.navegacion.ir('Corte')
      await expect(app.corte.renglon('anticiposRecibidos')).toHaveText('$100')
      // fondo 500 + ventas en efectivo 34 + anticipo 100... el fondo de la caja vieja es $500
      await expect(app.corte.renglon('esperado')).toHaveText('$634')
    })
  })
})
