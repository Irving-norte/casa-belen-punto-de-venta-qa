import { CATALOGO_INICIAL, urlDePruebas } from '@/constants'
import { expect, test } from '@/fixtures/hoja'
import { appServidaLocalmente, hayAppsScript } from '@/utils/hoja-simulada'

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

  test('CA-01 «Catálogo» es una pestaña del encabezado y lista los productos de la hoja', async ({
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

  test('CA-02 Agregar un producto: queda en la hoja, estrena sus variantes en Existencias y se vende en la tablet', async ({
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

  test('CA-03 Editar un producto cambia el tipo de precio y deja intacto lo que solo vive en la hoja', async ({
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

  test('CA-04 Lo inválido no se manda a la hoja: máximo menor que el mínimo, alumno igual al general, nombre repetido', async ({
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

  test('CA-05 Si el producto cambió en la hoja mientras se editaba, avisa y gana la edición de la tablet', async ({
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

  test('CA-06 Sin internet no se edita nada: lo dice y se puede reintentar', async ({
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
