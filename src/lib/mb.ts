// Herramienta Master Brokers (borrador): datos a nivel INMOBILIARIA (una company de Mongo).
// Overview (atención + KPIs + red flags + prioridades) + listado con el cruce de mercado (demanda,
// precio vs. oferta MLS y vs. cierres Pulppo, competencia, calidad) + funnel comercial. Datos en vivo.
import { ObjectId, type Db, type Document } from 'mongodb';
import { getDb } from './data';
import { getKam, esBaja } from './kam';
import { refComps, idxPool, sanePpm, type PoolItem, type Subj } from './comparables';
import { fichaToken } from './token';
import { VISITA_OK, cierresInmobiliaria, enHorario, inicioDiaMx, ladoVendedor, leadsUnicosHistYVentana, periodoAnterior } from './mbComun';
import { grupoDe } from './desempenoMb';

const ADVANCED = new Set(['offer', 'offer_blocked', 'contract', 'paying', 'closed']);
// Cierre = 'closed' + 'paying' (la operación ya cerró y está en cobranza). Mismo criterio en /api/mb-metrics.
const CERRADAS = ['closed', 'paying'];
const dig = (d: Document | null | undefined, ...ks: string[]): unknown => {
    let cur: unknown = d;
    for (const k of ks) { if (cur == null || typeof cur !== 'object') return undefined; cur = (cur as Record<string, unknown>)[k]; }
    return cur;
};
const num = (x: unknown): number | null => (typeof x === 'number' && !isNaN(x) ? x : null);
const asDate = (v: unknown): Date | null => (v instanceof Date ? v : typeof v === 'string' && !isNaN(Date.parse(v)) ? new Date(v) : null);
// Primera publicación real (status.history), no la última republicación (publishedAt se reinicia al republicar).
const firstPublished = (p: Document): Date | null => {
    const h = (dig(p, 'status', 'history') as { status?: string; timestamp?: unknown }[] | undefined) || [];
    const ds = h.filter((x) => x?.status === 'published').map((x) => asDate(x?.timestamp)).filter((d): d is Date => !!d);
    return ds.length ? ds.reduce((a, b) => (a < b ? a : b)) : (asDate(dig(p, 'publishedAt')) ?? asDate(dig(p, 'createdAt')));
};
const median = (xs: number[]): number | null => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const pushMap = (m: Map<string, number[]>, k: string, v: number) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
const estadoPrecio = (sp: number | null): string => (sp == null ? 'Haz ACM' : sp <= 1.05 ? 'Óptimo' : sp <= 1.2 ? 'No competitivo' : 'Fuera de mercado');
const CAL: Record<number, string> = { 3: 'Alta', 2: 'Media', 1: 'Baja' };
// Tier de destacado en Inmuebles24 (portals.inmuebles24.type).
const TIER: Record<string, string> = { HOME_COMBO: 'Super', HOME_COMBO_ZONA_DEMAND: 'Super', DESTACADO_COMBO: 'Destacado', DESTACADO_COMBO_ZONA_DEMAND: 'Destacado', SIMPLE_COMBO: 'Simple', OFFLINE: 'Offline' };
const AVISO_I24: Record<string, string> = {
    HOME_COMBO: 'Súper destacado', HOME_COMBO_ZONA_DEMAND: 'Súper destacado zona demand', DESTACADO_COMBO: 'Destacado',
    DESTACADO_COMBO_ZONA_DEMAND: 'Destacado zona demand', SIMPLE_COMBO: 'Simple', OFFLINE: 'Offline', GRATIS: 'Gratis', GRATIS_COMBO: 'Gratis',
};
// Ventanas en días de calendario hora México (regla de toda /mb, mbComun). 🔴 Se recalculan en cada llamada
// (refrescarFechas): antes eran constantes del módulo y en un servidor caliente se quedaban congeladas en la
// fecha en que arrancó. «30 días» = de las 00:00 de hace 29 días a ahora; el previo, el mismo tramo 30 días antes.
// Demanda = búsquedas de los últimos 3 meses (estándar acordado con Ale: mínimo 1 mes, 3 por
// default). Antes era YTD, que en enero medía 3 semanas y en diciembre 12 meses.
let D24 = new Date(), D30 = new Date(), D90 = new Date(), FIN = new Date(), P30 = { desde: new Date(), hasta: new Date() };
function refrescarFechas() {
    const ahora = new Date();
    D24 = inicioDiaMx(ahora, 729); D30 = inicioDiaMx(ahora, 29); D90 = inicioDiaMx(ahora, 89);
    FIN = new Date(ahora.getTime() + 864e5); P30 = periodoAnterior(D30, ahora, 30);
}
const DEMANDA_LABEL = 'últimos 3 meses';
// Nombre completo de un agente, o null si no es usable.
const agName = (a: Document | null | undefined): string | null => {
    if (!a || !dig(a, '_id')) return null;
    const n = [dig(a, 'firstName'), dig(a, 'lastName')].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    return n || null;
};
const normName = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
// Rangos de velocidad de 1ª respuesta (minutos): flash ≤5 · rápida ≤1h · media ≤24h · lento >24h.
export type RespKey = 'flash' | 'rapida' | 'media' | 'lento' | 'sin';
const respBucket = (min: number | null): RespKey => (min == null ? 'sin' : min <= 5 ? 'flash' : min <= 60 ? 'rapida' : min <= 1440 ? 'media' : 'lento');

export interface MBProp {
    id: string; code: string; type: string; op: string; colonia: string; calle: string; asesor: string;
    precio: number | null; estado: string; demanda: number; vsOferta: number | null; vsCierres: number | null;
    compite: number | null; calidad: string; dias: number | null; mesesPub: number | null;
    vistas: number; leads: number; respondidos: number; visitas: number; ofertas: number; cierres: number;
    /** leads únicos que entraron 8 am – 8 pm MX y, de ésos, cuántos siguen sin respuesta (tasa de respuesta) */
    lab: number; labSin: number;
    /** mediana de 1ª respuesta en minutos, sólo leads en horario */
    respMedMin: number | null; oppScore: number; diag: string[]; tier: string;
    /** nivel del aviso en Inmuebles24 con zona demand (columna «Aviso i24» de Propiedades, sólo Diamond House) */
    avisoI24?: string;
    // Token de la ficha: los master brokers (externos) no pasan el middleware con la URL pelada
    // —los rebota a su overview—, así que la liga tiene que ir firmada. Ver src/lib/token.ts.
    /** exclusiva del programa 1·5·10 (`contract.exclusive.pulppo`). Abre el reporte LARGO. */
    p1510: boolean;
    /** `contract.comission` en %. El programa pide 5; el valor más común de la red es 4. */
    comision: number | null;
    token: string;
    // qué le falta a la ficha (para los insights de calidad del overview)
    fotos: number; video: boolean; tour: boolean; amenidades: number;
    // errores de captura evidentes (precio de $30, superficie de 7 millones de m²…)
    errores: string[];
    // cómo se arregla, cuando se puede calcular (ej. la renta por m² × los m² de la propiedad)
    sugerencia: string | null;
}
// Desempeño por asesor para el recap de flags del overview. Solo asesores de la inmobiliaria.
export interface MBAsesor {
    /** leads únicos (90 días); `respondidos`, `fueraSla` y `respMedMin` son sobre `leadsHorario` (8 am – 8 pm MX) */
    name: string; leads: number; leadsHorario: number; respondidos: number; fueraSla: number; respMedMin: number | null;
    visitas: number; cierres: number; comision: number; busquedas: number; clientes: number; propsCompartidas: number;
    green: string[]; red: string[];
    // `agents.whatsapp` = si el asesor tiene su WhatsApp vinculado a la plataforma. Cuando NO
    // lo está, contesta por fuera y `leads.answeredAt` nunca se llena: sus métricas de respuesta
    // salen peores de lo que realmente son. Medido ago-2026 sobre 442 asesores con ≥10 leads en
    // 90 días: los 26 sin vincular abandonan 38.1% de sus leads contra 6.5% de los vinculados,
    // y entre los marcados por "abandona ≥15%" aparecen 3x más de lo que les tocaría.
    // Sirve para ADVERTIR que el número puede estar sesgado, no para excusarlo: 82% de las
    // banderas rojas son de asesores que SÍ tienen WhatsApp vinculado.
    whatsapp: boolean;
}
export type PorOpCal = { alta: number; media: number; baja: number; total: number };
// `doc`, `contrato` y `propietario` NO afectan la calificación de la ficha: son expediente.
// Se cuentan aquí por comodidad, pero en el overview van en su propia fila.
export type PorOpFalta = { video: number; fotos: number; amenidades: number; tour: number; acm: number;
    doc: number; contrato: number; propietario: number; total: number };

// Comercial (oficina, local, bodega, nave, edificio, terreno) vs. residencial: los umbrales de
// precio no pueden ser los mismos, porque en comercial se acostumbra cotizar POR M².
const esComercial = (tipo: string | null) => /oficina|local|bodega|nave|edificio|terreno|industrial|comercial/i.test(tipo || '');

// Errores de captura: lo que está mal escrito, no mal vendido. Umbrales medidos sobre la red
// completa (9,211 publicadas), no elegidos a ojo:
//  · VENTA < $10,000 → 33 casos, todos inequívocos ($1, $30, $400). Entre $10k y $100k solo hay
//    6 y casi todas son terrenos donde el monto podría ser el $/m²: ambiguas, no se marcan.
//  · RENTA residencial < $1,000 → nadie renta una casa en eso.
//  · RENTA comercial < $500 → 39 de 41 son oficinas con montos de $250-$380 sobre superficies de
//    69 a 6,716 m². No son rentas de $370: son $370 POR M² capturados en el campo del total.
//  · Sin superficie es el error más común de todos: 8.3% de la red.
// Son "revisa esto", no "esto está roto".
const erroresDe = (tipo: string | null, op: string, val: number | null, surf: number | null, suites: number | null, fotos: number): string[] => {
    const e: string[] = [];
    const com = esComercial(tipo);
    if (!val || val <= 0) e.push('Sin precio');
    else if (op === 'sale' && val < 10000) e.push('Precio irrisorio');
    else if (op === 'rent' && com && val < 500) e.push('Renta capturada por m²');
    else if (op === 'rent' && !com && val < 1000) e.push('Precio irrisorio');
    else if (op === 'rent' && val > 500000) e.push('Renta con precio de venta');
    if (!surf || surf <= 0) e.push('Sin superficie');
    else if (surf > 5000) e.push('Superficie imposible');
    else if (surf < 20) e.push('Superficie imposible');
    else if (op === 'sale' && val) {
        const ppm = val / surf;
        if (ppm < 3000 || ppm > 300000) e.push('$/m² imposible');
    }
    if ((suites ?? 0) > 15) e.push('Recámaras imposibles');
    if (!fotos) e.push('Sin fotos');
    return e;
};
const ERROR_NOTA: Record<string, string> = {
    'Sin precio': 'no se puede publicar ni comparar sin precio',
    'Precio irrisorio': 'un cero de menos: nadie vende ni renta en ese monto',
    'Renta capturada por m²': 'el monto parece el precio POR M² al mes, no la renta total. Multiplícalo por los m² de la propiedad para capturar la renta correcta',
    'Renta con precio de venta': 'parece el precio de venta capturado como renta mensual',
    'Sin superficie': 'sin m² no se puede calcular $/m² ni comparar contra el mercado',
    'Superficie imposible': 'los m² capturados no corresponden al tipo de propiedad',
    '$/m² imposible': 'el precio y la superficie no cuadran entre sí',
    'Recámaras imposibles': 'el número de recámaras está fuera de lo real',
    'Sin fotos': 'una publicación sin fotos no recibe contactos',
};

export interface MBZona {
    // `leads` aquí son los de los ÚLTIMOS 90 DÍAS, no los históricos (a diferencia de MBProp.leads).
    // Misma ventana que `demanda`, para que la fila se lea de corrido. Con el histórico, una zona
    // con inventario viejo salía "mejor" solo por haber acumulado más tiempo: medido ago-2026, en
    // 6 de 8 zonas de Andina y de Diamond House cambiaba el orden al poner la ventana.
    nb: string; n: number; leads: number; demanda: number; oferta: number;
    // pulppo = todo el inventario publicado de la red en esa colonia (incluye el propio):
    // contesta "de lo que Pulppo tiene aquí, ¿cuánto es mío?".
    pulppo: number;
    // ofertaBruta = anuncios sin deduplicar. Se guarda para poder mostrar de dónde sale el
    // número limpio; la diferencia entre los dos es el re-publicado entre portales.
    ofertaBruta: number;
    vsOferta: number | null; vsCierres: number | null;
}
// Actividad comercial de propiedades que YA NO están en el inventario publicado: al cerrarse, una
// propiedad pasa a `completed` y sale del listado. Medido ago-2026: de 4,679 propiedades con oferta
// o cierre, solo el 2% sigue `published` (75% completed, 23% cancelled). Contando únicamente el
// inventario vivo, las dos últimas barras del funnel daban ~0 siempre y "Lead → cierre" marcaba
// 0.00%. Se traen aparte —no entran a la tabla ni a los KPIs del overview, que son sobre inventario
// vivo— con los campos necesarios para que respondan a los filtros del listado.
export interface MBFuera {
    code: string; type: string; op: string; colonia: string; asesor: string;
    vistas: number; leads: number; respondidos: number; visitas: number; ofertas: number; cierres: number;
    lab: number; labSin: number;
}
/** Cierre donde la inmobiliaria SÓLO trajo al comprador: la propiedad es de otra, así que no tiene fila
 *  en el listado, pero sí es un cierre suyo (Ale, oct-2026: «sí hay que contarlas»). */
export interface MBCierreComprador { fecha: string; op: string; asesor: string; codigo: string | null }
export interface MBData {
    companyId: string; name: string; nProps: number; nVenta: number; nRenta: number; captaciones90: number;
    vistas: number; leads: number; respondidos: number; visitas: number; ofertas: number; cierres: number; sinLeads: number;
    leads30: number; leads30prev: number; resp: Record<RespKey, number>; respMedMin: number | null;
    calAltaPct: number; benchAltaPct: number; props: MBProp[];
    // split venta/renta para los KPIs del overview
    calAltaVenta: number; calAltaRenta: number;
    leads30V: number; leads30R: number; leads30prevV: number; leads30prevR: number;
    respV: Record<RespKey, number>; respR: Record<RespKey, number>;
    /** sin responder en 30 días, sobre TODOS los leads (a cualquier hora); `resp` es la velocidad, sólo en horario */
    sin30: number; sin30V: number; sin30R: number;
    // --- calidad de ficha: # por nivel y qué falta para subir de nivel ---
    // Medido en toda la red: el ÚNICO factor que separa Media de Alta es el VIDEO (100% de las
    // Alta lo tienen vs 32% de las Media). Fotos, descripción, tour y planos son planos entre
    // niveles, así que recomendar un tour para "subir la calidad" es mal consejo.
    // calidad y huecos de ficha, partidos venta/renta: en la red la renta trae mucho mejor ficha
    // que la venta, y un total los promedia y esconde el problema.
    calidad: PorOpCal; calidadVenta: PorOpCal; calidadRenta: PorOpCal;
    falta: PorOpFalta; faltaVenta: PorOpFalta; faltaRenta: PorOpFalta;
    // propiedades con errores de captura evidentes, agrupadas por tipo de error
    errores: { tipo: string; n: number; nota: string; ejemplo: string | null }[]; nErrores: number;
    // --- zonas (la sección que más le gusta a Ale, ahora también en el overview) ---
    zonas: MBZona[]; demandaLabel: string;
    // --- asesores con sus flags, para el recap del overview ---
    asesores: MBAsesor[];
    // --- ofertas/cierres fuera del inventario vivo: SOLO para el funnel (ver MBFuera) ---
    fuera: MBFuera[];
    // --- cierres donde sólo trajo al comprador (histórico): se suman al funnel y al KPI ---
    cierresComprador: MBCierreComprador[];
}

const countBy = async (coll: string, field: string, match: Document): Promise<Map<string, number>> => {
    const db = await getDb();
    const rows = await db.collection(coll).aggregate([{ $match: match }, { $group: { _id: `$${field}`, n: { $sum: 1 } } }]).toArray();
    return new Map(rows.map((r) => [String(r._id), r.n as number]));
};
// Comparables ($/m² vs oferta y vs cierres, competencia) → src/lib/comparables.ts (compartido con analisis.ts).

// Benchmark de comunidad: % de fichas en calidad Alta de las MEJORES inmobiliarias (top 20% con ≥10 props).
// Cacheado 10 min por instancia (cambia lento y es un escaneo global).
let _bench: { pct: number; at: number } | null = null;
async function communityAltaPct(db: Awaited<ReturnType<typeof getDb>>): Promise<number> {
    if (_bench && Date.now() - _bench.at < 600000) return _bench.pct;
    const rows = await db.collection('properties').aggregate([
        { $match: { 'status.last': 'published' } },
        { $group: { _id: '$company._id', total: { $sum: 1 }, alta: { $sum: { $cond: [{ $eq: ['$qualityScore', 3] }, 1, 0] } } } },
        { $match: { total: { $gte: 10 } } }
    ], { allowDiskUse: true }).toArray();
    const pcts = rows.map((r) => (r.alta as number) / (r.total as number)).sort((a, b) => b - a);
    const top = pcts.slice(0, Math.max(1, Math.ceil(pcts.length * 0.2)));
    const pct = Math.round((median(top) ?? 0) * 100);
    _bench = { pct, at: Date.now() };
    return pct;
}

// Mercado de las colonias de la inmobiliaria (demanda, oferta deduplicada, red Pulppo, cierres comparables
// y el benchmark de calidad). Sólo depende de las colonias, por eso corre en paralelo a los leads.
async function mercadoZonas(db: Db, nbids: string[]) {
    // --- mercado por zona ---
    // demanda partida por operación: a cada propiedad se le asigna la demanda de SU operación (venta/renta).
    const demandSale = new Map<string, number>(), demandRent = new Map<string, number>();
    if (nbids.length) {
        const dr = await db.collection('searches').aggregate([
            { $match: { 'filters.addresses.id': { $in: nbids }, createdAt: { $gte: D90 } } },
            { $unwind: '$filters.addresses' }, { $match: { 'filters.addresses.id': { $in: nbids } } },
            { $group: { _id: '$filters.addresses.id',
                sale: { $sum: { $cond: [{ $eq: ['$filters.operation', 'sale'] }, 1, 0] } },
                rent: { $sum: { $cond: [{ $eq: ['$filters.operation', 'rent'] }, 1, 0] } } } }
        ], { allowDiskUse: true }).toArray();
        for (const r of dr) { demandSale.set(String(r._id), r.sale as number); demandRent.set(String(r._id), r.rent as number); }
    }
    // Oferta = el MERCADO de la colonia: red Pulppo (properties) + MLS de portales.
    //
    // Un mismo inmueble aparece MUCHAS veces en el MLS: lo re-publican varios portales
    // (propiedadesDotCom, easybroker, inmuebles24) y varias agencias a la vez. Medido en
    // ago-2026 sobre las 12 colonias con más inventario: de 35,880 anuncios, ~39% eran la
    // misma propiedad repetida (en Polanco un depa de Rubén Darío 43 aparecía 42 veces).
    // Sin deduplicar, "mercado" se infla entre 1.2x y 2.3x según la colonia.
    //
    // Se deduplica por FIRMA = colonia + tipo + m² + precio. Es la huella que sobrevive al
    // re-scrapeo (el título y las fotos no: cada portal re-hostea sus imágenes, por eso solo
    // 11-19% de las copias comparten URL de foto y ese camino no sirve como llave).
    //
    // ⚠️ Deduplicar NO es sacar a Pulppo del mercado: nuestras propiedades SON oferta y se
    // conservan. Por eso `properties` se procesa PRIMERO — la copia que sobrevive es la
    // nuestra — y del MLS solo se descarta lo que ya vimos. Un anuncio de Pulppo en el MLS
    // cuya gemela no esté en el pool (por datos incompletos) se conserva: son 40 de 718 y
    // borrarlos a ciegas subcontaría el mercado.
    //
    // Límite conocido: en zonas de desarrollo (Temozón, Cholul) varias unidades idénticas al
    // mismo precio comparten firma y se colapsan en una. Es deliberado — para quien vende,
    // un desarrollo con 40 unidades iguales es UN producto que le compite, no 40.
    const offByNb = new Map<string, PoolItem[]>(), offByCi = new Map<string, PoolItem[]>();
    const ofertaBruta = new Map<string, number>();
    if (nbids.length) {
        const firmas = new Set<string>();
        for (const coll of ['properties', 'mls']) {
            const cur = db.collection(coll).find(
                { 'address.neighborhood.id': { $in: nbids }, 'status.last': 'published', 'listing.operation': 'sale', 'attributes.totalSurface': { $gt: 0 }, 'listing.value': { $gt: 0 } },
                { projection: { type: 1, 'address.neighborhood.id': 1, 'address.city.id': 1, 'listing.value': 1, 'attributes.totalSurface': 1, 'attributes.suites': 1 } }
            );
            for await (const p of cur) {
                const v = num(dig(p, 'listing', 'value')), s = num(dig(p, 'attributes', 'totalSurface'));
                if (!v || !s || s <= 0) continue;
                const ppm = v / s;
                if (!sanePpm(ppm)) continue;   // misma guarda de extremos que aplicaba idxPool
                const nb = (dig(p, 'address', 'neighborhood', 'id') as string) ?? null;
                const type = (p.type as string) ?? '—';
                if (nb) ofertaBruta.set(nb, (ofertaBruta.get(nb) ?? 0) + 1);
                const firma = `${nb}|${type}|${Math.round(s)}|${Math.round(v)}`;
                if (firmas.has(firma)) continue;
                firmas.add(firma);
                const it: PoolItem = { id: String(p._id), nb, ci: (dig(p, 'address', 'city', 'id') as string) ?? null, type, surf: s, suites: num(dig(p, 'attributes', 'suites')), ppm };
                idxPool(offByNb, offByCi, it);
            }
        }
    }

    // Inventario de TODA la red Pulppo por colonia (cualquier operación, igual que "tus props",
    // para que el cociente tus/Pulppo sea comparable).
    const pulppoByNb = new Map<string, number>();
    if (nbids.length) {
        const pr = await db.collection('properties').aggregate([
            { $match: { 'address.neighborhood.id': { $in: nbids }, 'status.last': 'published' } },
            { $group: { _id: '$address.neighborhood.id', n: { $sum: 1 } } }
        ], { allowDiskUse: true }).toArray();
        for (const r of pr) pulppoByNb.set(String(r._id), r.n as number);
    }
    const cloByNb = new Map<string, PoolItem[]>(), cloByCi = new Map<string, PoolItem[]>();
    const ops = await db.collection('operations').find(
        { 'status.last': { $in: ['closed', 'paying'] }, closedAt: { $gte: D24 }, 'property.listing.operation': 'sale' },
        { projection: { 'property._id': 1, 'closeValue.value': 1 } }
    ).toArray();
    const opVal = new Map<string, number>();
    for (const o of ops) { const pid = dig(o, 'property', '_id'); const v = num(dig(o, 'closeValue', 'value')); if (pid && v) opVal.set(String(pid), v); }
    if (opVal.size) {
        const opProps = await db.collection('properties').find(
            { _id: { $in: [...opVal.keys()].map((h) => new ObjectId(h)) } },
            { projection: { type: 1, 'address.neighborhood.id': 1, 'address.city.id': 1, 'attributes.totalSurface': 1, 'attributes.suites': 1 } }
        ).toArray();
        for (const p of opProps) {
            const s = num(dig(p, 'attributes', 'totalSurface')); const v = opVal.get(String(p._id));
            if (!s || s <= 0 || !v) continue;
            const it: PoolItem = { id: String(p._id), nb: (dig(p, 'address', 'neighborhood', 'id') as string) ?? null, ci: (dig(p, 'address', 'city', 'id') as string) ?? null, type: (p.type as string) ?? '—', surf: s, suites: num(dig(p, 'attributes', 'suites')), ppm: v / s };
            idxPool(cloByNb, cloByCi, it);
        }
    }
    const benchAltaPct = await communityAltaPct(db);
    return { demandSale, demandRent, offByNb, offByCi, ofertaBruta, pulppoByNb, cloByNb, cloByCi, benchAltaPct };
}

export async function fetchInmobiliaria(companyId: string): Promise<MBData | null> {
    let cid: ObjectId;
    try { cid = new ObjectId(companyId); } catch { return null; }
    refrescarFechas();
    const db = await getDb();
    // la inmobiliaria = su grupo de compañías (desempenoMb.grupoDe), igual que todas las pestañas de /mb
    const comps = (await grupoDe(companyId)).ids.map((x) => new ObjectId(x));
    const props = await db.collection('properties').find(
        { 'company._id': { $in: comps }, 'status.last': 'published' },
        { projection: { internalId: 1, type: 1, listing: 1, acm: 1, qualityScore: 1, 'attributes.totalSurface': 1, 'attributes.suites': 1, address: 1, agent: 1, publishedAt: 1, createdAt: 1, 'status.history': 1, company: 1, 'portals.inmuebles24.type': 1, 'portals.inmuebles24.company': 1, 'files.type': 1, 'contract.url': 1, 'contract.exclusive.pulppo': 1, 'contract.comission': 1, 'contact.phone': 1, 'contact.email': 1 } }
    ).toArray();
    if (!props.length) return null;
    const name = (dig(props[0], 'company', 'name') as string) ?? 'Inmobiliaria';
    const ids = props.map((p) => p._id as ObjectId);
    const nbids = [...new Set(props.map((p) => dig(p, 'address', 'neighborhood', 'id')).filter(Boolean))] as string[];

    // --- leads: conteo, 30d vs previos, y tiempo de 1ª respuesta (answeredAt - createdAt) ---
    // LEADS ÚNICOS con el cargador de toda /mb (mbComun.leadsUnicos): de la inmobiliaria por compañía O por
    // propiedad (cualquier estatus), sin spam, primera vez del par contacto + propiedad en 400 días. Mismo número
    // que Marketing, Consultas y Desempeño. `hist` (sin corte) = detalle por propiedad «Todo (histórico)».
    // Del asesor sólo id y nombre: traer `agent` completo triplicaba el tiempo (DH: 21 s → 7 s, dic-2026).
    const PROJ = { answeredAt: 1, 'agent._id': 1, 'agent.firstName': 1, 'agent.lastName': 1, 'property.listing.operation': 1 };
    // Mercado y cierres no dependen de los leads: arrancan ya y se esperan donde se usan (el panel
    // tardaba 30–60 s haciendo todo en fila; los brokers veían la página en blanco y «botones que no hacen nada»).
    const mercadoP = mercadoZonas(db, nbids);
    const cierresP = cierresInmobiliaria(String(cid), new Date(0), new Date(Date.now() + 864e5));
    // no dejar promesas rechazadas sin manejar si algo de en medio truena; el error real sale en el await
    mercadoP.catch(() => {}); cierresP.catch(() => {});
    const { hist, ventana: recientes } = await leadsUnicosHistYVentana(db, comps, D90, FIN, PROJ);
    const pidOp = new Map(props.map((p) => [String(p._id), dig(p, 'listing', 'operation') as string]));
    // asesores DE la inmobiliaria (por el inventario que traen). Un broker de otra inmobiliaria
    // puede atender un lead sobre tu inventario y no debe aparecer como si fuera de tu equipo.
    const internos = new Map<string, string>();
    for (const p of props) { const a = dig(p, 'agent') as Document | undefined; const n = agName(a); if (a && n) internos.set(String(dig(a, '_id')), n); }

    // UNIVERSO DE LOS ASESORES: todas las propiedades de la inmobiliaria, no solo las publicadas
    // hoy. Juzgar cómo trabaja una persona ignorando los leads de lo que ya vendió o pausó la
    // deja mal medida (en pruebas, un asesor pasaba de 50% a 67% de leads fuera de SLA).
    const allProps = await db.collection('properties').find({ 'company._id': { $in: comps } },
        { projection: { agent: 1 } }).toArray();
    const allIds = allProps.map((p) => p._id as ObjectId);
    const allAgent = new Map(allProps.map((p) => [String(p._id), dig(p, 'agent') as Document | undefined]));
    for (const p of allProps) { const a = dig(p, 'agent') as Document | undefined; const n = agName(a); if (a && n && !internos.has(String(dig(a, '_id')))) internos.set(String(dig(a, '_id')), n); }

    // WhatsApp vinculado por asesor (ver el comentario de MBAsesor.whatsapp). `agents._id` es
    // ObjectId y coincide con `properties.agent._id`, así que el join es directo.
    // Ante la duda se asume vinculado: es preferible no avisar que marcar a alguien de más.
    const waByName = new Map<string, boolean>();
    {
        const oids = [...internos.keys()].map((h) => { try { return new ObjectId(h); } catch { return null; } })
            .filter((x): x is ObjectId => x !== null);
        if (oids.length) {
            const agDocs = await db.collection('agents').find(
                { _id: { $in: oids } }, { projection: { whatsapp: 1 } }).toArray();
            for (const a of agDocs) {
                const n = internos.get(String(a._id));
                if (n) waByName.set(normName(n), a.whatsapp === true);
            }
        }
    }

    const leadsMap = new Map<string, number>();
    // Leads de los últimos 90 días por propiedad. `leadsMap` es HISTÓRICO (sin corte de fecha) y
    // sirve para el detalle de cada propiedad; la tabla de zonas necesita una ventana o el número
    // premia al inventario viejo por el solo hecho de llevar más tiempo publicado.
    const leads90Map = new Map<string, number>();
    const ansMap = new Map<string, number>();       // leads RESPONDIDOS por propiedad
    const labMap = new Map<string, number>(), labSinMap = new Map<string, number>();   // en horario / sin respuesta
    const respByProp = new Map<string, number[]>();
    const zero = (): Record<RespKey, number> => ({ flash: 0, rapida: 0, media: 0, lento: 0, sin: 0 });
    const resp = zero(), respV = zero(), respR = zero();
    const allResp: number[] = [];
    let leads30 = 0, leads30prev = 0, leads30V = 0, leads30R = 0, leads30prevV = 0, leads30prevR = 0;
    // sin responder (regla mixta de /mb): sobre TODOS los leads de los 30 días, a cualquier hora
    let sin30 = 0, sin30V = 0, sin30R = 0;
    // acumulador por asesor, en los últimos 90 días (ventana con volumen suficiente y aún accionable)
    type Ac = { name: string; leads: number; lab: number; resp: number; fueraSla: number; mins: number[];
        visitas: number; cierres: number; comision: number; busquedas: number; clientes: number; props: number };
    const ases = new Map<string, Ac>();
    const accA = (name: string | null): Ac | null => {
        if (!name) return null;
        const k = normName(name);
        let e = ases.get(k);
        if (!e) { e = { name, leads: 0, lab: 0, resp: 0, fueraSla: 0, mins: [], visitas: 0, cierres: 0, comision: 0, busquedas: 0, clientes: 0, props: 0 }; ases.set(k, e); }
        return e;
    };
    for (const [, n] of internos) accA(n);          // todo asesor con inventario aparece
    // histórico por propiedad (la tabla con «Todo (histórico)»)
    for (const l of hist) {
        const pid = String(dig(l, 'property', '_id'));
        const ca = l.createdAt as Date, aa = dig(l, 'answeredAt');
        leadsMap.set(pid, (leadsMap.get(pid) ?? 0) + 1);
        if (aa instanceof Date) ansMap.set(pid, (ansMap.get(pid) ?? 0) + 1);
        if (enHorario(ca)) {
            labMap.set(pid, (labMap.get(pid) ?? 0) + 1);
            if (!(aa instanceof Date)) labSinMap.set(pid, (labSinMap.get(pid) ?? 0) + 1);
            else pushMap(respByProp, pid, Math.max(0, (aa.getTime() - ca.getTime()) / 60000));
        }
    }
    for (const l of recientes) {
        const pid = String(dig(l, 'property', '_id'));
        const ca = l.createdAt as Date, aa = dig(l, 'answeredAt');
        const lop = pidOp.get(pid) ?? (dig(l, 'property', 'listing', 'operation') as string | undefined);
        const mins = aa instanceof Date ? Math.max(0, (aa.getTime() - ca.getTime()) / 60000) : null;
        const horario = enHorario(ca);
        leads90Map.set(pid, (leads90Map.get(pid) ?? 0) + 1);
        if (ca >= D30) {
            leads30++; if (lop === 'sale') leads30V++; else if (lop === 'rent') leads30R++;
            if (mins == null) { sin30++; if (lop === 'sale') sin30V++; else if (lop === 'rent') sin30R++; }
            // velocidad de respuesta: sólo leads que entraron en horario (8 am – 8 pm MX)
            if (horario) {
                const b = respBucket(mins);
                resp[b]++; if (lop === 'sale') respV[b]++; else if (lop === 'rent') respR[b]++;
                if (mins != null) allResp.push(mins);
            }
        } else if (ca >= P30.desde && ca < P30.hasta) {
            leads30prev++; if (lop === 'sale') leads30prevV++; else if (lop === 'rent') leads30prevR++;
        }
        // --- por asesor (90d) sobre TODO el inventario de la inmobiliaria, no solo lo publicado ---
        // el responsable de atenderlo; si ese es de otra inmobiliaria, el dueño del inventario
        const la = dig(l, 'agent') as Document | undefined;
        const usable = la && internos.has(String(dig(la, '_id'))) ? la : allAgent.get(pid);
        const e = accA(agName(usable));
        if (!e) continue;
        e.leads++;
        if (!horario) continue;           // la atención por asesor se mide sólo en horario (8 am – 8 pm MX)
        e.lab++;
        if (mins != null) {
            e.resp++; e.mins.push(mins);
            if (mins > 1440) e.fueraSla++;
        } else e.fueraSla++;   // nunca respondido: peor que respondido tarde
    }

    // --- desempeño por propiedad ---
    const visRows = await db.collection('visits').aggregate([
        { $match: { 'steps.property._id': { $in: ids }, 'status.last': { $in: VISITA_OK } } },
        { $unwind: '$steps' }, { $match: { 'steps.property._id': { $in: ids } } },
        { $group: { _id: { p: '$steps.property._id', c: { $ifNull: ['$contact._id', { $ifNull: ['$contact.email', '$_id'] }] } } } },
        { $group: { _id: '$_id.p', n: { $sum: 1 } } }
    ]).toArray();
    const visMap = new Map(visRows.map((r) => [String(r._id), r.n as number]));
    // elementos de la ficha por propiedad. Se cuentan con $size en el servidor: traer `pictures`
    // completo (url + descripción de cada foto) sería carísimo y solo necesitamos el número.
    const fichaRows = await db.collection('properties').aggregate([
        { $match: { 'company._id': { $in: comps }, 'status.last': 'published' } },
        { $project: {
            fotos: { $size: { $ifNull: ['$pictures', []] } },
            video: { $gt: [{ $size: { $ifNull: ['$videos', []] } }, 0] },
            tour: { $in: [{ $type: '$virtualTour' }, ['string', 'object']] },
            amen: { $size: { $ifNull: ['$services', []] } },
        } },
    ]).toArray();
    const fichaMap = new Map(fichaRows.map((r) => [String(r._id), r]));
    // visitas y cierres por ASESOR en los últimos 90 días (para las flags del overview)
    const visAgRows = await db.collection('visits').aggregate([
        // por FECHA DE LA VISITA (startTime), confirmadas + pendientes: la misma regla que Desempeño
        { $match: { 'steps.property._id': { $in: allIds }, 'status.last': { $in: VISITA_OK }, startTime: { $gte: D90, $lt: new Date() } } },
        { $group: { _id: '$agent._id', n: { $sum: 1 } } },
    ]).toArray();
    for (const r of visAgRows) {
        const n = internos.get(String(r._id));
        const e = n ? accA(n) : null;
        if (e) e.visitas += r.n as number;
    }
    // búsquedas abiertas en 90d y propiedades compartidas por cliente (mide trabajo, no suerte)
    const busqRows = await db.collection('searches').aggregate([
        { $match: { 'company._id': { $in: comps }, createdAt: { $gte: D90 } } },
        { $group: { _id: '$agent._id', busq: { $sum: 1 },
            props: { $sum: { $size: { $ifNull: ['$properties', []] } } },
            clientes: { $addToSet: '$contact._id' } } },
    ], { allowDiskUse: true }).toArray();
    for (const r of busqRows) {
        const n = internos.get(String(r._id));
        const e = n ? accA(n) : null;
        if (!e) continue;
        e.busquedas += r.busq as number;
        e.props += r.props as number;
        e.clientes += ((r.clientes as unknown[]) || []).filter(Boolean).length;
    }
    const viewMap = await countBy('metrics', 'property', { property: { $in: ids }, type: 'view' });
    const ofMap = await countBy('operations', 'property._id', { 'property._id': { $in: ids }, 'status.last': { $in: [...ADVANCED] } });
    // CIERRES = los de Desempeño (cierresMb): ambos lados, sin duplicar (propiedad + comprador + lado).
    // A cada propiedad se le asignan los de su lado VENDEDOR; los que sólo trajo al comprador (la
    // propiedad es de otra inmobiliaria) van aparte en `cierresComprador`.
    const cierresHist = await cierresP;
    const cloMap = new Map<string, number>();
    for (const c of cierresHist) if (ladoVendedor(c)) cloMap.set(c.propertyId, (cloMap.get(c.propertyId) ?? 0) + 1);
    const cierresComprador = cierresHist.filter((c) => !ladoVendedor(c))
        .map((c) => ({ fecha: c.closedAt, op: c.op === 'sale' ? 'Venta' : c.op === 'rent' ? 'Renta' : '—', asesor: c.asesor, codigo: c.codigo }));

    // --- actividad de propiedades que ya salieron del inventario publicado (ver MBFuera) ---
    const pubSet = new Set(ids.map((x) => String(x)));
    const outIds = ((await db.collection('operations').distinct('property._id',
        { 'property._id': { $in: allIds }, 'status.last': { $in: [...ADVANCED] } })) as ObjectId[])
        .filter((x) => x && !pubSet.has(String(x)));
    const fuera: MBFuera[] = [];
    if (outIds.length) {
        const outDocs = await db.collection('properties').find({ _id: { $in: outIds } },
            { projection: { internalId: 1, type: 1, 'listing.operation': 1, 'address.neighborhood.name': 1, agent: 1 } }).toArray();
        const outVisRows = await db.collection('visits').aggregate([
            { $match: { 'steps.property._id': { $in: outIds }, 'status.last': { $in: VISITA_OK } } },
            { $unwind: '$steps' }, { $match: { 'steps.property._id': { $in: outIds } } },
            { $group: { _id: { p: '$steps.property._id', c: { $ifNull: ['$contact._id', { $ifNull: ['$contact.email', '$_id'] }] } } } },
            { $group: { _id: '$_id.p', n: { $sum: 1 } } }
        ]).toArray();
        const outVis = new Map(outVisRows.map((r) => [String(r._id), r.n as number]));
        const [outVw, outOf] = await Promise.all([
            countBy('metrics', 'property', { property: { $in: outIds }, type: 'view' }),
            countBy('operations', 'property._id', { 'property._id': { $in: outIds }, 'status.last': { $in: [...ADVANCED] } }),
        ]);
        // leads únicos, respondidos y atención en horario de lo que ya salió del inventario
        const outLd = new Map<string, number>(), outAns = new Map<string, number>(), outLab = new Map<string, number>(), outLabSin = new Map<string, number>();
        // (los mismos leads únicos históricos del cargador común: `hist`)
        const outSet = new Set(outIds.map(String));
        for (const l of hist) {
            const pid = String(dig(l, 'property', '_id'));
            if (!outSet.has(pid)) continue;
            const ca = dig(l, 'createdAt'), ok = dig(l, 'answeredAt') instanceof Date;
            outLd.set(pid, (outLd.get(pid) ?? 0) + 1);
            if (ok) outAns.set(pid, (outAns.get(pid) ?? 0) + 1);
            if (ca instanceof Date && enHorario(ca)) { outLab.set(pid, (outLab.get(pid) ?? 0) + 1); if (!ok) outLabSin.set(pid, (outLabSin.get(pid) ?? 0) + 1); }
        }
        for (const p of outDocs) {
            const hex = String(p._id);
            const ag = dig(p, 'agent') as Document | undefined;
            const pop = dig(p, 'listing', 'operation') as string | undefined;
            fuera.push({
                code: (p.internalId as string) ?? hex, type: (p.type as string) ?? '—',
                op: pop === 'sale' ? 'Venta' : pop === 'rent' ? 'Renta' : '—',
                colonia: (dig(p, 'address', 'neighborhood', 'name') as string) ?? '—',
                asesor: agName(ag) ?? '—',
                vistas: outVw.get(hex) ?? 0, leads: outLd.get(hex) ?? 0, respondidos: outAns.get(hex) ?? 0,
                visitas: outVis.get(hex) ?? 0, ofertas: outOf.get(hex) ?? 0, cierres: cloMap.get(hex) ?? 0,
                lab: outLab.get(hex) ?? 0, labSin: outLabSin.get(hex) ?? 0
            });
        }
    }

    const { demandSale, demandRent, offByNb, offByCi, ofertaBruta, pulppoByNb, cloByNb, cloByCi, benchAltaPct } = await mercadoP;

    // comisión y cierres por asesor (90d) para las flags: los cierres de Desempeño (ambos lados), al
    // asesor del lado de la inmobiliaria, con la comisión COBRADA de ese lado
    const internosN = new Set([...internos.values()].map(normName));
    for (const c of cierresHist) {
        if (Date.parse(c.closedAt) < D90.getTime()) continue;
        const nom = c.asesor && internosN.has(normName(c.asesor)) ? c.asesor : null;
        const e = accA(nom ?? agName(allAgent.get(c.propertyId)));
        if (e) { e.cierres++; e.comision += c.comision ?? 0; }
    }

    const now = Date.now();
    let nVenta = 0, nRenta = 0, captaciones90 = 0, tVistas = 0, tLeads = 0, tResp = 0, tVisitas = 0, tOfertas = 0, tCierres = 0, sinLeads = 0, nAlta = 0, nAltaV = 0, nAltaR = 0;
    // calidad y huecos, contados en total y por operación
    const mkCal = (): PorOpCal => ({ alta: 0, media: 0, baja: 0, total: 0 });
    const mkFal = (): PorOpFalta => ({ video: 0, fotos: 0, amenidades: 0, tour: 0, acm: 0, doc: 0, contrato: 0, propietario: 0, total: 0 });
    const cal = mkCal(), calV = mkCal(), calR = mkCal();
    const falta = mkFal(), faltaV = mkFal(), faltaR = mkFal();
    const errCount: Record<string, number> = {};
    const errEjemplo: Record<string, string> = {};
    // Token por propiedad para la liga a la ficha (el map de abajo es sync, así que se precalculan).
    const fichaTokens = new Map(await Promise.all(ids.map(async (id) => [String(id), await fichaToken(String(id))] as const)));
    const rows: MBProp[] = props.map((p) => {
        const hex = String(p._id);
        const op = dig(p, 'listing', 'operation') as string;
        const val = num(dig(p, 'listing', 'value'));
        const acm = num(dig(p, 'acm', 'price', 'value'));
        const surf = num(dig(p, 'attributes', 'totalSurface'));
        const nb = (dig(p, 'address', 'neighborhood', 'id') as string) ?? null, ci = (dig(p, 'address', 'city', 'id') as string) ?? null;
        const sp = val && acm ? val / acm : null;
        const ppm = val && surf && surf > 0 && op === 'sale' ? val / surf : null;
        const subj: Subj = { id: hex, nb, ci, type: (p.type as string) ?? '—', surf, suites: num(dig(p, 'attributes', 'suites')) };
        const offR = op === 'sale' ? refComps(offByNb, offByCi, subj) : { med: null, n: 0 };
        const cloR = op === 'sale' ? refComps(cloByNb, cloByCi, subj) : { med: null, n: 0 };
        const vsOferta = ppm && offR.med ? (ppm / offR.med - 1) * 100 : null;
        const pub = firstPublished(p);
        const dias = pub ? Math.max(0, Math.round((now - pub.getTime()) / 864e5)) : null;
        const leads = leadsMap.get(hex) ?? 0, vis = visMap.get(hex) ?? 0, vistas = viewMap.get(hex) ?? 0, ofertas = ofMap.get(hex) ?? 0, cierres = cloMap.get(hex) ?? 0;
        const demanda = nb ? ((op === 'sale' ? demandSale.get(nb) : op === 'rent' ? demandRent.get(nb) : 0) ?? 0) : 0;
        const calidad = CAL[num(dig(p, 'qualityScore')) ?? 2] ?? 'Media';
        const ag = dig(p, 'agent') as Document | undefined;
        // colapsar espacios: hay nombres guardados con espacio al final («Angelina ») y el <select> los
        // colapsa, así que «Angelina  Ortiz» nunca coincidía con su opción y el filtro no traía nada.
        const asesor = [dig(ag, 'firstName'), dig(ag, 'lastName')].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() || '—';
        const diag: string[] = [];
        if (op === 'sale' && (sp && sp > 1.15 || (vsOferta != null && vsOferta > 15))) diag.push('Bajar precio');
        if (op === 'sale') nVenta++; else if (op === 'rent') nRenta++;
        if (dias != null && dias <= 90) captaciones90++;
        if (calidad === 'Alta') { nAlta++; if (op === 'sale') nAltaV++; else if (op === 'rent') nAltaR++; }
        const calle = (dig(p, 'address', 'street') as string)?.trim() || (dig(p, 'address', 'neighborhood', 'name') as string) || '—';
        const respondidos = ansMap.get(hex) ?? 0, lab = labMap.get(hex) ?? 0, labSin = labSinMap.get(hex) ?? 0;
        const fi = fichaMap.get(hex);
        const fotos = (fi?.fotos as number) ?? 0, video = !!fi?.video, tour = !!fi?.tour, amenidades = (fi?.amen as number) ?? 0;
        // Qué mejorar de la ficha, puntual (Ale, oct-2026: no sólo «Mejorar ficha»). El video es EL
        // factor que separa Media de Alta en la red; luego fotos (<8) y amenidades. Si la calificación
        // no es Alta y no falta nada de eso, queda el genérico: la plataforma no dice qué más pesa.
        if (calidad !== 'Alta') {
            const antes = diag.length;
            if (!video) diag.push('Subir video');
            if (fotos < 8) diag.push(`Más fotos (${fotos})`);
            if (!amenidades) diag.push('Agregar amenidades');
            // descripción corta: mismo umbral que el generador de análisis (lib/analisis.ts)
            if (String(dig(p, 'listing', 'description') ?? '').replace(/<[^>]+>/g, '').trim().length < 400) diag.push('Alargar descripción');
            if (diag.length === antes && !tour) diag.push('Agregar tour');
            if (diag.length === antes) diag.push('Mejorar ficha');
        }
        // Expediente. `files[].type` no es el formato del archivo, es la CATEGORÍA del
        // documento: 'title' (escritura), 'contract', 'identification'.
        const tiposDoc = new Set(((p.files as Document[]) ?? []).map((f) => String(f?.type)));
        const sinDoc = !['title', 'contract', 'identification'].some((t) => tiposDoc.has(t));
        // Contrato: vale el flujo digital (contract.url) o el escaneado subido al expediente.
        const sinContrato = !dig(p, 'contract', 'url') && !tiposDoc.has('contract');
        // Sin forma de contactar al dueño. Ojo: no es lo mismo que "sin contacto asignado".
        const sinProp = !dig(p, 'contact', 'phone') && !dig(p, 'contact', 'email');
        tVistas += vistas; tLeads += leads; tResp += respondidos; tVisitas += vis; tOfertas += ofertas; tCierres += cierres;
        if (leads === 0) sinLeads++;
        const cs = op === 'sale' ? [cal, calV] : op === 'rent' ? [cal, calR] : [cal];
        const fs = op === 'sale' ? [falta, faltaV] : op === 'rent' ? [falta, faltaR] : [falta];
        for (const c of cs) { c.total++; if (calidad === 'Alta') c.alta++; else if (calidad === 'Baja') c.baja++; else c.media++; }
        // qué le falta a la ficha. El video es EL factor que separa Media de Alta en toda la red;
        // el tour se cuenta solo como referencia porque NO mueve la calificación.
        for (const fa of fs) {
            fa.total++;
            if (!video) fa.video++;
            if (fotos < 8) fa.fotos++;
            if (!amenidades) fa.amenidades++;
            if (!tour) fa.tour++;
            if (!acm) fa.acm++;
            if (sinDoc) fa.doc++;
            if (sinContrato) fa.contrato++;
            if (sinProp) fa.propietario++;
        }
        const errores = erroresDe((p.type as string) ?? null, op, val, surf, num(dig(p, 'attributes', 'suites')), fotos);
        for (const er of errores) errCount[er] = (errCount[er] || 0) + 1;
        // si el precio está capturado por m², la renta correcta es precio × superficie
        const sugerencia = errores.includes('Renta capturada por m²') && val && surf
            ? `si son $${Math.round(val).toLocaleString('es-MX')}/m², la renta sería $${Math.round(val * surf).toLocaleString('es-MX')}/mes (× ${Math.round(surf).toLocaleString('es-MX')} m²)`
            : null;
        if (sugerencia && !errEjemplo['Renta capturada por m²']) errEjemplo['Renta capturada por m²'] = `${(p.internalId as string) ?? ''}: ${sugerencia}`;
        return {
            id: hex, code: (p.internalId as string) ?? hex, type: (p.type as string) ?? '—',
            op: op === 'sale' ? 'Venta' : op === 'rent' ? 'Renta' : '—',
            colonia: (dig(p, 'address', 'neighborhood', 'name') as string) ?? '—', calle, asesor,
            precio: val, estado: estadoPrecio(sp), demanda, vsOferta,
            vsCierres: ppm && cloR.med ? (ppm / cloR.med - 1) * 100 : null,
            compite: op === 'sale' ? (offR.n || null) : null,
            calidad, dias, mesesPub: dias != null ? dias / 30 : null,
            vistas, leads, respondidos, visitas: vis, ofertas, cierres, lab, labSin,
            respMedMin: median(respByProp.get(hex) ?? []),
            oppScore: op === 'sale' ? Math.round(demanda / (1 + leads)) : 0, diag,
            tier: TIER[dig(p, 'portals', 'inmuebles24', 'type') as string] ?? 'Simple',
            avisoI24: String(dig(p, 'portals', 'inmuebles24', 'company') ?? '').toUpperCase() === 'ANUNCIO_PREMIERE' && String(dig(p, 'portals', 'inmuebles24', 'type') ?? '').toUpperCase() !== 'OFFLINE' ? 'Súper destacado · Premier' : AVISO_I24[String(dig(p, 'portals', 'inmuebles24', 'type') ?? '')] ?? (dig(p, 'portals', 'inmuebles24', 'type') ? 'Simple' : 'Sin aviso'),
            fotos, video, tour, amenidades, errores, sugerencia,
            p1510: dig(p, 'contract', 'exclusive', 'pulppo') != null,
            comision: num(dig(p, 'contract', 'comission')),
            token: fichaTokens.get(hex) ?? ''
        };
    });
    rows.sort((a, b) => b.leads - a.leads || b.vistas - a.vistas);

    // --- zonas: se agrega desde las propias propiedades (ya traen vsOferta/vsCierres/demanda) ---
    const byNb = new Map<string, MBProp[]>();
    for (const r of rows) if (r.colonia && r.colonia !== '—') { const a = byNb.get(r.colonia) ?? []; a.push(r); byNb.set(r.colonia, a); }
    // Un mismo NOMBRE de colonia puede tener varios ids (hay "Centro" y "San Miguel" en
    // ciudades distintas). Como las filas se agrupan por nombre, hay que sumar TODOS sus ids:
    // con uno solo, "tus props" podía superar a "props Pulppo" y salir un 110%.
    const nbidsOf = new Map<string, Set<string>>();
    for (const p of props) {
        const nm = dig(p, 'address', 'neighborhood', 'name') as string, id = dig(p, 'address', 'neighborhood', 'id') as string;
        if (nm && id) { const s = nbidsOf.get(nm); if (s) s.add(id); else nbidsOf.set(nm, new Set([id])); }
    }
    const sumaPorNombre = (nb: string, m: Map<string, number>) =>
        [...(nbidsOf.get(nb) ?? [])].reduce((a, id) => a + (m.get(id) ?? 0), 0);
    const zonas: MBZona[] = [...byNb.entries()]
        .sort((a, b) => b[1].length - a[1].length).slice(0, 8)
        .map(([nb, ps]) => {
            const vo = median(ps.map((x) => x.vsOferta).filter((x): x is number => x != null));
            const vc = median(ps.map((x) => x.vsCierres).filter((x): x is number => x != null));
            const ids = [...(nbidsOf.get(nb) ?? [])];
            return {
                nb, n: ps.length,
                leads: ps.reduce((a, x) => a + (leads90Map.get(x.id) ?? 0), 0),
                demanda: Math.max(...ps.map((x) => x.demanda), 0),
                oferta: ids.reduce((a, id) => a + (offByNb.get(id)?.length ?? 0), 0),
                pulppo: sumaPorNombre(nb, pulppoByNb),
                ofertaBruta: sumaPorNombre(nb, ofertaBruta),
                vsOferta: vo == null ? null : Math.round(vo),
                vsCierres: vc == null ? null : Math.round(vc),
            };
        });

    // --- asesores + flags (últimos 90 días). Umbrales acordados con Ale, con mínimo de volumen
    //     para no señalar a alguien por 3 leads. ---
    const MIN_LEADS = 10, MIN_BUSQ = 5;
    const asesores: MBAsesor[] = [...ases.values()].map((e) => {
        const med = median(e.mins);
        const pxc = e.clientes ? e.props / e.clientes : null;
        const green: string[] = [], red: string[] = [];
        // respuesta y abandono, sobre sus leads en horario (8 am – 8 pm MX); visitas, sobre todos
        if (e.leads >= MIN_LEADS && e.lab > 0) {
            if (e.fueraSla / e.lab >= 0.25) red.push(`${Math.round((100 * e.fueraSla) / e.lab)}% de sus leads fuera de 24 h`);
            const sin = e.lab - e.resp;
            if (sin / e.lab >= 0.15) red.push(`abandona ${Math.round((100 * sin) / e.lab)}% de sus leads`);
            if (e.visitas / e.leads < 0.07 && e.leads >= 20) red.push('casi no convierte a visita');
            if (med != null && med <= 15 && sin === 0) green.push('responde en minutos y no abandona');
            if (e.visitas / e.leads >= 0.14) green.push(`${Math.round((100 * e.visitas) / e.leads)}% de sus leads llega a visita`);
        }
        if (e.busquedas >= MIN_BUSQ && pxc != null) {
            if (pxc <= 1.2) red.push(`comparte solo ${pxc.toFixed(1)} propiedades por cliente`);
            if (pxc >= 3) green.push(`comparte ${pxc.toFixed(1)} propiedades por cliente`);
        }
        if (e.cierres >= 1) green.push(`${e.cierres} ${e.cierres === 1 ? 'cierre' : 'cierres'} en 90 días`);
        return { name: e.name, leads: e.leads, leadsHorario: e.lab, respondidos: e.resp, fueraSla: e.fueraSla, respMedMin: med,
            whatsapp: waByName.get(normName(e.name)) ?? true,
            visitas: e.visitas, cierres: e.cierres, comision: e.comision, busquedas: e.busquedas,
            clientes: e.clientes, propsCompartidas: e.props, green, red };
    }).sort((a, b) => b.leads - a.leads || a.name.localeCompare(b.name, 'es'));

    return {
        companyId: String(cid), name, nProps: props.length, nVenta, nRenta, captaciones90,
        vistas: tVistas, leads: tLeads, respondidos: tResp, visitas: tVisitas, ofertas: tOfertas, cierres: tCierres, sinLeads,
        leads30, leads30prev, resp, respMedMin: median(allResp),
        calAltaPct: props.length ? Math.round((100 * nAlta) / props.length) : 0, benchAltaPct, props: rows,
        calAltaVenta: nVenta ? Math.round((100 * nAltaV) / nVenta) : 0, calAltaRenta: nRenta ? Math.round((100 * nAltaR) / nRenta) : 0,
        leads30V, leads30R, leads30prevV, leads30prevR, respV, respR, sin30, sin30V, sin30R,
        calidad: cal, calidadVenta: calV, calidadRenta: calR,
        falta, faltaVenta: faltaV, faltaRenta: faltaR,
        errores: Object.entries(errCount).map(([tipo, n]) => ({ tipo, n, nota: ERROR_NOTA[tipo] ?? '', ejemplo: errEjemplo[tipo] ?? null })).sort((a, b) => b.n - a.n),
        nErrores: rows.filter((r) => r.errores.length).length,
        zonas, demandaLabel: DEMANDA_LABEL, asesores, fuera, cierresComprador
    };
}

// --- Índice para KAMs: recap de todas las inmobiliarias, con su KAM y liga a /mb/[companyId] ---
export interface MBIndexRow { companyId: string; name: string; kam: string; nProps: number; nVenta: number; nRenta: number; calAltaPct: number; leads30: number }
export async function fetchIndex(): Promise<MBIndexRow[]> {
    refrescarFechas();
    const db = await getDb();
    const pc = await db.collection('properties').aggregate([
        { $match: { 'status.last': 'published', 'company._id': { $exists: true } } },
        { $group: { _id: '$company._id', name: { $first: '$company.name' }, email: { $first: '$company.email' },
            total: { $sum: 1 },
            venta: { $sum: { $cond: [{ $eq: ['$listing.operation', 'sale'] }, 1, 0] } },
            renta: { $sum: { $cond: [{ $eq: ['$listing.operation', 'rent'] }, 1, 0] } },
            alta: { $sum: { $cond: [{ $eq: ['$qualityScore', 3] }, 1, 0] } } } }
    ], { allowDiskUse: true }).toArray();
    const cids = pc.map((r) => r._id as ObjectId);
    const masters = await db.collection('agents').aggregate([
        { $match: { type: 'master', 'company._id': { $in: cids } } },
        { $group: { _id: '$company._id', n: { $sum: 1 } } }
    ]).toArray();
    const masterSet = new Set(masters.map((m) => String(m._id)));
    // leads ÚNICOS (contacto + propiedad), igual que el Overview y Desempeño
    const l30 = await db.collection('leads').aggregate([
        // recap de toda la red (aproximado): mismos 30 días de calendario y sin spam; el número exacto por
        // inmobiliaria es el de su Overview (leadsUnicos)
        { $match: { 'company._id': { $in: cids }, createdAt: { $gte: D30 }, source: { $not: /^\s*formulario de contacto\s*$/i } } },
        { $group: { _id: { c: '$company._id', k: { $cond: [{ $and: ['$contact._id', '$property._id'] }, { a: '$contact._id', p: '$property._id' }, '$_id'] } } } },
        { $group: { _id: '$_id.c', n: { $sum: 1 } } }
    ], { allowDiskUse: true }).toArray();
    const l30Map = new Map(l30.map((r) => [String(r._id), r.n as number]));
    // Habi se excluye SIEMPRE por el email (`admin@inmobiliaria.tuhabi.mx`): sus ~121 inmobiliarias
    // tienen nombres arbitrarios que no dicen "habi". Nunca filtrar 'habi' contra el nombre —
    // se lleva por delante inmobiliarias reales (Habitare, Habitat, Habix…).
    const esHabi = (email: string) => /tuhabi/i.test(email);
    const esPrueba = (name: string) => /\btest\b|testing|\bdemo\b|prueba/i.test(name);
    const rows: MBIndexRow[] = [];
    for (const r of pc) {
        const id = String(r._id), name = (r.name as string) ?? '';
        if (!masterSet.has(id) || esHabi(String(r.email ?? '')) || esPrueba(name) || esBaja(name)) continue;
        const total = r.total as number;
        rows.push({ companyId: id, name, kam: getKam(name), nProps: total, nVenta: r.venta as number, nRenta: r.renta as number,
            calAltaPct: total ? Math.round((100 * (r.alta as number)) / total) : 0, leads30: l30Map.get(id) ?? 0 });
    }
    rows.sort((a, b) => a.kam.localeCompare(b.kam) || b.nProps - a.nProps);
    return rows;
}
