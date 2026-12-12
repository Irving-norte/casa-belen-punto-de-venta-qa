/** Fondo con el que la preparación abre la caja (pesos). */
export const FONDO_INICIAL = 500

/** Tablet del mostrador, horizontal. */
export const TABLET_HORIZONTAL = { width: 1280, height: 800 } as const

/**
 * Tamaño del catálogo inicial de la hoja (apps-script/CatalogoInicial.gs),
 * escrito a mano: si la app agrega o quita productos de arranque, cambia aquí.
 * Correcciones de Irving del 2026-12-02: 206 → 231.
 */
export const CATALOGO_INICIAL = { categorias: 16, productos: 231 } as const

/**
 * Tablet del mostrador de verdad: Samsung Galaxy Tab A11 (SM-X133), 8.7", pantalla
 * de 1340×800 píxeles físicos. Los píxeles CSS dependen de la densidad que use
 * Samsung y aún no están medidos (pantalla Sincronización → «Esta pantalla»):
 * estos son el caso APRETADO (densidad ~1.4). Si en esto se ve bien, en algo
 * mayor también. Cuando se mida, se agregan proyectos con el tamaño exacto.
 */
export const TABLET_8_7_HORIZONTAL = { width: 960, height: 540 } as const
export const TABLET_8_7_VERTICAL = { width: 540, height: 960 } as const
