import { expect, type Locator, type Page } from '@playwright/test'
import { Dialogo, TecladoMonto } from '@/components'

export class AperturaPage {
  readonly titulo: Locator
  readonly teclado: TecladoMonto
  readonly abrir: Locator
  readonly error: Locator
  readonly ultimoCorte: Locator
  /** Parte baja de «Último corte»: el reporte por correo. */
  readonly reporte: Locator
  readonly reporteEstado: Locator
  readonly reporteError: Locator
  readonly dialogo: Dialogo

  constructor(page: Page) {
    const main = page.getByRole('main')
    this.titulo = main.getByRole('heading', { name: 'Abrir caja' })
    this.teclado = new TecladoMonto(main)
    this.abrir = main.getByRole('button', { name: 'Abrir caja', exact: true })
    this.error = main.getByRole('alert')
    this.ultimoCorte = page.getByTestId('ultimo-corte')
    this.reporte = this.ultimoCorte.getByTestId('reporte-corte')
    this.reporteEstado = this.reporte.getByTestId('reporte-estado')
    this.reporteError = this.reporte.getByTestId('reporte-error')
    this.dialogo = new Dialogo(page)
  }

  /** Botón del reporte («Enviar reporte», «Reenviar», «Enviando…»). */
  botonReporte(nombre?: string): Locator {
    return nombre ? this.reporte.getByRole('button', { name: nombre, exact: true }) : this.reporte.getByRole('button')
  }

  /** Dato del último corte (mismos identificadores que la pantalla Corte). */
  valorUltimoCorte(testId: string): Locator {
    return this.ultimoCorte.getByTestId(testId)
  }

  async abrirCaja(fondo: number): Promise<void> {
    await expect(this.titulo).toBeVisible()
    await this.teclado.teclear(fondo)
    await this.abrir.click()
  }
}
