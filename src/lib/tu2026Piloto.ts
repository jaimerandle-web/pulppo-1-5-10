// Quién ve la pestaña «Tu 2026» de /mb (cierre de año para la Master Experience del 3-dic-2026).
//
// - Equipo interno: TODAS las inmobiliarias desde ya (las KAMs preparan sus 1:1 antes del evento).
// - Masters: ABIERTA para todas desde el 2-dic-2026 (Ale: «que tengan acceso de una vez»; antes se abría sola el 3-dic).
// El corte se usa en DOS lados: el menú (MBApp) y la API (`/api/mb-tu2026`), para que esconder el botón no
// sea la única barrera.
// - /mb/demo: SIEMPRE (sólo la abre el equipo interno; datos inventados en lib/tu2026Demo.ts) para enseñarla en vivo.

/** Abierta desde el 2-dic-2026 (antes: 3-dic 00:00 MX) */
export const ABRE_TU2026 = Date.parse('2026-12-02T00:00:00-06:00');

/** false = sólo internos (antes del evento) */
export function tu2026Abierta(ahora = Date.now()): boolean {
    return ahora >= ABRE_TU2026;
}

export function verTu2026(companyId: string | null | undefined, interno: boolean): boolean {
    if (!companyId) return false;
    if (companyId === 'demo') return true;
    return interno || tu2026Abierta();
}

/** Botón «Enviar por correo» de Reconocimientos: sólo internos hasta que Ale lo apruebe con la prueba. */
export const CORREO_PARA_MASTERS = false;
export function correoTu2026(interno: boolean): boolean {
    return interno || CORREO_PARA_MASTERS;
}
