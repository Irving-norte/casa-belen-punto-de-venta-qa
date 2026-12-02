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
