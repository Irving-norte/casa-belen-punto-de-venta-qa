import { expect, type Locator, type Page } from '@playwright/test'
import { Dialogo, TecladoMonto } from '@/components'
import type { FormaPago } from '@/types'

export type Entrega = 'Mañana' | 'En 3 días' | 'En 1 semana'

export interface DatosApartado {
  titulo: string
  descripcion?: string
  /** Pesos */
  precio?: number
  cliente: string
  telefono?: string
  anticipo: { forma: FormaPago; monto: number; referencia?: string }
  entrega: Entrega | { fecha: string }
}

/** Apartados: la lista, el alta en tres pasos, el detalle y sus ventanas. */
export class ApartadosPage {
  // ----- Lista -----
  readonly titulo: Locator
  readonly nuevo: Locator
  readonly buscar: Locator
  readonly lista: Locator
  readonly filas: Locator
  readonly grupos: Locator
  readonly vacio: Locator
  // ----- Alta -----
  readonly paso: Locator
  readonly campoTitulo: Locator
  readonly campoDescripcion: Locator
  readonly campoPrecio: Locator
  readonly campoCliente: Locator
  readonly campoTelefono: Locator
  readonly siguiente: Locator
  readonly atras: Locator
  readonly registrar: Locator
  readonly resumen: Locator
  readonly campoFecha: Locator
  readonly referencia: Locator
  readonly teclado: TecladoMonto
  // ----- Detalle -----
  readonly folio: Locator
  readonly tituloDetalle: Locator
  readonly entrega: Locator
  readonly precioDetalle: Locator
  readonly dejado: Locator
  readonly saldo: Locator
  readonly abonos: Locator
  readonly produccion: Locator
  readonly entregarBoton: Locator
  readonly abonar: Locator
  readonly cambiarPrecio: Locator
  readonly cancelar: Locator
  readonly imprimir: Locator
  readonly impreso: Locator
  readonly errorImpresion: Locator
  readonly entregado: Locator
  readonly canceladoAviso: Locator
  readonly dialogo: Dialogo
  readonly entregarYTerminar: Locator
  // ----- Avisos en la tablet -----
  readonly invitacionAvisos: Locator
  readonly activarAvisos: Locator
  readonly avisosBloqueados: Locator

  constructor(private readonly page: Page) {
    const main = page.getByRole('main')
    this.titulo = main.getByRole('heading', { name: 'Apartados', exact: true })
    this.nuevo = page.getByTestId('nuevo-apartado')
    this.buscar = page.getByRole('searchbox', { name: 'Buscar apartado' })
    this.lista = page.getByTestId('apartados-lista')
    this.filas = page.getByTestId('apartado-fila')
    this.grupos = page.getByTestId('apartados-grupo')
    this.vacio = page.getByTestId('apartados-vacio')

    this.paso = page.getByTestId('apartado-paso')
    this.campoTitulo = page.getByTestId('apartado-titulo')
    this.campoDescripcion = page.getByTestId('apartado-descripcion')
    this.campoPrecio = page.getByTestId('apartado-precio')
    this.campoCliente = page.getByTestId('apartado-cliente')
    this.campoTelefono = page.getByTestId('apartado-telefono')
    this.siguiente = page.getByTestId('apartado-siguiente')
    this.atras = main.getByRole('button', { name: '← Atrás' })
    this.registrar = page.getByTestId('apartado-registrar')
    this.resumen = page.getByTestId('apartado-resumen')
    this.campoFecha = page.getByTestId('apartado-fecha')
    this.referencia = page.getByPlaceholder(/Referencia/)
    this.teclado = new TecladoMonto(main)

    this.folio = page.getByTestId('apartado-folio')
    this.tituloDetalle = page.getByTestId('apartado-titulo-detalle')
    this.entrega = page.getByTestId('apartado-entrega')
    this.precioDetalle = page.getByTestId('apartado-precio-detalle')
    this.dejado = page.getByTestId('apartado-dejado')
    this.saldo = page.getByTestId('apartado-saldo')
    this.abonos = page.getByTestId('apartado-abono')
    this.produccion = main.getByTestId('apartado-produccion')
    this.entregarBoton = page.getByTestId('apartado-entregar')
    this.abonar = page.getByTestId('apartado-abonar')
    this.cambiarPrecio = page.getByTestId('apartado-cambiar-precio')
    this.cancelar = page.getByTestId('apartado-cancelar')
    this.imprimir = page.getByTestId('apartado-imprimir')
    this.impreso = page.getByTestId('apartado-impreso')
    this.errorImpresion = page.getByTestId('apartado-error-impresion')
    this.entregado = page.getByTestId('apartado-entregado')
    this.canceladoAviso = page.getByTestId('apartado-cancelado')
    this.dialogo = new Dialogo(page)
    this.entregarYTerminar = main.getByRole('button', { name: 'Entregar y terminar' })
    this.invitacionAvisos = page.getByTestId('activar-avisos')
    this.activarAvisos = page.getByTestId('activar-avisos-boton')
    this.avisosBloqueados = page.getByTestId('avisos-bloqueados')
  }

  fila(folio: string): Locator {
    return this.filas.and(this.page.locator(`[data-folio="${folio}"]`))
  }

  vista(nombre: 'abiertos' | 'cerrados'): Locator {
    const texto = nombre === 'abiertos' ? /^Abiertos \(\d+\)$/ : /^Entregados y cancelados \(\d+\)$/
    return this.page.getByRole('radiogroup', { name: 'Qué apartados ver' }).getByRole('radio', { name: texto })
  }

  formaAnticipo(forma: FormaPago): Locator {
    return this.page.getByRole('radiogroup', { name: 'Forma de pago del anticipo' }).getByRole('radio', { name: forma })
  }

  formaAbono(forma: FormaPago): Locator {
    return this.dialogo.raiz.getByRole('radiogroup', { name: 'Forma de pago del abono' }).getByRole('radio', { name: forma })
  }

  atajoFecha(texto: Entrega | 'Elegir…'): Locator {
    return this.page.getByRole('radiogroup', { name: 'Fecha de entrega' }).getByRole('radio', { name: texto })
  }

  /** Paso 1: el pedido. */
  async llenarPedido(d: Pick<DatosApartado, 'titulo' | 'descripcion' | 'precio'>): Promise<void> {
    await this.campoTitulo.fill(d.titulo)
    if (d.descripcion) await this.campoDescripcion.fill(d.descripcion)
    if (d.precio !== undefined) await this.campoPrecio.fill(String(d.precio))
  }

  /** Paso 2: el cliente. */
  async llenarCliente(d: Pick<DatosApartado, 'cliente' | 'telefono'>): Promise<void> {
    await this.campoCliente.fill(d.cliente)
    if (d.telefono) await this.campoTelefono.fill(d.telefono)
  }

  /** Paso 3: anticipo y fecha (no registra). */
  async llenarAnticipo(d: Pick<DatosApartado, 'anticipo' | 'entrega'>): Promise<void> {
    await this.formaAnticipo(d.anticipo.forma).click()
    await this.teclado.teclear(d.anticipo.monto)
    if (d.anticipo.referencia && d.anticipo.forma !== 'Efectivo') await this.referencia.fill(d.anticipo.referencia)
    if (typeof d.entrega === 'string') await this.atajoFecha(d.entrega).click()
    else {
      await this.atajoFecha('Elegir…').click()
      await this.campoFecha.fill(d.entrega.fecha)
    }
  }

  /** Las tres pantallas del alta y «Registrar apartado»; termina en el detalle. */
  async crear(d: DatosApartado): Promise<void> {
    await this.nuevo.click()
    await expect(this.paso).toHaveText('Paso 1 de 3')
    await this.llenarPedido(d)
    await this.siguiente.click()
    await expect(this.paso).toHaveText('Paso 2 de 3')
    await this.llenarCliente(d)
    await this.siguiente.click()
    await expect(this.paso).toHaveText('Paso 3 de 3')
    await this.llenarAnticipo(d)
    await this.registrar.click()
    await expect(this.folio).toBeVisible()
  }

  /** Abre un apartado de la lista por su folio. */
  async abrir(folio: string): Promise<void> {
    await this.fila(folio).click()
    await expect(this.folio).toContainText(folio)
  }
}
