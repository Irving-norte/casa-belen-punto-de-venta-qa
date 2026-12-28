import type { Locator, Page } from '@playwright/test'

/** Pantalla «Catálogo» (#/catalogo): lista de productos y su formulario. Se edita directo en la hoja, con internet. */
export class CatalogoPage {
  readonly titulo: Locator
  readonly cargando: Locator
  readonly error: Locator
  readonly guardado: Locator
  readonly buscador: Locator
  readonly filtroCategoria: Locator
  /** «Actualizado hace X min»: la lista se pinta con la última lectura guardada. */
  readonly actualizado: Locator
  readonly actualizar: Locator
  /** Capturas de Existencias que la hoja no guardó, y lo que sigue sin mandarse. */
  readonly rechazadas: Locator
  readonly enEspera: Locator
  readonly reintentar: Locator
  readonly recontar: Locator
  readonly descartar: Locator
  readonly avisoSinGuardar: Locator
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
    this.actualizado = page.getByTestId('catalogo-actualizado')
    this.actualizar = page.getByTestId('catalogo-actualizar')
    this.rechazadas = page.getByTestId('captura-rechazada')
    this.enEspera = page.getByTestId('capturas-en-espera')
    this.reintentar = page.getByTestId('captura-reintentar')
    this.recontar = page.getByTestId('captura-recontar')
    this.descartar = page.getByTestId('captura-descartar')
    this.avisoSinGuardar = page.getByTestId('aviso-sin-guardar')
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

    this.pestanaProductos = main.getByRole('link', { name: 'Productos', exact: true })
    this.pestanaExistencias = main.getByRole('link', { name: 'Existencias', exact: true })
    this.existenciaFilas = page.getByTestId('existencia-fila')
    this.existenciasCargando = page.getByTestId('existencias-cargando')
    this.existenciasError = page.getByTestId('existencias-error')
    this.existenciasGuardado = page.getByTestId('existencias-guardado')
    this.buscadorExistencias = page.getByLabel('Buscar existencia')
    this.sinExistencias = page.getByTestId('sin-existencias')
    this.hojaAjustar = page.getByTestId('hoja-ajustar')
    this.ajustarActual = page.getByTestId('ajustar-actual')
    this.ajustarCantidad = page.getByTestId('ajustar-cantidad')
    this.ajustarPrevia = page.getByTestId('ajustar-previa')
    this.ajustarMinimo = page.getByTestId('ajustar-minimo')
    this.ajustarNota = page.getByTestId('ajustar-nota')
    this.ajustarError = page.getByTestId('ajustar-error')
    this.modoEntrada = page.getByTestId('modo-entrada')
    this.modoConteo = page.getByTestId('modo-conteo')
    this.guardarAjuste = page.getByTestId('guardar-ajuste')
    this.contarAhora = page.getByTestId('contar-ahora')
    this.contarAvance = page.getByTestId('contar-avance')
    this.contarSaltar = page.getByTestId('contar-saltar')
    this.ajustarCancelar = page.getByTestId('ajustar-cancelar')
    this.ajustarTitulo = page.getByTestId('ajustar-titulo')
  }

  async abrirExistencias(): Promise<void> {
    await this.page.goto('./#/catalogo/existencias')
  }

  filtroExistencias(filtro: 'todo' | 'reabastecer' | 'sin-contar'): Locator {
    return this.page.getByTestId(`filtro-${filtro}`)
  }

  /** Renglón de Existencias por su título («Pigmento líquido 10 ml · Azul»). */
  existencia(titulo: string): Locator {
    return this.existenciaFilas.filter({ has: this.page.getByTestId('existencia-titulo').getByText(titulo, { exact: true }) })
  }

  /** «Guardando …» en el renglón, mientras la captura no llega a la hoja. */
  guardando(titulo: string): Locator {
    return this.existencia(titulo).getByTestId('existencia-guardando')
  }

  /** Teclea una cantidad en el teclado de la hoja «Ajustar» (ej. '12.5'). */
  async teclear(cantidad: string): Promise<void> {
    for (const c of cantidad) {
      await this.hojaAjustar.getByRole('button', { name: c, exact: true }).click()
    }
  }

  // Pestañas y Existencias
  readonly pestanaProductos: Locator
  readonly pestanaExistencias: Locator
  readonly existenciaFilas: Locator
  readonly existenciasCargando: Locator
  readonly existenciasError: Locator
  readonly existenciasGuardado: Locator
  readonly buscadorExistencias: Locator
  readonly sinExistencias: Locator
  // Hoja «Ajustar existencia»
  readonly hojaAjustar: Locator
  readonly ajustarActual: Locator
  readonly ajustarCantidad: Locator
  readonly ajustarPrevia: Locator
  readonly ajustarMinimo: Locator
  readonly ajustarNota: Locator
  readonly ajustarError: Locator
  readonly modoEntrada: Locator
  readonly modoConteo: Locator
  readonly guardarAjuste: Locator
  readonly contarAhora: Locator
  readonly contarAvance: Locator
  readonly contarSaltar: Locator
  readonly ajustarCancelar: Locator
  readonly ajustarTitulo: Locator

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
