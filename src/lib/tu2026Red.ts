// Sin mongodb a propósito: lo importa MBTu2026.tsx ('use client').
/** El dato que va en piezas para redes y en el correo. Captación sin cifras (Ale, 3-dic: «6 exclusivas firmadas de 13»
 *  no se lee bien); la foto fija al 30-nov todavía lo trae, por eso se filtra aquí y no sólo al calcular. */
export function datoRed(p: { key: string }, g: { valorRed: string; detalleRed: string }): string {
    return p.key === 'captacion' ? '' : `${g.valorRed} ${g.detalleRed}`.trim();
}
