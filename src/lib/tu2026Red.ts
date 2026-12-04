// Sin mongodb a propósito: lo importa MBTu2026.tsx ('use client').
/** El dato que va en piezas para redes y en el correo. Captación sin cifras (Ale, 3-dic: «6 exclusivas firmadas de 13»
 *  no se lee bien) y Mejor conversión en %; la foto fija al 30-nov todavía lo trae, por eso se filtra aquí y no sólo al calcular. */
export function datoRed(p: { key: string }, g: { valor: string; valorRed: string; detalleRed: string }): string {
    if (p.key === 'captacion') return '';
    // Mejor conversión en porcentaje, no «3 de 40» (Ale, 3-dic); `valor` ya viene como «7.5%»
    if (p.key === 'conversion') return `${g.valor} de las personas que le escribieron cerraron`;
    return `${g.valorRed} ${g.detalleRed}`.trim();
}
