import type { Page } from '@playwright/test'
import { NOMBRE_BASE_DE_DATOS } from '@/constants'

export interface ApartadoSembrado {
  titulo: string
  /** Días de hoy a la entrega (negativo = ya venció). */
  dias: number
  estado?: 'abierto' | 'entregado' | 'cancelado'
}

/**
 * Deja apartados directo en la base local de la tablet (para fechas que la
 * pantalla de alta no permite, como una entrega vencida) y recarga la app.
 * Solo prepara datos de prueba en el navegador de la prueba: no toca la hoja.
 * Si la prueba usa un reloj simulado, instálalo antes: las fechas salen de él.
 */
export async function sembrarApartados(page: Page, apartados: ApartadoSembrado[]): Promise<void> {
  await page.evaluate(
    async ({ base, apartados }) => {
      const db: IDBDatabase = await new Promise((ok, mal) => {
        const r = indexedDB.open(base)
        r.onsuccess = () => ok(r.result)
        r.onerror = () => mal(r.error)
      })
      const tx = db.transaction('apartados', 'readwrite')
      const tabla = tx.objectStore('apartados')
      apartados.forEach((a, i) => {
        const f = new Date()
        f.setDate(f.getDate() + a.dias)
        tabla.put({
          id: `sembrado-${i + 1}`,
          folio: 900 + i,
          creadoEn: Date.now(),
          cajaId: 'sembrada',
          titulo: a.titulo,
          cliente: 'Cliente de prueba',
          fechaEntrega: new Date(f.getFullYear(), f.getMonth(), f.getDate(), 12).getTime(),
          estado: a.estado ?? 'abierto',
          sincronizado: 1, // ya "subido": no se manda nada a la hoja
        })
      })
      await new Promise((ok) => (tx.oncomplete = ok))
      db.close()
    },
    { base: NOMBRE_BASE_DE_DATOS, apartados },
  )
  await page.reload()
}
