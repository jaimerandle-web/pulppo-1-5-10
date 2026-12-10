'use client';
// Piezas compartidas de la vista del año de /portales (VistaAnual + Dashboard): tokens, mini-gráficas, tarjetas,
// focos y las gráficas por canal. Vive aparte para que Dashboard.tsx no importe a VistaAnual (import circular).
import { useState, type CSSProperties, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { InventarioMeses, MesCubo } from '@/lib/portales/anual';
import { ORDEN_INMOBILIARIAS } from '@/lib/portales/ordenInmobiliarias';
import { PORTALES, PORTAL, agregarCeldas, agregarCierres, leadsPorDia, mesCorto, portalDeCanal, portalDeFuente, type Agg, type Filtro, type Foco, type MesInfo, type Rango } from '@/lib/portales/focos';

export const BLK = '#212322', YEL = '#F6BE00', GRY = '#B7B7B7', LGT = '#F3F3F3', RED = '#A52003', SEA = '#529999';
export const R = 2;
export const f0 = (n?: number | null) => (n == null ? '—' : Math.round(n).toLocaleString('es-MX'));
export const money = (n?: number | null) => (n == null ? '—' : `$${Math.round(n).toLocaleString('es-MX')}`);
export const pc = (n?: number | null) => (n == null ? '—' : `${n}%`);

export interface Opcion { nombre: string; kam: string | null; tier: string | null }

// ── piezas visuales ────────────────────────────────────────────────────────────────────────────────
/** mini-barras de 13 meses; el mes en curso va en gris claro (está a medias) */
export function Spark({ vals, parcialUlt, color = BLK, alto = 26, ancho = 5 }: { vals: number[]; parcialUlt?: boolean; color?: string; alto?: number; ancho?: number }) {
    const max = Math.max(...vals, 1);
    return (
        <span style={{ display: 'inline-flex', alignItems: 'flex-end', gap: 2, height: alto }}>
            {vals.map((v, i) => {
                const ult = i === vals.length - 1;
                return <span key={i} title={f0(v)} style={{ width: ancho, height: Math.max(2, Math.round((v / max) * alto)), borderRadius: 1,
                    background: ult && parcialUlt ? '#E2E2E2' : i >= vals.length - (parcialUlt ? 2 : 1) ? color : GRY }} />;
            })}
        </span>
    );
}
export function Delta({ v, pts = false, invertir = false, sufijo }: { v: number | null; pts?: boolean; invertir?: boolean; sufijo?: string }) {
    if (v == null || !isFinite(v)) return <span style={{ color: GRY }}>—</span>;
    const r = Math.round(v * 10) / 10;
    const bueno = invertir ? r < 0 : r > 0;
    return (
        <span style={{ color: r === 0 ? GRY : bueno ? SEA : RED, fontWeight: 700, whiteSpace: 'nowrap' }}>
            {r > 0 ? '▲ +' : r < 0 ? '▼ ' : ''}{pts ? `${r} pts` : `${Math.round(r)}%`}{sufijo ? <span style={{ color: '#888', fontWeight: 400 }}> {sufijo}</span> : null}
        </span>
    );
}
export function Tile({ label, value, delta, spark, nota }: { label: string; value: string; delta?: ReactNode; spark?: ReactNode; nota?: string }) {
    return (
        <div style={{ background: '#fff', border: `1px solid ${LGT}`, padding: '12px 14px', borderRadius: R, minWidth: 0 }}>
            <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.5px', color: '#888', fontWeight: 700 }}>{label}</div>
            <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8, margin: '6px 0 4px' }}>
                <div style={{ fontFamily: 'EB Garamond, serif', fontSize: 28, lineHeight: 1 }}>{value}</div>
                {spark}
            </div>
            <div style={{ fontSize: 11 }}>{delta}</div>
            {nota && <div style={{ fontSize: 10, color: '#888', marginTop: 3, lineHeight: 1.3 }}>{nota}</div>}
        </div>
    );
}
export function H2({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
    return (
        <div style={{ margin: '26px 0 10px' }}>
            <div style={{ fontSize: 13, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.6px' }}>{children}</div>
            {sub && <div style={{ fontSize: 11.5, color: '#777', marginTop: 3, lineHeight: 1.45 }}>{sub}</div>}
        </div>
    );
}
export const COLOR_SEV: Record<string, string> = { alta: RED, media: YEL, bueno: SEA, nota: GRY };
export function ListaFocos({ titulo, focos, vacio: txtVacio, onIr }: { titulo: string; focos: Foco[]; vacio: string; onIr?: (f: Foco) => void }) {
    return (
        <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: 8 }}>{titulo}</div>
            {!focos.length && <div style={{ fontSize: 12, color: '#888', padding: '10px 0' }}>{txtVacio}</div>}
            {focos.map((f, k) => (
                <div key={k} onClick={onIr && f.filtro ? () => onIr(f) : undefined}
                    style={{ borderLeft: `4px solid ${COLOR_SEV[f.sev]}`, background: '#fff', border: `1px solid ${LGT}`, borderLeftColor: COLOR_SEV[f.sev], borderLeftWidth: 4,
                        padding: '9px 12px', borderRadius: R, marginBottom: 6, cursor: onIr && f.filtro ? 'pointer' : 'default' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 800, fontSize: 12.5 }}>{f.quien}</span>
                        <span style={{ fontSize: 12, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{f.cifra}</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: '#555', marginTop: 2, lineHeight: 1.4 }}>{f.que}</div>
                    {!!f.mas?.length && <div style={{ fontSize: 11, color: '#777', marginTop: 3, lineHeight: 1.4 }}>Además: {f.mas.join(' · ')}</div>}
                </div>
            ))}
        </div>
    );
}
/** las que se van de Pulppo (o ya se fueron): sus caídas son esperadas, no son focos */
export const SALIENDO = new Set(ORDEN_INMOBILIARIAS.filter((x) => !x.seQueda || /baja/i.test(x.tier)).map((x) => x.nombre));
export const tip = { contentStyle: { fontSize: 11.5, borderRadius: R, border: `1px solid ${LGT}` }, labelStyle: { fontWeight: 700 } };

export interface Ctx {
    info: MesInfo[]; rango: Rango; ref: { cerrado: number; maduro: number }; cubos: CubosM; filtro: Filtro;
    inv: InventarioMeses | null; parcialUlt: boolean; serie: (f: Filtro) => Agg[];
}
export type CubosM = Record<string, MesCubo>;

export function Cargando({ n, de }: { n: number; de: number }) {
    return (
        <div style={{ padding: '40px 0', textAlign: 'center', color: '#777', fontSize: 13 }}>
            Calculando el año… {de ? `${n} de ${de} meses` : ''}
            <div style={{ fontSize: 11, color: '#999', marginTop: 6 }}>La primera vez del día tarda un poco; después se queda guardado.</div>
        </div>
    );
}

// ── gráficas compartidas ───────────────────────────────────────────────────────────────────────────
export const ejeMes = (info: MesInfo[]) => info.map((m) => mesCorto(m.mes) + (m.parcial ? '*' : ''));
export function Grafica({ alto, children }: { alto: number; children: React.ReactElement }) {
    return <div style={{ height: alto }}><ResponsiveContainer>{children}</ResponsiveContainer></div>;
}
export const ejes = (pct = false) => [
    <CartesianGrid key="g" vertical={false} stroke={LGT} />,
    <XAxis key="x" dataKey="mes" tick={{ fontSize: 10.5 }} interval={0} angle={-30} textAnchor="end" height={44} />,
    <YAxis key="y" tick={{ fontSize: 10.5 }} unit={pct ? '%' : undefined} />,
];
/** sombrea el periodo elegido */
export const marcaPeriodo = (c: Ctx) => {
    const x = ejeMes(c.info);
    return <ReferenceArea key="p" x1={x[c.rango.a]} x2={x[c.rango.b]} fill={YEL} fillOpacity={0.12} />;
};
/** barras acumuladas por canal, mes a mes */
export function PorCanalChart({ c, que }: { c: Ctx; que: 'leads' | 'cierres' }) {
    const x = ejeMes(c.info);
    const keys = new Set<string>();
    const data = c.info.map((m, i) => {
        const row: Record<string, string | number> = { mes: x[i] };
        if (que === 'leads') {
            for (const [k, a] of agregarCeldas(c.cubos[m.mes].celdas, c.filtro, (y) => portalDeCanal(y[0]))) { row[PORTAL[k].nombre] = a.leads; keys.add(k); }
        } else {
            for (const [k, a] of agregarCierres(c.cubos[m.mes].cierres, c.filtro, (y) => [portalDeFuente(y[0]) ?? 'sin'])) {
                const n = k === 'sin' ? 'Sin portal (directo, red, sin registro)' : PORTAL[k].nombre; row[n] = a.n; keys.add(k);
            }
        }
        return row;
    });
    const orden = [...PORTALES.map((p) => p.key), 'sin'].filter((k) => keys.has(k));
    return (
        <Grafica alto={250}>
            <BarChart data={data} margin={{ left: -10, right: 6, top: 4 }}>
                {ejes()}{marcaPeriodo(c)}
                <Tooltip {...tip} formatter={(v) => f0(Number(v))} />
                <Legend wrapperStyle={{ fontSize: 10.5 }} iconSize={8} />
                {orden.map((k, i) => {
                    const n = k === 'sin' ? 'Sin portal (directo, red, sin registro)' : PORTAL[k].nombre;
                    return <Bar key={k} dataKey={n} stackId="a" isAnimationActive={false} fill={k === 'sin' ? '#DADADA' : PORTAL[k].color} radius={i === orden.length - 1 ? [2, 2, 0, 0] : undefined} />;
                })}
            </BarChart>
        </Grafica>
    );
}


// ── tabla ordenable ──────────────────────────────────────────────────────────────────────────────
// Ale (9-dic-2026): «todas las tablas necesito poder sortear o acomodar por cada columna». Clic en el encabezado ordena
// (primero de mayor a menor; otro clic, al revés). Los vacíos van siempre al final.
export interface Col<T> {
    k: string; label: ReactNode; v: (r: T) => number | string | null | undefined;
    cell?: (r: T) => ReactNode; left?: boolean; title?: string; td?: (r: T) => CSSProperties;
}
export function TablaOrden<T>({ cols, rows, keyOf, orden0, total, minWidth = 700, limite, onRow, nota }: {
    cols: Col<T>[]; rows: T[]; keyOf: (r: T) => string; orden0?: string; total?: ReactNode[]; minWidth?: number;
    limite?: number; onRow?: (r: T) => void; nota?: (n: number, de: number) => ReactNode;
}) {
    const [ord, setOrd] = useState<{ k: string; desc: boolean }>({ k: orden0 ?? cols[1]?.k ?? cols[0].k, desc: true });
    const col = cols.find((c) => c.k === ord.k) ?? cols[0];
    const vacioV = (x: unknown) => x == null || x === '' || (typeof x === 'number' && !isFinite(x));
    const orden = [...rows].sort((a, b) => {
        const x = col.v(a), y = col.v(b);
        if (vacioV(x) && vacioV(y)) return 0;
        if (vacioV(x)) return 1;
        if (vacioV(y)) return -1;
        const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es');
        return ord.desc ? -r : r;
    });
    const vis = limite ? orden.slice(0, limite) : orden;
    const th: CSSProperties = { textAlign: 'right', padding: '7px 8px', borderBottom: `1px solid ${BLK}`, fontSize: 9.5, textTransform: 'uppercase', letterSpacing: '.4px',
        color: '#666', whiteSpace: 'nowrap', position: 'sticky', top: 0, background: '#fff', cursor: 'pointer', userSelect: 'none' };
    const td: CSSProperties = { padding: '6px 8px', borderBottom: `1px solid ${LGT}`, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', fontSize: 12 };
    const tdT: CSSProperties = { ...td, fontWeight: 800, borderTop: `1px solid ${BLK}` };
    return (
        <>
            <div className="va-scroll">
                <table style={{ width: '100%', borderCollapse: 'collapse', minWidth }}>
                    <thead><tr>
                        {cols.map((c) => (
                            <th key={c.k} title={c.title ?? 'Clic para ordenar'} style={{ ...th, textAlign: c.left ? 'left' : 'right', color: c.k === ord.k ? BLK : '#666' }}
                                onClick={() => setOrd((o) => ({ k: c.k, desc: o.k === c.k ? !o.desc : !c.left }))}>
                                {c.label}{c.k === ord.k ? (ord.desc ? ' ▼' : ' ▲') : ''}
                            </th>
                        ))}
                    </tr></thead>
                    <tbody>
                        {vis.map((r) => (
                            <tr key={keyOf(r)} onClick={onRow ? () => onRow(r) : undefined} style={{ cursor: onRow ? 'pointer' : 'default' }}>
                                {cols.map((c) => (
                                    <td key={c.k} style={{ ...td, ...(c.left ? { textAlign: 'left', whiteSpace: 'normal', minWidth: 150 } : {}), ...(c.td?.(r) ?? {}) }}>
                                        {c.cell ? c.cell(r) : (() => { const x = c.v(r); return typeof x === 'number' ? f0(x) : x ?? '—'; })()}
                                    </td>
                                ))}
                            </tr>
                        ))}
                        {total && <tr>{total.map((x, i) => <td key={i} style={{ ...tdT, textAlign: i === 0 ? 'left' : 'right' }}>{x}</td>)}</tr>}
                    </tbody>
                </table>
            </div>
            {limite && rows.length > limite && nota ? nota(limite, rows.length) : null}
        </>
    );
}

/** leads por día o por semana (lunes a domingo) dentro del periodo, apilados por canal */
export function PorDiaChart({ c, gran }: { c: Ctx; gran: 'dia' | 'semana' }) {
    const acc = new Map<string, Record<string, number>>();
    const keys = new Set<string>();
    const hoy = new Date(Date.now() - 6 * 3600_000).toISOString().slice(0, 10);
    for (let i = c.rango.a; i <= c.rango.b; i++) {
        const m = c.info[i].mes;
        for (const { dia, k, n } of leadsPorDia(m, c.cubos[m].celdas, c.filtro, (y) => portalDeCanal(y[0]))) {
            if (dia > hoy) continue;
            let x = dia;
            if (gran === 'semana') { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); x = d.toISOString().slice(0, 10); }
            const row = acc.get(x) ?? acc.set(x, {}).get(x)!;
            row[k] = (row[k] ?? 0) + n; keys.add(k);
        }
    }
    const MESC = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const lbl = (d: string) => `${gran === 'semana' ? 'sem ' : ''}${Number(d.slice(8))} ${MESC[Number(d.slice(5, 7)) - 1]}`;
    const data = [...acc.keys()].sort().map((d) => ({ mes: lbl(d), ...Object.fromEntries(Object.entries(acc.get(d)!).map(([k, n]) => [PORTAL[k].nombre, n])) }));
    const orden = PORTALES.map((p) => p.key).filter((k) => keys.has(k));
    if (!data.length) return <div style={{ fontSize: 12, color: '#888', padding: '12px 0' }}>{c.info.some((m) => !c.cubos[m.mes]?.celdas[0]?.[15]) ? 'Recalculando el detalle por día…' : 'Sin leads en el periodo.'}</div>;
    return (
        <Grafica alto={250}>
            <BarChart data={data} margin={{ left: -10, right: 6, top: 4 }}>
                <CartesianGrid vertical={false} stroke={LGT} />
                <XAxis dataKey="mes" tick={{ fontSize: 10 }} interval={data.length > 40 ? Math.ceil(data.length / 30) : 0} angle={-30} textAnchor="end" height={44} />
                <YAxis tick={{ fontSize: 10.5 }} />
                <Tooltip {...tip} formatter={(v) => f0(Number(v))} />
                <Legend wrapperStyle={{ fontSize: 10.5 }} iconSize={8} />
                {orden.map((k, i) => <Bar key={k} dataKey={PORTAL[k].nombre} stackId="a" isAnimationActive={false} fill={PORTAL[k].color} radius={i === orden.length - 1 ? [2, 2, 0, 0] : undefined} />)}
            </BarChart>
        </Grafica>
    );
}
