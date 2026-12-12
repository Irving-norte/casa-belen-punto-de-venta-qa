import { randomUUID } from 'node:crypto'
import { aCentavos } from '@/utils/dinero'

/**
 * Registros con la forma exacta en que la tablet los sube a la hoja
 * (dinero en centavos). Para probar el Apps Script sin pasar por la app.
 */

export interface LineaRegistro {
  productoId: string
  nombre: string
  categoriaId: string
  cantidad: number
  /** Pesos */
  precio: number
  variante?: string
  /** Precio capturado por el vendedor (producto variable) y confirmado fuera de su rango. */
  fueraDeRango?: boolean
}

export interface VentaRegistro {
  id: string
  folio: number
  cajaId: string
  creadaEn: number
  tipoCliente: 'general' | 'alumno'
  lineas: {
    productoId: string
    nombre: string
    categoriaId: string
    variante?: string
    cantidad: number
    precioUnitario: number
    precioCapturado: boolean
    fueraDeRango?: boolean
  }[]
  total: number
  pagos: { forma: FormaRegistro; monto: number; referencia?: string }[]
  cambio: number
  /** Solo en la venta de una entrega: el apartado cuyo anticipo se aplica. */
  apartadoId?: string
}

export type FormaRegistro = 'efectivo' | 'tarjeta' | 'transferencia' | 'anticipo'

export const CAJA_DE_PRUEBA = 'caja-prueba-1'
/** 2026-11-19 11:00 hora de la tienda. */
export const MOMENTO_DE_PRUEBA = Date.UTC(2026, 10, 19, 17, 0, 0)

export function ventaRegistro(datos: {
  folio: number
  lineas: LineaRegistro[]
  pagos?: { forma: FormaRegistro; monto: number; referencia?: string }[]
  tipoCliente?: 'general' | 'alumno'
  cambio?: number
  cajaId?: string
  apartadoId?: string
}): VentaRegistro {
  const lineas = datos.lineas.map((l) => ({
    productoId: l.productoId,
    nombre: l.nombre,
    categoriaId: l.categoriaId,
    ...(l.variante ? { variante: l.variante } : {}),
    cantidad: l.cantidad,
    precioUnitario: aCentavos(l.precio),
    precioCapturado: !!l.fueraDeRango,
    ...(l.fueraDeRango ? { fueraDeRango: true } : {}),
  }))
  const total = lineas.reduce((s, l) => s + l.precioUnitario * l.cantidad, 0)
  const pagos = (datos.pagos ?? [{ forma: 'efectivo' as const, monto: total / 100 }]).map((p) => ({
    forma: p.forma,
    monto: aCentavos(p.monto),
    ...(p.referencia ? { referencia: p.referencia } : {}),
  }))
  return {
    id: randomUUID(),
    folio: datos.folio,
    cajaId: datos.cajaId ?? CAJA_DE_PRUEBA,
    creadaEn: MOMENTO_DE_PRUEBA + datos.folio * 60_000,
    tipoCliente: datos.tipoCliente ?? 'general',
    lineas,
    total,
    pagos,
    cambio: aCentavos(datos.cambio ?? 0),
    ...(datos.apartadoId ? { apartadoId: datos.apartadoId } : {}),
  }
}

export interface ApartadoRegistro {
  id: string
  folio: number
  cajaId: string
  creadoEn: number
  titulo: string
  descripcion?: string
  cliente: string
  telefono?: string
  /** Centavos */
  precioAcordado?: number
  fechaEntrega: number
  estado: 'abierto' | 'entregado' | 'cancelado'
  ventaId?: string
  entregadoEn?: number
  motivoCancelacion?: string
}

/** Un apartado como lo sube la tablet (precio en pesos). Entrega 3 días después del momento de prueba. */
export function apartadoRegistro(datos: {
  folio: number
  titulo: string
  cliente: string
  telefono?: string
  descripcion?: string
  precio?: number
  estado?: ApartadoRegistro['estado']
  ventaId?: string
  motivoCancelacion?: string
  cajaId?: string
}): ApartadoRegistro {
  const estado = datos.estado ?? 'abierto'
  return {
    id: randomUUID(),
    folio: datos.folio,
    cajaId: datos.cajaId ?? CAJA_DE_PRUEBA,
    creadoEn: MOMENTO_DE_PRUEBA + datos.folio * 60_000,
    titulo: datos.titulo,
    ...(datos.descripcion ? { descripcion: datos.descripcion } : {}),
    cliente: datos.cliente,
    ...(datos.telefono ? { telefono: datos.telefono } : {}),
    ...(datos.precio ? { precioAcordado: aCentavos(datos.precio) } : {}),
    fechaEntrega: MOMENTO_DE_PRUEBA + 3 * 24 * 3_600_000,
    estado,
    ...(estado === 'entregado' ? { ventaId: datos.ventaId, entregadoEn: MOMENTO_DE_PRUEBA + 2 * 3_600_000 } : {}),
    ...(estado === 'cancelado' ? { motivoCancelacion: datos.motivoCancelacion ?? 'El cliente ya no lo quiere' } : {}),
  }
}

export function abonoRegistro(apartadoId: string, forma: Exclude<FormaRegistro, 'anticipo'>, monto: number, referencia?: string) {
  return {
    id: randomUUID(),
    apartadoId,
    cajaId: CAJA_DE_PRUEBA,
    creadoEn: MOMENTO_DE_PRUEBA + 5 * 60_000,
    forma,
    monto: aCentavos(monto),
    ...(referencia ? { referencia } : {}),
  }
}

export function gastoRegistro(concepto: string, monto: number, nota?: string) {
  return {
    id: randomUUID(),
    cajaId: CAJA_DE_PRUEBA,
    creadoEn: MOMENTO_DE_PRUEBA + 30 * 60_000,
    concepto,
    monto: aCentavos(monto),
    ...(nota ? { nota } : {}),
  }
}

/** Caja cerrada con su corte (montos en pesos). Abre y cierra el día de MOMENTO_DE_PRUEBA, salvo que se diga otra cosa. */
export function cajaCerradaRegistro(corte: {
  fondo: number
  ventas: number
  efectivo: number
  tarjeta: number
  transferencia: number
  gastos: number
  contado: number
  id?: string
  abiertaEn?: number
  cerradaEn?: number
  /** Apartados (pesos): anticipos recibidos por forma, anticipo aplicado a ventas y anticipos retenidos. */
  anticipos?: { efectivo?: number; tarjeta?: number; transferencia?: number; aplicado?: number; retenidos?: number }
}) {
  const a = corte.anticipos ?? {}
  const esperado = corte.fondo + corte.efectivo + (a.efectivo ?? 0) - corte.gastos
  return {
    id: corte.id ?? CAJA_DE_PRUEBA,
    abiertaEn: corte.abiertaEn ?? MOMENTO_DE_PRUEBA,
    cerradaEn: corte.cerradaEn ?? MOMENTO_DE_PRUEBA + 8 * 3_600_000,
    fondoInicial: aCentavos(corte.fondo),
    corte: {
      numeroVentas: corte.ventas,
      ventasEfectivo: aCentavos(corte.efectivo),
      ventasTarjeta: aCentavos(corte.tarjeta),
      ventasTransferencia: aCentavos(corte.transferencia),
      totalVentas: aCentavos(corte.efectivo + corte.tarjeta + corte.transferencia + (a.aplicado ?? 0)),
      gastos: aCentavos(corte.gastos),
      efectivoEsperado: aCentavos(esperado),
      efectivoContado: aCentavos(corte.contado),
      diferencia: aCentavos(corte.contado - esperado),
      ...(corte.anticipos
        ? {
            anticiposEfectivo: aCentavos(a.efectivo ?? 0),
            anticiposTarjeta: aCentavos(a.tarjeta ?? 0),
            anticiposTransferencia: aCentavos(a.transferencia ?? 0),
            anticipoAplicado: aCentavos(a.aplicado ?? 0),
            anticiposRetenidos: aCentavos(a.retenidos ?? 0),
          }
        : {}),
    },
  }
}
