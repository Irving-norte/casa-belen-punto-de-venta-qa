import type { Locator, Page } from '@playwright/test'

/** Pantalla «Catálogo» (#/catalogo): lista de productos y su formulario. Se edita directo en la hoja, con internet. */
export class CatalogoPage {
  readonly titulo: Locator
  readonly cargando: Locator
  readonly error: Locator
  readonly guardado: Locator
  readonly buscador: Locator
  readonly filtroCategoria: Locator
  readonly verInactivos: Locator
  readonly nuevo: Locator
  readonly filas: Locator
  readonly sinProductos: Locator

  // Formulario
  readonly tituloFormulario: Locator
  readonly nombre: Locator
  readonly categoria: Locator
  readonly id: Locator
  readonly fijo: Locator
  readonly general: Locator
  readonly alumno: Locator
  readonly minimo: Locator
  readonly maximo: Locator
  readonly variante: Locator
  readonly agregarVariante: Locator
  readonly variantes: Locator
  readonly activo: Locator
  readonly guardar: Locator
  readonly errorAlGuardar: Locator
  readonly conflicto: Locator
  readonly soloEnLaHoja: Locator

  constructor(private readonly page: Page) {
    const main = page.getByRole('main')
    this.titulo = main.getByRole('heading', { name: 'Catálogo' })
    this.cargando = page.getByTestId('catalogo-cargando')
    this.error = page.getByTestId('catalogo-error')
    this.guardado = page.getByTestId('catalogo-guardado')
    this.buscador = page.getByLabel('Buscar producto')
    this.filtroCategoria = page.getByTestId('filtro-categoria')
    this.verInactivos = page.getByTestId('ver-inactivos')
    this.nuevo = page.getByTestId('nuevo-producto')
    this.filas = page.getByTestId('producto-fila')
    this.sinProductos = page.getByTestId('sin-productos')

    this.tituloFormulario = page.getByTestId('titulo-producto')
    this.nombre = page.getByTestId('campo-nombre')
    this.categoria = page.getByTestId('campo-categoria')
    this.id = page.getByTestId('campo-id')
    this.fijo = page.getByTestId('campo-fijo')
    this.general = page.getByTestId('campo-general')
    this.alumno = page.getByTestId('campo-alumno')
    this.minimo = page.getByTestId('campo-minimo')
    this.maximo = page.getByTestId('campo-maximo')
    this.variante = page.getByTestId('campo-variante')
    this.agregarVariante = page.getByTestId('agregar-variante')
    this.variantes = page.getByTestId('variantes')
    this.activo = page.getByTestId('campo-activo')
    this.guardar = page.getByTestId('guardar-producto')
    this.errorAlGuardar = page.getByTestId('error-guardar')
    this.conflicto = page.getByTestId('aviso-conflicto')
    this.soloEnLaHoja = page.getByTestId('solo-en-la-hoja')
  }

  async abrir(): Promise<void> {
    await this.page.goto('./#/catalogo')
  }

  fila(nombre: string): Locator {
    return this.filas.filter({ has: this.page.getByText(nombre, { exact: true }) })
  }

  tipoDePrecio(tipo: 'fijo' | 'tarifas' | 'variable'): Locator {
    return this.page.getByTestId(`tipo-precio-${tipo}`)
  }

  async elegirCategoria(nombre: string): Promise<void> {
    await this.filtroCategoria.click()
    await this.page.getByRole('dialog').getByRole('button', { name: nombre, exact: true }).click()
  }

  /** Escribe una variante y la agrega. */
  async ponerVariante(texto: string): Promise<void> {
    await this.variante.fill(texto)
    await this.agregarVariante.click()
  }
}
