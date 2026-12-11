// /portales → «¿Por qué no reciben leads?» (Ale, 9/10-dic-2026): «qué onda las propiedades que no tienen leads, ¿en qué
// categorías entran? ¿están caras? ¿está mal su ficha? ¿no hay búsquedas? ¿tienen errores?».
//
// UNA regla (`clasificar`) para la red (Cobertura) y para el detalle por inmobiliaria. Precio contra la colonia, demanda
// (personas con una búsqueda que calza) y competencia salen del mercado del scoring de avisos (`getMercado` +
// `mercadoDeProp` de avisos.ts), no de un cálculo nuevo. El primer motivo que aplica gana:
//   1. No difundida: el asesor marcó «No difundir en portales».
//   2. Caída en todos los portales: no está en línea en ninguno (con el error del portal).
//   3. Fuera de i24: está en MeLi / pcom pero NO en i24 (que trae ~60% de los leads). Medido 10-dic-2026: casi todo lo que
//      parecía «casi nadie la ve» era esto (aviso de i24 en OFFLINE).
//   4. Recién publicada (< 30 días): todavía no se juzga.
//   5. Cara: $/m² 30%+ arriba de la mediana de su colonia y tipo (mismo umbral que avisos.ts).
//   6. Sin demanda: ≤ 2 personas buscando algo así en la zona, o 10× más oferta parecida que gente buscando.
//   7. Ficha débil: menos de 10 fotos o calidad de i24 < 80.
//   8. Casi nadie la ve: en línea en i24 con buen precio y demanda, pero con menos de la mitad de las vistas de un aviso
//      parecido (casi siempre: es simple y el portal lo manda al fondo).
//   9. Sin causa visible: se muestra, está a precio, hay demanda, buena ficha y la ven → nadie escribe: revisar con el asesor.
import { ObjectId, type Document } from 'mongodb';
import { getDb } from '../data';
import { NOT, dig } from './metrics';
import { opcionesInmobiliarias } from './inmobiliaria';
import { getMercado, mercadoDeProp } from './avisos';
import type { Motivo, SinLeadFila, SinLeadsView } from './sinLeadsTipos';
export { MOTIVOS, type Motivo, type SinLeadFila, type SinLeadsView } from './sinLeadsTipos';

const DIA = 86400000;
const CARO = 1.3;
type Mercado = Awaited<ReturnType<typeof getMercado>>;

/** lo que hay que proyectar de `properties` para clasificar */
export const PROY_CLASIFICAR = {
    internalId: 1, type: 1, 'listing.operation': 1, 'listing.value': 1, 'listing.publishOnPortals': 1, 'company.name': 1, 'company._id': 1,
    'address.neighborhood.name': 1, 'address.location': 1, 'address.coordinates': 1, 'address.lat': 1, 'address.lng': 1, 'address.city.name': 1,
    'attributes.totalSurface': 1, 'agent.firstName': 1, 'agent.lastName': 1, 'status.history': 1,
    nfotos: { $size: { $ifNull: ['$pictures', []] } },
    'portals.inmuebles24.status': 1, 'portals.inmuebles24.type': 1, 'portals.inmuebles24.lastError': 1, 'portals.inmuebles24.quality': 1,
    'portals.inmuebles24.performance.views': 1, 'portals.mercadolibre.status': 1, 'portals.mercadolibre.type': 1, 'portals.mercadolibre.lastError': 1,
    'portals.propiedadesDotCom.status': 1, 'portals.casasyterrenos.status': 1, 'portals.easybroker.status': 1,
} as const;

const fechaH = (e: Document): number | null => {
    const v = e.timestamp ?? e.date ?? e.createdAt;
    const d = v instanceof Date ? v : v ? new Date(String(v)) : null;
    return d && !isNaN(d.getTime()) ? d.getTime() : null;
};
const online = (x: Document | undefined) => {
    if (!x) return false;
    const st = String(x.status ?? '').toUpperCase();
    return (st === 'ONLINE' || st === 'PUBLISHED') && String(x.type ?? '').toUpperCase() !== 'OFFLINE';
};
const errDe = (x: Document | undefined): string | null => {
    const e = x?.lastError as Document | string | null | undefined;
    if (!e) return null;
    if (typeof e === 'string') return e.slice(0, 140);
    return String(e.detail ?? e.message ?? e.code ?? '').slice(0, 140) || null;
};
const NIVEL: Record<string, string> = { HOME: 'Súper destacado', DESTACADO: 'Destacado', SIMPLE: 'Simple', GRATIS: 'Gratis' };
const nivelI24 = (t: unknown) => {
    const s = String(t ?? '').toUpperCase();
    if (!s || s === 'OFFLINE') return null;
    const base = Object.keys(NIVEL).find((k) => s.startsWith(k));
    return base ? `${NIVEL[base]}${s.includes('ZONA_DEMAND') ? ' ZD' : ''}` : 'Simple';
};
const PORTALES: Array<[string, string]> = [['inmuebles24', 'i24'], ['mercadolibre', 'MeLi'], ['propiedadesDotCom', 'pcom'], ['casasyterrenos', 'CyT'], ['easybroker', 'EB']];
/** desde cuándo está publicada (la última vez que entró a published) */
export function publicadaDesde(p: Document): number | null {
    const hist = ((dig(p, 'status', 'history') as Document[]) ?? []).map((e) => ({ t: fechaH(e), s: String(e.status ?? '') }))
        .filter((e): e is { t: number; s: string } => e.t != null).sort((a, b) => a.t - b.t);
    let desde: number | null = null;
    for (const e of hist) { if (e.s === 'published') { if (desde == null) desde = e.t; } else desde = null; }
    return desde;
}

/** El motivo (y las señales) de una propiedad publicada SIN leads en 30 días. `M` = mercado del scoring (null = sin él). */
export function clasificar(p: Document, M: Mercado | null, ahora = Date.now()): Omit<SinLeadFila, 'codigo' | 'id' | 'tipo' | 'op' | 'precio' | 'colonia' | 'asesor'> {
    const po = (p.portals ?? {}) as Record<string, Document>;
    const desde = publicadaDesde(p);
    const dias = desde == null ? null : Math.floor((ahora - desde) / DIA);
    const enLinea = PORTALES.filter(([k]) => online(po[k])).map(([, n]) => n);
    const i24 = po.inmuebles24;
    const vl = dig(i24 ?? {}, 'performance', 'views', 'listing'), vm = dig(i24 ?? {}, 'performance', 'views', 'market');
    const vistas = typeof vl === 'number' ? vl : null;
    const vistasMercado = typeof vm === 'number' ? Math.round(vm) : null;
    const fotos = Number(p.nfotos ?? (Array.isArray(p.pictures) ? p.pictures.length : 0));
    const calidad = typeof i24?.quality === 'number' ? Math.round(i24.quality) : null;
    const noDifunde = dig(p, 'listing', 'publishOnPortals') === false;
    const error = errDe(i24) ?? errDe(po.mercadolibre);
    const m = M ? mercadoDeProp(M, p) : null;
    const pvz = m?.precioVsZona ?? null;
    const demanda = m ? m.demanda : null;
    const competencia = m ? m.competencia : null;
    const aplasta = m != null && m.competencia >= 20 && m.competencia > 10 * (m.demanda + 1);
    const nivel = online(i24) ? nivelI24(i24?.type) : null;
    const pocoVista = vistas != null && vistasMercado != null && vistasMercado > 0 && vistas < vistasMercado / 2;

    const senales: string[] = [];
    if (noDifunde) senales.push('marcada «No difundir en portales»');
    else if (!enLinea.length) senales.push(`fuera de línea en todos los portales${error ? `: ${error}` : ''}`);
    else if (!enLinea.includes('i24')) senales.push(`no está en i24 (sólo ${enLinea.join(', ')})${errDe(i24) ? `: ${errDe(i24)}` : ''}`);
    if (dias != null && dias < 30) senales.push(`publicada hace ${dias} días`);
    if (pvz != null && pvz >= CARO) senales.push(`$/m² ${Math.round((pvz - 1) * 100)}% arriba de su colonia`);
    if (aplasta) senales.push(`mucha oferta para la demanda: ${m!.competencia} parecidas a 1.5 km para ${m!.demanda} ${m!.demanda === 1 ? 'persona' : 'personas'} buscando`);
    else if (demanda != null && demanda <= 2) senales.push(demanda === 0 ? 'nadie busca algo así en la zona' : `sólo ${demanda} ${demanda === 1 ? 'persona busca' : 'personas buscan'} algo así en la zona`);
    else if (demanda != null) senales.push(`${demanda} personas buscan algo así`);
    if (fotos < 10) senales.push(`${fotos} fotos`);
    if (calidad != null && calidad < 80) senales.push(`calidad i24 ${calidad}`);
    if (pocoVista) senales.push(`i24: ${vistas} vistas vs ${vistasMercado} de uno parecido${nivel ? ` (es ${nivel.toLowerCase()})` : ''}`);
    if (pvz != null && pvz < CARO && pvz >= 0.8) senales.push('precio en línea con la colonia');

    const motivo: Motivo = noDifunde ? 'No difundida'
        : !enLinea.length ? 'Caída en todos los portales'
        : !enLinea.includes('i24') ? 'Fuera de i24'
        : dias != null && dias < 30 ? 'Recién publicada'
        : pvz != null && pvz >= CARO ? 'Cara'
        : (demanda != null && demanda <= 2) || aplasta ? 'Sin demanda'
        : fotos < 10 || (calidad != null && calidad < 80) ? 'Ficha débil'
        : pocoVista ? 'Casi nadie la ve'
        : 'Sin causa visible';
    return { dias, nivelI24: nivel, enLinea, vistas, vistasMercado, fotos, calidad, precioVsZona: pvz == null ? null : Math.round(pvz * 100) / 100, demanda, competencia, motivo, senales, error };
}

/** el mercado del scoring, sin esperar más de `ms` (en frío tarda ~20 s) */
export async function mercadoOnull(ms = 90_000): Promise<Mercado | null> {
    try { return await Promise.race([getMercado(), new Promise<null>((r) => setTimeout(() => r(null), ms))]); } catch { return null; }
}

export async function sinLeadsDe(inmo: string): Promise<SinLeadsView> {
    const db = await getDb();
    const o = (await opcionesInmobiliarias()).find((x) => x.nombre === inmo);
    if (!o) throw new Error(`inmobiliaria desconocida: ${inmo}`);
    const comps = o.ids.map((s) => new ObjectId(s));
    const [props, M] = await Promise.all([
        db.collection('properties').find({ 'company._id': { $in: comps }, 'status.last': 'published' }, { projection: PROY_CLASIFICAR }).toArray(),
        mercadoOnull(),
    ]);
    const ahora = Date.now();
    const conLead = new Set<string>();
    for await (const g of db.collection('leads').aggregate([
        { $match: { 'property._id': { $in: props.map((p) => p._id) }, createdAt: { $gte: new Date(ahora - 30 * DIA) }, ...NOT } },
        { $group: { _id: '$property._id' } },
    ])) conLead.add(String(g._id));
    const filas: SinLeadFila[] = props.filter((p) => !conLead.has(String(p._id))).map((p) => ({
        codigo: String(p.internalId ?? ''), id: String(p._id), tipo: String(p.type ?? ''), op: dig(p, 'listing', 'operation') === 'rent' ? 'Renta' : 'Venta',
        precio: Number(dig(p, 'listing', 'value')) || null, colonia: (dig(p, 'address', 'neighborhood', 'name') as string) ?? null,
        asesor: `${dig(p, 'agent', 'firstName') ?? ''} ${dig(p, 'agent', 'lastName') ?? ''}`.trim() || '—',
        ...clasificar(p, M, ahora),
    }));
    return { inmo, generado: new Date().toISOString(), publicadas: props.length, filas, scoring: M != null };
}
