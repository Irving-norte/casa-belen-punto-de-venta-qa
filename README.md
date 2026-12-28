# Casa Belén — QA del punto de venta

Pruebas end-to-end con **Playwright + TypeScript** del
[punto de venta](https://github.com/Irving-norte/casa-belen-punto-de-venta), y el
**entorno QA** donde vive la app de prueba:

**https://irving-norte.github.io/casa-belen-punto-de-venta-qa/**

Los casos están en [`docs/casos-de-prueba.xlsx`](docs/casos-de-prueba.xlsx). Cada
prueba lleva el ID de su caso (VG-01, VA-03, BU-02, GA-01, CO-01, TI-02, HS-04, SI-06, RC-02…),
así el reporte se lee junto con el Excel.

> **Regla:** la tablet de la tienda solo abre producción. El entorno QA tiene su
> propia base de datos y muestra la franja «QA · datos de prueba», pero no debe
> usarse para vender.

---

## Cómo corre en GitHub

El workflow [`qa.yml`](.github/workflows/qa.yml):

1. Descarga la app (rama `main`, o la que elijas) y la construye en modo QA.
2. Publica esa construcción en el GitHub Pages de este repo (entorno QA).
3. Corre todas las pruebas contra esa misma construcción (y el Apps Script de
   esa misma rama) y sube el reporte HTML como artefacto (`reporte-playwright`).

Se dispara al hacer push a `main` de este repo, o a mano desde **Actions → QA →
Run workflow**, donde puedes elegir otra rama de la app (por ejemplo, la de un PR
antes de fusionarlo).

## Correr en tu computadora

```bash
npm install
npx playwright install chromium

# Contra el entorno QA publicado
npm test

# Contra una app construida localmente (repo de la app en ../casa-belen-punto-de-venta).
# Necesario para las pruebas de sincronización (SI) y del reporte (RC): la hoja simulada corre en 127.0.0.1.
npm run sitio:local
npm run test:local

# Un solo módulo o un solo caso
npm test -- tests/gastos
npm test -- --grep "VG-03"

# Viendo el navegador (una ventana a la vez), o con la interfaz de Playwright
npm run test:local -- --headed --workers=1
npm run test:local -- tests/sincronizacion --headed --workers=1
npm run test:local -- --ui

# Ver el último reporte
npm run reporte
```

Los scripts (`sitio:local`, `test:local` y el servidor local) son de Node:
funcionan igual en Windows, macOS y Linux, sin Python ni bash. `sitio:local`
solo instala las dependencias de la app si no las tiene.

Variables útiles: `QA_URL` (probar otra dirección), `PW_CHROME_PATH` (usar el
Chrome del sistema), `PW_SIN_VIDEO=1` (sin grabación de video),
`QA_APPS_SCRIPT` (carpeta del Apps Script si no está en `.sitio/apps-script` ni
en `../casa-belen-punto-de-venta/apps-script`).

Contra la app publicada (`npm test`), las pruebas de sincronización se saltan
solas con su motivo en el reporte.

---

## La hoja de inventario en las pruebas

Ninguna prueba automática escribe en una hoja de Google. La **hoja simulada**
(`src/utils/hoja-simulada/`) ejecuta el Apps Script **real** de la app
(`apps-script/*.gs`) sobre un libro en memoria que imita a Google Sheets
(estricto en rangos, tamaños y fórmulas, como la hoja real), y lo publica en un
puerto local igual que una aplicación web de Apps Script: POST → 302 → GET con
la respuesta, y sin contestar la consulta previa de CORS.

- `tests/hoja/` (**HS**): el script solo, sin navegador: preparar la hoja,
  seguridad (clave y entorno), ventas, gastos, cortes, entradas y conteos,
  catálogo, idempotencia, el reporte del corte por correo y la bodega
  (entradas, conteos, traspasos y equivalencias; HS-21 a HS-27) y la casilla
  de registro de la hoja (HS-28 a HS-34; el disparador `onEdit` se simula, lo
  real se prueba a mano en MA-04).
  Apartados con el protocolo 2 (HS-35 a HS-41, `tests/hoja/apartados.spec.ts`):
  apartados y abonos, producción de la dueña, entrega con anticipo aplicado,
  cancelación, rechazos, compatibilidad con la app de protocolo 1 y hojas
  preparadas antes.
  Catálogo desde la app con el protocolo 3 (HS-42 a HS-54,
  `tests/hoja/catalogo.spec.ts`): leer todos los productos, crear y editar
  (precios, variantes, sello «Actualizado», conflicto y «forzar»), inventario,
  entradas, conteos y Mínimos de la tienda (idempotentes), y hojas de antes.
- `tests/sincronizacion/` (**SI**): la app y el script juntos: vincular,
  subir solo, sin internet, fallas de la hoja, precios y existencias, y la
  medida de pantalla de la tablet (SI-12).
- `tests/tablet/` (**TB**): la app en la tablet de 8.7" de la tienda, a 960×540
  (horizontal) y 540×960 (vertical), en los proyectos `tablet-8-7-horizontal` y
  `tablet-8-7-vertical`: nada se sale de lado, el camino de la venta (vender →
  cobrar → ticket) cabe sin desplazar la página y los botones principales miden
  al menos 44 px. El resto de las pruebas corre a 1280×800.
- `tests/ventas-simultaneas/` (**TV**): hasta 3 ventas abiertas a la vez como
  pestañas: cada una con su carrito y su cobro, folios propios, bloqueo de la
  venta con pagos («Reabrir la venta»), recarga, existencias compartidas y el
  corte con ventas abiertas (TV-01 a TV-06).
- `tests/apartados/` (**AP**): los apartados (pedidos con anticipo) de punta a
  punta con la hoja simulada: alta en tres pasos, abonos, entrega cobrando el
  saldo con el anticipo aplicado, cancelación con anticipo retenido, el corte
  con anticipos, validaciones, lista por fecha de entrega, producción de la
  dueña, sin internet, comprobante impreso y datos de antes de los apartados
  (AP-01 a AP-11). El teléfono del cliente solo debe aparecer en la pestaña
  «Apartados» de la hoja. Las pantallas de apartados también se revisan en la
  tablet de 8.7" (TB-06 y TB-07).
- `tests/apartados/campana.spec.ts` (**CA**): la campana de entregas urgentes
  del encabezado: solo con caja abierta, qué cuenta (vencidos, hoy y hasta 7
  días; solo abiertos), orden y renglones, sube al registrar y baja al cancelar,
  no cambia el corte, cierres del menú (fuera, Escape, navegar), sin internet y
  cambio de día (CA-01 a CA-08). Para fechas vencidas deja apartados directo en
  la base local (`sembrarApartados`); no los sube a la hoja. En la tablet de 8.7"
  se revisa en TB-08.
- `tests/catalogo/` (**CG**): la pestaña «Catálogo» de la app con la hoja
  simulada (protocolo 3): productos (lista, alta, edición, conflicto con la
  hoja, sin internet) y Existencias (lista y filtros, contar, entrada y mínimo,
  ventas por subir, sin internet) y el modo guiado «Contar ahora» (CG-01 a
  CG-12) y la lectura guardada en la tablet: reabrir sin pedir, actualización
  de fondo, mínimo, lecturas lentas y desvincular (CG-13 a CG-18). Las
  existencias se mandan en segundo plano: reintentos sin duplicar, recontar y
  rechazos (CG-19 a CG-23). En la tablet de 8.7" se revisa en TB-09 a TB-11.
- `tests/reporte/` (**RC**): el reporte del corte por correo visto desde la
  tablet: sale solo al cerrar la caja, «Reporte enviado hoy …», reenviar con
  confirmación y «Correo enviado exitosamente», fallas del correo, sin internet
  y sin hoja vinculada.
- La hoja simulada puede fallar a propósito (`fallarSiguiente`,
  `perderSiguienteRespuesta`, `fallarSiguienteCorreo`) para probar reintentos
  sin duplicados.
- **Correo simulado:** `MailApp` no sale a internet; la hoja simulada guarda
  cada correo en `hoja.correos` (para, asunto, texto y HTML) y la dueña de la
  hoja es `CORREO_DUENA` (un correo de ejemplo).
- La prueba con una hoja de Google real (de pruebas, nunca la de la tienda) es
  el caso manual **MA-02**; el correo real del reporte, **MA-03**.

### Ticket impreso (impresora simulada)

Antes de que cargue la app, cada prueba reemplaza el Bluetooth del navegador
(Web Serial y Web Bluetooth) por una impresora simulada (`src/fixtures/impresora.ts`)
que le pasa a la prueba cada byte. `src/utils/ticket-impreso.ts` lee esos bytes
ESC/POS como los imprimiría la impresora (renglones, negritas, tamaño doble,
página de códigos, corte) y `src/factories/ticket.ts` arma, sin usar el código
de la app, el ticket que debe salir.

- Las ventas (VG, VA, BU) imprimen su ticket y comparan el papel renglón por
  renglón, y la vista previa de la pantalla contra el papel.
- `tests/ticket/` (**TI**): conectar la primera vez, impresora recordada,
  reimprimir, cancelar la lista, impresora apagada, nombres largos, 42 letras y
  sin acentos, impresión de prueba, Bluetooth LE, navegador sin Bluetooth y
  conectar desde el encabezado sin abrir caja.
- Como Chrome para Android: el permiso de Bluetooth clásico se recuerda al
  recargar y el de Bluetooth LE no.
- La impresión en una impresora real es el caso manual **MA-01**.

---

## Estructura

La estructura pedida (Data, Constants, Elements, Instances, Objects, Pages,
Resources, Setup, Tests) adaptada a cómo se organiza un proyecto TypeScript:

| Carpeta | Equivale a | Contenido |
|---|---|---|
| `src/data/` | Data | Los casos del Excel: productos, cantidades, pagos y montos esperados |
| `src/constants/` | Constants | URL del entorno, fondo inicial, textos fijos de la app |
| `src/types/` | Objects | Interfaces de TypeScript: la forma de un caso, un pago, un gasto, una venta esperada |
| `src/factories/` | Instances | Construyen lo que la app debe mostrar a partir de los datos (venta esperada, ticket impreso, corte) y los registros que la tablet sube a la hoja (`registros-hoja.ts`) |
| `src/components/` | Elements | Piezas de pantalla reutilizables con sus localizadores: teclado numérico, diálogo, navegación |
| `src/pages/` | Pages | Una clase por pantalla: localizadores y acciones (abrir caja, agregar producto, pagar…) |
| `src/flows/` | — | Flujos de negocio completos (registrar venta, registrar gastos), reutilizados por el corte |
| `src/fixtures/` | Setup | Preparación de cada prueba: pantallas listas, caja abierta, impresora simulada, limpieza y hoja simulada vinculada (`hoja.ts`) |
| `src/utils/` | Resources | Formato de dinero, lectura del ticket ESC/POS, borrado de datos de la app y la hoja simulada (`hoja-simulada/`) |
| `tests/<módulo>/` | Tests | `ventas-general`, `ventas-alumno`, `busqueda`, `gastos`, `corte`, `ticket`, `hoja`, `sincronizacion`, `reporte` |
| `docs/` | — | `casos-de-prueba.xlsx` |

En C#, *Objects* son las clases con sus propiedades e *Instances* los objetos
creados de esas clases. En TypeScript las propiedades se describen con
interfaces (`types/`) y los objetos se arman con funciones fábrica
(`factories/`). Los localizadores (*Elements*) viven dentro de cada página o
componente, que es la forma habitual del patrón Page Object en Playwright.

## Reglas de las pruebas

- **Datos limpios.** Cada prueba corre en un navegador nuevo. Al terminar, pase o
  falle, borra la base de datos y el almacenamiento de la app y verifica que no
  quedó nada (fixture automático `datosLimpios`).
- **Solo QA.** Antes de empezar, cada prueba confirma que está en la app de QA
  (franja visible). Si apunta a producción, se detiene.
- **Hoja simulada, nunca real.** La hoja de las pruebas vive en memoria y se
  descarta al terminar cada prueba.
- **Impresora simulada, nunca real.** Las pruebas nunca tocan una impresora:
  el Bluetooth del navegador se reemplaza por una impresora simulada que
  guarda los bytes. La impresión real es el caso manual **MA-01**.
- **Correo simulado, nunca real.** Ninguna prueba manda un correo: el reporte
  del corte se queda en la hoja simulada. El correo real es el caso manual
  **MA-03**.
- **El corte es el nodo.** CO-01 repite en una sola sesión todas las ventas y
  gastos de los demás casos (los toma de `src/data`, no los copia) y valida el
  balance por forma de pago.
- **Precios escritos en los datos.** Si cambia un precio en la app, la prueba lo
  detecta. Si el cambio es intencional, actualiza `src/data` y el Excel.
- **Identificadores estables.** Las pruebas usan roles accesibles y los
  `data-testid` de la app. Si la app cambia uno, actualiza la página
  correspondiente en `src/pages`.
