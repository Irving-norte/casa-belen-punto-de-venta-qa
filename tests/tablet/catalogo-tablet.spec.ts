import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@/fixtures/hoja'
import { appServidaLocalmente, hayAppsScript } from '@/utils/hoja-simulada'
import { urlDePruebas } from '@/constants'

/**
 * TB (catálogo) — Catálogo en la tablet de 8.7" (960×540 y 540×960): la lista
 * y el formulario no se salen de lado, el encabezado con seis pestañas sigue
 * en un renglón y «Guardar» siempre se ve sin desplazar la página.
 */

async function sinDesplazamientoHorizontal(page: Page, pantalla: string): Promise<void> {
  const { ancho, visible } = await page.evaluate(() => ({
    ancho: document.documentElement.scrollWidth,
    visible: document.documentElement.clientWidth,
  }))
  expect(ancho, `${pantalla}: la página es más ancha que la pantalla`).toBeLessThanOrEqual(visible)
}

async function dentroDeLaPantalla(page: Page, elemento: Locator, etiqueta: string): Promise<void> {
  await expect(elemento, `${etiqueta} debe verse`).toBeVisible()
  const caja = (await elemento.boundingBox())!
  const { width, height } = page.viewportSize()!
  expect(caja.x + caja.width, `${etiqueta}: se sale por la derecha`).toBeLessThanOrEqual(width + 0.5)
  expect(caja.y + caja.height, `${etiqueta}: queda abajo, hay que desplazar para llegar`).toBeLessThanOrEqual(height + 0.5)
}

test.describe('Tablet de 8.7" · Catálogo', () => {
  test.skip(
    !appServidaLocalmente(urlDePruebas()) || !hayAppsScript(),
    'Necesita la app servida localmente y su Apps Script: npm run sitio:local y npm run test:local',
  )

  test('TB-09 Catálogo: el encabezado sigue en un renglón y la lista y el formulario caben, con botones de al menos 44 px', async ({
    app, hojaVinculada, cajaAbierta, page,
  }, testInfo) => {
    void hojaVinculada
    void cajaAbierta
    const horizontal = testInfo.project.name.endsWith('horizontal')

    await test.step('Encabezado con las seis pestañas', async () => {
      await app.navegacion.ir('Catálogo')
      await expect(app.catalogo.nuevo).toBeVisible()
      if (horizontal) {
        const encabezado = (await page.locator('header').boundingBox())!
        expect(encabezado.height, 'El encabezado se partió en dos renglones').toBeLessThanOrEqual(48)
      }
      await sinDesplazamientoHorizontal(page, 'Catálogo')
    })

    await test.step('Lista: «Nuevo producto», filtros y renglones grandes', async () => {
      for (const [nombre, boton] of [
        ['Nuevo producto', app.catalogo.nuevo],
        ['Categoría', app.catalogo.filtroCategoria],
        ['Ver inactivos', app.catalogo.verInactivos],
      ] as const) {
        await dentroDeLaPantalla(page, boton, nombre)
        expect((await boton.boundingBox())!.height, `${nombre}: muy bajito para el dedo`).toBeGreaterThanOrEqual(44)
      }
      expect((await app.catalogo.filas.first().boundingBox())!.height).toBeGreaterThanOrEqual(44)
    })

    await test.step('Formulario: no se sale de lado y «Guardar» se ve sin desplazar', async () => {
      await app.catalogo.nuevo.click()
      await app.catalogo.tipoDePrecio('tarifas').click()
      await sinDesplazamientoHorizontal(page, 'Nuevo producto')
      await dentroDeLaPantalla(page, app.catalogo.guardar, 'Guardar')
      expect((await app.catalogo.guardar.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      for (const tipo of ['fijo', 'tarifas', 'variable'] as const) {
        expect((await app.catalogo.tipoDePrecio(tipo).boundingBox())!.height).toBeGreaterThanOrEqual(44)
      }
    })

    await test.step('Editar uno con variantes también cabe', async () => {
      await page.goto('./#/catalogo')
      await app.catalogo.buscador.fill('Pigmento líquido')
      await app.catalogo.filas.first().click()
      await expect(app.catalogo.tituloFormulario).toHaveText('Editar producto')
      await sinDesplazamientoHorizontal(page, 'Editar producto')
      await dentroDeLaPantalla(page, app.catalogo.guardar, 'Guardar')
    })
  })

  test('TB-10 Existencias: la lista cabe y la hoja «Ajustar» muestra teclado, vista previa y «Guardar» completos', async ({
    app, hojaVinculada, page,
  }) => {
    void hojaVinculada
    await app.catalogo.abrirExistencias()
    await expect(app.catalogo.existenciaFilas.first()).toBeVisible()
    await sinDesplazamientoHorizontal(page, 'Existencias')
    const boton = app.catalogo.existenciaFilas.first().getByTestId('existencia-ajustar')
    await dentroDeLaPantalla(page, boton, 'Contar')
    expect((await boton.boundingBox())!.height).toBeGreaterThanOrEqual(44)

    await boton.click()
    await app.catalogo.teclear('12')
    await expect(app.catalogo.ajustarCantidad).toHaveText('12')
    await sinDesplazamientoHorizontal(page, 'Ajustar existencia')
    await dentroDeLaPantalla(page, app.catalogo.hojaAjustar, 'Hoja Ajustar')
    await dentroDeLaPantalla(page, app.catalogo.guardarAjuste, 'Guardar conteo')
    for (const t of ['1', '5', '0']) {
      const caja = (await app.catalogo.hojaAjustar.getByRole('button', { name: t, exact: true }).boundingBox())!
      expect(caja.height, `Tecla ${t}: muy bajita para el dedo`).toBeGreaterThanOrEqual(44)
    }
  })

  test('TB-11 «Contar ahora»: la hoja guiada (avance, Saltar, Terminar y Guardar y seguir) cabe en la ventana', async ({
    app, hojaVinculada, page,
  }) => {
    void hojaVinculada
    await app.catalogo.abrirExistencias()
    await expect(app.catalogo.existenciaFilas.first()).toBeVisible()
    await dentroDeLaPantalla(page, app.catalogo.contarAhora, 'Contar ahora')
    await app.catalogo.contarAhora.click()
    await app.catalogo.teclear('3')
    await sinDesplazamientoHorizontal(page, 'Contar ahora')
    for (const [nombre, boton] of [
      ['Hoja guiada', app.catalogo.hojaAjustar],
      ['Avance', app.catalogo.contarAvance],
      ['Saltar', app.catalogo.contarSaltar],
      ['Terminar', app.catalogo.ajustarCancelar],
      ['Guardar y seguir', app.catalogo.guardarAjuste],
    ] as const) {
      await dentroDeLaPantalla(page, boton, nombre)
    }
    await expect(app.catalogo.guardarAjuste).toHaveText('Guardar y seguir')
  })
})
