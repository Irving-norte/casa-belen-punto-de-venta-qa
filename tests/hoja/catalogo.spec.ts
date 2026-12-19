import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { ventaRegistro, type LineaRegistro } from '@/factories/registros-hoja'
import { CATALOGO_INICIAL } from '@/constants'
import { HojaSimulada, hayAppsScript, type RespuestaHoja } from '@/utils/hoja-simulada'

/**
 * HS (catálogo) — El Apps Script con el protocolo 3: la tablet, con internet,
 * agrega y edita productos, cuenta las existencias de la tienda y cambia sus
 * Mínimos. Sin navegador ni Google (hoja simulada).
 */

const MECHERO: LineaRegistro = {
  productoId: 'complementos-mechero', nombre: 'Mechero', categoriaId: 'complementos', cantidad: 1, precio: 85,
}
const CLAVE_MECHERO = 'complementos-mechero'

const NUEVO = {
  nombre: 'Vela de cedro 4 oz',
  categoriaId: 'velas',
  precio: { tipo: 'fijo', centavos: 18000 },
  variantes: ['Chica', 'Grande'],
  activo: true,
}
const ID_NUEVO = 'velas-vela-de-cedro-4-oz'

function hojaLista() {
  const hoja = new HojaSimulada()
  hoja.preparar('qa')
  const { clave } = hoja.vincular('qa')
  const pedir = (accion: string, datos?: unknown, version = 3) =>
    hoja.llamar<RespuestaHoja>({ version, clave, entorno: 'qa', accion, datos })
  return { hoja, pedir }
}

/** Número de renglón (en la hoja) de un producto. */
function filaDe(hoja: HojaSimulada, id: string): number {
  return hoja.renglones('Productos').findIndex((r) => r.ID === id) + 2
}

test.describe('Hoja · Catálogo desde la app (protocolo 3)', () => {
  test.skip(!hayAppsScript(), 'Falta el Apps Script de la app: npm run sitio:local o QA_APPS_SCRIPT=<carpeta>')

  test('HS-42 «catalogo» manda todos los productos (también inactivos y con error); la app de protocolo 2 no puede usar estas acciones', () => {
    const { hoja, pedir } = hojaLista()
    hoja.editarProducto(CLAVE_MECHERO, 'Activo', 'No')
    hoja.editarProducto('aromas-30-vainilla', 'Precio General', '')

    const r = pedir('catalogo')

    expect(r.ok, r.mensaje).toBe(true)
    expect(r.version).toBe(3)
    expect(r.categorias).toHaveLength(CATALOGO_INICIAL.categorias)
    expect(r.productos).toHaveLength(CATALOGO_INICIAL.productos)
    expect(r.productos!.find((p) => p.id === CLAVE_MECHERO)).toMatchObject({
      nombre: 'Mechero', categoriaId: 'complementos', activo: false, precio: { tipo: 'tarifas', general: 9500, alumno: 8500 },
    })
    const sinPrecio = r.productos!.find((p) => p.id === 'aromas-30-vainilla')!
    expect(sinPrecio.error).toMatch(/falta el Precio General/)
    expect(sinPrecio.precio).toBeUndefined()
    expect(r.productos!.every((p) => p.actualizado === null)).toBe(true)

    for (const accion of ['catalogo', 'producto', 'inventario', 'existencias']) {
      expect(pedir(accion, {}, 2), accion).toMatchObject({ ok: false, error: 'version', version: 2 })
    }
  })

  test('HS-43 Un producto nuevo llega a Productos con su ID, sello y variantes; estrena renglones «sin contar» en Existencias y la tablet lo recibe', () => {
    const { hoja, pedir } = hojaLista()
    const antes = hoja.renglones('Productos').length

    const r = pedir('producto', NUEVO)

    expect(r.ok, r.mensaje).toBe(true)
    expect(r.producto).toMatchObject({
      id: ID_NUEVO, nombre: NUEVO.nombre, categoriaId: 'velas', activo: true, variantes: ['Chica', 'Grande'],
      precio: { tipo: 'fijo', centavos: 18000 }, articulo: '', descuenta: '',
    })
    expect(r.producto!.actualizado).toBeGreaterThan(Date.now() - 60_000)
    expect(r.existenciasNuevas).toBe(2)
    expect(r.productos).toHaveLength(antes + 1)

    const renglones = hoja.renglones('Productos')
    expect(renglones).toHaveLength(antes + 1)
    expect(renglones.at(-1)).toMatchObject({
      ID: ID_NUEVO, Categoría: 'Velas de punta', Nombre: NUEVO.nombre, 'Precio General': 180, 'Precio Alumno': '',
      'Precio mínimo': '', 'Precio máximo': '', Variantes: 'Chica, Grande', Artículo: '', Descuenta: '', Activo: 'Sí',
    })
    expect(renglones.at(-1)!.Actualizado).not.toBe('')

    const claves = hoja.renglones('Existencias').map((e) => e.Clave)
    expect(claves).toContain(`${ID_NUEVO} | Chica`)
    expect(claves).toContain(`${ID_NUEVO} | Grande`)
    expect(hoja.renglones('Existencias').find((e) => e.Clave === `${ID_NUEVO} | Chica`)).toMatchObject({ Unidad: 'pieza' })
    // Sin movimientos la hoja no sabe cuánto hay: la tablet no lo ve como 0.
    expect(Object.keys(hoja.existenciasDelScript())).not.toContain(`${ID_NUEVO} | Chica`)

    // La tablet lo recibe en la siguiente sincronización.
    const s = pedir('sincronizar', {})
    expect(s.catalogo!.productos.find((p) => p.id === ID_NUEVO)).toMatchObject({
      nombre: NUEVO.nombre, precio: { tipo: 'fijo', centavos: 18000 }, variantes: ['Chica', 'Grande'],
    })
  })

  test('HS-44 Un nombre repetido en la categoría se rechaza; el texto raro se guarda como texto, no como fórmula', () => {
    const { hoja, pedir } = hojaLista()
    expect(pedir('producto', NUEVO).ok).toBe(true)
    const antes = hoja.renglones('Productos').length

    const repetido = pedir('producto', { ...NUEVO, nombre: ' vela DE cedro 4 OZ ' })
    expect(repetido).toMatchObject({ ok: false, error: 'producto' })
    expect(repetido.mensaje).toMatch(/Ya existe/)
    expect(hoja.renglones('Productos')).toHaveLength(antes)

    // El mismo nombre en otra categoría sí se puede (el ID lleva la categoría).
    const otra = pedir('producto', { ...NUEVO, categoriaId: 'extras', variantes: [] })
    expect(otra.ok, otra.mensaje).toBe(true)
    expect(otra.producto!.id).toBe('extras-vela-de-cedro-4-oz')

    const formula = pedir('producto', { ...NUEVO, nombre: '=SUMA(1;1)', variantes: [] })
    expect(formula.ok, formula.mensaje).toBe(true)
    expect(hoja.renglones('Productos').at(-1)).toMatchObject({ Nombre: '=SUMA(1;1)' })
  })

  test('HS-45 Editar cambia nombre, precios (borra los que ya no aplican) y variantes sin cambiar el ID, y no toca Artículo ni Descuenta', () => {
    const { hoja, pedir } = hojaLista()
    const creado = pedir('producto', NUEVO).producto!
    hoja.editarProducto(ID_NUEVO, 'Descuenta', 2)
    const fila = () => hoja.renglones('Productos').find((r) => r.ID === ID_NUEVO)!
    let esperado = creado.actualizado

    // Tarifas + renombrar + variantes nuevas.
    let r = pedir('producto', {
      id: ID_NUEVO, nombre: 'Vela cedro 4 oz', categoriaId: 'velas', activo: true, esperado,
      precio: { tipo: 'tarifas', general: 20000, alumno: 15000 }, variantes: ['Chica', 'Mediana'],
    })
    expect(r.ok, r.mensaje).toBe(true)
    expect(r.producto).toMatchObject({
      id: ID_NUEVO, nombre: 'Vela cedro 4 oz', precio: { tipo: 'tarifas', general: 20000, alumno: 15000 },
      variantes: ['Chica', 'Mediana'], descuenta: '2',
    })
    expect(r.existenciasNuevas).toBe(1)
    expect(fila()).toMatchObject({
      Nombre: 'Vela cedro 4 oz', 'Precio General': 200, 'Precio Alumno': 150, 'Precio mínimo': '', 'Precio máximo': '',
      Variantes: 'Chica, Mediana', Descuenta: 2,
    })
    // La variante que se quitó conserva su renglón de Existencias (y lo que tenía contado).
    expect(hoja.renglones('Existencias').map((e) => e.Clave)).toEqual(
      expect.arrayContaining([`${ID_NUEVO} | Grande`, `${ID_NUEVO} | Mediana`]),
    )
    esperado = r.producto!.actualizado

    // Variable: se borran general y alumno.
    r = pedir('producto', {
      id: ID_NUEVO, nombre: 'Vela cedro 4 oz', categoriaId: 'velas', activo: true, esperado,
      precio: { tipo: 'variable', minimo: 10000, maximo: 30000 }, variantes: [],
    })
    expect(r.ok, r.mensaje).toBe(true)
    expect(r.producto).toMatchObject({ precio: { tipo: 'variable', minimo: 10000, maximo: 30000 }, variantes: [] })
    expect(fila()).toMatchObject({ 'Precio General': '', 'Precio Alumno': '', 'Precio mínimo': 100, 'Precio máximo': 300, Variantes: '' })
    esperado = r.producto!.actualizado

    // Fijo: solo el general.
    r = pedir('producto', {
      id: ID_NUEVO, nombre: 'Vela cedro 4 oz', categoriaId: 'velas', activo: true, esperado,
      precio: { tipo: 'fijo', centavos: 15050 }, variantes: [],
    })
    expect(r.ok, r.mensaje).toBe(true)
    expect(fila()).toMatchObject({ 'Precio General': 150.5, 'Precio Alumno': '', 'Precio mínimo': '', 'Precio máximo': '', Descuenta: 2 })
    expect(hoja.renglones('Productos').filter((p) => p.ID === ID_NUEVO)).toHaveLength(1)
  })

  test('HS-46 Lo inválido se rechaza con el motivo y no escribe nada (precios, categoría, nombre, variantes)', () => {
    const { hoja, pedir } = hojaLista()
    const base = { ...NUEVO, variantes: [] }
    const casos: [string, Record<string, unknown>, RegExp][] = [
      ['máximo menor que el mínimo', { precio: { tipo: 'variable', minimo: 10000, maximo: 5000 } },
        /El precio máximo \(\$50\) debe ser mayor que el mínimo \(\$100\)/],
      ['sin mínimo', { precio: { tipo: 'variable', maximo: 5000 } }, /Falta el precio mínimo/],
      ['alumno igual al general', { precio: { tipo: 'tarifas', general: 9000, alumno: 9000 } }, /igual al general/],
      ['sin alumno', { precio: { tipo: 'tarifas', general: 9000 } }, /Falta el precio alumno/],
      ['precio en cero', { precio: { tipo: 'fijo', centavos: 0 } }, /Falta el precio/],
      ['centavos con decimales', { precio: { tipo: 'fijo', centavos: 150.5 } }, /Falta el precio/],
      ['precio de otro tipo', { precio: { tipo: 'regalo' } }, /Tipo de precio desconocido/],
      ['sin precio', { precio: undefined }, /Falta el precio/],
      ['categoría que no existe', { categoriaId: 'no-existe' }, /categoría/],
      ['sin nombre', { nombre: '   ' }, /Falta el nombre/],
      ['nombre larguísimo', { nombre: 'x'.repeat(81) }, /demasiado largo/],
      ['variante con coma', { variantes: ['Azul, claro'] }, /no puede llevar coma/],
      ['variante repetida', { variantes: ['Chica', ' chica '] }, /repetida/],
      ['demasiadas variantes', { variantes: Array.from({ length: 31 }, (_, i) => `V${i}`) }, /Demasiadas/],
    ]
    const productos = hoja.renglones('Productos').length
    const existencias = hoja.renglones('Existencias').length
    for (const [nombre, cambio, motivo] of casos) {
      const r = pedir('producto', { ...base, ...cambio })
      expect(r, nombre).toMatchObject({ ok: false, error: 'producto' })
      expect(r.mensaje, nombre).toMatch(motivo)
    }
    expect(pedir('producto', null)).toMatchObject({ ok: false, error: 'producto' })
    expect(pedir('producto', { ...base, id: 'no-existe-en-la-hoja' })).toMatchObject({ ok: false, error: 'no-existe' })
    expect(hoja.renglones('Productos')).toHaveLength(productos)
    expect(hoja.renglones('Existencias')).toHaveLength(existencias)
  })

  test('HS-47 Si el producto cambió en la hoja desde que se abrió, avisa (conflicto) y no guarda; con «forzar» gana la última edición', () => {
    const { hoja, pedir } = hojaLista()
    pedir('producto', NUEVO)
    // La app abrió el producto hace un minuto.
    hoja.editarProducto(ID_NUEVO, 'Actualizado', new Date(Date.now() - 60_000))
    const abierto = pedir('catalogo').productos!.find((p) => p.id === ID_NUEVO)!
    expect(abierto.actualizado).toBeLessThan(Date.now() - 50_000)

    // Alguien edita el precio a mano en la hoja: el disparador pone el sello.
    hoja.escribirAMano('Productos', `D${filaDe(hoja, ID_NUEVO)}`, [[999]])
    const cambio = {
      id: ID_NUEVO, nombre: 'Vela de cedro 4 oz', categoriaId: 'velas', activo: true, variantes: ['Chica', 'Grande'],
      precio: { tipo: 'fijo', centavos: 20000 },
    }

    const choque = pedir('producto', { ...cambio, esperado: abierto.actualizado })
    expect(choque).toMatchObject({ ok: false, error: 'conflicto' })
    expect(choque.producto).toMatchObject({ id: ID_NUEVO, precio: { tipo: 'fijo', centavos: 99900 } })
    expect(hoja.renglones('Productos').find((r) => r.ID === ID_NUEVO)).toMatchObject({ 'Precio General': 999 })

    // Con la versión de la hoja a la vista, ya no hay choque.
    const vigente = choque.producto!.actualizado
    const ok = pedir('producto', { ...cambio, esperado: vigente })
    expect(ok.ok, ok.mensaje).toBe(true)
    expect(hoja.renglones('Productos').find((r) => r.ID === ID_NUEVO)).toMatchObject({ 'Precio General': 200 })

    // Forzar: gana la última edición aunque el sello no coincida.
    hoja.escribirAMano('Productos', `D${filaDe(hoja, ID_NUEVO)}`, [[777]])
    const forzado = pedir('producto', { ...cambio, esperado: abierto.actualizado, forzar: true, precio: { tipo: 'fijo', centavos: 21000 } })
    expect(forzado.ok, forzado.mensaje).toBe(true)
    expect(hoja.renglones('Productos').find((r) => r.ID === ID_NUEVO)).toMatchObject({ 'Precio General': 210 })
  })

  test('HS-48 El sello «Actualizado» solo se pone al escribir a mano en Productos (A a K): no en otras pestañas, ni en la columna del sello, ni en filas vacías', () => {
    const { hoja } = hojaLista()
    const sellos = () => hoja.renglones('Productos').map((r) => r.Actualizado)

    hoja.escribirAMano('Existencias', 'F2', [[5]])
    hoja.escribirAMano('Productos', 'L2', [['x']])
    expect(sellos().filter((s) => s !== '')).toEqual(['x'])
    hoja.escribirAMano('Productos', 'L2', [['']])

    // Pegar tres renglones a la vez sella los tres.
    hoja.escribirAMano('Productos', 'K2:K4', [['Sí'], ['Sí'], ['Sí']])
    const con = sellos()
    expect(con.slice(0, 3).every((s) => s !== '')).toBe(true)
    expect(con.slice(3).every((s) => s === '')).toBe(true)

    // Una celda de más abajo, sin producto, no se sella.
    const ultima = hoja.renglones('Productos').length + 5
    hoja.escribirAMano('Productos', `K${ultima}`, [['Sí']])
    expect(hoja.renglones('Productos').length + 1).toBeGreaterThanOrEqual(ultima - 5)
    expect(hoja.pestana('Productos').leer(ultima, 12)).toBe('')
  })

  test('HS-49 Desactivar un producto desde la app lo saca de Vender (sigue en el catálogo de la app como inactivo); reactivarlo lo regresa', () => {
    const { hoja, pedir } = hojaLista()
    const creado = pedir('producto', NUEVO).producto!
    const cambio = { ...NUEVO, id: ID_NUEVO }

    const off = pedir('producto', { ...cambio, activo: false, esperado: creado.actualizado })
    expect(off.ok, off.mensaje).toBe(true)
    expect(off.producto!.activo).toBe(false)
    expect(hoja.renglones('Productos').find((r) => r.ID === ID_NUEVO)).toMatchObject({ Activo: 'No' })
    expect(pedir('sincronizar', {}).catalogo!.productos.some((p) => p.id === ID_NUEVO)).toBe(false)
    expect(pedir('catalogo').productos!.find((p) => p.id === ID_NUEVO)).toMatchObject({ activo: false })

    const on = pedir('producto', { ...cambio, activo: true, esperado: off.producto!.actualizado })
    expect(on.ok, on.mensaje).toBe(true)
    expect(pedir('sincronizar', {}).catalogo!.productos.some((p) => p.id === ID_NUEVO)).toBe(true)
  })

  test('HS-50 «inventario» lista cada renglón de Existencias: sin contar es null (no 0), con mínimo y fecha del último conteo', () => {
    const { hoja, pedir } = hojaLista()
    const r = pedir('inventario')

    expect(r.ok, r.mensaje).toBe(true)
    expect(r.inventario).toHaveLength(hoja.renglones('Existencias').length)
    expect(r.inventario!.every((f) => f.existencia === null && f.ultimoConteo === null)).toBe(true)
    expect(r.inventario!.find((f) => f.clave === CLAVE_MECHERO)).toMatchObject({
      nombre: 'Mechero', variante: '', unidad: 'pieza', existencia: null, minimo: null,
    })
    expect(r.inventario!.find((f) => f.clave === 'Soya APF')).toMatchObject({ unidad: 'kg', existencia: null })
  })

  test('HS-51 «existencias» registra entradas y conteos de la tienda como movimientos de la tablet, y cambia o quita Mínimos', () => {
    const { hoja, pedir } = hojaLista()
    const entrada = randomUUID()
    const conteo = randomUUID()

    let r = pedir('existencias', {
      operaciones: [{ id: entrada, clave: CLAVE_MECHERO, tipo: 'entrada', cantidad: 12, nota: 'Compra' }],
      minimos: [{ clave: CLAVE_MECHERO, minimo: 5 }],
    })
    expect(r.ok, r.mensaje).toBe(true)
    expect(r.aceptados).toMatchObject({ operaciones: [entrada], minimos: [CLAVE_MECHERO] })
    expect(r.rechazados).toEqual([])
    expect(r.inventario!.find((f) => f.clave === CLAVE_MECHERO)).toMatchObject({ existencia: 12, minimo: 5, ultimoConteo: null })
    expect(hoja.renglones('Movimientos')).toEqual([
      expect.objectContaining({ ID: entrada, Tipo: 'Entrada', Clave: CLAVE_MECHERO, Cantidad: 12, Referencia: 'Tablet', Nota: 'Compra' }),
    ])
    expect(hoja.renglones('Existencias').find((e) => e.Clave === CLAVE_MECHERO)).toMatchObject({ Existencia: 12, Mínimo: 5, Estado: '' })

    // Una venta resta; el conteo registra la diferencia contra lo que dice la hoja.
    pedir('sincronizar', { ventas: [ventaRegistro({ folio: 1, lineas: [{ ...MECHERO, cantidad: 2 }] })] })
    expect(hoja.existencia(CLAVE_MECHERO)).toBe(10)
    r = pedir('existencias', {
      operaciones: [{ id: conteo, clave: CLAVE_MECHERO, tipo: 'conteo', cantidad: 4, nota: 'Vitrina' }],
    })
    expect(r.ok, r.mensaje).toBe(true)
    expect(hoja.renglones('Movimientos').at(-1)).toMatchObject({
      ID: conteo, Tipo: 'Ajuste', Cantidad: -6, Referencia: 'Tablet', Nota: 'Conteo: 4 · Vitrina',
    })
    const fila = r.inventario!.find((f) => f.clave === CLAVE_MECHERO)!
    expect(fila).toMatchObject({ existencia: 4, minimo: 5 })
    expect(fila.ultimoConteo).toBeGreaterThan(Date.now() - 60_000)
    expect(hoja.renglones('Existencias').find((e) => e.Clave === CLAVE_MECHERO)).toMatchObject({ Estado: 'Reabastecer' })

    // Quitar el mínimo (null) lo deja vacío.
    r = pedir('existencias', { minimos: [{ clave: CLAVE_MECHERO, minimo: null }] })
    expect(r.aceptados!.minimos).toEqual([CLAVE_MECHERO])
    expect(r.inventario!.find((f) => f.clave === CLAVE_MECHERO)!.minimo).toBeNull()
  })

  test('HS-52 Contar en 0 un artículo «sin contar» lo deja en 0 (ya contado); reintentar la misma petición no duplica nada', () => {
    const { hoja, pedir } = hojaLista()
    const peticion = { operaciones: [{ id: randomUUID(), clave: CLAVE_MECHERO, tipo: 'conteo', cantidad: 0 }] }

    const primera = pedir('existencias', peticion)
    expect(primera.ok, primera.mensaje).toBe(true)
    expect(primera.inventario!.find((f) => f.clave === CLAVE_MECHERO)).toMatchObject({ existencia: 0 })
    expect(hoja.renglones('Movimientos')).toHaveLength(1)

    // La respuesta se perdió y la tablet reintenta: se da por buena, sin segundo movimiento.
    const segunda = pedir('existencias', peticion)
    expect(segunda.aceptados!.operaciones).toEqual([peticion.operaciones[0]!.id])
    expect(segunda.rechazados).toEqual([])
    expect(hoja.renglones('Movimientos')).toHaveLength(1)
    expect(hoja.existencia(CLAVE_MECHERO)).toBe(0)
  })

  test('HS-53 Lo que no se puede registrar se rechaza una por una con su motivo y lo demás sí se registra', () => {
    const { hoja, pedir } = hojaLista()
    const bueno = randomUUID()
    const r = pedir('existencias', {
      operaciones: [
        { id: bueno, clave: CLAVE_MECHERO, tipo: 'entrada', cantidad: 3 },
        { id: randomUUID(), clave: CLAVE_MECHERO, tipo: 'entrada', cantidad: 0 },
        { id: randomUUID(), clave: CLAVE_MECHERO, tipo: 'conteo', cantidad: -1 },
        { id: randomUUID(), clave: 'no-existe', tipo: 'entrada', cantidad: 1 },
        { id: randomUUID(), clave: CLAVE_MECHERO, tipo: 'traspaso', cantidad: 1 },
        { id: randomUUID(), clave: CLAVE_MECHERO, tipo: 'entrada', cantidad: '5' },
        { clave: CLAVE_MECHERO, tipo: 'entrada', cantidad: 1 },
      ],
      minimos: [
        { clave: CLAVE_MECHERO, minimo: -2 },
        { clave: 'no-existe', minimo: 1 },
        { clave: CLAVE_MECHERO, minimo: 2 },
      ],
    })

    expect(r.ok, r.mensaje).toBe(true)
    expect(r.aceptados).toMatchObject({ operaciones: [bueno], minimos: [CLAVE_MECHERO] })
    expect(r.rechazados!.map((x) => x.tipo)).toEqual([
      'operacion', 'operacion', 'operacion', 'operacion', 'operacion', 'operacion', 'minimo', 'minimo',
    ])
    expect(r.rechazados!.every((x) => x.motivo.length > 0)).toBe(true)
    expect(hoja.renglones('Movimientos')).toHaveLength(1)
    expect(hoja.existencia(CLAVE_MECHERO)).toBe(3)
    expect(r.inventario!.find((f) => f.clave === CLAVE_MECHERO)!.minimo).toBe(2)
  })

  test('HS-54 Una hoja de antes (sin la columna Actualizado) la recibe sola al sincronizar, sin tocar los datos', () => {
    const { hoja, pedir } = hojaLista()
    hoja.pestana('Productos').escribir(1, 12, '')
    const antes = JSON.stringify(hoja.renglones('Productos').map((r) => ({ ...r, Actualizado: '' })))

    const r = pedir('sincronizar', {})

    expect(r.ok, r.mensaje).toBe(true)
    expect(hoja.pestana('Productos').leer(1, 12)).toBe('Actualizado')
    expect(JSON.stringify(hoja.renglones('Productos').map((x) => ({ ...x, Actualizado: '' })))).toBe(antes)
  })
})
