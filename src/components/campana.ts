import type { Locator, Page } from '@playwright/test'

/** Campana de entregas urgentes de apartados, en la esquina del encabezado. */
export class Campana {
  readonly boton: Locator
  /** El número sobre la campana; no existe si no hay entregas urgentes. */
  readonly numero: Locator
  readonly menu: Locator
  /** Un renglón por apartado urgente: título y fecha de entrega. */
  readonly renglones: Locator
  readonly sinUrgentes: Locator

  constructor(page: Page) {
    this.boton = page.getByTestId('campana-apartados')
    this.numero = page.getByTestId('campana-numero')
    this.menu = page.getByTestId('menu-entregas')
    this.renglones = page.getByTestId('entrega-urgente')
    this.sinUrgentes = page.getByTestId('sin-entregas-urgentes')
  }

  async abrir(): Promise<void> {
    await this.boton.click()
    await this.menu.waitFor()
  }

  /** Títulos de los renglones, de arriba abajo. */
  async titulos(): Promise<string[]> {
    return this.renglones.locator('span:first-child').allInnerTexts()
  }
}
