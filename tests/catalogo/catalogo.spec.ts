import type { Page } from '@playwright/test'
import { CATALOGO_INICIAL, urlDePruebas } from '@/constants'
import { VENTAS_GENERAL } from '@/data'
import { expect, test } from '@/fixtures/hoja'
import type { Pantallas } from '@/fixtures/pruebas'
import { registrarVenta } from '@/flows'
import { appServidaLocalmente, hayAppsScript, type HojaSimulada } from '@/utils/hoja-simulada'

/**
 * CA — Catálogo (Productos): agregar y editar productos desde la app, directo
 * en la hoja y solo con internet. La hoja es la simulada (corre el Apps Script
 * real); nunca se escribe en una hoja real.
 */


test.describe('Catálogo · Productos', () => {
  test.skip(
    !appServidaLocalmente(urlDePruebas()) || !hayAppsScript(),
    'Necesita la app servida localmente y su Apps Script: npm run sitio:local y npm run test:local',
  )

  test('CG-01 «Catálogo» es una pestaña del encabezado y lista los productos de la hoja', async ({
    app, hoja, hojaVinculada, cajaAbierta, page,
  }) => {
    void hojaVinculada
    void cajaAbierta
    hoja.editarProducto('velas-vela-de-punta-chica', 'Activo', 'No')

    await test.step('La pestaña está en el encabezado y abre la pantalla', async () => {
      await app.navegacion.ir('Catálogo')
      await expect(app.catalogo.titulo).toBeVisible()
      await expect(app.catalogo.nuevo).toBeVisible()
      await expect.poll(() => hoja.peticiones.filter((p) => p.accion === 'catalogo').length).toBe(1)
    })

    await test.step('Lista los activos; los inactivos solo al pedirlo, marcados', async () => {
      await expect(app.catalogo.filas).toHaveCount(CATALOGO_INICIAL.productos - 1)
      await expect(app.catalogo.fila('Vela de punta chica')).toHaveCount(0)
      await app.catalogo.verInactivos.click()
      await expect(app.catalogo.filas).toHaveCount(CATALOGO_INICIAL.productos)
      await expect(app.catalogo.fila('Vela de punta chica')).toContainText('Inactivo')
      await app.catalogo.verInactivos.click()
    })

    await test.step('Buscar y filtrar por categoría', async () => {
      await app.catalogo.buscador.fill('mechero')
      await expect(app.catalogo.filas).toHaveCount(1)
      await expect(app.catalogo.filas.first()).toContainText('$95 / $85 alumno')
      await app.catalogo.buscador.fill('')
      await app.catalogo.elegirCategoria('Ceras')
      await expect(app.catalogo.filtroCategoria).toContainText('Ceras')
      const n = await app.catalogo.filas.count()
      expect(n).toBeGreaterThan(0)
      expect(n).toBeLessThan(CATALOGO_INICIAL.productos - 1)
      await expect(app.catalogo.filas.first()).toContainText('Ceras')
    })

    await test.step('No se sale de lado', async () => {
      const { ancho, visible } = await page.evaluate(() => ({
        ancho: document.documentElement.scrollWidth,
        visible: document.documentElement.clientWidth,
      }))
      expect(ancho).toBeLessThanOrEqual(visible)
    })
  })

  test('CG-02 Agregar un producto: queda en la hoja, estrena sus variantes en Existencias y se vende en la tablet', async ({
    app, hoja, hojaVinculada, cajaAbierta,
  }) => {
    void hojaVinculada
    void cajaAbierta
    await app.navegacion.ir('Catálogo')
    await app.catalogo.nuevo.click()
    await expect(app.catalogo.tituloFormulario).toHaveText('Nuevo producto')

    await test.step('Sin datos no guarda y dice qué falta', async () => {
      await app.catalogo.guardar.click()
      await expect(app.catalogo.tituloFormulario).toBeVisible()
      await expect(app.catalogo.nombre.locator('..')).toContainText('Escribe el nombre')
      expect(hoja.peticiones.filter((p) => p.accion === 'producto')).toHaveLength(0)
    })

    await test.step('Llenar el formulario', async () => {
      await app.catalogo.nombre.fill('Vela de cedro 4 oz')
      await app.catalogo.categoria.selectOption({ label: 'Velas de punta' })
      await app.catalogo.fijo.fill('180')
      await app.catalogo.ponerVariante('Chica, Grande')
      await expect(app.catalogo.variantes).toContainText('Chica')
      await expect(app.catalogo.variantes).toContainText('Grande')
      await app.catalogo.guardar.click()
    })

    await test.step('Vuelve a la lista con el aviso y queda en la hoja', async () => {
      await expect(app.catalogo.guardado).toContainText('Vela de cedro 4 oz')
      await expect(app.catalogo.guardado).toContainText('2 renglones nuevos en Existencias')
      await expect(app.catalogo.fila('Vela de cedro 4 oz')).toContainText('$180')
      const fila = hoja.renglones('Productos').find((r) => r.ID === 'velas-vela-de-cedro-4-oz')
      expect(fila).toMatchObject({
        Categoría: 'Velas de punta', Nombre: 'Vela de cedro 4 oz', 'Precio General': 180, Variantes: 'Chica, Grande', Activo: 'Sí',
      })
      const claves = hoja.renglones('Existencias').map((e) => e.Clave)
      expect(claves).toEqual(expect.arrayContaining(['velas-vela-de-cedro-4-oz | Chica', 'velas-vela-de-cedro-4-oz | Grande']))
    })

    await test.step('La venta ya lo ve (la tablet se sincroniza sola)', async () => {
      await app.navegacion.ir('Vender')
      await app.vender.buscador.fill('cedro')
      await expect(app.vender.tarjeta('Vela de cedro 4 oz', 180)).toBeVisible()
    })
  })

  test('CG-03 Editar un producto cambia el tipo de precio y deja intacto lo que solo vive en la hoja', async ({
    app, hoja, hojaVinculada,
  }) => {
    void hojaVinculada
    hoja.editarProducto('ceras-soya-apf-1-kg', 'Descuenta', 1)
    const antes = hoja.renglones('Productos').find((r) => r.ID === 'ceras-soya-apf-1-kg')!
    await app.catalogo.abrir()
    await app.catalogo.buscador.fill('Soya APF 1 kg')
    await app.catalogo.filas.first().click()

    await test.step('Muestra los datos y lo que solo se cambia en la hoja', async () => {
      await expect(app.catalogo.tituloFormulario).toHaveText('Editar producto')
      await expect(app.catalogo.id).toHaveText('ceras-soya-apf-1-kg')
      await expect(app.catalogo.nombre).toHaveValue('Soya APF 1 kg')
      await expect(app.catalogo.guardar).toBeDisabled()
      await expect(app.catalogo.soloEnLaHoja).toContainText('Soya APF')
    })

    await test.step('De fijo a General y Alumno', async () => {
      await app.catalogo.tipoDePrecio('tarifas').click()
      await app.catalogo.general.fill('140')
      await app.catalogo.alumno.fill('120.50')
      await app.catalogo.guardar.click()
      await expect(app.catalogo.guardado).toContainText('Soya APF 1 kg')
    })

    await test.step('La hoja cambia solo lo editado', async () => {
      const despues = hoja.renglones('Productos').find((r) => r.ID === 'ceras-soya-apf-1-kg')!
      expect(despues).toMatchObject({
        'Precio General': 140, 'Precio Alumno': 120.5, 'Precio mínimo': '', 'Precio máximo': '',
        Artículo: antes.Artículo, Descuenta: antes.Descuenta, Nombre: antes.Nombre,
      })
      expect(despues.Actualizado).not.toBe('')
    })
  })

  test('CG-04 Lo inválido no se manda a la hoja: máximo menor que el mínimo, alumno igual al general, nombre repetido', async ({
    app, hoja, hojaVinculada,
  }) => {
    void hojaVinculada
    await app.catalogo.abrir()
    await app.catalogo.nuevo.click()
    await app.catalogo.nombre.fill('Cirio especial')
    await app.catalogo.categoria.selectOption({ label: 'Velas de punta' })

    await test.step('Variable con máximo menor que el mínimo', async () => {
      await app.catalogo.tipoDePrecio('variable').click()
      await app.catalogo.minimo.fill('100')
      await app.catalogo.maximo.fill('50')
      await app.catalogo.guardar.click()
      await expect(app.catalogo.maximo.locator('../..')).toContainText('Debe ser mayor que el mínimo ($100)')
    })

    await test.step('Alumno igual al general', async () => {
      await app.catalogo.tipoDePrecio('tarifas').click()
      await app.catalogo.general.fill('90')
      await app.catalogo.alumno.fill('90')
      await expect(app.catalogo.alumno.locator('../..')).toContainText('Es igual al general: usa precio fijo')
    })

    await test.step('Nombre que ya existe en la categoría', async () => {
      await app.catalogo.tipoDePrecio('fijo').click()
      await app.catalogo.fijo.fill('50')
      await app.catalogo.nombre.fill('vela de punta chica')
      await expect(app.catalogo.nombre.locator('..')).toContainText('Ya hay un producto con ese nombre')
    })

    expect(hoja.peticiones.filter((p) => p.accion === 'producto')).toHaveLength(0)
  })

  test('CG-05 Si el producto cambió en la hoja mientras se editaba, avisa y gana la edición de la tablet', async ({
    app, hoja, hojaVinculada,
  }) => {
    void hojaVinculada
    await app.catalogo.abrir()
    await app.catalogo.buscador.fill('Mechero')
    await app.catalogo.filas.first().click()
    await expect(app.catalogo.nombre).toHaveValue('Mechero')

    await test.step('Alguien cambia el precio en la hoja', async () => {
      const fila = hoja.renglones('Productos').findIndex((r) => r.ID === 'complementos-mechero') + 2
      hoja.escribirAMano('Productos', `D${fila}`, [[120]])
    })

    await test.step('Al guardar avisa, no escribe y conserva lo tecleado', async () => {
      await app.catalogo.nombre.fill('Mechero largo')
      await app.catalogo.guardar.click()
      await expect(app.catalogo.conflicto).toContainText('Este producto cambió en la hoja')
      await expect(app.catalogo.nombre).toHaveValue('Mechero largo')
      expect(hoja.renglones('Productos').find((r) => r.ID === 'complementos-mechero')).toMatchObject({
        Nombre: 'Mechero', 'Precio General': 120,
      })
    })

    await test.step('Guardar otra vez: gana la edición de la tablet', async () => {
      await app.catalogo.guardar.click()
      await expect(app.catalogo.guardado).toContainText('Mechero largo')
      expect(hoja.renglones('Productos').find((r) => r.ID === 'complementos-mechero')).toMatchObject({ Nombre: 'Mechero largo' })
    })
  })

  test('CG-06 Sin internet no se edita nada: lo dice y se puede reintentar', async ({
    app, hoja, hojaVinculada, context,
  }) => {
    void hojaVinculada
    await context.setOffline(true)
    const antes = hoja.peticiones.length
    await app.catalogo.abrir()
    await expect(app.catalogo.error).toContainText('Sin internet')
    expect(hoja.peticiones.length).toBe(antes)

    await context.setOffline(false)
    await expect(app.catalogo.nuevo).toBeVisible()
  })
})

test.describe('Catálogo · Lectura guardada en la tablet', () => {
  test.skip(
    !appServidaLocalmente(urlDePruebas()) || !hayAppsScript(),
    'Necesita la app servida localmente y su Apps Script: npm run sitio:local y npm run test:local',
  )

  const pedidas = (hoja: { peticiones: { accion: string }[] }, accion: string) =>
    hoja.peticiones.filter((p) => p.accion === accion).length
  /** Adelanta el reloj de la app: lo guardado queda viejo (vigencia de 3 min). */
  const envejecer = (page: Page) => page.clock.setFixedTime(new Date(Date.now() + 4 * 60_000))

  test('CG-13 Reabrir con una lectura reciente pinta al instante y no le pide nada a la hoja', async ({
    app, hoja, hojaVinculada, page,
  }) => {
    void hojaVinculada
    await app.catalogo.abrir()
    await expect(app.catalogo.fila('Mechero')).toBeVisible()
    await app.catalogo.pestanaExistencias.click()
    await expect(app.catalogo.existencia('Mechero')).toBeVisible()

    await page.reload()
    await expect(app.catalogo.existencia('Mechero')).toBeVisible()
    await app.catalogo.pestanaProductos.click()
    await expect(app.catalogo.fila('Mechero')).toBeVisible()
    await expect(app.catalogo.actualizado).toHaveText('Actualizado hace un momento')
    expect(pedidas(hoja, 'catalogo')).toBe(1)
    expect(pedidas(hoja, 'inventario')).toBe(1)

    await test.step('«Actualizar» sí vuelve a pedir', async () => {
      hoja.editarProducto(CLAVE_MECHERO, 'Precio General', 120)
      await app.catalogo.actualizar.click()
      await expect(app.catalogo.fila('Mechero')).toContainText('$120')
      expect(pedidas(hoja, 'catalogo')).toBe(2)
    })
  })

  test('CG-14 Con una lectura vieja, la lista sale de inmediato y se actualiza con un solo pedido de fondo', async ({
    app, hoja, hojaVinculada, page,
  }) => {
    void hojaVinculada
    await app.catalogo.abrir()
    await expect(app.catalogo.fila('Mechero')).toContainText('$95')
    hoja.editarProducto(CLAVE_MECHERO, 'Precio General', 120)
    hoja.demora = 2000
    await envejecer(page)
    await page.reload()
    await envejecer(page)

    await expect(app.catalogo.fila('Mechero')).toContainText('$95', { timeout: 1500 })
    await expect(app.catalogo.actualizado).toHaveText('Actualizando…')
    await expect(app.catalogo.fila('Mechero')).toContainText('$120')
    expect(pedidas(hoja, 'catalogo')).toBe(2)
  })

  test('CG-15 Una venta que ya subió se sigue descontando aunque las existencias sean de antes', async ({
    app, hoja, hojaVinculada, cajaAbierta,
  }) => {
    void hojaVinculada
    void cajaAbierta
    const PABILO = 'Pabilo con ficha grande'
    await app.navegacion.ir('Catálogo')
    await app.catalogo.pestanaExistencias.click()
    await app.catalogo.existencia(PABILO).getByRole('button', { name: /Contar/ }).click()
    await app.catalogo.teclear('20')
    await app.catalogo.guardarAjuste.click()
    await expect(app.catalogo.existencia(PABILO).getByTestId('existencia-cantidad')).toContainText('20 pzas')

    await registrarVenta(app, VG_02, null, { imprimirTicket: false, revisarVentasDelDia: false })
    await expect(app.navegacion.estadoHoja).toHaveText('Hoja al día')

    await app.navegacion.ir('Catálogo')
    await app.catalogo.pestanaExistencias.click()
    await expect(app.catalogo.existencia(PABILO).getByTestId('existencia-cantidad')).toContainText('10 pzas')
    expect(pedidas(hoja, 'inventario')).toBe(1)
  })

  test('CG-16 Si el Mínimo cambia en la hoja con «Ajustar» abierto, guardar un conteo no lo pisa', async ({
    app, hoja, hojaVinculada, page,
  }) => {
    void hojaVinculada
    await app.catalogo.abrirExistencias()
    await expect(app.catalogo.existencia('Mechero')).toBeVisible()
    hoja.teclearEnExistencias(CLAVE_MECHERO, 'Mínimo', 9)
    hoja.demora = 2000
    await envejecer(page)
    await page.reload()
    await envejecer(page)

    await app.catalogo.existencia('Mechero').getByRole('button', { name: /Contar Mechero/ }).click()
    await expect(app.catalogo.existencia('Mechero')).toContainText('Mín. 9')
    hoja.demora = 0
    await app.catalogo.teclear('5')
    await app.catalogo.guardarAjuste.click()
    await expect(app.catalogo.existenciasGuardado).toContainText('conteo 5')
    expect(hoja.renglones('Existencias').find((e) => e.Clave === CLAVE_MECHERO)).toMatchObject({ Existencia: 5, Mínimo: 9 })
  })

  test('CG-17 Una lectura lenta no revierte lo que se acaba de guardar', async ({
    app, hojaVinculada, page,
  }) => {
    void hojaVinculada
    await app.catalogo.abrirExistencias()
    const cantidad = app.catalogo.existencia('Mechero').getByTestId('existencia-cantidad')
    await expect(cantidad).toHaveText('—')

    let soltar = () => {}
    const espera = new Promise<void>((r) => (soltar = r))
    let entregada = false
    await page.route(/\/exec$/, async (ruta) => {
      const cuerpo = JSON.parse(ruta.request().postData() ?? '{}') as { accion?: string }
      if (cuerpo.accion !== 'inventario') return ruta.fallback()
      // La hoja contesta antes del conteo, pero la respuesta llega después.
      const respuesta = await ruta.fetch()
      await espera
      await ruta.fulfill({ response: respuesta })
      entregada = true
    })
    await app.catalogo.actualizar.click()
    await app.catalogo.existencia('Mechero').getByRole('button', { name: /Contar Mechero/ }).click()
    await app.catalogo.teclear('5')
    await app.catalogo.guardarAjuste.click()
    await expect(cantidad).toContainText('5 pzas')

    soltar()
    await expect(app.catalogo.actualizar).toBeEnabled()
    expect(entregada).toBe(true)
    await expect(cantidad).toContainText('5 pzas')
  })

  test('CG-18 Un formulario sin tocar toma lo nuevo de la hoja; sin internet se ve lo guardado y al desvincular se borra', async ({
    app, hoja, hojaVinculada, page, context,
  }) => {
    void hojaVinculada
    await app.catalogo.abrir()
    await app.catalogo.fila('Mechero').click()
    await expect(app.catalogo.general).toHaveValue('95')

    await test.step('El formulario abre con lo guardado y se pone al día', async () => {
      hoja.editarProducto(CLAVE_MECHERO, 'Precio General', 120)
      await envejecer(page)
      await page.reload()
      await envejecer(page)
      await expect(app.catalogo.general).toHaveValue('120')
    })

    await test.step('Sin internet se consulta lo guardado', async () => {
      await app.catalogo.abrir()
      await context.setOffline(true)
      await expect(app.catalogo.fila('Mechero')).toContainText('$120')
      await expect(app.catalogo.actualizado).toContainText('Sin internet')
      await context.setOffline(false)
    })

    await test.step('Desvincular borra lo guardado', async () => {
      await app.sincronizacion.abrir()
      await app.sincronizacion.confirmarDesvincular()
      await app.catalogo.abrir()
      await expect(app.catalogo.error).toContainText('no está vinculada')
      await expect(app.catalogo.filas).toHaveCount(0)
    })
  })
})

test.describe('Catálogo · Existencias en segundo plano', () => {
  test.skip(
    !appServidaLocalmente(urlDePruebas()) || !hayAppsScript(),
    'Necesita la app servida localmente y su Apps Script: npm run sitio:local y npm run test:local',
  )

  const PABILO = 'Pabilo con ficha grande'
  const deMechero = (hoja: HojaSimulada) => hoja.renglones('Movimientos').filter((m) => m.Clave === CLAVE_MECHERO)
  /** La señal se cae solo para lo que manda Existencias (lo demás sí llega). */
  const cortarExistencias = (page: Page) =>
    page.route(/\/exec$/, async (ruta) => {
      const cuerpo = JSON.parse(ruta.request().postData() ?? '{}') as { accion?: string }
      return cuerpo.accion === 'existencias' ? ruta.abort() : ruta.fallback()
    })

  async function contar(app: Pantallas, titulo: string, cantidad: string) {
    await app.catalogo.existencia(titulo).getByTestId('existencia-ajustar').click()
    await app.catalogo.modoConteo.click()
    await app.catalogo.teclear(cantidad)
    await app.catalogo.guardarAjuste.click()
    await expect(app.catalogo.hojaAjustar).toHaveCount(0)
  }

  test('CG-19 Con la hoja lenta la pantalla no se bloquea, y lo capturado sale aunque se cambie de pantalla', async ({
    app, hoja, hojaVinculada, page, context,
  }) => {
    void hojaVinculada
    await app.catalogo.abrirExistencias()
    await expect(app.catalogo.existencia('Mechero')).toBeVisible()
    hoja.demora = 4000

    await test.step('El panel se cierra al instante y el renglón dice «Guardando…»', async () => {
      await contar(app, 'Mechero', '5')
      await expect(app.catalogo.guardando('Mechero')).toContainText('conteo 5 pzas', { timeout: 1500 })
      expect(deMechero(hoja)).toHaveLength(0)
    })

    await test.step('Fuera de Catálogo también llega', async () => {
      await page.goto('./#/sincronizacion')
      await expect.poll(() => deMechero(hoja).length, { timeout: 10_000 }).toBe(1)
      hoja.demora = 0
      await app.catalogo.abrirExistencias()
      await expect(app.catalogo.existencia('Mechero').getByTestId('existencia-cantidad')).toContainText('5 pzas')
      await expect(app.catalogo.guardando('Mechero')).toHaveCount(0)
    })

    await test.step('Lo que no salió sobrevive a cerrar la app', async () => {
      await cortarExistencias(page)
      await contar(app, 'Mechero', '8')
      await expect(app.catalogo.enEspera).toContainText('1 cambio sin mandar')
      await page.reload()
      await expect(app.catalogo.guardando('Mechero')).toContainText('conteo 8 pzas')
      await page.unroute(/\/exec$/)
      await page.reload()
      await expect.poll(() => deMechero(hoja).length).toBe(2)
    })

    await test.step('Sin internet no se captura', async () => {
      await expect(app.catalogo.existencia('Mechero').getByTestId('existencia-cantidad')).toContainText('8 pzas')
      await expect(app.catalogo.guardando('Mechero')).toHaveCount(0)
      await context.setOffline(true)
      await app.catalogo.existencia('Mechero').getByTestId('existencia-ajustar').click()
      await app.catalogo.teclear('1')
      await app.catalogo.guardarAjuste.click()
      await expect(app.catalogo.ajustarError).toContainText('Sin internet')
      await app.catalogo.ajustarCancelar.click()
      await expect(app.catalogo.guardando('Mechero')).toHaveCount(0)
      await context.setOffline(false)
    })
  })

  test('CG-20 Si se pierde la respuesta se reintenta solo y queda un solo movimiento', async ({
    app, hoja, hojaVinculada,
  }) => {
    void hojaVinculada
    await app.catalogo.abrirExistencias()
    await expect(app.catalogo.existencia('Mechero')).toBeVisible()
    hoja.perderSiguienteRespuesta()
    await contar(app, 'Mechero', '5')

    await expect(app.catalogo.existenciasGuardado).toContainText('conteo 5 pzas', { timeout: 12_000 })
    expect(deMechero(hoja)).toHaveLength(1)
    expect(hoja.peticiones.filter((p) => p.accion === 'existencias').length).toBeGreaterThan(1)
  })

  test('CG-21 Si se vende el artículo antes de que salga el conteo, pide contarlo otra vez', async ({
    app, hoja, hojaVinculada, cajaAbierta, page,
  }) => {
    void hojaVinculada
    void cajaAbierta
    await app.catalogo.abrirExistencias()
    await contar(app, PABILO, '20')
    await expect(app.catalogo.existencia(PABILO).getByTestId('existencia-cantidad')).toContainText('20 pzas')

    await test.step('El conteo se queda en la tablet y mientras tanto se vende', async () => {
      await cortarExistencias(page)
      await contar(app, PABILO, '15')
      await registrarVenta(app, VG_02, null, { imprimirTicket: false, revisarVentasDelDia: false })
      await expect(app.navegacion.estadoHoja).toHaveText('Hoja al día')
      await expect(app.catalogo.avisoSinGuardar).toBeVisible()
    })

    await test.step('No se manda: la hoja conserva 20 − 10', async () => {
      await app.navegacion.ir('Catálogo')
      await app.catalogo.pestanaExistencias.click()
      await expect(app.catalogo.rechazadas).toContainText('Se vendió después de contarlo')
      await expect(app.catalogo.reintentar).toHaveCount(0)
      expect(hoja.existencia('pabilos-pabilo-con-ficha-grande')).toBe(10)
    })

    await test.step('«Volver a contar» reemplaza al conteo que no salió', async () => {
      await page.unroute(/\/exec$/)
      await app.catalogo.recontar.click()
      await expect(app.catalogo.modoConteo).toBeChecked()
      await app.catalogo.teclear('9')
      await app.catalogo.guardarAjuste.click()
      await expect(app.catalogo.existenciasGuardado).toContainText('conteo 9')
      await expect(app.catalogo.rechazadas).toHaveCount(0)
      await expect(app.catalogo.avisoSinGuardar).toHaveCount(0)
      expect(hoja.existencia('pabilos-pabilo-con-ficha-grande')).toBe(9)
    })
  })

  test('CG-22 Un conteo que no sale en 5 minutos no se manda; una entrada vieja sí', async ({
    app, hoja, hojaVinculada, page, context,
  }) => {
    void hojaVinculada
    await app.catalogo.abrirExistencias()
    await contar(app, PABILO, '20')
    await expect(app.catalogo.guardando(PABILO)).toHaveCount(0)

    await cortarExistencias(page)
    await contar(app, 'Mechero', '5')
    await app.catalogo.existencia(PABILO).getByTestId('existencia-ajustar').click()
    await app.catalogo.teclear('3')
    await app.catalogo.guardarAjuste.click()
    await expect(app.catalogo.enEspera).toContainText('2 cambios sin mandar')

    await context.setOffline(true)
    await page.clock.setFixedTime(new Date(Date.now() + 6 * 60_000))
    await page.unroute(/\/exec$/)
    await context.setOffline(false)

    await expect(app.catalogo.rechazadas).toContainText('Mechero · conteo 5 pzas. Pasaron más de 5 minutos')
    await expect.poll(() => hoja.existencia('pabilos-pabilo-con-ficha-grande')).toBe(23)
    await app.catalogo.descartar.click()
    await expect(app.catalogo.rechazadas).toHaveCount(0)
    expect(deMechero(hoja)).toHaveLength(0)
  })

  test('CG-23 Lo que la hoja rechaza queda a la vista y se puede reintentar', async ({
    app, hoja, hojaVinculada, cajaAbierta,
  }) => {
    void hojaVinculada
    void cajaAbierta
    await app.catalogo.abrirExistencias()
    await expect(app.catalogo.existencia('Mechero')).toBeVisible()
    const fila = hoja.renglones('Existencias').findIndex((r) => r.Clave === CLAVE_MECHERO) + 2
    hoja.escribirAMano('Existencias', `A${fila}`, [['otra-clave']])
    await contar(app, 'Mechero', '5')

    await expect(app.catalogo.rechazadas).toContainText('ya no está en la hoja')
    await expect(app.catalogo.avisoSinGuardar).toBeVisible()
    expect(hoja.renglones('Movimientos')).toHaveLength(0)

    hoja.escribirAMano('Existencias', `A${fila}`, [[CLAVE_MECHERO]])
    await app.catalogo.reintentar.click()
    await expect.poll(() => deMechero(hoja).length).toBe(1)
    await expect(app.catalogo.rechazadas).toHaveCount(0)
    await expect(app.catalogo.avisoSinGuardar).toHaveCount(0)
  })
})

const CLAVE_MECHERO = 'complementos-mechero'
const VG_02 = VENTAS_GENERAL.find((c) => c.id === 'VG-02')!

test.describe('Catálogo · Existencias de la tienda', () => {
  test.skip(
    !appServidaLocalmente(urlDePruebas()) || !hayAppsScript(),
    'Necesita la app servida localmente y su Apps Script: npm run sitio:local y npm run test:local',
  )

  test('CG-07 Existencias lista cada renglón de la hoja; al principio todo está «sin contar» y no es 0', async ({
    app, hoja, hojaVinculada,
  }) => {
    void hojaVinculada
    const total = hoja.renglones('Existencias').length
    await app.catalogo.abrir()
    await app.catalogo.pestanaExistencias.click()
    await expect(app.catalogo.existenciaFilas).toHaveCount(total)
    await expect(app.catalogo.filtroExistencias('sin-contar')).toHaveText(`Sin contar (${total})`)
    await expect(app.catalogo.filtroExistencias('reabastecer')).toHaveText('Reabastecer (0)')

    const mechero = app.catalogo.existencia('Mechero')
    await expect(mechero).toContainText('Sin contar')
    await expect(mechero.getByTestId('existencia-cantidad')).toHaveText('—')
    await expect(mechero.getByRole('button', { name: /Contar Mechero/ })).toBeVisible()

    await app.catalogo.buscadorExistencias.fill('pigmento líquido')
    await expect(app.catalogo.existencia('Pigmento líquido 10 ml · Azul')).toBeVisible()
    await app.catalogo.buscadorExistencias.fill('zzz')
    await expect(app.catalogo.sinExistencias).toBeVisible()
  })

  test('CG-08 Contar un renglón sin contar: la hoja registra el ajuste de conteo y el renglón queda en orden', async ({
    app, hoja, hojaVinculada,
  }) => {
    void hojaVinculada
    await app.catalogo.abrirExistencias()
    await app.catalogo.existencia('Mechero').getByRole('button', { name: /Contar Mechero/ }).click()

    await test.step('Solo se puede contar (no hay con qué sumar)', async () => {
      await expect(app.catalogo.hojaAjustar).toBeVisible()
      await expect(app.catalogo.modoEntrada).toBeDisabled()
      await expect(app.catalogo.modoConteo).toBeChecked()
      await expect(app.catalogo.guardarAjuste).toBeDisabled()
    })

    await test.step('Teclear 5 y ver lo que quedará', async () => {
      await app.catalogo.teclear('5')
      await expect(app.catalogo.ajustarCantidad).toHaveText('5')
      await expect(app.catalogo.ajustarPrevia).toContainText('La hoja no tiene conteo → quedará 5 pzas')
      await app.catalogo.ajustarNota.fill('Vitrina')
      await app.catalogo.guardarAjuste.click()
    })

    await test.step('Queda en la hoja como Ajuste de la tablet', async () => {
      await expect(app.catalogo.existenciasGuardado).toContainText('Mechero')
      await expect(app.catalogo.hojaAjustar).toHaveCount(0)
      expect(hoja.renglones('Movimientos')).toEqual([
        expect.objectContaining({ Tipo: 'Ajuste', Clave: CLAVE_MECHERO, Cantidad: 5, Referencia: 'Tablet', Nota: 'Conteo: 5 · Vitrina' }),
      ])
      const fila = app.catalogo.existencia('Mechero')
      await expect(fila.getByTestId('existencia-cantidad')).toContainText('5 pzas')
      await expect(fila.getByTestId('existencia-estado')).toHaveText('En orden')
      await expect(fila).toContainText('Último conteo: hoy')
      await expect(app.catalogo.filtroExistencias('sin-contar')).not.toHaveText(/Sin contar \(0\)/)
    })
  })

  test('CG-09 Sumar lo que llegó y poner un mínimo: el renglón pasa a «Reabastecer» al llegar a ese número', async ({
    app, hoja, hojaVinculada,
  }) => {
    void hojaVinculada
    await app.catalogo.abrirExistencias()
    const fila = app.catalogo.existencia('Mechero')
    await fila.getByRole('button', { name: /Contar Mechero/ }).click()
    await app.catalogo.teclear('4')
    await app.catalogo.guardarAjuste.click()
    await expect(fila.getByTestId('existencia-cantidad')).toContainText('4 pzas')

    await fila.getByRole('button', { name: /Ajustar Mechero/ }).click()
    await expect(app.catalogo.modoEntrada).toBeChecked()
    await app.catalogo.teclear('3')
    await expect(app.catalogo.ajustarPrevia).toContainText('La hoja dice 4 pzas → quedará 7 pzas · +3 pzas')
    await app.catalogo.ajustarMinimo.fill('7')
    await app.catalogo.guardarAjuste.click()

    await expect(app.catalogo.existenciasGuardado).toContainText('+3 pzas')
    await expect(fila.getByTestId('existencia-cantidad')).toContainText('7 pzas')
    await expect(fila.getByTestId('existencia-cantidad')).toContainText('Mín. 7')
    await expect(fila.getByTestId('existencia-estado')).toHaveText('Reabastecer')
    await expect(app.catalogo.filtroExistencias('reabastecer')).toHaveText('Reabastecer (1)')
    expect(hoja.renglones('Existencias').find((e) => e.Clave === CLAVE_MECHERO)).toMatchObject({ Existencia: 7, Mínimo: 7 })
    expect(hoja.renglones('Movimientos').at(-1)).toMatchObject({ Tipo: 'Entrada', Cantidad: 3, Referencia: 'Tablet' })

    await test.step('Cambiar solo el mínimo (sin cantidad) también se guarda; vacío lo quita', async () => {
      await fila.getByRole('button', { name: /Ajustar Mechero/ }).click()
      await expect(app.catalogo.guardarAjuste).toBeDisabled()
      await app.catalogo.ajustarMinimo.fill('')
      await expect(app.catalogo.guardarAjuste).toHaveText('Guardar mínimo')
      await app.catalogo.guardarAjuste.click()
      await expect(fila.getByTestId('existencia-estado')).toHaveText('En orden')
      expect(hoja.renglones('Movimientos')).toHaveLength(2)
    })
  })

  test('CG-10 Lo vendido que aún no sube a la hoja se resta, y no se cuenta hasta que la hoja esté al día', async ({
    app, hoja, hojaVinculada, cajaAbierta, page,
  }) => {
    void hojaVinculada
    void cajaAbierta
    const PABILO = 'Pabilo con ficha grande'

    await test.step('Contar 20 pabilos', async () => {
      await app.catalogo.abrirExistencias()
      await app.catalogo.existencia(PABILO).getByRole('button', { name: /Contar/ }).click()
      await app.catalogo.teclear('20')
      await app.catalogo.guardarAjuste.click()
      await expect(app.catalogo.existencia(PABILO).getByTestId('existencia-cantidad')).toContainText('20 pzas')
    })

    await test.step('La hoja no recibe ventas: la venta de 10 pabilos queda pendiente', async () => {
      await page.route(/\/exec$/, async (ruta) => {
        const cuerpo = JSON.parse(ruta.request().postData() ?? '{}') as { accion?: string }
        if (cuerpo.accion === 'sincronizar') return ruta.abort()
        return ruta.fallback()
      })
      await registrarVenta(app, VG_02, null, { imprimirTicket: false, revisarVentasDelDia: false })
      await expect(app.navegacion.estadoHoja).toContainText('por subir')
    })

    await test.step('Existencias muestra 10: 20 de la hoja menos los 10 vendidos', async () => {
      await app.navegacion.ir('Catálogo')
      await app.catalogo.pestanaExistencias.click()
      await expect(app.catalogo.existencia(PABILO).getByTestId('existencia-cantidad')).toContainText('10 pzas')
    })

    await test.step('El conteo no se manda mientras la hoja no tenga la venta', async () => {
      await app.catalogo.existencia(PABILO).getByRole('button', { name: /Ajustar/ }).click()
      await app.catalogo.modoConteo.click()
      await app.catalogo.teclear('9')
      await app.catalogo.guardarAjuste.click()
      await expect(app.catalogo.hojaAjustar).toHaveCount(0)
      await expect(app.catalogo.guardando(PABILO)).toContainText('conteo 9 pzas')
      await expect(app.catalogo.enEspera).toContainText('Esperando a que suban las ventas')
      expect(hoja.renglones('Movimientos').filter((m) => m.Tipo === 'Ajuste')).toHaveLength(1)
    })

    await test.step('Con la hoja de vuelta, sube la venta y registra el conteo contra lo real', async () => {
      await page.unroute(/\/exec$/)
      await page.reload()
      await expect.poll(() => hoja.renglones('Movimientos').filter((m) => m.Tipo === 'Ajuste').length).toBe(2)
      expect(hoja.renglones('Ventas')).toHaveLength(1)
      expect(hoja.existencia('pabilos-pabilo-con-ficha-grande')).toBe(9)
      await expect(app.catalogo.existencia(PABILO).getByTestId('existencia-cantidad')).toContainText('9 pzas')
    })
  })

  test('CG-11 Sin internet no se edita nada: Existencias lo dice y no registra', async ({
    app, hoja, hojaVinculada, context,
  }) => {
    void hojaVinculada
    await context.setOffline(true)
    await app.catalogo.abrirExistencias()
    await expect(app.catalogo.existenciasError).toContainText('Sin internet')
    expect(hoja.renglones('Movimientos')).toHaveLength(0)
  })

  test('CG-12 «Contar ahora» recorre los renglones sin contar: guarda y sigue, salta, y avisa al terminar', async ({
    app, hoja, hojaVinculada,
  }) => {
    void hojaVinculada
    await app.catalogo.abrirExistencias()
    await expect(app.catalogo.existenciaFilas.first()).toBeVisible()
    const total = Number((await app.catalogo.contarAhora.innerText()).match(/\((\d+)\)/)![1])
    expect(total).toBeGreaterThan(2)

    await app.catalogo.contarAhora.click()
    await expect(app.catalogo.contarAvance).toHaveText(`Contando 1 de ${total}`)
    const primero = await app.catalogo.ajustarTitulo.innerText()
    await expect(app.catalogo.modoEntrada).toHaveCount(0)

    await test.step('Guardar el primero pasa al segundo', async () => {
      await app.catalogo.teclear('7')
      await app.catalogo.guardarAjuste.click()
      await expect(app.catalogo.contarAvance).toHaveText(`Contando 2 de ${total}`)
      await expect(app.catalogo.ajustarTitulo).not.toHaveText(primero)
      await expect(app.catalogo.ajustarCantidad).toHaveText('0')
      await expect(app.catalogo.guardando(primero)).toHaveCount(0)
    })

    await test.step('Saltar pasa al tercero sin escribir nada en la hoja', async () => {
      const antes = hoja.peticiones.length
      await app.catalogo.contarSaltar.click()
      await expect(app.catalogo.contarAvance).toHaveText(`Contando 3 de ${total}`)
      expect(hoja.peticiones.length).toBe(antes)
    })

    await test.step('Terminar cierra y deja el resumen; el primero quedó contado', async () => {
      await app.catalogo.ajustarCancelar.click()
      await expect(app.catalogo.hojaAjustar).toHaveCount(0)
      await expect(app.catalogo.existenciasGuardado).toContainText('Terminaste: 1 conteo')
      await expect(app.catalogo.contarAhora).toContainText(`(${total - 1})`)
      await expect(app.catalogo.existencia(primero).getByTestId('existencia-cantidad')).toContainText('7')
    })
  })
})
