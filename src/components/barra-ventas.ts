import type { Locator, Page } from '@playwright/test'
import { Dialogo } from './dialogo'

/** Pestañas de las ventas abiertas («Venta 1», «Venta 2»…), arriba de Vender y Cobrar. */
export class BarraVentas {
  readonly raiz: Locator
  readonly pestanas: Locator
  readonly otra: Locator
  readonly dialogo: Dialogo

  constructor(page: Page) {
    this.raiz = page.getByRole('tablist', { name: 'Ventas abiertas' })
    this.pestanas = this.raiz.getByRole('tab')
    this.otra = this.raiz.getByRole('button', { name: 'Abrir otra venta' })
    this.dialogo = new Dialogo(page)
  }

  pestana(numero: number): Locator {
    return this.pestanas.filter({ hasText: new RegExp(`^Venta ${numero}(?!\\d)`) })
  }

  cerrar(numero: number): Locator {
    return this.raiz.getByRole('button', { name: `Cerrar Venta ${numero}` })
  }
}
