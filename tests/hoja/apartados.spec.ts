import { expect, test } from '@playwright/test'
import {
  abonoRegistro,
  apartadoRegistro,
  cajaCerradaRegistro,
  ventaRegistro,
  type LineaRegistro,
} from '@/factories/registros-hoja'
import { HojaSimulada, hayAppsScript, type RespuestaHoja } from '@/utils/hoja-simulada'

/**
 * HS (apartados) — El Apps Script con el protocolo 2: apartados con anticipo,
 * abonos, la venta de la entrega, la producción que escribe la dueña y el
 * corte/reporte con anticipos. Sin navegador ni Google (hoja simulada).
 */

const TELEFONO = '5512345678'
const MECHERO: LineaRegistro = {
  productoId: 'complementos-mechero', nombre: 'Mechero', categoriaId: 'complementos', cantidad: 1, precio: 85,
}
/** La línea de la venta de una entrega: un «Pedido», no un producto de la tienda. */
function lineaPedido(folioTexto: string, titulo: string, precio: number): LineaRegistro {
  return { productoId: 'apartado:id', nombre: `Pedido ${folioTexto}: ${titulo}`, categoriaId: 'apartados', cantidad: 1, precio }
}

function hojaLista(version = 2) {
  const hoja = new HojaSimulada()
  hoja.preparar('qa')
  const { clave } = hoja.vincular('qa')
  const pedir = (datos?: unknown, extra: Record<string, unknown> = {}) =>
    hoja.llamar<RespuestaHoja>({ version, clave, entorno: 'qa', accion: 'sincronizar', datos, ...extra })
  return { hoja, clave, pedir }
}

/** Todo lo escrito en una pestaña, como texto. */
function textoDe(hoja: HojaSimulada, nombre: string): string {
  const p = hoja.libro.getSheetByName(nombre)!
  const n = p.getLastRow()
  return n === 0 ? '' : JSON.stringify(p.getRange(1, 1, n, 26).getValues())
}

test.describe('Hoja · Apartados (protocolo 2)', () => {
  test.skip(!hayAppsScript(), 'Falta el Apps Script de la app: npm run sitio:local o QA_APPS_SCRIPT=<carpeta>')

  test('HS-35 Un apartado con su anticipo llega a su pestaña, sin duplicarse, y el teléfono no sale de ahí', () => {
    const { hoja, pedir } = hojaLista()
    const apartado = apartadoRegistro({
      folio: 1, titulo: 'Cirio de boda', cliente: 'Ana López', telefono: TELEFONO, descripcion: 'Cirio blanco con listón', precio: 800,
    })
    const abono = abonoRegistro(apartado.id, 'efectivo', 300)

    const r = pedir({ apartados: [apartado], abonos: [abono] })

    expect(r.ok, r.mensaje).toBe(true)
    expect(r.version).toBe(2)
    expect(r.aceptados).toMatchObject({ apartados: [apartado.id], abonos: [abono.id] })
    expect(r.rechazados).toEqual([])
    expect(r.apartados).toEqual({ [apartado.id]: '' })
    expect(hoja.renglones('Apartados')).toEqual([
      expect.objectContaining({
        ID: apartado.id, Folio: 'A-0001', Título: 'Cirio de boda', Descripción: 'Cirio blanco con listón',
        Cliente: 'Ana López', Teléfono: TELEFONO, 'Precio acordado': 800, Anticipos: 300, Saldo: 500,
        Estado: 'Abierto', Producción: '', Notas: '',
      }),
    ])
    expect(hoja.renglones('Abonos de apartados')).toEqual([
      expect.objectContaining({ ID: abono.id, Apartado: apartado.id, Folio: 'A-0001', Forma: 'Efectivo', Monto: 300 }),
    ])

    // Subir lo mismo otra vez no duplica nada.
    pedir({ apartados: [apartado], abonos: [abono] })
    expect(hoja.renglones('Apartados')).toHaveLength(1)
    expect(hoja.renglones('Abonos de apartados')).toHaveLength(1)

    // El teléfono vive solo en Apartados.
    for (const p of hoja.libro.getSheets().map((x) => x.getName())) {
      if (p === 'Apartados') continue
      expect(textoDe(hoja, p), `El teléfono apareció en «${p}»`).not.toContain(TELEFONO)
    }
  })

  test('HS-36 Producción y Notas son de la dueña: llegan a la tablet y no se pisan al actualizar el apartado', () => {
    const { hoja, pedir } = hojaLista()
    const apartado = apartadoRegistro({ folio: 1, titulo: 'Velas de regalo', cliente: 'Luis', precio: 400 })
    pedir({ apartados: [apartado], abonos: [abonoRegistro(apartado.id, 'tarjeta', 100, '4321')] })

    hoja.editarCelda('Apartados', 'R2', 'En producción')
    hoja.editarCelda('Apartados', 'S2', 'Pedir más cera')
    expect(pedir({}).apartados).toEqual({ [apartado.id]: 'en-produccion' })

    // La tablet cambia la fecha y el precio y suma otro abono: lo de la dueña se queda.
    const cambiado = { ...apartado, precioAcordado: 50_000, fechaEntrega: apartado.fechaEntrega + 86_400_000 }
    const r = pedir({ apartados: [cambiado], abonos: [abonoRegistro(apartado.id, 'efectivo', 150)] })
    expect(r.ok, r.mensaje).toBe(true)
    expect(hoja.renglones('Apartados')).toEqual([
      expect.objectContaining({
        'Precio acordado': 500, Anticipos: 250, Saldo: 250, Producción: 'En producción', Notas: 'Pedir más cera',
      }),
    ])

    hoja.editarCelda('Apartados', 'R2', 'Listo')
    expect(pedir({}).apartados).toEqual({ [apartado.id]: 'listo' })
  })

  test('HS-37 La entrega es una venta con anticipo aplicado: no mueve existencias y el corte y el reporte lo muestran', () => {
    const { hoja, pedir } = hojaLista()
    hoja.capturar('complementos-mechero', { conteo: 5 })
    hoja.registrarEntradasYConteos()
    const apartado = apartadoRegistro({ folio: 7, titulo: 'Cirio de boda', cliente: 'Ana', telefono: TELEFONO, precio: 800 })
    pedir({ apartados: [apartado], abonos: [abonoRegistro(apartado.id, 'efectivo', 300)] })

    // Entrega: $300 del anticipo + $500 en efectivo. Además se vende un mechero.
    const entrega = ventaRegistro({
      folio: 1, apartadoId: apartado.id, lineas: [lineaPedido('A-0007', 'Cirio de boda', 800)],
      pagos: [{ forma: 'anticipo', monto: 300 }, { forma: 'efectivo', monto: 500 }],
    })
    const mostrador = ventaRegistro({ folio: 2, lineas: [MECHERO] })
    const entregado = { ...apartado, estado: 'entregado' as const, ventaId: entrega.id, entregadoEn: apartado.creadoEn + 3_600_000 }
    const caja = cajaCerradaRegistro({
      fondo: 500, ventas: 2, efectivo: 585, tarjeta: 0, transferencia: 0, gastos: 0, contado: 1385,
      anticipos: { efectivo: 300, aplicado: 300 },
    })

    const r = pedir({ ventas: [entrega, mostrador], apartados: [entregado], cajas: [caja] })

    expect(r.ok, r.mensaje).toBe(true)
    expect(r.rechazados).toEqual([])
    expect(hoja.renglones('Ventas')).toEqual([
      expect.objectContaining({ Folio: 1, Total: 800, Efectivo: 500, Tarjeta: 0, 'Anticipo aplicado': 300 }),
      expect.objectContaining({ Folio: 2, Total: 85, Efectivo: 85, 'Anticipo aplicado': 0 }),
    ])
    expect(hoja.renglones('Pagos').filter((p) => p.Folio === 1).map((p) => [p.Forma, p.Monto])).toEqual([
      ['Anticipo', 300],
      ['Efectivo', 500],
    ])
    expect(hoja.renglones('Detalle de ventas').find((d) => d.Folio === 1)).toMatchObject({
      Producto: 'Pedido A-0007: Cirio de boda', Subtotal: 800,
    })
    // Solo el mechero mueve existencias: la línea «Pedido» no deja un movimiento fantasma.
    expect(hoja.renglones('Movimientos').filter((m) => m.Tipo === 'Venta').map((m) => [m.Artículo, m.Cantidad])).toEqual([
      ['Mechero', -1],
    ])
    expect(hoja.existencia('complementos-mechero')).toBe(4)
    expect(hoja.renglones('Apartados')).toEqual([
      expect.objectContaining({ Estado: 'Entregado', Venta: 1, Anticipos: 300, Saldo: 500 }),
    ])
    expect(hoja.renglones('Cortes')).toEqual([
      expect.objectContaining({
        'Total vendido': 885, 'Anticipos efectivo': 300, 'Anticipos tarjeta': 0, 'Anticipos transferencia': 0,
        'Anticipo aplicado': 300, 'Anticipos retenidos': 0, 'Efectivo esperado': 1385, Diferencia: 0,
      }),
    ])

    const texto = hoja.correos[0]!.texto.split('\n')
    expect(hoja.correos[0]!.asunto).toBe('[PRUEBAS] Corte 19 nov · $885 · Diferencia $0')
    expect(texto).toContain('Anticipo aplicado (de apartados): $300')
    expect(texto).toContain('APARTADOS')
    expect(texto).toContain('Anticipos recibidos hoy: $300')
    expect(texto).toContain('  Efectivo: $300')
    expect(texto).toContain('+ Anticipos en efectivo: $300')
    expect(texto).toContain('Efectivo esperado: $1,385')
    expect(hoja.correos[0]!.texto).not.toContain(TELEFONO)
    expect(hoja.correos[0]!.html).toContain('Anticipo aplicado')
  })

  test('HS-38 Un apartado cancelado conserva su anticipo y el corte lo muestra como retenido', () => {
    const { hoja, pedir } = hojaLista()
    const apartado = apartadoRegistro({ folio: 3, titulo: 'Velas escamadas', cliente: 'Marta', precio: 600 })
    pedir({ apartados: [apartado], abonos: [abonoRegistro(apartado.id, 'transferencia', 200, 'SPEI 77')] })
    hoja.editarCelda('Apartados', 'R2', 'En producción')

    const cancelado = { ...apartado, estado: 'cancelado' as const, motivoCancelacion: 'Cambió de opinión' }
    const caja = cajaCerradaRegistro({
      fondo: 500, ventas: 0, efectivo: 0, tarjeta: 0, transferencia: 0, gastos: 0, contado: 500,
      anticipos: { transferencia: 200, retenidos: 200 },
    })
    const r = pedir({ apartados: [cancelado], cajas: [caja] })

    expect(r.ok, r.mensaje).toBe(true)
    expect(hoja.renglones('Apartados')).toEqual([
      expect.objectContaining({
        Estado: 'Cancelado', 'Motivo de cancelación': 'Cambió de opinión', Anticipos: 200, Saldo: 400,
        Producción: 'En producción',
      }),
    ])
    // Un apartado cerrado ya no se manda a la tablet.
    expect(r.apartados).toEqual({})
    const texto = hoja.correos[0]!.texto.split('\n')
    expect(texto).toContain('Anticipos recibidos hoy: $200')
    expect(texto).toContain('  Transferencia: $200')
    expect(texto).toContain('Anticipos retenidos (apartados cancelados): $200')
    expect(texto).not.toContain('+ Anticipos en efectivo: $0')
  })

  test('HS-39 Lo inválido se rechaza con su motivo y lo bueno entra', () => {
    const { hoja, pedir } = hojaLista()
    const bueno = apartadoRegistro({ folio: 1, titulo: 'Pedido bueno', cliente: 'Rosa' })
    const sinTitulo = { ...apartadoRegistro({ folio: 2, titulo: 'x', cliente: 'Rosa' }), titulo: ' ' }
    const sinCliente = { ...apartadoRegistro({ folio: 3, titulo: 'Sin cliente', cliente: 'x' }), cliente: '' }
    const folioMalo = { ...apartadoRegistro({ folio: 4, titulo: 'Folio', cliente: 'Rosa' }), folio: 0 }
    const precioMalo = { ...apartadoRegistro({ folio: 5, titulo: 'Precio', cliente: 'Rosa' }), precioAcordado: -5 }
    const entregaSinVenta = apartadoRegistro({ folio: 6, titulo: 'Entrega', cliente: 'Rosa', estado: 'entregado', ventaId: 'no-existe' })
    const sinMotivo = { ...apartadoRegistro({ folio: 7, titulo: 'Cancelado', cliente: 'Rosa', estado: 'cancelado' }), motivoCancelacion: '' }
    const abonoBueno = abonoRegistro(bueno.id, 'efectivo', 100)
    const abonoHuerfano = abonoRegistro('apartado-desconocido', 'efectivo', 100)
    const abonoAnticipo = { ...abonoRegistro(bueno.id, 'efectivo', 100), forma: 'anticipo' }
    const abonoCero = { ...abonoRegistro(bueno.id, 'efectivo', 100), monto: 0 }
    const ventaSinApartado = ventaRegistro({
      folio: 1, lineas: [lineaPedido('A-0001', 'x', 100)], pagos: [{ forma: 'anticipo', monto: 100 }],
    })

    const r = pedir({
      apartados: [bueno, sinTitulo, sinCliente, folioMalo, precioMalo, entregaSinVenta, sinMotivo],
      abonos: [abonoBueno, abonoHuerfano, abonoAnticipo, abonoCero],
      ventas: [ventaSinApartado],
    })

    expect(r.ok, r.mensaje).toBe(true)
    expect(r.aceptados).toMatchObject({ apartados: [bueno.id], abonos: [abonoBueno.id], ventas: [] })
    expect(r.rechazados!.map((x) => `${x.tipo}: ${x.motivo}`).sort()).toEqual(
      [
        'abono: el apartado todavía no llega a la hoja',
        'abono: forma de pago inválida',
        'abono: monto inválido',
        'apartado: apartado sin cliente',
        'apartado: apartado sin título',
        'apartado: cancelación sin motivo',
        'apartado: folio inválido',
        'apartado: la venta de la entrega todavía no llega a la hoja',
        'apartado: precio acordado inválido',
        'venta: un pago con anticipo necesita su apartado',
      ].sort(),
    )
    expect(hoja.renglones('Apartados')).toHaveLength(1)
    expect(hoja.renglones('Abonos de apartados')).toHaveLength(1)
    expect(hoja.renglones('Ventas')).toHaveLength(0)
  })

  test('HS-40 La app anterior (protocolo 1) sigue sincronizando igual con el script nuevo', () => {
    const { hoja, pedir } = hojaLista(1)
    const venta = ventaRegistro({ folio: 1, lineas: [MECHERO] })
    const caja = cajaCerradaRegistro({ fondo: 500, ventas: 1, efectivo: 85, tarjeta: 0, transferencia: 0, gastos: 0, contado: 585 })
    // Aunque mande apartados por error, el protocolo 1 no los conoce: ni se guardan ni se contestan.
    const r = pedir({ ventas: [venta], cajas: [caja], apartados: [apartadoRegistro({ folio: 1, titulo: 'x', cliente: 'y' })] })

    expect(r.ok, r.mensaje).toBe(true)
    expect(r.version).toBe(1)
    expect(r.aceptados).toEqual({ ventas: [venta.id], gastos: [], cajas: [caja.id] })
    expect(r.apartados).toBeUndefined()
    expect(r.rechazados).toEqual([])
    expect(hoja.renglones('Ventas')).toEqual([expect.objectContaining({ Folio: 1, Total: 85, 'Anticipo aplicado': 0 })])
    expect(hoja.renglones('Cortes')).toEqual([expect.objectContaining({ 'Anticipos efectivo': 0, 'Anticipo aplicado': 0 })])
    expect(hoja.renglones('Apartados')).toHaveLength(0)
    expect(hoja.correos[0]!.texto).not.toContain('APARTADOS')

    // Un error también contesta con la versión de quien preguntó.
    const mala = hoja.llamar<RespuestaHoja>({ version: 1, clave: 'otra', entorno: 'qa', accion: 'estado' })
    expect(mala).toMatchObject({ ok: false, error: 'clave', version: 1 })
    expect(hoja.llamar<RespuestaHoja>({ version: 2, clave: 'otra', entorno: 'qa', accion: 'estado' })).toMatchObject({
      ok: false, error: 'clave', version: 2,
    })
  })

  test('HS-41 Una hoja preparada antes de los apartados recibe sus pestañas y columnas sola, sin perder nada', () => {
    const { hoja, pedir } = hojaLista()
    const venta = ventaRegistro({ folio: 1, lineas: [MECHERO] })
    pedir({ ventas: [venta] })

    // Se deja la hoja como estaba antes: sin las dos pestañas y sin las columnas nuevas.
    for (const nombre of ['Apartados', 'Abonos de apartados']) {
      hoja.libro.deleteSheet(hoja.libro.getSheetByName(nombre)!)
    }
    hoja.libro.getSheetByName('Ventas')!.getRange('M1').setValues([['']])
    hoja.libro.getSheetByName('Cortes')!.getRange('P1:T1').setValues([['', '', '', '', '']])
    expect(Object.keys(hoja.renglones('Ventas')[0]!)).not.toContain('Anticipo aplicado')

    const apartado = apartadoRegistro({ folio: 1, titulo: 'Pedido', cliente: 'Eva', precio: 200 })
    const r = pedir({ apartados: [apartado], abonos: [abonoRegistro(apartado.id, 'efectivo', 50)] })

    expect(r.ok, r.mensaje).toBe(true)
    expect(hoja.libro.getSheets().map((p) => p.getName())).toEqual(
      expect.arrayContaining(['Apartados', 'Abonos de apartados']),
    )
    expect(Object.keys(hoja.renglones('Ventas')[0]!)).toContain('Anticipo aplicado')
    expect(hoja.renglones('Ventas')).toEqual([expect.objectContaining({ Folio: 1, Total: 85 })])
    expect(hoja.renglones('Apartados')).toEqual([expect.objectContaining({ Folio: 'A-0001', Anticipos: 50, Saldo: 150 })])
    // Producción y Notas: libres para la dueña; el resto, con advertencia al editar.
    const protegida = hoja.libro.getSheetByName('Abonos de apartados')!.getProtections('SHEET')
    expect(protegida).toHaveLength(1)
  })
})
