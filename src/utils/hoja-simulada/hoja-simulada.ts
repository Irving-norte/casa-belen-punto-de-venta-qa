import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { createContext, runInContext, type Context } from 'node:vm'
import { LibroSimulado, type PestanaSimulada, type Valor } from './libro-simulado'

/**
 * La hoja de inventario sin Google: ejecuta el Apps Script REAL de la app
 * (apps-script/*.gs) sobre un libro simulado, y lo expone por HTTP igual que
 * una aplicación web de Apps Script (POST → 302 → GET con la respuesta).
 *
 * Así las pruebas ejercitan la app y el script juntos, sin escribir nunca en
 * una hoja real.
 */

export type EntornoHoja = 'produccion' | 'qa'

/** Cuenta dueña de la hoja simulada: a donde «llegan» los reportes por correo. */
export const CORREO_DUENA = 'duena.qa@example.com'

/**
 * Lo que contesta Google cuando el script no tiene el permiso de correo (nunca
 * se autorizó o se desmarcó en la pantalla de permisos). Tal cual lo vio Irving.
 */
export const ERROR_SIN_PERMISO_DE_CORREO =
  'No tienes permiso para llamar a MailApp.sendEmail. Permisos necesarios: ' +
  'https://www.googleapis.com/auth/script.send_mail. Para obtener más información, consulta ' +
  'https://developers.google.com/apps-script/guides/support/troubleshooting#authorization-is'

/** Un correo que el script «mandó» (MailApp simulado: nunca sale a internet). */
export interface CorreoSimulado {
  para: string
  asunto: string
  texto: string
  html: string
  remitente: string
}

/** Estado del reporte del corte, como lo recibe la tablet. */
export type EstadoReporteHoja =
  | { estado: 'enviado'; en: number }
  | { estado: 'pendiente' }
  | { estado: 'error'; mensaje: string }
  | { estado: 'sin-enviar' }

export interface PeticionRecibida {
  accion: string
  entorno: string
  datos: Record<string, unknown[]> | undefined
}

/** Fila de una pestaña como objeto { encabezado: valor }. */
export type Renglon = Record<string, Valor>

/** Respuesta del script (la forma completa vive en la app: src/lib/sincronizacion/protocolo.ts). */
export interface RespuestaHoja {
  ok: boolean
  version: number
  error?: string
  mensaje?: string
  entorno?: EntornoHoja
  hoja?: string
  aceptados?: {
    ventas: string[]; gastos: string[]; cajas: string[]; apartados?: string[]; abonos?: string[]
    /** Protocolo 3 · «existencias». */
    operaciones?: string[]; minimos?: string[]
  }
  rechazados?: { tipo: string; id: string; motivo: string }[]
  catalogo?: {
    categorias: { id: string; nombre: string }[]
    productos: {
      id: string
      categoriaId: string
      nombre: string
      precio: Record<string, unknown>
      variantes?: string[]
      articulo?: string
      descuenta?: number
    }[]
    errores: { pestana: string; fila: number; mensaje: string }[]
  }
  existencias?: Record<string, { cantidad: number; unidad: string }>
  /** Protocolo 2: lo que la dueña marcó en «Producción» de los apartados abiertos. */
  apartados?: Record<string, '' | 'en-produccion' | 'listo'>
  /** Solo en «sincronizar»: estado del reporte de las cajas subidas o consultadas. */
  reportes?: Record<string, EstadoReporteHoja>
  /** Solo en «reporte». */
  reporte?: EstadoReporteHoja
  /** Protocolo 3 · «catalogo» y «producto»: todos los productos de la hoja (activos o no). */
  categorias?: { id: string; nombre: string }[]
  productos?: ProductoDeHoja[]
  errores?: { pestana: string; fila: number; mensaje: string }[]
  /** Protocolo 3 · «producto»: el producto guardado y cuántos renglones nuevos de Existencias nacieron. */
  producto?: ProductoDeHoja
  existenciasNuevas?: number
  /** Protocolo 3 · «inventario» y «existencias»: un renglón por renglón de Existencias. */
  inventario?: RenglonDeInventario[]
}

/** Un producto como lo manda la hoja a la pantalla de Catálogo (precio en centavos). */
export interface ProductoDeHoja {
  id: string
  nombre: string
  categoriaId: string
  activo: boolean
  variantes: string[]
  articulo: string
  descuenta: string
  /** «Actualizado» de la hoja en ms (null si nadie lo ha tocado). */
  actualizado: number | null
  precio?: Record<string, unknown>
  error?: string
}

export interface RenglonDeInventario {
  clave: string
  nombre: string
  variante: string
  unidad: string
  /** null = sin contar (la hoja no sabe cuánto hay). */
  existencia: number | null
  minimo: number | null
  ultimoConteo: number | null
}

interface ScriptCargado extends Context {
  doPost(e: { postData: { contents: string; type: string } }): { contenido: string }
  prepararHoja(entorno: EntornoHoja): { categorias: number; productos: number; existencias: number; errores: unknown[] }
  registrarEntradasYConteos(): {
    entradas: number
    ajustes: number
    sinDiferencia: number
    /** Renglones que cambiaron de unidad (g ↔ kg) y se convirtieron antes de registrar. */
    convertidas: number
    errores: unknown[]
  }
  registrarBodega(): {
    entradas: number
    ajustes: number
    sinDiferencia: number
    convertidas: number
    errores: { fila: number; mensaje: string }[]
  }
  registrarTraspasos(): {
    registrados: number
    negativos: string[]
    errores: { fila: number; mensaje: string }[]
  }
  onEdit(e: { range: unknown }): void
  activarCasilla(): { nuevo: boolean }
  alMarcarCasilla(e: { range: unknown }): void
  registrarDesdeCasilla(ahora: Date): string | null
  avisoDeConteo(ahora: Date): string
  describirMomento(fecha: Date, ahora: Date): string
  calcularExistencias(): Record<string, { cantidad: number; unidad: string }>
  claveDeLaTablet(crear: boolean): string
  enlaceDeVinculacion(entorno: EntornoHoja, url: string, clave: string): string
  reenviarReporte(cajaId: string): { ok: boolean; en?: number; para?: string; periodo?: string; mensaje?: string }
}

function candidatasAppsScript(): string[] {
  return [
    process.env.QA_APPS_SCRIPT,
    join(process.cwd(), '.sitio', 'apps-script'),
    join(process.cwd(), '..', 'casa-belen-punto-de-venta', 'apps-script'),
  ].filter((c): c is string => !!c)
}

/** true si se encuentra el Apps Script de la app (para saltar las pruebas que lo usan). */
export function hayAppsScript(): boolean {
  return candidatasAppsScript().some((c) => existsSync(join(c, 'Codigo.gs')))
}

/**
 * Las pruebas de sincronización llaman a la hoja simulada en 127.0.0.1: la
 * app debe servirse localmente (una página https no puede llamar a http).
 */
export function appServidaLocalmente(baseURL: string | undefined): boolean {
  return /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(baseURL ?? '')
}

/** Carpeta del Apps Script: QA_APPS_SCRIPT, la copia de .sitio o el repo de la app al lado. */
export function carpetaAppsScript(): string {
  const candidatas = candidatasAppsScript()
  const carpeta = candidatas.find((c) => existsSync(join(c, 'Codigo.gs')))
  if (!carpeta) {
    throw new Error(
      `No encuentro el Apps Script de la app (Codigo.gs). Busqué en: ${candidatas.join(', ')}. ` +
        'Usa QA_APPS_SCRIPT=<carpeta> o npm run sitio:local.',
    )
  }
  return carpeta
}

export class HojaSimulada {
  readonly libro = new LibroSimulado()
  readonly peticiones: PeticionRecibida[] = []
  private readonly propiedades = new Map<string, string>()
  private readonly script: ScriptCargado
  private readonly respuestas = new Map<string, string>()
  private servidor?: Server
  private fallas: Array<'error-500' | 'perder-respuesta' | 'colgar-respuesta'> = []
  /** Respuestas que se empiezan a mandar y nunca terminan (ver colgarSiguienteRespuesta). */
  private colgadas = new Set<string>()
  private fallasDeCorreo: string[] = []
  /** Correos que mandó el script, en orden. */
  readonly correos: CorreoSimulado[] = []
  /** Funciones con disparador instalable (Casa Belén → Activar casilla de registro). */
  readonly disparadores: string[] = []
  /** Pausa artificial antes de contestar (ms), para ver estados intermedios. */
  demora = 0
  url = ''

  constructor(carpeta = carpetaAppsScript()) {
    const archivos = readdirSync(carpeta)
      .filter((a) => a.endsWith('.gs'))
      .sort()
    const codigo = archivos.map((a) => readFileSync(join(carpeta, a), 'utf8')).join('\n;\n')
    this.script = createContext(this.globalesAppsScript()) as ScriptCargado
    runInContext(codigo, this.script, { filename: 'apps-script.gs' })
  }

  // ---------------------------------------------------------------------------
  // Lo que haría una persona en la hoja
  // ---------------------------------------------------------------------------

  /** Casa Belén → Preparar hoja. */
  preparar(entorno: EntornoHoja) {
    return this.script.prepararHoja(entorno)
  }

  /** Casa Belén → Vincular tablet: la clave y el enlace que se abriría en la tablet. */
  vincular(entorno: EntornoHoja): { clave: string; enlace: string } {
    const clave = this.script.claveDeLaTablet(true)
    return { clave, enlace: this.script.enlaceDeVinculacion(entorno, this.url, clave) }
  }

  /** Escribe en las columnas Entrada / Conteo de Existencias, como lo haría una persona. */
  capturar(clave: string, campos: { entrada?: number; conteo?: number; minimo?: number; nota?: string }): void {
    const pestana = this.pestana('Existencias')
    const fila = this.buscarFila(pestana, 'Clave', clave)
    const columnas = this.encabezados(pestana)
    const poner = (encabezado: string, valor: Valor | undefined) => {
      if (valor === undefined) return
      pestana.escribir(fila, columnas.indexOf(encabezado) + 1, valor)
    }
    poner('Entrada', campos.entrada)
    poner('Conteo', campos.conteo)
    poner('Mínimo', campos.minimo)
    poner('Nota', campos.nota)
  }

  /**
   * Escribe en cualquier columna de Existencias como si la persona lo
   * tecleara: una fórmula se interpreta con la configuración regional del
   * libro (en es_ES una «,» entre argumentos da #ERROR!).
   */
  teclearEnExistencias(clave: string, encabezado: string, valor: Valor): void {
    const pestana = this.pestana('Existencias')
    const fila = this.buscarFila(pestana, 'Clave', clave)
    pestana.getRange(fila, this.encabezados(pestana).indexOf(encabezado) + 1).setValues([[valor]])
  }

  /** Fórmula de una celda de Existencias (vacía si no tiene). */
  formulaEnExistencias(clave: string, encabezado: string): string {
    const pestana = this.pestana('Existencias')
    const fila = this.buscarFila(pestana, 'Clave', clave)
    return pestana.getRange(fila, this.encabezados(pestana).indexOf(encabezado) + 1).getFormulas()[0]![0]!
  }

  /** Casa Belén → Enviar reporte del último corte (sin el diálogo). */
  enviarReporteDelUltimoCorte() {
    return this.script.reenviarReporte('')
  }

  /** Casa Belén → Registrar entradas y conteos. */
  registrarEntradasYConteos() {
    return this.script.registrarEntradasYConteos()
  }

  /** Casa Belén → Registrar entradas, conteos y traspasos: la parte de la bodega (Entrada y Conteo). */
  registrarBodega() {
    return this.script.registrarBodega()
  }

  /** Casa Belén → Registrar entradas, conteos y traspasos: la parte de los traspasos. */
  registrarTraspasos() {
    return this.script.registrarTraspasos()
  }

  /** Escribe en las columnas Entrada / Conteo / Mínimo de Bodega, como lo haría una persona. */
  capturarEnBodega(
    articulo: string,
    campos: { entrada?: Valor; conteo?: Valor; minimo?: number; nota?: string; unidad?: string },
  ): void {
    const pestana = this.pestana('Bodega')
    const fila = this.buscarFila(pestana, 'Artículo', articulo)
    const columnas = this.encabezados(pestana)
    const poner = (encabezado: string, valor: Valor | undefined) => {
      if (valor === undefined) return
      pestana.escribir(fila, columnas.indexOf(encabezado) + 1, valor)
    }
    poner('Entrada', campos.entrada)
    poner('Conteo', campos.conteo)
    poner('Mínimo', campos.minimo)
    poner('Nota', campos.nota)
    poner('Unidad', campos.unidad)
  }

  /** Agrega un renglón a Bodega, como cuando alguien escribe un material nuevo (sin fórmulas). */
  agregarABodega(articulo: string, unidad: string): void {
    const pestana = this.pestana('Bodega')
    const fila = pestana.getLastRow() + 1
    pestana.escribir(fila, 1, articulo)
    pestana.escribir(fila, 2, unidad)
  }

  /** Escribe un renglón de Traspasos, como lo haría una persona (Categoría, Producto, Variante, Cantidad, Nota). */
  agregarTraspaso(t: { categoria?: string; producto: string; variante?: string; cantidad?: Valor; nota?: string }): void {
    const pestana = this.pestana('Traspasos')
    const fila = pestana.getLastRow() + 1
    pestana.escribir(fila, 1, t.categoria ?? '')
    pestana.escribir(fila, 2, t.producto)
    pestana.escribir(fila, 3, t.variante ?? '')
    pestana.escribir(fila, 4, t.cantidad ?? '')
    pestana.escribir(fila, 5, t.nota ?? '')
  }

  /** Edita una celda de un renglón de Equivalencias (se busca por Producto o, si no hay, por Categoría). */
  editarEquivalencia(producto: string, encabezado: string, valor: Valor): void {
    const pestana = this.pestana('Equivalencias')
    const columnas = this.encabezados(pestana)
    const ProductoCol = columnas.indexOf('Producto') + 1
    let fila = 0
    for (let f = 2; f <= pestana.getLastRow(); f++) if (String(pestana.leer(f, ProductoCol)) === producto) fila = f
    if (!fila) throw new Error(`No hay renglón de Equivalencias para «${producto}»`)
    pestana.escribir(fila, columnas.indexOf(encabezado) + 1, valor)
  }

  /** Agrega un renglón a Equivalencias. */
  agregarEquivalencia(e: { categoria?: string; producto?: string; articulo?: string; cantidad?: Valor; nota?: string }): void {
    const pestana = this.pestana('Equivalencias')
    const fila = pestana.getLastRow() + 1
    pestana.escribir(fila, 1, e.categoria ?? '')
    pestana.escribir(fila, 2, e.producto ?? '')
    pestana.escribir(fila, 3, e.articulo ?? '')
    pestana.escribir(fila, 4, e.cantidad ?? '')
    pestana.escribir(fila, 5, e.nota ?? '')
  }

  /** Existencia de un artículo de bodega como la muestra la hoja (fórmula de la pestaña Bodega). */
  existenciaDeBodega(articulo: string): number {
    const renglon = this.renglones('Bodega').find((r) => r.Artículo === articulo)
    if (!renglon) throw new Error(`No hay renglón de Bodega para «${articulo}»`)
    return Number(renglon.Existencia)
  }

  /** Casa Belén → Activar casilla de registro (sin el diálogo). */
  activarCasilla() {
    return this.script.activarCasilla()
  }

  /**
   * Una persona marca la casilla de una pestaña (Existencias, Bodega o
   * Traspasos), como desde el celular. El disparador solo corre si se activó la
   * casilla; igual que en la hoja real, sin disparador no pasa nada.
   */
  marcarCasilla(pestana: 'Existencias' | 'Bodega' | 'Traspasos'): void {
    this.editarCelda(pestana, this.celdaDeCasilla(pestana), true)
  }

  /** Lo que haría la casilla en un momento dado (para probar la espera de la segunda marca). null = sin nada nuevo que decir. */
  registrarDesdeCasilla(ahora: Date): string | null {
    return this.script.registrarDesdeCasilla(ahora)
  }

  /** Edita una celda como lo haría una persona y, si hay disparador, lo corre (como `onEdit` instalable). */
  editarCelda(pestana: string, a1: string, valor: Valor): void {
    const p = this.pestana(pestana)
    const rango = p.getRange(a1)
    rango.setValues([[valor]])
    if (this.disparadores.includes('alMarcarCasilla')) this.script.alMarcarCasilla({ range: rango })
  }

  /**
   * Una persona escribe en la hoja (no el script): corre el disparador simple
   * `onEdit`, que pone la hora en «Actualizado» de Productos.
   */
  escribirAMano(pestana: string, a1: string, valores: Valor[][]): void {
    const rango = this.pestana(pestana).getRange(a1)
    rango.setValues(valores)
    this.script.onEdit({ range: rango })
  }

  /** Como pegar o escribir varias celdas a la vez (el disparador corre con el rango completo). */
  editarRango(pestana: string, a1: string, valores: Valor[][]): void {
    const rango = this.pestana(pestana).getRange(a1)
    rango.setValues(valores)
    if (this.disparadores.includes('alMarcarCasilla')) this.script.alMarcarCasilla({ range: rango })
  }

  /** La casilla de una pestaña: justo después de sus columnas de datos. */
  celdaDeCasilla(pestana: string): string {
    const p = this.pestana(pestana)
    const columnas = this.encabezados(p).length
    return `${letrasDeColumna(columnas + 1)}1`
  }

  /** Lo que dice la celda junto a la casilla (el resultado del último registro). */
  resultadoDeCasilla(pestana: string): string {
    const p = this.pestana(pestana)
    const columnas = this.encabezados(p).length
    return String(p.leer(1, columnas + 2))
  }

  /** ¿La casilla quedó desmarcada? */
  casillaMarcada(pestana: string): boolean {
    const p = this.pestana(pestana)
    return p.leer(1, this.encabezados(p).length + 1) === true
  }

  /** Texto del aviso que muestra el menú antes de registrar conteos ('' si no hay conteos). */
  avisoDeConteo(ahora = new Date()): string {
    return this.script.avisoDeConteo(ahora)
  }

  /** Cómo el script describe un momento («hoy a las 7:42 p. m. (hace 3 min)»). */
  describirMomento(fecha: Date, ahora: Date): string {
    return this.script.describirMomento(fecha, ahora)
  }

  /** Edita una celda de Productos (p. ej. un precio), buscando el producto por ID. */
  editarProducto(id: string, encabezado: string, valor: Valor): void {
    const pestana = this.pestana('Productos')
    const fila = this.buscarFila(pestana, 'ID', id)
    pestana.escribir(fila, this.encabezados(pestana).indexOf(encabezado) + 1, valor)
  }

  /** Agrega un renglón a Productos (ID vacío: lo completa el script). */
  agregarProducto(renglon: Partial<Record<string, Valor>>): void {
    const pestana = this.pestana('Productos')
    const columnas = this.encabezados(pestana)
    const fila = pestana.getLastRow() + 1
    columnas.forEach((c, i) => pestana.escribir(fila, i + 1, renglon[c] ?? ''))
  }

  // ---------------------------------------------------------------------------
  // Lectura para las pruebas
  // ---------------------------------------------------------------------------

  /** Renglones de una pestaña como objetos, con fórmulas ya evaluadas. */
  renglones(nombre: string): Renglon[] {
    const pestana = this.pestana(nombre)
    const columnas = this.encabezados(pestana)
    const n = pestana.getLastRow() - 1
    if (n <= 0) return []
    return pestana
      .getRange(2, 1, n, columnas.length)
      .getValues()
      .map((fila) => Object.fromEntries(columnas.map((c, i) => [c, fila[i] ?? ''])))
  }

  /** Existencia de una clave como la muestra la hoja (fórmula de la pestaña Existencias). */
  existencia(clave: string): number {
    const renglon = this.renglones('Existencias').find((r) => r.Clave === clave)
    if (!renglon) throw new Error(`No hay renglón de existencias para «${clave}»`)
    return Number(renglon.Existencia)
  }

  /** Existencias calculadas por el script (lo que recibe la tablet). */
  existenciasDelScript() {
    return this.script.calcularExistencias()
  }

  /** Llama a doPost directamente (sin HTTP), como lo haría la tablet. */
  llamar<T = RespuestaHoja>(peticion: unknown): T {
    const contenido = typeof peticion === 'string' ? peticion : JSON.stringify(peticion)
    this.registrar(contenido)
    return JSON.parse(this.script.doPost({ postData: { contents: contenido, type: 'text/plain' } }).contenido) as T
  }

  // ---------------------------------------------------------------------------
  // Fallas a propósito
  // ---------------------------------------------------------------------------

  /** La siguiente petición regresa la página de error de Google (HTML, 500). */
  fallarSiguiente(): void {
    this.fallas.push('error-500')
  }

  /** La siguiente petición SÍ se procesa, pero la respuesta nunca llega a la tablet. */
  perderSiguienteRespuesta(): void {
    this.fallas.push('perder-respuesta')
  }

  /**
   * La siguiente petición SÍ se procesa y la respuesta empieza a llegar, pero
   * se queda a la mitad y nunca termina (la señal se cae a media respuesta).
   */
  colgarSiguienteRespuesta(): void {
    this.fallas.push('colgar-respuesta')
  }

  /** El siguiente correo falla como en Google (p. ej. límite diario o falta de permiso). */
  fallarSiguienteCorreo(mensaje = 'Servicio invocado demasiadas veces en un día: email.'): void {
    this.fallasDeCorreo.push(mensaje)
  }

  // ---------------------------------------------------------------------------
  // Servidor HTTP (aplicación web)
  // ---------------------------------------------------------------------------

  async iniciar(): Promise<string> {
    this.servidor = createServer((req, res) => void this.atender(req, res))
    await new Promise<void>((resolver) => this.servidor!.listen(0, '127.0.0.1', resolver))
    const { port } = this.servidor.address() as AddressInfo
    this.url = `http://127.0.0.1:${port}/macros/s/SIMULADA/exec`
    return this.url
  }

  async detener(): Promise<void> {
    if (!this.servidor) return
    this.servidor.closeAllConnections()
    await new Promise<void>((resolver) => this.servidor!.close(() => resolver()))
  }

  private async atender(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const ruta = new URL(req.url ?? '/', 'http://x')
    // Apps Script no contesta la consulta previa de CORS: si la app la
    // provoca (p. ej. con Content-Type: application/json), falla igual que allá.
    if (req.method === 'OPTIONS') {
      res.writeHead(405).end()
      return
    }

    if (req.method === 'GET' && ruta.pathname === '/macros/echo') {
      const contenido = this.respuestas.get(ruta.searchParams.get('user_content_key') ?? '')
      if (!contenido) {
        res.writeHead(404).end()
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' })
      if (this.colgadas.delete(ruta.searchParams.get('user_content_key') ?? '')) {
        // Manda la mitad y deja la conexión abierta: nunca termina.
        res.write(contenido.slice(0, Math.floor(contenido.length / 2)))
        return
      }
      res.end(contenido)
      return
    }

    if (req.method !== 'POST' || !ruta.pathname.endsWith('/exec')) {
      res.writeHead(404).end()
      return
    }

    const cuerpo = await leerCuerpo(req)
    if (this.demora) await new Promise((r) => setTimeout(r, this.demora))
    const falla = this.fallas.shift()
    if (falla === 'error-500') {
      res.writeHead(500, { 'Content-Type': 'text/html', 'Access-Control-Allow-Origin': '*' })
      res.end('<html><body>Error del servidor. Inténtalo de nuevo más tarde.</body></html>')
      return
    }

    this.registrar(cuerpo)
    const salida = this.script.doPost({ postData: { contents: cuerpo, type: req.headers['content-type'] ?? '' } })
    if (falla === 'perder-respuesta') {
      // Se corta a media respuesta (como si la tablet perdiera la señal). Si se
      // cortara antes de mandar nada, Chrome reintentaría el POST por su cuenta.
      req.socket.write('HTTP/1.1 200 OK\r\n')
      req.socket.destroy()
      return
    }
    // Como Apps Script: 302 a una URL de un solo uso con la respuesta.
    const llave = randomUUID()
    this.respuestas.set(llave, salida.contenido)
    if (falla === 'colgar-respuesta') this.colgadas.add(llave)
    res.writeHead(302, {
      Location: `/macros/echo?user_content_key=${llave}`,
      'Access-Control-Allow-Origin': '*',
    })
    res.end()
  }

  private registrar(cuerpo: string): void {
    try {
      const p = JSON.parse(cuerpo) as { accion?: string; entorno?: string; datos?: Record<string, unknown[]> }
      this.peticiones.push({ accion: p.accion ?? '', entorno: p.entorno ?? '', datos: p.datos })
    } catch {
      this.peticiones.push({ accion: '(no JSON)', entorno: '', datos: undefined })
    }
  }

  // ---------------------------------------------------------------------------
  // Globales de Apps Script que usa el script
  // ---------------------------------------------------------------------------

  private globalesAppsScript(): Record<string, unknown> {
    const libro = this.libro
    const propiedades = this.propiedades
    const correos = this.correos
    const fallasDeCorreo = this.fallasDeCorreo
    const disparadores = this.disparadores
    const constructorValidacion = () => {
      const regla: Record<string, unknown> = {}
      const b = {
        requireValueInRange: (_r: unknown, mostrar: boolean) => ((regla.rango = mostrar), b),
        requireValueInList: (lista: string[], mostrar: boolean) => ((regla.lista = lista), (regla.mostrar = mostrar), b),
        requireNumberGreaterThanOrEqualTo: (n: number) => ((regla.minimo = n), b),
        requireCheckbox: () => ((regla.casilla = true), b),
        setAllowInvalid: (v: boolean) => ((regla.permitirInvalido = v), b),
        setHelpText: (t: string) => ((regla.ayuda = t), b),
        build: () => regla,
      }
      return b
    }
    return {
      console,
      SpreadsheetApp: {
        getActiveSpreadsheet: () => libro,
        getUi: () => {
          throw new Error('La hoja simulada no tiene interfaz: llama las funciones sin menú')
        },
        newDataValidation: constructorValidacion,
        ProtectionType: { SHEET: 'SHEET', RANGE: 'RANGE' },
        flush: () => undefined,
      },
      PropertiesService: {
        getScriptProperties: () => ({
          getProperty: (k: string) => propiedades.get(k) ?? null,
          setProperty: (k: string, v: string) => {
            propiedades.set(k, String(v))
          },
        }),
      },
      LockService: { getScriptLock: () => ({ waitLock: () => undefined, releaseLock: () => undefined }) },
      MailApp: {
        sendEmail: (mensaje: unknown) => {
          // Solo la forma con objeto, que es la que usa el script.
          const m = mensaje as Record<string, unknown>
          if (!m || typeof m !== 'object') throw new Error('MailApp.sendEmail: la hoja simulada espera un objeto')
          for (const campo of ['to', 'subject', 'body', 'htmlBody']) {
            if (typeof m[campo] !== 'string' || !m[campo]) throw new Error(`MailApp.sendEmail: falta «${campo}»`)
          }
          const falla = fallasDeCorreo.shift()
          if (falla) throw new Error(falla)
          correos.push({
            para: String(m.to),
            asunto: String(m.subject),
            texto: String(m.body),
            html: String(m.htmlBody),
            remitente: String(m.name ?? ''),
          })
        },
      },
      Session: { getEffectiveUser: () => ({ getEmail: () => CORREO_DUENA }) },
      ContentService: {
        MimeType: { JSON: 'application/json' },
        createTextOutput: (contenido: string) => {
          const salida = { contenido, tipo: 'text/plain', setMimeType: (t: string) => ((salida.tipo = t), salida) }
          return salida
        },
      },
      Utilities: {
        getUuid: () => randomUUID(),
        formatDate: (fecha: Date, zona: string, patron: string) => {
          const partes = Object.fromEntries(
            new Intl.DateTimeFormat('en-CA', {
              timeZone: zona,
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
              hourCycle: 'h23',
            })
              .formatToParts(new Date(Number(fecha)))
              .map((p) => [p.type, p.value]),
          )
          const formatos: Record<string, string> = {
            'yyyy-MM-dd': `${partes.year}-${partes.month}-${partes.day}`,
            'HH:mm': `${partes.hour}:${partes.minute}`,
          }
          const r = formatos[patron]
          if (r === undefined) throw new Error(`Utilities.formatDate: la hoja simulada no conoce el patrón ${patron}`)
          return r
        },
      },
      ScriptApp: {
        getService: () => ({ getUrl: () => this.url }),
        getProjectTriggers: () => disparadores.map((funcion) => ({ getHandlerFunction: () => funcion })),
        newTrigger: (funcion: string) => {
          const t = {
            forSpreadsheet: () => t,
            onEdit: () => t,
            create: () => void disparadores.push(funcion),
          }
          return t
        },
      },
      HtmlService: {
        createHtmlOutput: () => {
          throw new Error('La hoja simulada no muestra diálogos')
        },
      },
    }
  }

  // ---------------------------------------------------------------------------

  pestana(nombre: string): PestanaSimulada {
    const p = this.libro.getSheetByName(nombre)
    if (!p) throw new Error(`La hoja simulada no tiene la pestaña «${nombre}»`)
    return p
  }

  /** Encabezados de la tabla: hasta el primer vacío (la casilla de registro, que es una casilla, no cuenta). */
  private encabezados(p: PestanaSimulada): string[] {
    const fila = p.getRange(1, 1, 1, Math.max(1, p.getLastColumn())).getValues()[0]!
    const fin = fila.findIndex((v) => typeof v !== 'string' || v === '')
    return (fin === -1 ? fila : fila.slice(0, fin)).map(String)
  }

  private buscarFila(p: PestanaSimulada, encabezado: string, valor: string): number {
    const col = this.encabezados(p).indexOf(encabezado) + 1
    for (let f = 2; f <= p.getLastRow(); f++) if (String(p.leer(f, col)) === valor) return f
    throw new Error(`No encontré «${valor}» en ${p.getName()}!${encabezado}`)
  }
}

function leerCuerpo(req: IncomingMessage): Promise<string> {
  return new Promise((resolver, rechazar) => {
    let datos = ''
    req.setEncoding('utf8')
    req.on('data', (parte: string) => (datos += parte))
    req.on('end', () => resolver(datos))
    req.on('error', rechazar)
  })
}

/** 1 → A, 27 → AA. */
function letrasDeColumna(n: number): string {
  let letras = ''
  for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) letras = String.fromCharCode(65 + ((i - 1) % 26)) + letras
  return letras
}
