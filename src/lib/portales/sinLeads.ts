// /portales → «¿Por qué no reciben leads?» (Ale, 9-dic-2026): «qué onda las propiedades que no tienen leads, ¿en qué
// categorías entran? ¿están caras? ¿está mal su ficha? ¿no hay búsquedas? ¿tienen errores?».
//
// Por inmobiliaria: cada propiedad publicada SIN un lead único en 30 días, con UN motivo principal y las demás señales.
// El precio contra la colonia, la demanda (búsquedas que calzan) y la competencia salen del scoring de avisos
// (`datosDe` de avisos.ts: el mismo que usa /portales/avisos), no de un cálculo nuevo. Orden de los motivos = de lo que
// se arregla más fácil y explica más a lo que menos:
//   1. No se muestra: «No difundir en portales» o fuera de línea en todos los portales (con el error del portal).
//   2. Recién publicada (< 30 días): todavía no se juzga.
//   3. Cara: $/m² 30%+ arriba de la mediana de su colonia y tipo (mismo umbral que avisos.ts).
//   4. Sin demanda: ≤ 2 personas buscando algo así en la zona, o 10× más oferta parecida que gente buscando.
//   5. Ficha débil: menos de 10 fotos o calidad de i24 < 80.
//   6. Casi nadie la ve: vistas en i24 < la mitad de lo que ve un aviso parecido del mercado.
//   7. Sin causa visible: se muestra, el precio está en zona y hay demanda → revisar con el asesor (fotos, título, cómo contesta).
import { ObjectId, type Document } from 'mongodb';
import { getDb } from '../data';
import { NOT, dig } from './metrics';
import { opcionesInmobiliarias } from './inmobiliaria';
import { datosDe, type Aviso } from './avisos';

const DIA = 86400000;
const CARO = 1.3;

export { MOTIVOS, type Motivo, type SinLeadFila, type SinLeadsView } from './sinLeadsTipos';
import type { Motivo, SinLeadFila, SinLeadsView } from './sinLeadsTipos';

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

export async function sinLeadsDe(inmo: string): Promise<SinLeadsView> {
    const db = await getDb();
    const o = (await opcionesInmobiliarias()).find((x) => x.nombre === inmo);
    if (!o) throw new Error(`inmobiliaria desconocida: ${inmo}`);
    const comps = o.ids.map((s) => new ObjectId(s));
    const props = await db.collection('properties').find({ 'company._id': { $in: comps }, 'status.last': 'published' }, {
        projection: { internalId: 1, type: 1, 'listing.operation': 1, 'listing.value': 1, 'listing.publishOnPortals': 1, 'company.name': 1,
            'address.neighborhood.name': 1, 'agent.firstName': 1, 'agent.lastName': 1, pictures: 1, 'status.history': 1,
            'portals.inmuebles24.status': 1, 'portals.inmuebles24.type': 1, 'portals.inmuebles24.lastError': 1, 'portals.inmuebles24.quality': 1,
            'portals.inmuebles24.performance': 1, 'portals.mercadolibre.status': 1, 'portals.mercadolibre.type': 1, 'portals.mercadolibre.lastError': 1,
            'portals.propiedadesDotCom.status': 1, 'portals.casasyterrenos.status': 1, 'portals.easybroker.status': 1 },
    }).toArray();
    const ahora = Date.now();
    // leads únicos (contacto + propiedad) de los últimos 30 días, de cualquier fuente
    const conLead = new Set<string>();
    for await (const g of db.collection('leads').aggregate([
        { $match: { 'property._id': { $in: props.map((p) => p._id) }, createdAt: { $gte: new Date(ahora - 30 * DIA) }, ...NOT } },
        { $group: { _id: '$property._id' } },
    ])) conLead.add(String(g._id));
    const sin = props.filter((p) => !conLead.has(String(p._id)));

    // precio vs zona, demanda y competencia: el scoring de avisos, por cada nombre de compañía del grupo (a lo más ~60 s en frío)
    const score = new Map<string, Aviso>();
    let scoring = true;
    try {
        const nombres = [...new Set(props.map((p) => String(dig(p, 'company', 'name') ?? '')).filter(Boolean))];
        const ds = await Promise.race([
            Promise.all(nombres.map((n) => datosDe(n))),
            new Promise<null>((r) => setTimeout(() => r(null), 90_000)),
        ]);
        if (ds) for (const d of ds) for (const a of d.avisos) score.set(a.id, a);
        else scoring = false;
    } catch { scoring = false; }

    const filas: SinLeadFila[] = sin.map((p) => {
        const po = (p.portals ?? {}) as Record<string, Document>;
        const hist = ((dig(p, 'status', 'history') as Document[]) ?? []).map((e) => ({ t: fechaH(e), s: String(e.status ?? '') }))
            .filter((e): e is { t: number; s: string } => e.t != null).sort((a, b) => a.t - b.t);
        let desde: number | null = null;
        for (const e of hist) { if (e.s === 'published') { if (desde == null) desde = e.t; } else desde = null; }
        const dias = desde == null ? null : Math.floor((ahora - desde) / DIA);
        const enLinea = PORTALES.filter(([k]) => online(po[k])).map(([, n]) => n);
        const i24 = po.inmuebles24;
        const perf = (i24?.performance ?? {}) as Document;
        const vistas = typeof dig(perf, 'views', 'listing') === 'number' ? (dig(perf, 'views', 'listing') as number) : null;
        const vistasMercado = typeof dig(perf, 'views', 'market') === 'number' ? Math.round(dig(perf, 'views', 'market') as number) : null;
        const codigo = String(p.internalId ?? '');
        const a = score.get(codigo);
        const fotos = Array.isArray(p.pictures) ? p.pictures.length : 0;
        const calidad = typeof i24?.quality === 'number' ? Math.round(i24.quality) : null;
        const noDifunde = dig(p, 'listing', 'publishOnPortals') === false;
        const error = errDe(i24) ?? errDe(po.mercadolibre);
        const pvz = a?.precioVsZona ?? null;
        const demanda = a ? a.demanda : null;

        const senales: string[] = [];
        if (noDifunde) senales.push('marcada «No difundir en portales»');
        else if (!enLinea.length) senales.push(`fuera de línea en todos los portales${error ? `: ${error}` : ''}`);
        if (dias != null && dias < 30) senales.push(`publicada hace ${dias} días`);
        if (pvz != null && pvz >= CARO) senales.push(`$/m² ${Math.round((pvz - 1) * 100)}% arriba de su colonia`);
        if (demanda != null && demanda <= 2) senales.push(demanda === 0 ? 'nadie busca algo así en la zona' : `sólo ${demanda} ${demanda === 1 ? 'persona busca' : 'personas buscan'} algo así en la zona`);
        if (fotos < 10) senales.push(`${fotos} fotos`);
        if (calidad != null && calidad < 80) senales.push(`calidad i24 ${calidad}`);
        if (vistas != null && vistasMercado != null && vistasMercado > 0 && vistas < vistasMercado / 2) senales.push(`i24: ${vistas} vistas vs ${vistasMercado} de uno parecido`);
        // competencia sola no dice nada (en Polanco siempre hay cientos): sólo cuando la oferta aplasta a la demanda
        if (a && a.competencia >= 20 && a.competencia > 10 * (a.demanda + 1)) senales.push(`mucha oferta para la demanda: ${a.competencia} parecidas a 1.5 km para ${a.demanda} ${a.demanda === 1 ? 'persona' : 'personas'} buscando`);
        else if (demanda != null && demanda > 2) senales.push(`${demanda} personas buscan algo así`);
        if (pvz != null && pvz < CARO && pvz >= 0.8) senales.push('precio en línea con la colonia');

        const motivo: Motivo = noDifunde || !enLinea.length ? 'No se muestra'
            : dias != null && dias < 30 ? 'Recién publicada'
            : pvz != null && pvz >= CARO ? 'Cara'
            : (demanda != null && demanda <= 2) || (a && a.competencia >= 20 && a.competencia > 10 * (a.demanda + 1)) ? 'Sin demanda'
            : fotos < 10 || (calidad != null && calidad < 80) ? 'Ficha débil'
            : vistas != null && vistasMercado != null && vistasMercado > 0 && vistas < vistasMercado / 2 ? 'Casi nadie la ve'
            : 'Sin causa visible';
        return {
            codigo, id: String(p._id), tipo: String(p.type ?? ''), op: dig(p, 'listing', 'operation') === 'rent' ? 'Renta' : 'Venta',
            precio: Number(dig(p, 'listing', 'value')) || null, colonia: (dig(p, 'address', 'neighborhood', 'name') as string) ?? null,
            asesor: `${dig(p, 'agent', 'firstName') ?? ''} ${dig(p, 'agent', 'lastName') ?? ''}`.trim() || '—',
            dias, nivelI24: online(i24) ? nivelI24(i24?.type) : null, enLinea, vistas, vistasMercado, fotos, calidad,
            precioVsZona: pvz == null ? null : Math.round(pvz * 100) / 100, demanda, competencia: a ? a.competencia : null,
            motivo, senales, error,
        };
    });
    return { inmo, generado: new Date().toISOString(), publicadas: props.length, filas, scoring };
}
