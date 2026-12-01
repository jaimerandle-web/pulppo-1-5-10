// «Tu 2026» de la Inmobiliaria DEMO (/mb/demo): para enseñar la pestaña en vivo en la Master Experience sin
// exponer a ninguna inmobiliaria frente a sus competidores (Ale, 1-dic-2026).
//
// - NO escribe nada en Mongo. Los agregados de la demo se inventan aquí y se meten en una COPIA de los de la red,
//   así pasan por el mismo cálculo (armarTuAnio) que una inmobiliaria real: mismos logros, pendientes, umbrales,
//   embudo y tasas contra el promedio real de Pulppo.
// - La historia que cuenta es la de la comunidad en 2026: creció en leads, captaciones y cierres de venta, pero
//   convirtió una parte menor a visita (justo el mensaje de la presentación: «Crecimos. Ahora toca convertir»).
// - Asesores: los mismos nombres inventados de la demo de /mb (lib/mbDemo.ts, verificados contra la base).
// - Inventario, calidad y precio salen de la cartera sintética de la demo, para que cuadren con la pestaña Propiedades.

import { ASESORES, demoData } from './mbDemo';
import {
    AÑO, PREMIO_TXT, armarTuAnio, corte, corteTexto, fmtVal, inventarioHoy, nuevaInmo, red,
    type Diploma, type Equipo, type Ganador, type Inmo, type Inventario, type NivelKey, type Premio, type Reconocimientos, type Red, type TuAnio, type Venta,
} from './tu2026';

export const DEMO_NOMBRE = 'Inmobiliaria Demo';

type Totales = {
    cobrada: number; venta: number; renta: number; leads: number; visitas: number;
    personas: number; visitaron: number; ofertaron: number; cerraron: number;
    captaciones: number; exclusivas: number; firmadas: number; cobrando: number; ascensos: number; ticket: number;
};
const AÑOS: Record<number, Totales> = {
    [AÑO - 2]: { cobrada: 3_150_000, venta: 13, renta: 9, leads: 2050, visitas: 248, personas: 1480, visitaron: 186, ofertaron: 38, cerraron: 11,
        captaciones: 72, exclusivas: 21, firmadas: 8, cobrando: 5, ascensos: 0, ticket: 6_200_000 },
    [AÑO - 1]: { cobrada: 3_920_000, venta: 16, renta: 12, leads: 2610, visitas: 301, personas: 1890, visitaron: 224, ofertaron: 46, cerraron: 13,
        captaciones: 84, exclusivas: 26, firmadas: 11, cobrando: 6, ascensos: 1, ticket: 6_600_000 },
    [AÑO]: { cobrada: 4_610_000, venta: 21, renta: 11, leads: 3680, visitas: 322, personas: 2690, visitaron: 236, ofertaron: 54, cerraron: 12,
        captaciones: 117, exclusivas: 38, firmadas: 18, cobrando: 7, ascensos: 2, ticket: 7_100_000 },
};
// el año arranca tranquilo y cierra más fuerte (para que salga el logro «cerraste más fuerte»)
const PESO_MES = [0.07, 0.07, 0.08, 0.08, 0.09, 0.09, 0.09, 0.1, 0.1, 0.11, 0.12, 0.1];

/** Reparte un total entre los meses según PESO_MES, con enteros que suman exacto (residuo mayor). */
function repartir(total: number, meses: number, entero = true): number[] {
    const w = PESO_MES.slice(0, meses), s = w.reduce((a, b) => a + b, 0);
    const crudo = w.map((x) => (total * x) / s);
    if (!entero) return crudo.map((x) => Math.round(x / 1000) * 1000);
    const base = crudo.map(Math.floor);
    let falta = total - base.reduce((a, b) => a + b, 0);
    const orden = crudo.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0]);
    for (const [, i] of orden) { if (falta-- <= 0) break; base[i] += 1; }
    return [...base, ...Array(12 - meses).fill(0)];
}

const ids = (pre: string, n: number) => new Set(Array.from({ length: n }, (_, i) => `${pre}${i}`));
/** precios de venta alrededor de un ticket mediano, sin aleatoriedad (la demo se ve igual en cada recarga) */
const precios = (n: number, ticket: number) => Array.from({ length: n }, (_, i) => Math.round((ticket * (0.55 + (1.1 * i) / Math.max(n - 1, 1))) / 10_000) * 10_000);

function inmoDe(y: number, mesesCorte: number): Inmo {
    const t = AÑOS[y], r = nuevaInmo();
    r.cobrada = t.cobrada; r.cierresVenta = t.venta; r.cierresRenta = t.renta; r.ventas = precios(t.venta, t.ticket);
    r.leads = t.leads; r.visitas = t.visitas; r.captaciones = t.captaciones; r.exclusivas = t.exclusivas; r.firmadas = t.firmadas;
    r.ascensos = t.ascensos; r.ofertas = t.ofertaron;
    // personas: las que visitaron, ofertaron y cerraron son subconjuntos de las que escribieron (casi todos los cierres visitaron).
    // Cerraron ≪ cierres totales, como en la red: muchos cierres vienen de cartera y brokers externos, no de un lead del año.
    r.contactos = ids('p', t.personas);
    r.contactosVisita = ids('p', t.visitaron);
    r.contactosOferta = ids('p', t.ofertaron);
    r.contactosCierre = new Set([...ids('p', t.cerraron - 2), `p${t.personas - 1}`, `p${t.personas - 2}`]);
    r.asesoresCobro = ids('a', t.cobrando);
    r.opsCobradas = ids('o', t.venta + t.renta);
    r.mes = {
        leads: repartir(t.leads, mesesCorte), visitas: repartir(t.visitas, mesesCorte), cierres: repartir(t.venta + t.renta, mesesCorte),
        cobrada: repartir(t.cobrada, mesesCorte, false), captaciones: repartir(t.captaciones, mesesCorte), firmadas: repartir(t.firmadas, mesesCorte),
    };
    return r;
}

const MX = 6 * 3600_000;
const fecha = (m: number, d: number) => new Date(Date.UTC(AÑO, m, d) + MX + 13 * 3600_000);

function ventasDemo(): Venta[] {
    const t = AÑOS[AÑO];
    const vs = precios(t.venta, t.ticket).map((v, i): Venta => ({ e: null, v, codigo: `DEM-${120 + i * 7}`, closed: fecha(i % 10, 5 + (i % 20)), created: null, cid: null, raw: null, tipo: 'Departamento' }));
    vs.push({ e: null, v: 18_400_000, codigo: 'DEM-214', closed: fecha(9, 14), created: null, cid: null, raw: null, tipo: 'Casa' });
    return vs;
}

function inventarioDemo(): Inventario {
    const d = demoData(), props = d.props;
    // la cartera demo usa «En precio» donde la real dice «Óptimo»
    const conPrecio = props.filter((x) => x.estado !== 'Haz ACM');
    return {
        hoy: { venta: d.nVenta, renta: d.nRenta }, ene: { venta: Math.round(d.nVenta * 0.84), renta: d.nRenta + 3 },
        calidadAlta: props.length ? props.filter((x) => x.calidad === 'Alta').length / props.length : null,
        enPrecio: conPrecio.length ? conPrecio.filter((x) => x.estado === 'Óptimo' || x.estado === 'En precio').length / conPrecio.length : null,
        conPrecio: conPrecio.length,
    };
}

// el equipo: quién es quién en la demo (suma los totales de 2026). Camila llegó en noviembre: sin actividad todavía.
const EQUIPO: Array<{ nombre: string; nivel: NivelKey; leads: number; visitas: number; cierres: number; captaciones: number; exclusivas: number; subio: string | null }> = [
    { nombre: ASESORES[1], nivel: 'elite', leads: 640, visitas: 78, cierres: 8, captaciones: 22, exclusivas: 7, subio: null },
    { nombre: ASESORES[2], nivel: 'professional', leads: 290, visitas: 61, cierres: 7, captaciones: 18, exclusivas: 9, subio: 'Estándar → Profesional' },
    { nombre: ASESORES[0], nivel: 'professional', leads: 520, visitas: 44, cierres: 6, captaciones: 21, exclusivas: 6, subio: null },
    { nombre: ASESORES[3], nivel: 'professional', leads: 610, visitas: 39, cierres: 4, captaciones: 24, exclusivas: 11, subio: null },
    { nombre: ASESORES[4], nivel: 'elite', leads: 480, visitas: 31, cierres: 4, captaciones: 13, exclusivas: 3, subio: 'Profesional → Élite' },
    { nombre: ASESORES[6], nivel: 'standard', leads: 560, visitas: 49, cierres: 2, captaciones: 11, exclusivas: 1, subio: null },
    { nombre: ASESORES[5], nivel: 'standard', leads: 580, visitas: 20, cierres: 1, captaciones: 8, exclusivas: 1, subio: null },
    { nombre: ASESORES[7], nivel: 'standard', leads: 0, visitas: 0, cierres: 0, captaciones: 0, exclusivas: 0, subio: null },
];

function equipoDemo(): Equipo {
    return {
        activos: EQUIPO.length,
        filas: EQUIPO.map(({ nombre, nivel, leads, visitas, cierres }) => ({ nombre, nivel, leads, visitas, cierres })),
        sinLeads: [{ nombre: ASESORES[7], ultimo: null }],
        tareasVencidas: 23, tareasPendientes: 61,
    };
}

/** «Tu año» de la demo: agregados inventados + el mismo cálculo y las mismas tasas de red que una inmobiliaria real. */
export async function tuAnioDemo(): Promise<TuAnio> {
    const c = corte();
    const años = [AÑO - 2, AÑO - 1, AÑO];
    const [reales, inv] = await Promise.all([Promise.all(años.map((y) => red(y, c))), inventarioHoy()]);
    const meses = c[0] + (c[1] > 1 ? 1 : 0);
    const R: Record<number, Red> = {};
    años.forEach((y, i) => {
        const r = reales[i];
        // copia: la demo NUNCA se mete en el caché de la red que usan las inmobiliarias reales
        R[y] = { ...r, inmo: new Map(r.inmo).set(DEMO_NOMBRE, inmoDe(y, y === AÑO ? meses : 12)),
            ventas: y === AÑO ? new Map(r.ventas).set(DEMO_NOMBRE, ventasDemo()) : r.ventas };
    });
    const invDemo = new Map(inv).set(DEMO_NOMBRE, demoData().nProps);
    const d = await armarTuAnio(DEMO_NOMBRE, R, invDemo, c, async () => [inventarioDemo(), equipoDemo()]);
    // la demo se proyecta frente a masters: nada de pares (spoiler de la gala)
    return { ...d, pares: null, metricas: d.metricas.map((m) => ({ ...m, pares: null, pctl: null })) };
}

// ── reconocimientos ──
const persona = (nombre: string, lugar: number, valor: string, detalle: string, valorRed = valor, detalleRed = detalle, badge?: NivelKey): Ganador => {
    const [first, ...resto] = nombre.split(' ');
    const e = EQUIPO.find((x) => x.nombre === nombre);
    return { email: `demo-${nombre.toLowerCase().replace(/\W+/g, '-')}@demo`, nombre, first, last: resto.join(' '), photo: null,
        nivel: e ? { elite: 'Élite', professional: 'Profesional', standard: 'Estándar' }[e.nivel] : null, lugar, valor, detalle, valorRed, detalleRed, badge };
};
const $ = (v: number) => fmtVal(v, 'money');

export function reconocimientosDemo(): Reconocimientos {
    const [paulina, andres, lucero, joaquin, bruno, ivanna, rodrigo] = ASESORES;
    const premios: Premio[] = [
        { key: 'broker', ...PREMIO_TXT.broker, podio: [
            persona(andres, 1, $(1_180_000), '8 operaciones', 'Mayor comisión', `cobrada en ${DEMO_NOMBRE}`),
            persona(lucero, 2, $(940_000), '7 operaciones', '', ''), persona(paulina, 3, $(760_000), '6 operaciones', '', '')] },
        { key: 'captacion', ...PREMIO_TXT.captacion, podio: [
            persona(joaquin, 1, '6 exclusivas firmadas', 'de 11 exclusivas'), persona(lucero, 2, '4 exclusivas firmadas', 'de 9 exclusivas'),
            persona(andres, 3, '3 exclusivas firmadas', 'de 7 exclusivas')] },
        { key: 'relampago', ...PREMIO_TXT.relampago, podio: [
            persona(ivanna, 1, '3 min', '212 leads respondidos', '3 min', 'para contestar a sus clientes'),
            persona(andres, 2, '6 min', '488 leads respondidos', '6 min', 'para contestar a sus clientes'),
            persona(rodrigo, 3, '11 min', '301 leads respondidos', '11 min', 'para contestar a sus clientes')] },
        { key: 'visitas', ...PREMIO_TXT.visitas, podio: [
            persona(andres, 1, '78 visitas', '640 leads atendidos', '78 visitas', 'en el año'),
            persona(lucero, 2, '61 visitas', '290 leads atendidos', '61 visitas', 'en el año'),
            persona(rodrigo, 3, '49 visitas', '560 leads atendidos', '49 visitas', 'en el año')] },
        { key: 'conversion', ...PREMIO_TXT.conversion, podio: [
            persona(lucero, 1, '2.4%', '7 de 290 personas', '7 de 290', 'personas que le escribieron cerraron'),
            persona(andres, 2, '1.3%', '8 de 640 personas', '8 de 640', 'personas que le escribieron cerraron'),
            persona(paulina, 3, '1.2%', '6 de 520 personas', '6 de 520', 'personas que le escribieron cerraron')] },
        { key: 'ventaMayor', ...PREMIO_TXT.ventaMayor, podio: [
            persona(paulina, 1, $(18_400_000), 'DEM-214', '', ''), persona(andres, 2, $(12_900_000), 'DEM-169', '', ''),
            persona(joaquin, 3, $(11_200_000), 'DEM-155', '', '')] },
        { key: 'ventaRapida', ...PREMIO_TXT.ventaRapida, podio: [
            persona(bruno, 1, '19 días', `DEM-188 · ${$(6_800_000)}`, '19 días', 'del primer contacto al cierre'),
            persona(ivanna, 2, '27 días', `DEM-141 · ${$(4_300_000)}`, '27 días', 'del primer contacto al cierre'),
            persona(andres, 3, '34 días', `DEM-176 · ${$(9_100_000)}`, '34 días', 'del primer contacto al cierre')] },
        { key: 'ascenso', ...PREMIO_TXT.ascenso, varios: true, podio: [
            persona(bruno, 1, 'Profesional → Élite', 'desde agosto', 'Profesional → Élite', 'desde agosto', 'elite'),
            persona(lucero, 1, 'Estándar → Profesional', 'desde mayo', 'Estándar → Profesional', 'desde mayo', 'professional')] },
    ];
    const equipo: Diploma[] = EQUIPO.map((x) => {
        const g = persona(x.nombre, 1, '', '');
        return { email: g.email, nombre: x.nombre, first: g.first, last: g.last, photo: null, nivel: x.nivel,
            cierres: x.cierres, visitas: x.visitas, captaciones: x.captaciones, exclusivas: x.exclusivas, subio: x.subio };
    });
    return { inmobiliaria: DEMO_NOMBRE, logo: null, corte: corteTexto(corte()), año: AÑO, premios, masters: [paulina], equipo, generado: new Date().toISOString() };
}
