'use client';
// /portales → Dashboard (Ale, 25-nov-2026): UN solo tablero con filtros en vez de «Tablero / Por portal / Por
// inmobiliaria» y las cinco pestañas de «Detalle de un periodo». Las secciones son las áreas de la tabla de KPIs de
// Marketing + Success: Volumen · Operacional · Calidad / Funnel · Eficiencia · Cobertura · Anuncios. Cada área trae su
// cifra global y una tabla que se desglosa por CANAL o por INMOBILIARIA (el mismo selector para todas). Los focos rojos
// van AL FINAL («para que no ensucie»).
//
// Datos: los mismos cubos mensuales de VistaAnual (mismo cálculo que /mb) + la inversión por mes del Sheet
// (?view=inversion) + la cobertura del inventario de hoy (?view=cobertura) + la foto de publicación (?view=publicacion).
//
// Madurez (para no leer mal): la visita se mide en meses cerrados hace 30+ días y el lead-to-close en meses cerrados
// hace 90+ días (el ciclo de venta va de 43 a 144 días). Cierres, comisión, revenue y ticket son por FECHA DE CIERRE.
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import type { CoberturaView, InversionMeses } from '@/lib/portales/anual';
import type { PublicacionView } from '@/lib/portales/publicacion';
import {
    PORTALES, PORTAL, PORTAL_DE_INVERSION, agregarCierres, avanceMes, etiquetaRango, hastaDia, mesCorto, mesLargo, promedio, sumar, tasa,
    type Agg, type Filtro, type Foco, type ordenar,
} from '@/lib/portales/focos';
import {
    BLK, GRY, LGT, RED, SEA, YEL, R, f0, money, pc, Spark, Delta, Tile, H2, ListaFocos, PorCanalChart, PorDiaChart, TablaOrden, type Col, type Ctx, type Opcion,
} from './piezas';
import SinLeads, { COLOR_MOTIVO, QUE_HACER } from './SinLeads';

type Dim = 'canal' | 'inmo';
// = MELI_PAQUETE de lib/portales/inversion.ts. No se importa: inversion.ts carga deal.ts en caliente y eso mete el driver
// de Mongo al bundle del navegador. Si cambia el paquete, cambiar las dos.
const MELI_PAQUETE = { precioPublicacion: 1, precioOroPremium: (57_009 - 14_000) / 1_020 } as const;
const DIA = 86400000;
/** benchmarks del funnel (CS handover): visita 14%, lead→cierre 1.6% venta / 6% renta */
const BENCH = { visita: 14, l2cVenta: 1.6, l2cRenta: 6 };
const PAGADOS = PORTALES.filter((p) => p.pagado).map((p) => p.key);

const p1 = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : null);
const div = (a: number | null | undefined, b: number | null | undefined) => (a == null || !b ? null : a / b);
const dPct = (v: number | null, b: number | null) => (v == null || !b ? null : (100 * (v - b)) / b);
const dPts = (v: number | null, b: number | null) => (v == null || b == null ? null : v - b);
const minTxt = (m: number | null) => (m == null ? '—' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim());
const mx = (n: number | null) => (n == null ? '—' : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : money(n));
const roiTxt = (n: number | null) => (n == null ? '—' : `${n.toFixed(1)}x`);

/** una fila de desglose (un canal o una inmobiliaria) con su periodo, sus 3 meses previos y sus ventanas maduras */
interface Fila {
    key: string; nombre: string; color?: string; s: Agg[];
    T: Agg; P: Agg; A: Agg | null; V: Agg | null; L: Agg | null;
    /** el mes en curso contra el promedio de los 3 meses previos AL MISMO DÍA (sólo con el mes en curso elegido) */
    D: { leads: number; cierres: number; regalia: number } | null;
    inv: number | null | undefined; regPag: number; kam?: string | null;
}
type AlDia = { leads: number; cierres: number; regalia: number };

export default function Dashboard({ c, S, focos, irA, inv, cob, pub, opciones, porInmo, alInmo }: {
    c: Ctx; S: Agg[]; focos: ReturnType<typeof ordenar>; irA: (f: Foco) => void;
    inv: InversionMeses | null; cob: CoberturaView | null; pub: PublicacionView | null;
    opciones: Opcion[]; porInmo: Map<string, Agg[]>; alInmo: (n: string) => void;
}) {
    const [dim, setDim] = useState<Dim>('canal');
    const [verNotas, setVerNotas] = useState(false);
    const [gran, setGran] = useState<'mes' | 'semana' | 'dia'>('mes');
    const [diag, setDiag] = useState<string | null>(null);
    const { info, rango, filtro, cubos, parcialUlt } = c;
    const k = rango.b - rango.a + 1;
    const etq = etiquetaRango(info, rango);
    const ahora = Date.now();
    // ¿el periodo trae el mes en curso? Solo → se compara AL MISMO DÍA; junto con otros → el promedio sale de los meses completos
    const conParcial = !!info[rango.b]?.parcial;
    const soloParcial = conParcial && k === 1;
    const corridos = parcialUlt ? avanceMes(info[info.length - 1]).corridos : 0;
    const diaHoy = Math.ceil(corridos);
    /** promedio de los 3 meses previos a `i`, cada uno cortado al día `corridos` */
    const alDia = (f: Filtro, i: number): AlDia | null => {
        if (i < 3) return null;
        const xs = [i - 3, i - 2, i - 1].map((j) => hastaDia(cubos[info[j].mes].celdas, cubos[info[j].mes].cierres, f, corridos));
        if (xs.some((x) => isNaN(x.leads))) return null;
        return { leads: xs.reduce((a, x) => a + x.leads, 0) / 3, cierres: xs.reduce((a, x) => a + x.cierres, 0) / 3, regalia: xs.reduce((a, x) => a + x.regalia, 0) / 3 };
    };

    // ventanas maduras: visita (30 d) y lead-to-close (90 d)
    const j30 = c.ref.maduro;
    let j90 = info.length - 1;
    while (j90 >= 0 && new Date(info[j90].hasta).getTime() > ahora - 180 * DIA) j90--; // la ventana de cierre de venta es de 180 d
    const ventana = (j: number) => { const vb = Math.min(rango.b, j); if (vb < 0) return null; return { a: rango.a <= vb ? rango.a : vb, b: vb }; };
    const W30 = ventana(j30), W90 = ventana(j90);

    // inversión de un mes (prorrateada si va a medias). `keys` = portales; null = toda la inversión del Sheet.
    const invMes = (i: number, keys: string[] | null): number | null => {
        const m = info[i], x = inv?.meses[m.mes];
        if (!x || x.faltante) return null;
        let t = 0;
        for (const [ck, v] of Object.entries(x.porCanal)) {
            const pk = PORTAL_DE_INVERSION[ck];
            if (keys && (!pk || !keys.includes(pk))) continue;
            if (v == null) return null;
            t += v;
        }
        // mes en curso: el plan del Sheet se prorratea a los días corridos (MeLi no: lo facturado ya va a la fecha)
        if (m.parcial) { const av = avanceMes(m); const ml = (!keys || keys.includes('meli')) ? x.porCanal.meli ?? 0 : 0; t = ((t - ml) * av.corridos) / av.total + ml; }
        return t;
    };
    const invPeriodo = (keys: string[] | null): number | null | undefined => {
        if (!inv) return undefined;
        let t = 0;
        for (let i = rango.a; i <= rango.b; i++) { const v = invMes(i, keys); if (v == null) return null; t += v; }
        return t;
    };

    /** regalía de los cierres que vienen de un portal pagado (el numerador del ROI) */
    const regaliaPagada = (portales: string[], inmos: string[] | null) => {
        let t = 0;
        for (let i = rango.a; i <= rango.b; i++) t += agregarCierres(cubos[info[i].mes].cierres, { ...filtro, portales, inmos }).get('')?.regalia ?? 0;
        return t;
    };

    const armar = (key: string, nombre: string, s: Agg[], f: Filtro, extra: Partial<Fila> = {}): Fila => ({
        key, nombre, s,
        T: sumar(s.slice(rango.a, rango.b + 1)),
        // promedio por mes para comparar: con el mes en curso dentro de un periodo largo, sólo los meses completos
        P: promedio(s.slice(rango.a, conParcial && k > 1 ? rango.b : rango.b + 1)),
        A: rango.a >= 3 ? promedio(s.slice(rango.a - 3, rango.a)) : null,
        V: W30 ? sumar(s.slice(W30.a, W30.b + 1)) : null, L: W90 ? sumar(s.slice(W90.a, W90.b + 1)) : null,
        D: soloParcial ? alDia(f, rango.b) : null,
        inv: undefined, regPag: 0, ...extra,
    });
    /** Δ de leads / cierres / regalía: al mismo día (mes en curso) o promedio por mes vs 3 m previos */
    const dVol = (f: Fila, q: keyof AlDia, min = 0) => soloParcial
        ? (f.D && f.D[q] >= min ? dPct(f.T[q], f.D[q]) : null)
        : (f.A && f.A[q] >= min ? dPct(f.P[q], f.A[q]) : null);

    // ── total del filtro ──
    const pagadosFiltro = filtro.portales.length ? filtro.portales.filter((x) => PAGADOS.includes(x)) : PAGADOS;
    const total = useMemo(() => armar('', 'Total', S, filtro, {
        // con inmobiliaria elegida la inversión no se puede repartir (es de toda la red): va su ROA abajo
        inv: filtro.inmos ? undefined : invPeriodo(filtro.portales.length ? filtro.portales : null),
        regPag: regaliaPagada(pagadosFiltro, filtro.inmos),
    }), [S, rango, inv, filtro]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── filas por canal ──
    const porCanal: Fila[] = useMemo(() => {
        const ks = filtro.portales.length ? filtro.portales : PORTALES.map((p) => p.key);
        return ks.map((key) => {
            const s = c.serie({ ...filtro, portales: [key] });
            const pagado = !!PORTAL[key].pagado;
            return armar(key, PORTAL[key].nombre, s, { ...filtro, portales: [key] }, {
                color: PORTAL[key].color,
                inv: filtro.inmos ? undefined : pagado ? invPeriodo([key]) : 0,
                regPag: pagado ? regaliaPagada([key], filtro.inmos) : 0,
            });
        }).filter((f) => f.s.some((a) => a.leads > 0 || a.cierres > 0));
    }, [filtro, rango, inv, cubos]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── costo de lista de los avisos de HOY por inmobiliaria (para el ROA) ──
    const costoInmo = useMemo(() => {
        const out = new Map<string, number>();
        if (!pub) return out;
        const precio = (portal: string, nivel: string) => portal === 'Inmuebles24'
            ? (nivel === 'Gratis' ? 0 : pub.plan.precios[nivel] ?? pub.plan.precios[nivel.replace(' ZD', '')] ?? (nivel === 'Simple' ? 15 : 0))
            : portal === 'MercadoLibre' ? MELI_PAQUETE.precioPublicacion + (nivel === 'Oro Premium' ? MELI_PAQUETE.precioOroPremium : 0) : 0;
        for (const [n, portal, nivel, , enLinea] of pub.filas) out.set(n, (out.get(n) ?? 0) + enLinea * precio(portal, nivel));
        return out;
    }, [pub]);

    // ── filas por inmobiliaria ──
    const kamDe = useMemo(() => new Map(opciones.map((o) => [o.nombre, o.kam])), [opciones]);
    const porInmobiliaria: Fila[] = useMemo(() => [...porInmo.entries()].map(([n, s]) => {
        const costo = costoInmo.get(n);
        return armar(n, n, s, { ...filtro, inmos: [n] }, { kam: kamDe.get(n), inv: costo == null ? undefined : costo * k, regPag: regaliaPagada(pagadosFiltro, [n]) });
    }).filter((f) => f.T.leads >= 3 || f.T.cierres > 0), [porInmo, rango, costoInmo, kamDe, filtro]); // eslint-disable-line react-hooks/exhaustive-deps

    const filas = dim === 'canal' ? porCanal : porInmobiliaria;
    const T = total;

    // ── el mes en curso: ritmo y proyección contra el mes pasado ──
    const ult = info[info.length - 1];
    const enCurso = parcialUlt ? (() => {
        const av = avanceMes(ult);
        const hoy = S[S.length - 1], prev = S[S.length - 2];
        const f = av.corridos >= 3 ? av.total / av.corridos : null;
        return { av, hoy, prev, f, d3: alDia(filtro, info.length - 1), invHoy: filtro.inmos ? null : invMes(info.length - 1, filtro.portales.length ? filtro.portales : null) };
    })() : null;

    // ── estilos de tabla ──
    const th: CSSProperties = { textAlign: 'right', padding: '7px 8px', borderBottom: `1px solid ${BLK}`, fontSize: 9.5, textTransform: 'uppercase', letterSpacing: '.4px', color: '#666', whiteSpace: 'nowrap', position: 'sticky', top: 0, background: '#fff' };
    const th0: CSSProperties = { ...th, textAlign: 'left' };
    const td: CSSProperties = { padding: '6px 8px', borderBottom: `1px solid ${LGT}`, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', fontSize: 12 };
    const td0: CSSProperties = { ...td, textAlign: 'left', whiteSpace: 'normal', minWidth: 150 };
    const tdT: CSSProperties = { ...td, fontWeight: 800, borderTop: `1px solid ${BLK}` };
    const nombreCelda = (f: Fila) => (
        <td style={{ ...td0, cursor: dim === 'inmo' ? 'pointer' : 'default' }} onClick={dim === 'inmo' ? () => alInmo(f.key) : undefined}>
            {f.color && <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 8, background: f.color, marginRight: 6 }} />}
            <b>{f.nombre}</b>
            {dim === 'inmo' && <div style={{ fontSize: 10.5, color: '#888' }}>{f.kam ? `KAM ${f.kam}` : 'fuera de la lista'}</div>}
        </td>
    );
    const limite = dim === 'inmo' ? 40 : 99;
    const primeras = (xs: Fila[], fn: (f: Fila) => number) => [...xs].sort((a, b) => fn(b) - fn(a)).slice(0, limite);
    const pie = dim === 'inmo' && filas.length > limite ? <Nota>Se muestran las {limite} primeras de {filas.length}. Elige una inmobiliaria arriba para ver su tablero.</Nota> : null;

    const DimSel = (
        <span style={{ display: 'inline-flex', border: `1px solid ${LGT}`, borderRadius: R, overflow: 'hidden' }}>
            {([['canal', 'Por canal'], ['inmo', 'Por inmobiliaria']] as const).map(([kk, l]) => (
                <button key={kk} onClick={() => setDim(kk)} style={{ padding: '6px 11px', border: 'none', cursor: 'pointer', fontSize: 11.5, fontFamily: 'inherit',
                    fontWeight: dim === kk ? 700 : 400, background: dim === kk ? BLK : '#fff', color: dim === kk ? '#fff' : '#555' }}>{l}</button>
            ))}
        </span>
    );
    const sufijo = soloParcial ? `vs 3 m previos al día ${diaHoy}` : k === 1 ? 'vs prom. 3 m previos' : conParcial ? 'prom./mes (meses completos) vs 3 m previos' : 'prom./mes vs 3 m previos';

    // meses del periodo cuyo tab del Sheet trae el plan de otro mes copiado (todavía no se actualiza)
    const copias = info.slice(rango.a, rango.b + 1).filter((m) => inv?.meses[m.mes]?.copiaDe).map((m) => `${mesLargo(m.mes).split(' ')[0]} (de ${inv!.meses[m.mes].copiaDe})`);
    const fijadas = info.slice(rango.a, rango.b + 1).some((m) => inv?.meses[m.mes]?.fijada);
    // KPIs de cabecera
    const lpl = T.inv ? div(T.inv, T.T.leads) : null;
    const roi = T.inv ? div(T.regPag, T.inv) : null;
    const cpv = T.inv && W30 ? div(T.inv, T.T.vis) : null;
    const vWin = W30 ? etiquetaRango(info, W30) : null, lWin = W90 ? etiquetaRango(info, W90) : null;
    const sufijoTasa = k === 1 ? 'vs prom. 3 m previos' : 'vs 3 m previos';
    // días del periodo (el mes en curso, hasta hoy)
    const diasPeriodo = info.slice(rango.a, rango.b + 1).reduce((a, m) => a + (m.parcial ? corridos : avanceMes(m).total), 0);
    // venta / renta al mismo día (mes en curso)
    const dOp = useMemo(() => ({
        s: soloParcial ? alDia({ ...filtro, op: 'sale' }, rango.b)?.leads ?? null : null,
        r: soloParcial ? alDia({ ...filtro, op: 'rent' }, rango.b)?.leads ?? null : null,
    }), [filtro, rango, cubos]); // eslint-disable-line react-hooks/exhaustive-deps
    // funnel por operación (los benchmarks son por operación: 1.6% venta, 6% renta)
    const serieOp = useMemo(() => ({ s: c.serie({ ...filtro, op: 'sale' }), r: c.serie({ ...filtro, op: 'rent' }) }), [filtro, cubos]); // eslint-disable-line react-hooks/exhaustive-deps
    const l2cOp = {
        s: W90 ? tasa.l2c90(sumar(serieOp.s.slice(W90.a, W90.b + 1))) : null,
        r: W90 ? tasa.l2c90(sumar(serieOp.r.slice(W90.a, W90.b + 1))) : null,
    };
    const l2cOpP = { s: tasa.l2c90(sumar(serieOp.s.slice(rango.a, rango.b + 1))), r: tasa.l2c90(sumar(serieOp.r.slice(rango.a, rango.b + 1))) };
    // ¿ya terminó la ventana del periodo? (su último lead + 30 / 90 días)
    const finPeriodo = new Date(info[rango.b].hasta).getTime();
    const madV = finPeriodo <= ahora - 30 * DIA, madL = finPeriodo <= ahora - 90 * DIA, madC = finPeriodo <= ahora - 180 * DIA;
    const cohortes: Cohorte[] = info.map((m, i) => ({
        mes: m.mes, i, a: S[i], s: serieOp.s[i], r: serieOp.r[i], dias: Math.floor((ahora - new Date(m.hasta).getTime()) / DIA),
    }));
    const invCanales = porCanal.reduce((a, f) => a + (f.inv ?? 0), 0);
    const notaInversion = 'Inversión = lo acordado por mes y canal (i24 bolsa + simples + Premier, MeLi facturado / paquete, EasyBroker, Casas y Terrenos, Doorvel, Meta). Canales sin costo (Monopolio, Tokko, WhatsApp…) salen «sin costo».';
    const colNombre: Col<Fila> = {
        k: 'nombre', label: dim === 'canal' ? 'Canal' : 'Inmobiliaria', left: true, v: (f) => f.nombre,
        cell: (f) => (
            <span onClick={dim === 'inmo' ? (e) => { e.stopPropagation(); alInmo(f.key); } : undefined} style={{ cursor: dim === 'inmo' ? 'pointer' : 'default' }}>
                {f.color && <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 8, background: f.color, marginRight: 6 }} />}
                <b>{f.nombre}</b>
                {dim === 'inmo' && <div style={{ fontSize: 10.5, color: '#888' }}>{f.kam ? `KAM ${f.kam}` : 'fuera de la lista'}</div>}
            </span>
        ),
    };
    const notaLim = (n: number, de: number) => <Nota>Se muestran las {n} primeras de {de} (según la columna elegida). Elige una inmobiliaria arriba para ver su tablero.</Nota>;

    // ── cobertura (foto de hoy; no depende del canal) ──
    const cobF = useMemo(() => {
        if (!cob) return null;
        const iset = filtro.inmos ? new Set(filtro.inmos) : null;
        return cob.filas.filter((f) => (!iset || iset.has(f[0])) && (filtro.op === 'todas' || (filtro.op === 'sale' ? f[1] === 's' : f[1] === 'r')));
    }, [cob, filtro]);
    const sumCob = (xs: NonNullable<typeof cobF>) => xs.reduce((a, f) => ({ n: a.n + f[3], c30: a.c30 + f[4], c60: a.c60 + f[5], c90: a.c90 + f[6], l30: a.l30 + f[7], l60: a.l60 + f[8], l90: a.l90 + f[9], z: a.z + f[10],
        zNo: a.zNo + (f[11] ?? 0), zFicha: a.zFicha + (f[12] ?? 0), zVis: a.zVis + (f[13] ?? 0), zResto: a.zResto + (f[14] ?? 0) }),
        { n: 0, c30: 0, c60: 0, c90: 0, l30: 0, l60: 0, l90: 0, z: 0, zNo: 0, zFicha: 0, zVis: 0, zResto: 0 });

    return (
        <div>
            {/* ═══ ¿Cómo vamos en el mes? ═══ */}
            {enCurso && (
                <div style={{ border: `1px solid ${LGT}`, borderLeft: `4px solid ${YEL}`, borderRadius: R, padding: '12px 14px', margin: '14px 0 4px', background: '#FFFCF2' }}>
                    <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.5px' }}>
                        ¿Cómo vamos en {mesLargo(ult.mes).split(' ')[0]}? · día {Math.floor(enCurso.av.corridos)} de {enCurso.av.total}
                    </div>
                    <div className="db-mes" style={{ marginTop: 8 }}>
                        <Ritmo label="Leads" hoy={enCurso.hoy.leads} f={enCurso.f} prev={enCurso.prev?.leads} d3={enCurso.d3?.leads} dia={diaHoy} />
                        <Ritmo label="Cierres" hoy={enCurso.hoy.cierres} f={enCurso.f} prev={enCurso.prev?.cierres} d3={enCurso.d3?.cierres} dia={diaHoy} />
                        <Ritmo label="Revenue (regalía)" hoy={enCurso.hoy.regalia} f={enCurso.f} prev={enCurso.prev?.regalia} d3={enCurso.d3?.regalia} dia={diaHoy} dinero />
                        <Ritmo label="Visitaron (hasta hoy)" hoy={enCurso.hoy.vis} f={null} prev={null} nota={`${pc(tasa.vis(enCurso.hoy))} de sus leads; todavía madura`} />
                        {enCurso.invHoy != null && enCurso.hoy.leads > 0 && (
                            <Ritmo label="CPL a la fecha" hoy={enCurso.invHoy / enCurso.hoy.leads} f={null} prev={null} dinero
                                nota={`Inversión prorrateada a ${Math.floor(enCurso.av.corridos)} días: ${mx(enCurso.invHoy)}`} />
                        )}
                    </div>
                    <div style={{ fontSize: 10.5, color: '#888', marginTop: 6 }}>
                        El % compara lo que lleva el mes contra lo que llevaban los 3 meses anteriores AL MISMO DÍA (día 1 al {diaHoy}, promedio). Proyección = lo que lleva ÷ días corridos × días del mes, contra el mes pasado completo. Los cierres se cargan con retraso: su proyección suele quedarse corta.
                    </div>
                </div>
            )}

            {/* ═══ cabecera del periodo ═══ */}
            <div style={{ fontSize: 13, color: '#555', margin: '16px 0 10px', lineHeight: 1.5 }}>
                <b style={{ color: BLK }}>{etq[0].toUpperCase() + etq.slice(1)}</b>{k > 1 ? ` (${k} meses)` : ''}{' '}
                {soloParcial ? <>va en el día {diaHoy}: leads, cierres y revenue se comparan contra lo que llevaban los 3 meses previos al mismo día; las tasas, contra su promedio.</>
                    : conParcial ? <>contra el promedio de los 3 meses previos. Incluye el mes en curso: el total lo suma, pero el promedio por mes que se compara usa sólo los meses completos.</>
                    : <>contra el promedio de los 3 meses previos.</>}
            </div>
            <div className="va-grid">
                <Tile label="Leads" value={f0(T.T.leads)} delta={<Delta v={dVol(T, 'leads')} sufijo={sufijo} />}
                    spark={<Spark vals={S.map((a) => a.leads)} parcialUlt={parcialUlt} />} />
                <Tile label={`Tasa de visita · ${vWin ?? '—'}`} value={pc(T.V ? tasa.vis30(T.V) : null)}
                    delta={<Bench v={T.V ? tasa.vis30(T.V) : null} meta={BENCH.visita} />} nota="Visitaron en sus primeros 30 días (el último mes que ya cumplió 30 días)" />
                <Tile label={`Lead-to-close · ${lWin ?? '—'}`} value={T.L && tasa.l2c90(T.L) != null ? `${tasa.l2c90(T.L)}%` : '—'}
                    nota={`Cerraron en su ventana (venta 180 d, renta 90 d) · venta ${pc(l2cOp.s)} (ref. ${BENCH.l2cVenta}%) · renta ${pc(l2cOp.r)} (ref. ${BENCH.l2cRenta}%)`} />
                <Tile label="Cierres" value={f0(T.T.cierres)} delta={<Delta v={dVol(T, 'cierres')} sufijo={sufijo} />}
                    spark={<Spark vals={S.map((a) => a.cierres)} parcialUlt={parcialUlt} color={SEA} />} nota={`Comisión ${mx(T.T.comision)}`} />
                <Tile label="Revenue (regalía)" value={mx(T.T.regalia)} delta={<Delta v={dVol(T, 'regalia')} sufijo={sufijo} />}
                    spark={<Spark vals={S.map((a) => a.regalia)} parcialUlt={parcialUlt} color={SEA} />} />
                <Tile label="Inversión" value={T.inv === undefined ? '—' : T.inv === null ? 's/d' : mx(T.inv)}
                    nota={filtro.inmos ? 'Es de toda la red: con inmobiliaria elegida ve su ROA en Eficiencia' : T.inv === null ? 'Falta la inversión de un mes' : copias.length ? `Ojo: ${copias.join(', ')} en el Sheet es copia de otro mes`
                        : fijadas ? 'Lo acordado por mes y canal (sep-2026 en adelante) + MeLi facturado / paquete' : 'Sheet «Investment Strategy» + deal de MeLi'} />
                <Tile label="CPL" value={lpl == null ? '—' : money(lpl)} nota={cpv != null ? `CPV ${money(cpv)}` : undefined} />
                <Tile label="ROI" value={roiTxt(roi)} nota="Regalía de cierres de portales pagados ÷ inversión" />
            </div>

            {/* ═══ 1. VOLUMEN ═══ */}
            <Area n={1} titulo="Volumen" sub="Cuántos leads llegan, de dónde y de qué operación." derecha={DimSel} />
            <div className="va-grid" style={{ marginBottom: 12 }}>
                <Tile label="Leads venta" value={f0(T.T.venta)} delta={<Delta v={soloParcial ? (dOp.s != null ? dPct(T.T.venta, dOp.s) : null) : dPct(T.P.venta, T.A?.venta ?? null)} sufijo={sufijo} />} nota={`${pc(p1(T.T.venta, T.T.leads))} del total`} />
                <Tile label="Leads renta" value={f0(T.T.renta)} delta={<Delta v={soloParcial ? (dOp.r != null ? dPct(T.T.renta, dOp.r) : null) : dPct(T.P.renta, T.A?.renta ?? null)} sufijo={sufijo} />} nota={`${pc(p1(T.T.renta, T.T.leads))} del total`} />
                <Tile label="Leads al día" value={f0(T.T.leads / Math.max(diasPeriodo, 1))} nota={`Promedio de ${f0(diasPeriodo)} días · ${f0((7 * T.T.leads) / Math.max(diasPeriodo, 1))} a la semana`} />
                <Tile label="Leads por propiedad" value={tasa.lpp(T.P) == null ? '—' : String(tasa.lpp(T.P))} delta={soloParcial ? undefined : <Delta v={dPct(tasa.lpp(T.P), T.A ? tasa.lpp(T.A) : null)} sufijo={sufijo} />}
                    nota={soloParcial ? `En lo que va del mes · ${f0(T.P.inventario)} publicadas` : `Al mes · ${f0(T.P.inventario)} propiedades publicadas`} />
                <Tile label="Δ leads vs Δ inventario" value={(() => { const dl = soloParcial ? dVol(T, 'leads') : dPct(T.P.leads, T.A?.leads ?? null), di = dPct(T.P.inventario, T.A?.inventario ?? null); return dl == null || di == null ? '—' : `${dl >= 0 ? '+' : ''}${Math.round(dl)}% / ${di >= 0 ? '+' : ''}${Math.round(di)}%`; })()}
                    nota="Si los leads caen más que el inventario, no es inventario: es el canal o la atención" />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 4 }}>
                <Selector val={gran} set={setGran} ops={[['dia', 'Diario'], ['semana', 'Semanal'], ['mes', 'Mensual']]} />
            </div>
            {gran === 'mes' ? <PorCanalChart c={c} que="leads" /> : <PorDiaChart c={c} gran={gran} />}
            {gran !== 'mes' && <Nota>{gran === 'dia' ? 'Leads por día' : 'Leads por semana (lunes a domingo)'} dentro del periodo elegido ({etq}). Para ver más días, elige un rango más largo arriba.</Nota>}
            <div style={{ marginTop: 10 }}>
                <TablaOrden<Fila> rows={filas} keyOf={(f) => f.key} orden0="leads" limite={limite} nota={notaLim} minWidth={760}
                    cols={[
                        colNombre,
                        { k: 'spark', label: '13 meses', left: true, v: (f) => f.T.leads, cell: (f) => <Spark vals={f.s.map((a) => a.leads)} parcialUlt={parcialUlt} color={f.color ?? BLK} /> },
                        { k: 'leads', label: 'Leads', v: (f) => f.T.leads, td: () => ({ fontWeight: 700 }) },
                        { k: 'dia', label: 'Al día', v: (f) => f.T.leads / Math.max(diasPeriodo, 1), cell: (f) => (f.T.leads / Math.max(diasPeriodo, 1)).toFixed(1) },
                        { k: 'pct', label: '% del total', v: (f) => p1(f.T.leads, T.T.leads), cell: (f) => pc(p1(f.T.leads, T.T.leads)) },
                        { k: 'venta', label: 'Venta', v: (f) => f.T.venta },
                        { k: 'renta', label: 'Renta', v: (f) => f.T.renta },
                        { k: 'delta', label: soloParcial ? `vs 3 m al día ${diaHoy}` : 'vs 3 m previos', v: (f) => dVol(f, 'leads', 5), cell: (f) => <Delta v={dVol(f, 'leads', 5)} /> },
                    ]}
                    total={['Total', '', f0(T.T.leads), (T.T.leads / Math.max(diasPeriodo, 1)).toFixed(1), '100%', f0(T.T.venta), f0(T.T.renta), <Delta key="d" v={dVol(T, 'leads')} />]} />
            </div>

            {/* ═══ 2. OPERACIONAL ═══ */}
            <Area n={2} titulo="Operacional" sub="Qué tan rápido y cuánto se responde. Respondidos = con respuesta registrada a cualquier hora; < 1 h y tiempo medio sólo con leads de 8 am a 8 pm." derecha={DimSel} />
            <div className="va-grid" style={{ marginBottom: 12 }}>
                <Tile label="Tasa de respuesta" value={pc(tasa.resp(T.T))} delta={<Delta v={dPts(tasa.resp(T.P), T.A ? tasa.resp(T.A) : null)} pts sufijo={sufijoTasa} />}
                    spark={<Spark vals={S.map((a) => tasa.resp(a) ?? 0)} parcialUlt={parcialUlt} />} />
                <Tile label="Respondidos en < 1 h" value={pc(tasa.r1h(T.T))} delta={<Delta v={dPts(tasa.r1h(T.P), T.A ? tasa.r1h(T.A) : null)} pts sufijo={sufijoTasa} />}
                    spark={<Spark vals={S.map((a) => tasa.r1h(a) ?? 0)} parcialUlt={parcialUlt} />} />
                <Tile label="Tiempo medio 1ª respuesta" value={minTxt(tasa.minResp(T.T))} delta={<Delta v={dPct(tasa.minResp(T.P), T.A ? tasa.minResp(T.A) : null)} invertir sufijo={sufijoTasa} />}
                    nota="Cada lead topado a 24 h" />
                <Tile label="Sin responder" value={pc(tasa.sinResp(T.T))} delta={<Delta v={dPts(tasa.sinResp(T.P), T.A ? tasa.sinResp(T.A) : null)} pts invertir sufijo={sufijoTasa} />}
                    nota="% contacto (con conversación) y por qué se descartan: en Leads y calidad" />
            </div>
            <TablaOrden<Fila> rows={filas} keyOf={(f) => f.key} orden0="leads" limite={limite} nota={notaLim} minWidth={700}
                cols={[
                    colNombre,
                    { k: 'leads', label: 'Leads', v: (f) => f.T.leads },
                    { k: 'resp', label: 'Respondidos', v: (f) => tasa.resp(f.T), cell: (f) => pc(tasa.resp(f.T)) },
                    { k: 'sr', label: 'Sin responder', v: (f) => tasa.sinResp(f.T), cell: (f) => pc(tasa.sinResp(f.T)),
                        td: (f) => ((tasa.sinResp(f.T) ?? 0) >= 10 ? { color: RED, fontWeight: 700 } : {}) },
                    { k: 'r1h', label: '< 1 h', v: (f) => tasa.r1h(f.T), cell: (f) => pc(tasa.r1h(f.T)) },
                    { k: 'min', label: 'Tiempo medio', v: (f) => tasa.minResp(f.T), cell: (f) => minTxt(tasa.minResp(f.T)) },
                    { k: 'dsr', label: 'Δ sin responder', v: (f) => (f.A && f.A.leads >= 10 ? dPts(tasa.sinResp(f.P), tasa.sinResp(f.A)) : null),
                        cell: (f) => <Delta v={f.A && f.A.leads >= 10 ? dPts(tasa.sinResp(f.P), tasa.sinResp(f.A)) : null} pts invertir /> },
                ]}
                total={['Total', f0(T.T.leads), pc(tasa.resp(T.T)), pc(tasa.sinResp(T.T)), pc(tasa.r1h(T.T)), minTxt(tasa.minResp(T.T)), '']} />

            {/* ═══ 3. CALIDAD / FUNNEL ═══ */}
            <Area n={3} titulo="Calidad / Funnel" derecha={DimSel} sub={<>
                Se sigue a cada lead hacia adelante, <b>sin importar en qué mes pase lo demás</b>: un lead de octubre que visita en noviembre y cierra en enero cuenta
                como visita y cierre <i>de octubre</i>. Para que todos los meses se midan igual, la ventana es fija: visita en sus primeros 30 días; oferta y cierre en
                sus primeros 90 y cierre en 180 días si es venta (la venta tarda: más de la mitad cierra después de 90 días) o 90 si es renta. Un mes cuya ventana todavía no termina sale «madurando» (va a subir). Aparte, «Operaciones» son los cierres que ocurrieron en el periodo (por fecha de cierre), vengan de leads de cuando vengan.</>} />
            <Funnel P={T.T} madV={madV} madL={madL} madC={madC} etq={etq} l2cOp={l2cOpP} />
            <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.5px', margin: '16px 0 6px' }}>Mes a mes (cada fila = los leads de ese mes)</div>
            <TablaOrden<Cohorte> rows={cohortes} keyOf={(x) => x.mes} orden0="mes" minWidth={860}
                cols={[
                    { k: 'mes', label: 'Leads de', left: true, v: (x) => x.i, cell: (x) => <b style={{ background: x.i >= rango.a && x.i <= rango.b ? '#FFF4CC' : undefined, padding: '0 3px' }}>{mesCorto(x.mes)}{info[x.i].parcial ? '*' : ''}</b> },
                    { k: 'leads', label: 'Leads', v: (x) => x.a.leads },
                    { k: 'v30', label: 'Visitó ≤ 30 d', v: (x) => tasa.vis30(x.a), cell: (x) => <Madura ok={x.dias >= 30} v={pc(tasa.vis30(x.a))} />,
                        td: (x) => colorBench(x.dias >= 30 ? tasa.vis30(x.a) : null, BENCH.visita) },
                    { k: 'o90', label: 'Ofertó ≤ 90 d', v: (x) => tasa.ofe90(x.a), cell: (x) => <Madura ok={x.dias >= 90} v={pc(tasa.ofe90(x.a))} /> },
                    { k: 'cv', label: 'Cerró ≤ 180 d · venta', v: (x) => tasa.l2c90(x.s), cell: (x) => <Madura ok={x.dias >= 180} v={pc(tasa.l2c90(x.s))} />,
                        td: (x) => colorBench(x.dias >= 180 ? tasa.l2c90(x.s) : null, BENCH.l2cVenta) },
                    { k: 'cr', label: 'Cerró ≤ 90 d · renta', v: (x) => tasa.l2c90(x.r), cell: (x) => <Madura ok={x.dias >= 90} v={pc(tasa.l2c90(x.r))} />,
                        td: (x) => colorBench(x.dias >= 90 ? tasa.l2c90(x.r) : null, BENCH.l2cRenta) },
                    { k: 'hoy', label: 'Cerraron a hoy', title: 'Sin ventana: todos los que han cerrado hasta hoy (los meses viejos llevan más tiempo)', v: (x) => x.a.clo,
                        cell: (x) => <span>{f0(x.a.clo)} <span style={{ color: '#888' }}>({pc(tasa.l2c(x.a))})</span></span> },
                    { k: 'ops', label: 'Operaciones del mes', title: 'Cierres por fecha de cierre en ese mes (de leads de cualquier mes)', v: (x) => x.a.cierres },
                ]} />
            <Nota>Gris con «madurando» = la ventana de ese mes todavía no termina. Verde: en o sobre la referencia (visita {BENCH.visita}%, cierre {BENCH.l2cVenta}% venta / {BENCH.l2cRenta}% renta); rojo: visita en menos de la mitad de la referencia. * mes en curso.</Nota>
            <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.5px', margin: '16px 0 6px' }}>{dim === 'canal' ? 'Por canal' : 'Por inmobiliaria'} · leads de {etq}</div>
            <TablaOrden<Fila> rows={filas} keyOf={(f) => f.key} orden0="ops" limite={limite} nota={notaLim} minWidth={900}
                cols={[
                    colNombre,
                    { k: 'leads', label: 'Leads', v: (f) => f.T.leads },
                    { k: 'v30', label: 'Visitó ≤ 30 d', v: (f) => tasa.vis30(f.T), cell: (f) => <Madura ok={madV} v={pc(tasa.vis30(f.T))} />, td: (f) => colorBench(madV ? tasa.vis30(f.T) : null, BENCH.visita) },
                    { k: 'o90', label: 'Ofertó ≤ 90 d', v: (f) => f.T.ofe90, cell: (f) => <Madura ok={madL} v={`${f0(f.T.ofe90)} · ${pc(tasa.ofe90(f.T))}`} /> },
                    { k: 'c90', label: 'Cerró en ventana', title: 'Venta ≤ 180 días, renta ≤ 90', v: (f) => tasa.l2c90(f.T), cell: (f) => <Madura ok={madC} v={`${f0(f.T.clo90)} · ${pc(tasa.l2c90(f.T))}`} /> },
                    { k: 'hoy', label: 'Cerraron a hoy', v: (f) => f.T.clo, cell: (f) => <span>{f0(f.T.clo)} <span style={{ color: '#888' }}>({pc(tasa.l2c(f.T))})</span></span> },
                    { k: 'ops', label: `Operaciones · ${etq}`, v: (f) => f.T.cierres, td: () => ({ fontWeight: 700 }) },
                    { k: 'vr', label: 'Venta / renta', v: (f) => f.T.cierres, cell: (f) => f.T.cierres ? `${f0(cierresOp(c, f, dim, 's'))} / ${f0(cierresOp(c, f, dim, 'r'))}` : '—', td: () => ({ color: '#777' }) },
                ]}
                total={['Total', f0(T.T.leads), pc(tasa.vis30(T.T)), `${f0(T.T.ofe90)} · ${pc(tasa.ofe90(T.T))}`, `${f0(T.T.clo90)} · ${pc(tasa.l2c90(T.T))}`, `${f0(T.T.clo)} (${pc(tasa.l2c(T.T))})`, f0(T.T.cierres), '']} />
            <Nota>Operaciones de un canal = cierres cuya fuente atribuida es ese canal (los que no vienen de ningún canal —directo, red, sin registro— sólo cuentan en el total).</Nota>

            {/* ═══ 4. EFICIENCIA ═══ */}
            <Area n={4} titulo="Eficiencia" sub={dim === 'canal'
                ? 'Lo que cuesta cada canal y lo que regresa. Inversión: la que tenemos fijada por mes y canal (ver la nota de abajo); el mes en curso, prorrateado. Revenue = regalía de Pulppo; comisión = la de la inmobiliaria; ticket = valor promedio de la operación.'
                : 'ROA = regalía de los cierres que vinieron de portales pagados ÷ costo de lista de sus avisos de HOY (i24 por nivel + MeLi a costo del paquete) × meses del periodo. Es aproximado: usa la foto de hoy, no lo que tuvo cada mes.'} derecha={DimSel} />
            <div className="va-2">
                <div>
                    <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.5px', margin: '4px 0 6px' }}>Cierres por mes y canal</div>
                    <PorCanalChart c={c} que="cierres" />
                </div>
                <div>
                    <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.5px', margin: '4px 0 6px' }}>Mix de inversión · {etq}</div>
                    <MixInversion filas={porCanal} total={invCanales} />
                </div>
            </div>
            <div style={{ marginTop: 12 }}>
                {dim === 'canal' ? (
                    <TablaOrden<Fila> rows={filas} keyOf={(f) => f.key} orden0="inv" minWidth={1000}
                        cols={[
                            colNombre,
                            { k: 'inv', label: 'Inversión', v: (f) => (PORTAL[f.key]?.pagado ? f.inv ?? null : null),
                                cell: (f) => filtro.inmos ? '—' : !PORTAL[f.key]?.pagado ? 'sin costo' : f.inv == null ? 's/d' : f.inv === 0 ? 'gratis' : mx(f.inv),
                                td: (f) => ({ color: PORTAL[f.key]?.pagado ? BLK : GRY }) },
                            { k: 'mix', label: '% mix', v: (f) => (f.inv && invCanales ? p1(f.inv, invCanales) : null), cell: (f) => (f.inv && invCanales ? pc(p1(f.inv, invCanales)) : '—') },
                            { k: 'leads', label: 'Leads', v: (f) => f.T.leads },
                            { k: 'cpl', label: 'CPL', v: (f) => (f.inv ? div(f.inv, f.T.leads) : null), cell: (f) => (f.inv ? money(div(f.inv, f.T.leads)) : '—'), td: () => ({ fontWeight: 700 }) },
                            { k: 'vis', label: 'Visitaron', v: (f) => f.T.vis },
                            { k: 'cpv', label: 'CPV', v: (f) => (f.inv && f.T.vis ? div(f.inv, f.T.vis) : null), cell: (f) => (f.inv && f.T.vis ? money(div(f.inv, f.T.vis)) : '—') },
                            { k: 'cierres', label: 'Cierres', v: (f) => f.T.cierres },
                            { k: 'com', label: 'Comisión', v: (f) => f.T.comision, cell: (f) => mx(f.T.comision) },
                            { k: 'rev', label: 'Revenue', v: (f) => f.T.regalia, cell: (f) => mx(f.T.regalia), td: () => ({ fontWeight: 700 }) },
                            { k: 'tk', label: 'Ticket', v: (f) => (f.T.cierres ? f.T.valor / f.T.cierres : null), cell: (f) => (f.T.cierres ? mx(f.T.valor / f.T.cierres) : '—') },
                            { k: 'roi', label: 'ROI', v: (f) => (f.inv ? div(f.regPag, f.inv) : null), cell: (f) => roiTxt(f.inv ? div(f.regPag, f.inv) : null),
                                td: (f) => { const r = f.inv ? div(f.regPag, f.inv) : null; return { fontWeight: 800, color: r == null ? GRY : r >= 1 ? SEA : RED }; } },
                        ]}
                        total={['Total', T.inv == null ? '—' : mx(T.inv), '', f0(T.T.leads), lpl == null ? '—' : money(lpl), f0(T.T.vis), cpv == null ? '—' : money(cpv), f0(T.T.cierres), mx(T.T.comision), mx(T.T.regalia), T.T.cierres ? mx(T.T.valor / T.T.cierres) : '—', roiTxt(roi)]} />
                ) : (
                    <TablaOrden<Fila> rows={filas} keyOf={(f) => f.key} orden0="rev" limite={limite} nota={notaLim} minWidth={900}
                        cols={[
                            colNombre,
                            { k: 'costo', label: 'Costo avisos', title: 'Costo de lista de sus avisos en línea hoy, por los meses del periodo', v: (f) => f.inv, cell: (f) => (f.inv == null ? (pub ? 'sin avisos' : '…') : mx(f.inv)) },
                            { k: 'leads', label: 'Leads', v: (f) => f.T.leads },
                            { k: 'cpl', label: 'Costo / lead', v: (f) => (f.inv ? div(f.inv, f.T.leads) : null), cell: (f) => (f.inv ? money(div(f.inv, f.T.leads)) : '—') },
                            { k: 'cierres', label: 'Cierres', v: (f) => f.T.cierres },
                            { k: 'com', label: 'Comisión', v: (f) => f.T.comision, cell: (f) => mx(f.T.comision) },
                            { k: 'rev', label: 'Revenue', v: (f) => f.T.regalia, cell: (f) => mx(f.T.regalia), td: () => ({ fontWeight: 700 }) },
                            { k: 'dep', label: 'De portales', v: (f) => f.regPag, cell: (f) => mx(f.regPag) },
                            { k: 'tk', label: 'Ticket', v: (f) => (f.T.cierres ? f.T.valor / f.T.cierres : null), cell: (f) => (f.T.cierres ? mx(f.T.valor / f.T.cierres) : '—') },
                            { k: 'roa', label: 'ROA', v: (f) => (f.inv ? div(f.regPag, f.inv) : null), cell: (f) => roiTxt(f.inv ? div(f.regPag, f.inv) : null),
                                td: (f) => { const r = f.inv ? div(f.regPag, f.inv) : null; return { fontWeight: 800, color: r == null ? GRY : r >= 1 ? SEA : RED }; } },
                        ]} />
                )}
            </div>
            <Nota>ROI / ROA = regalía de los cierres atribuidos a portales pagados ÷ inversión. Verde: se paga (≥ 1x). {notaInversion}</Nota>

            {/* ═══ 5. COBERTURA ═══ */}
            <Area n={5} titulo="Cobertura" sub="Foto de HOY del inventario publicado: cuántas propiedades reciben leads (de cualquier fuente), cuántas están muertas y por qué. No cambia con el filtro de canal ni de periodo." derecha={DimSel} />
            {!cobF ? <Cargando txt="Contando leads por propiedad…" /> : (() => {
                const G = sumCob(cobF);
                const venta = sumCob(cobF.filter((f) => f[1] === 's')), renta = sumCob(cobF.filter((f) => f[1] === 'r'));
                const grupos = new Map<string, NonNullable<typeof cobF>>();
                for (const f of cobF) { const kk = dim === 'canal' ? f[2] : f[0]; (grupos.get(kk) ?? grupos.set(kk, []).get(kk)!).push(f); }
                const rows = [...grupos.entries()].map(([n, xs]) => ({ n, x: sumCob(xs) }));
                const pz = (x: ReturnType<typeof sumCob>) => p1(x.z, x.n);
                const motivosZ: Array<[string, number, string]> = [
                    ['No se muestra', G.zNo, 'No difundida o fuera de línea en todos los portales'],
                    ['Ficha débil', G.zFicha, 'Menos de 10 fotos o calidad i24 < 80'],
                    ['Casi nadie la ve', G.zVis, 'Vistas en i24 < la mitad de un aviso parecido'],
                    ['Se ve y no convence', G.zResto, 'Se muestra con buena ficha: precio, demanda o el asesor. Abre una inmobiliaria para ver cuál'],
                ];
                const una = filtro.inmos?.length === 1 ? filtro.inmos[0] : null;
                return (
                    <>
                        <div className="va-grid" style={{ marginBottom: 12 }}>
                            <Tile label="Propiedades publicadas" value={f0(G.n)} nota={`${f0(venta.n)} venta · ${f0(renta.n)} renta`} />
                            <Tile label="L/L 30 · 60 · 90 d" value={`${(G.l30 / Math.max(G.n, 1)).toFixed(1)} · ${(G.l60 / Math.max(G.n, 1)).toFixed(1)} · ${(G.l90 / Math.max(G.n, 1)).toFixed(1)}`}
                                nota={`Venta ${(venta.l30 / Math.max(venta.n, 1)).toFixed(1)} · renta ${(renta.l30 / Math.max(renta.n, 1)).toFixed(1)} leads/propiedad en 30 d`} />
                            <Tile label="Con ≥ 1 lead · 30 · 60 · 90 d" value={`${pc(p1(G.c30, G.n))}`} nota={`60 d ${pc(p1(G.c60, G.n))} · 90 d ${pc(p1(G.c90, G.n))}`} />
                            <Tile label="Zombies a 30 d" value={f0(G.z)} nota={`${pc(pz(G))} del inventario: publicadas hace 30+ días y sin un solo lead en 30 días`} />
                        </div>
                        <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.5px', margin: '4px 0 6px' }}>¿Por qué los {f0(G.z)} zombies no reciben leads?</div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))', gap: 8, marginBottom: 6 }}>
                            {motivosZ.map(([m, n, t]) => (
                                <div key={m} style={{ border: `1px solid ${LGT}`, borderLeft: `4px solid ${COLOR_MOTIVO[m] ?? BLK}`, borderRadius: R, padding: '8px 10px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}><b style={{ fontSize: 12 }}>{m}</b>
                                        <span><span style={{ fontFamily: 'EB Garamond, serif', fontSize: 22 }}>{f0(n)}</span> <span style={{ fontSize: 11, color: '#888' }}>{pc(p1(n, G.z))}</span></span></div>
                                    <div style={{ fontSize: 10.5, color: '#777', lineHeight: 1.35, marginTop: 2 }}>{t}{QUE_HACER[m] ? `. ${QUE_HACER[m]}` : ''}</div>
                                </div>
                            ))}
                        </div>
                        <Nota>Para separar «cara», «sin demanda» y lo demás propiedad por propiedad: botón «¿Por qué?» de cada inmobiliaria (Por inmobiliaria) — revisa su precio contra la colonia y las búsquedas que calzan.</Nota>
                        {una && !diag && <button onClick={() => setDiag(una)} style={btnDiag}>Ver por qué no reciben leads las propiedades de {una} →</button>}
                        {diag && <SinLeads inmo={diag} onClose={() => setDiag(null)} />}
                        <div style={{ marginTop: 10 }}>
                            <TablaOrden<{ n: string; x: ReturnType<typeof sumCob> }> rows={rows} keyOf={(r) => r.n} orden0="n" limite={limite} nota={notaLim} minWidth={980}
                                cols={[
                                    { k: 'nombre', label: dim === 'canal' ? 'Tipo de inmueble' : 'Inmobiliaria', left: true, v: (r) => r.n, cell: (r) => <b>{r.n}</b> },
                                    { k: 'n', label: 'Propiedades', v: (r) => r.x.n },
                                    { k: 'l30', label: 'L/L 30 d', v: (r) => r.x.l30 / Math.max(r.x.n, 1), cell: (r) => (r.x.l30 / Math.max(r.x.n, 1)).toFixed(1), td: () => ({ fontWeight: 700 }) },
                                    { k: 'l60', label: 'L/L 60 d', v: (r) => r.x.l60 / Math.max(r.x.n, 1), cell: (r) => (r.x.l60 / Math.max(r.x.n, 1)).toFixed(1) },
                                    { k: 'l90', label: 'L/L 90 d', v: (r) => r.x.l90 / Math.max(r.x.n, 1), cell: (r) => (r.x.l90 / Math.max(r.x.n, 1)).toFixed(1) },
                                    { k: 'c30', label: 'Con lead 30 d', v: (r) => p1(r.x.c30, r.x.n), cell: (r) => pc(p1(r.x.c30, r.x.n)) },
                                    { k: 'z', label: 'Zombies', v: (r) => r.x.z, cell: (r) => <span>{f0(r.x.z)} <span style={{ color: '#888', fontWeight: 400 }}>({pc(pz(r.x))})</span></span>,
                                        td: (r) => ((pz(r.x) ?? 0) >= 30 ? { color: RED, fontWeight: 700 } : {}) },
                                    { k: 'zno', label: 'No se muestran', v: (r) => r.x.zNo },
                                    { k: 'zfi', label: 'Ficha débil', v: (r) => r.x.zFicha },
                                    { k: 'zvi', label: 'Casi nadie la ve', v: (r) => r.x.zVis },
                                    { k: 'zre', label: 'Se ve y no convence', v: (r) => r.x.zResto },
                                    ...(dim === 'inmo' ? [{ k: 'diag', label: '', v: () => null, cell: (r: { n: string }) => <button onClick={(e) => { e.stopPropagation(); setDiag(r.n); }} style={{ ...btnDiag, margin: 0, padding: '3px 8px' }}>¿Por qué? →</button> }] : []),
                                ]} />
                        </div>
                        <Nota>L/L = leads únicos (contacto + propiedad) ÷ propiedades publicadas hoy. {dim === 'canal' ? 'Por canal no aplica (la propiedad es la misma en todos): se desglosa por tipo de inmueble.' : ''}</Nota>
                    </>
                );
            })()}

            {/* ═══ 6. ANUNCIOS ═══ */}
            <Area n={6} titulo="Anuncios" sub="Avisos en línea HOY por nivel y por tipo de inmobiliaria (tier de la lista), con cuántos tuvieron lead en 30 días. El cupo, el plan contratado y los caídos están en «Publicación»." />
            {!pub ? <Cargando txt="Revisando qué está publicado en cada portal…" /> : <Anuncios pub={pub} opciones={opciones} inmos={filtro.inmos} portales={filtro.portales} />}

            {/* ═══ focos al final ═══ */}
            <Area n={7} titulo="Focos rojos y lo que va bien" sub="Último periodo contra el promedio de sus 3 meses previos, ordenados por leads afectados. Clic para filtrar." />
            <div className="va-2b">
                <ListaFocos titulo={`Focos rojos (${focos.rojos.length})`} focos={focos.rojos.slice(0, 10)} onIr={irA}
                    vacio="Nada fuera de lo normal: ningún canal ni inmobiliaria cayó contra su propio promedio." />
                <div>
                    <ListaFocos titulo="Lo que va bien" focos={focos.buenos.slice(0, 6)} onIr={irA} vacio="Nada sobresaliente en el periodo." />
                    {focos.notas.length > 0 && (
                        <div style={{ marginTop: 10 }}>
                            <button onClick={() => setVerNotas((x) => !x)} style={{ fontSize: 11.5, background: 'none', border: 'none', color: '#666', cursor: 'pointer', padding: 0, fontFamily: 'inherit', textDecoration: 'underline' }}>
                                {verNotas ? 'Ocultar' : 'Ver'} {focos.notas.length} {focos.notas.length === 1 ? 'caída explicada' : 'caídas explicadas'} (inventario o inmobiliarias que se van)
                            </button>
                            {verNotas && <div style={{ marginTop: 8 }}><ListaFocos titulo="" focos={focos.notas} onIr={irA} vacio="" /></div>}
                        </div>
                    )}
                </div>
            </div>
            {focos.rojos.length > 10 && <Nota>Hay {focos.rojos.length - 10} focos más. Elige «Por inmobiliaria» en cualquier tabla para ver todas.</Nota>}
            <style>{`.db-mes{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}`}</style>
        </div>
    );
}

// ── piezas del dashboard ────────────────────────────────────────────────────────────────────────────

function Area({ n, titulo, sub, derecha }: { n: number; titulo: string; sub?: ReactNode; derecha?: ReactNode }) {
    return (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', borderTop: `2px solid ${BLK}`, marginTop: 34, paddingTop: 10, marginBottom: 12 }}>
            <div style={{ minWidth: 0, flex: '1 1 380px' }}>
                <div style={{ fontFamily: 'EB Garamond, serif', fontSize: 24, lineHeight: 1.1 }}><span style={{ color: GRY, marginRight: 8 }}>{n}</span>{titulo}</div>
                {sub && <div style={{ fontSize: 11.5, color: '#777', marginTop: 4, lineHeight: 1.45, maxWidth: 820 }}>{sub}</div>}
            </div>
            {derecha}
        </div>
    );
}
function Nota({ children }: { children: ReactNode }) {
    return <div style={{ fontSize: 10.5, color: '#888', marginTop: 6, lineHeight: 1.5 }}>{children}</div>;
}
function Cargando({ txt }: { txt: string }) {
    return <div style={{ padding: '18px 0', color: '#777', fontSize: 12.5 }}>{txt}</div>;
}
function Bench({ v, meta }: { v: number | null; meta: number }) {
    if (v == null) return <span style={{ color: GRY }}>—</span>;
    const d = Math.round((v - meta) * 10) / 10;
    return <span style={{ color: d >= 0 ? SEA : RED, fontWeight: 700 }}>{d >= 0 ? '▲ +' : '▼ '}{d} pts <span style={{ color: '#888', fontWeight: 400 }}>vs ref. {meta}%</span></span>;
}
function Ritmo({ label, hoy, f, prev, dinero, nota, d3, dia }: { label: string; hoy: number; f: number | null; prev: number | null | undefined; dinero?: boolean; nota?: string; d3?: number | null; dia?: number }) {
    const fmt = (n: number) => (dinero ? mx(n) : f0(n));
    const proy = f != null ? hoy * f : null;
    const d = proy != null && prev ? (100 * (proy - prev)) / prev : null;
    return (
        <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.5px', color: '#888', fontWeight: 700 }}>{label}</div>
            <div style={{ fontFamily: 'EB Garamond, serif', fontSize: 24, lineHeight: 1.1 }}>{fmt(hoy)}</div>
            {d3 != null && <div style={{ fontSize: 11 }}><Delta v={d3 ? (100 * (hoy - d3)) / d3 : null} /> <span style={{ color: '#888' }}>vs {fmt(d3)} que llevaban los 3 meses previos al día {dia}</span></div>}
            {proy != null && <div style={{ fontSize: 11, color: '#555' }}>→ ~{fmt(proy)} al cierre {prev ? <span style={{ color: '#888' }}>(el mes pasado cerró en {fmt(prev)}) </span> : null}<Delta v={d} /></div>}
            {nota && <div style={{ fontSize: 10.5, color: '#888' }}>{nota}</div>}
        </div>
    );
}

/** embudo del periodo con ventana fija: leads → visitaron (≤ 30 d) → ofertaron (≤ 90 d) → cerraron (venta ≤ 180 d, renta ≤ 90 d) */
function Funnel({ P, madV, madL, madC, etq, l2cOp }: { P: Agg; madV: boolean; madL: boolean; madC: boolean; etq: string; l2cOp: { s: number | null; r: number | null } }) {
    const pasos = [
        { l: 'Leads', n: P.leads, t: null as number | null, ok: true, sub: `leads de ${etq}` },
        { l: 'Visitaron · ≤ 30 d', n: P.vis30, t: tasa.vis30(P), ok: madV, sub: `ref. ${BENCH.visita}%` },
        { l: 'Ofertaron · ≤ 90 d', n: P.ofe90, t: tasa.ofe90(P), ok: madL, sub: '' },
        { l: 'Cerraron · venta ≤ 180 d, renta ≤ 90 d', n: P.clo90, t: tasa.l2c90(P), ok: madC, sub: `venta ${pc(l2cOp.s)} (ref. ${BENCH.l2cVenta}%) · renta ${pc(l2cOp.r)} (ref. ${BENCH.l2cRenta}%)` },
    ];
    const max = Math.max(P.leads, 1);
    return (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px,1fr))', gap: 8 }}>
            {pasos.map((p, i) => (
                <div key={p.l} style={{ border: `1px solid ${LGT}`, borderRadius: R, padding: '10px 12px', opacity: p.ok ? 1 : 0.75 }}>
                    <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.5px', color: '#888', fontWeight: 700 }}>{p.l}</div>
                    <div style={{ fontFamily: 'EB Garamond, serif', fontSize: 24, lineHeight: 1.1 }}>{f0(p.n)}{!p.ok && <span style={{ fontSize: 11, fontFamily: 'inherit', color: '#8A6D00', marginLeft: 6 }}>madurando</span>}</div>
                    <div style={{ fontSize: 11, color: '#555' }}>{i === 0 ? p.sub : <><b>{p.t ?? '—'}%</b> de los leads{p.sub ? ` · ${p.sub}` : ''}</>}</div>
                    <div style={{ height: 6, background: LGT, borderRadius: R, marginTop: 6 }}>
                        <div style={{ height: 6, width: `${Math.max(1, (100 * p.n) / max)}%`, background: i === 3 ? SEA : BLK, borderRadius: R }} />
                    </div>
                </div>
            ))}
        </div>
    );
}
interface Cohorte { mes: string; i: number; a: Agg; s: Agg; r: Agg; dias: number }
/** valor de una cohorte: gris y «madurando» si su ventana no ha terminado */
function Madura({ ok, v }: { ok: boolean; v: ReactNode }) {
    return ok ? <>{v}</> : <span style={{ color: GRY }} title="La ventana de estos leads todavía no termina: este número va a subir">{v} <i style={{ fontSize: 10 }}>madurando</i></span>;
}
// rojo sólo en la visita: en cierre TODA la red queda abajo de la referencia de CS (1.6% / 6%, medida con otro criterio) y pintaba todo de rojo
const colorBench = (v: number | null, meta: number, rojo = meta >= 10): CSSProperties => (v == null ? {} : v >= meta ? { color: SEA, fontWeight: 700 } : rojo && v < meta / 2 ? { color: RED, fontWeight: 700 } : { fontWeight: 700 });
function Selector<T extends string>({ val, set, ops }: { val: T; set: (v: T) => void; ops: Array<[T, string]> }) {
    return (
        <span style={{ display: 'inline-flex', border: `1px solid ${LGT}`, borderRadius: R, overflow: 'hidden' }}>
            {ops.map(([kk, l]) => (
                <button key={kk} onClick={() => set(kk)} style={{ padding: '5px 10px', border: 'none', cursor: 'pointer', fontSize: 11.5, fontFamily: 'inherit',
                    fontWeight: val === kk ? 700 : 400, background: val === kk ? BLK : '#fff', color: val === kk ? '#fff' : '#555' }}>{l}</button>
            ))}
        </span>
    );
}
const btnDiag: CSSProperties = { border: `1px solid ${BLK}`, background: '#fff', borderRadius: R, padding: '6px 12px', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 700, margin: '8px 0' };

/** barra apilada del mix de inversión por canal */
function MixInversion({ filas, total }: { filas: Fila[]; total: number }) {
    const xs = filas.filter((f) => f.inv && f.inv > 0).sort((a, b) => (b.inv ?? 0) - (a.inv ?? 0));
    if (!xs.length || !total) return <Nota>Sin inversión para el filtro (o falta cargar un mes en el Sheet).</Nota>;
    return (
        <div>
            <div style={{ display: 'flex', height: 18, borderRadius: R, overflow: 'hidden', background: LGT }}>
                {xs.map((f) => <span key={f.key} title={`${f.nombre}: ${mx(f.inv!)}`} style={{ width: `${(100 * f.inv!) / total}%`, background: f.color }} />)}
            </div>
            <div style={{ marginTop: 8 }}>
                {xs.map((f) => (
                    <div key={f.key} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '3px 0', borderBottom: `1px solid ${LGT}` }}>
                        <span><span style={{ display: 'inline-block', width: 8, height: 8, background: f.color, marginRight: 6 }} />{f.nombre}</span>
                        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{mx(f.inv!)} · <b>{pc(p1(f.inv!, total))}</b></span>
                    </div>
                ))}
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0', fontWeight: 800 }}><span>Total en canales</span><span>{mx(total)}</span></div>
            </div>
        </div>
    );
}

/** cierres de una fila (canal o inmobiliaria) en una operación, dentro del periodo */
function cierresOp(c: Ctx, f: Fila, dim: Dim, op: 's' | 'r'): number {
    let n = 0;
    for (let i = c.rango.a; i <= c.rango.b; i++) {
        const filtro = dim === 'canal' ? { ...c.filtro, portales: [f.key], op: op === 's' ? 'sale' as const : 'rent' as const }
            : { ...c.filtro, inmos: [f.key], op: op === 's' ? 'sale' as const : 'rent' as const };
        n += agregarCierres(c.cubos[c.info[i].mes].cierres, filtro).get('')?.n ?? 0;
    }
    return n;
}

/** avisos en línea por nivel × tier de la inmobiliaria (foto de hoy) */
function Anuncios({ pub, opciones, inmos, portales }: { pub: PublicacionView; opciones: Opcion[]; inmos: string[] | null; portales: string[] }) {
    const tierDe = new Map(opciones.map((o) => [o.nombre, o.tier || 'Sin tier']));
    const iset = inmos ? new Set(inmos) : null;
    const COLS: Array<[string, string, string]> = [
        ['Inmuebles24', 'Súper destacado', 'i24'], ['Inmuebles24', 'Destacado', 'i24'], ['Inmuebles24', 'Simple', 'i24'],
        ['MercadoLibre', 'Oro Premium', 'meli'], ['MercadoLibre', 'Oro', 'meli'], ['MercadoLibre', 'Plata', 'meli'],
        ['Propiedades.com', 'En línea', 'pcom'], ['Casas y Terrenos', 'En línea', 'cyt'], ['EasyBroker', 'En línea', 'eb'],
    ];
    const cols = COLS.filter(([, , pk]) => !portales.length || portales.includes(pk));
    const nivelDe = (n: string) => n.replace(' ZD', '');
    const acc = new Map<string, Map<string, { pub: number; lead: number }>>();
    for (const [n, portal, nivel, , enLinea, conLead] of pub.filas) {
        if (iset && !iset.has(n)) continue;
        const t = tierDe.get(n) ?? 'Fuera de la lista';
        const m = acc.get(t) ?? acc.set(t, new Map()).get(t)!;
        const kk = `${portal}|${nivelDe(nivel)}`;
        const x = m.get(kk) ?? m.set(kk, { pub: 0, lead: 0 }).get(kk)!;
        x.pub += enLinea; x.lead += conLead;
    }
    const tiers = [...acc.keys()].sort((a, b) => ORDEN_TIER(a) - ORDEN_TIER(b));
    const th: CSSProperties = { textAlign: 'right', padding: '7px 8px', borderBottom: `1px solid ${BLK}`, fontSize: 9.5, textTransform: 'uppercase', letterSpacing: '.4px', color: '#666', whiteSpace: 'nowrap' };
    const td: CSSProperties = { padding: '6px 8px', borderBottom: `1px solid ${LGT}`, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', fontSize: 12 };
    const celda = (x?: { pub: number; lead: number }) => !x || !x.pub ? <span style={{ color: GRY }}>—</span>
        : <span><b>{f0(x.pub)}</b> <span style={{ color: '#888' }}>· {Math.round((100 * x.lead) / x.pub)}%</span></span>;
    const tot = (kk: string) => tiers.reduce((a, t) => { const x = acc.get(t)!.get(kk); return { pub: a.pub + (x?.pub ?? 0), lead: a.lead + (x?.lead ?? 0) }; }, { pub: 0, lead: 0 });
    return (
        <div className="va-scroll">
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 900 }}>
                <thead>
                    <tr>
                        <th style={{ ...th, textAlign: 'left' }}>Tier</th>
                        {cols.map(([p, n, pk]) => <th key={p + n} style={{ ...th, borderTop: `3px solid ${PORTAL[pk].color}` }}>{p === 'Inmuebles24' ? 'i24' : p === 'MercadoLibre' ? 'MeLi' : p}<br />{n}</th>)}
                    </tr>
                </thead>
                <tbody>
                    {tiers.map((t) => (
                        <tr key={t}>
                            <td style={{ ...td, textAlign: 'left', fontWeight: 700 }}>{t}</td>
                            {cols.map(([p, n]) => <td key={p + n} style={td}>{celda(acc.get(t)!.get(`${p}|${n}`))}</td>)}
                        </tr>
                    ))}
                    <tr>
                        <td style={{ ...td, textAlign: 'left', fontWeight: 800, borderTop: `1px solid ${BLK}` }}>Total</td>
                        {cols.map(([p, n]) => <td key={p + n} style={{ ...td, borderTop: `1px solid ${BLK}` }}>{celda(tot(`${p}|${n}`))}</td>)}
                    </tr>
                </tbody>
            </table>
            <Nota>Avisos en línea · % con al menos un lead en 30 días. Súper destacado y destacado incluyen sus zona demand (y el Premier de Diamond House).</Nota>
        </div>
    );
}
const ORDEN_TIER = (t: string) => { const i = ['TOP', 'MID', 'BOTTOM', 'Baja', 'Sin tier', 'Fuera de la lista'].indexOf(t); return i < 0 ? 50 : i; };
