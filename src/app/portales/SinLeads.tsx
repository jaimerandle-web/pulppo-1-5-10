'use client';
// «¿Por qué no reciben leads?» de UNA inmobiliaria (Ale, 9-dic-2026). Motor: lib/portales/sinLeads.ts (?view=sinleads).
import { useEffect, useRef, useState } from 'react';
import { BLK, GRY, LGT, RED, R, f0, money, TablaOrden, type Col } from './piezas';
import { MOTIVOS, type SinLeadFila, type SinLeadsView } from '@/lib/portales/sinLeadsTipos';

/** qué es cada motivo (corto) y qué hacer */
export const DESC_MOTIVO: Record<string, string> = {
    'No difundida': 'El asesor tiene marcado «No difundir en portales» en la propiedad.',
    'Caída en todos los portales': 'No está en línea en ningún portal (error del portal o del aviso).',
    'Fuera de i24': 'Sólo está en MeLi / pcom: en i24 no está en línea, y i24 trae ~60% de los leads.',
    'Recién publicada': 'Tiene menos de 30 días publicada.',
    'Cara': 'Su $/m² está 30% o más arriba de la mediana de su colonia y tipo.',
    'Sin demanda': 'Casi nadie busca algo así ahí (≤ 2 personas), o hay 10 veces más oferta parecida que gente buscando.',
    'Ficha débil': 'Menos de 10 fotos o calidad de i24 menor a 80.',
    'Casi nadie la ve': 'Está en i24, a precio y con demanda, pero tiene menos de la mitad de las vistas de un aviso parecido (casi siempre: es simple y el portal la manda al fondo).',
    'Sin causa visible': 'Se muestra, está a precio, hay demanda, buena ficha y la ven… pero nadie escribe.',
};
export const QUE_HACER: Record<string, string> = {
    'No difundida': 'Que el asesor quite «No difundir en portales».',
    'Caída en todos los portales': 'Corregir el error del portal (lo dice la columna Señales).',
    'Fuera de i24': 'Revisar por qué no está en i24: falla de la API (OFFLINE), regla o sin cupo.',
    'Recién publicada': 'Esperar.',
    'Cara': 'Hablar precio con el propietario.',
    'Sin demanda': 'No gastar en destacarla; revisar precio o si conviene tenerla.',
    'Ficha débil': 'Más fotos (10+), descripción y datos completos.',
    'Casi nadie la ve': 'Si vale la pena, subirla de nivel; si no, mejorar título y primera foto.',
    'Sin causa visible': 'Revisarla con el asesor: fotos, título, cómo contesta.',
};
export const COLOR_MOTIVO: Record<string, string> = {
    'No difundida': RED, 'Caída en todos los portales': '#7A1A05', 'Fuera de i24': '#C8642A', 'Recién publicada': GRY, 'Cara': '#B9865A',
    'Sin demanda': '#7A8B99', 'Ficha débil': '#B08A5A', 'Casi nadie la ve': '#2E3A78', 'Sin causa visible': BLK,
};

export default function SinLeads({ inmo, onClose, soloNiveles }: { inmo: string; onClose: () => void; soloNiveles?: string[] }) {
    const [d, setD] = useState<SinLeadsView | null>(null);
    const [err, setErr] = useState<string | null>(null);
    const [mot, setMot] = useState<string | null>(null);
    const caja = useRef<HTMLDivElement>(null);
    useEffect(() => { caja.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [inmo]);
    useEffect(() => {
        setD(null); setErr(null); setMot(null);
        fetch(`/api/portales/anual?view=sinleads&inmo=${encodeURIComponent(inmo)}`).then(async (r) => {
            const j = await r.json(); if (!r.ok) throw new Error(j.error ?? r.statusText); setD(j);
        }).catch((e) => setErr(String(e)));
    }, [inmo]);
    const base = (d?.filas ?? []).filter((f) => !soloNiveles || (f.nivelI24 && soloNiveles.some((n) => f.nivelI24!.startsWith(n))));
    const filas = base.filter((f) => !mot || f.motivo === mot);
    const cols: Col<SinLeadFila>[] = [
        { k: 'codigo', label: 'Propiedad', left: true, v: (f) => f.codigo, cell: (f) => (
            <span><a href={`/propiedad/${encodeURIComponent(f.codigo || f.id)}`} target="_blank" rel="noreferrer" style={{ color: BLK, fontWeight: 700 }}>{f.codigo || '—'}</a>
                <div style={{ fontSize: 10.5, color: '#888' }}>{f.tipo} · {f.op}{f.colonia ? ` · ${f.colonia}` : ''}</div>
                <div style={{ fontSize: 10.5, color: '#888' }}>{f.asesor}</div></span>) },
        { k: 'motivo', label: 'Motivo', left: true, v: (f) => MOTIVOS.indexOf(f.motivo), cell: (f) => <b style={{ color: COLOR_MOTIVO[f.motivo] }}>{f.motivo}</b> },
        { k: 'senales', label: 'Señales', left: true, v: (f) => f.senales.length, cell: (f) => <span style={{ fontSize: 11, color: '#555' }}>{f.senales.join(' · ') || '—'}</span> },
        { k: 'precio', label: 'Precio', v: (f) => f.precio, cell: (f) => money(f.precio) },
        { k: 'pvz', label: '$/m² vs colonia', title: 'Su $/m² ÷ la mediana de su colonia y tipo', v: (f) => f.precioVsZona,
            cell: (f) => f.precioVsZona == null ? '—' : `${f.precioVsZona >= 1 ? '+' : ''}${Math.round((f.precioVsZona - 1) * 100)}%`,
            td: (f) => ({ color: f.precioVsZona != null && f.precioVsZona >= 1.3 ? RED : BLK }) },
        { k: 'demanda', label: 'Buscan', title: 'Personas con una búsqueda que calza (zona, tipo y precio)', v: (f) => f.demanda },
        { k: 'dias', label: 'Días publicada', v: (f) => f.dias },
        { k: 'nivel', label: 'Nivel i24', v: (f) => f.nivelI24 ?? '', cell: (f) => f.nivelI24 ?? <span style={{ color: GRY }}>fuera</span> },
        { k: 'enlinea', label: 'En línea en', v: (f) => f.enLinea.length, cell: (f) => f.enLinea.join(', ') || <span style={{ color: RED }}>ninguno</span> },
        { k: 'vistas', label: 'Vistas i24', title: 'Vistas del aviso vs las de un aviso parecido del mercado (i24)', v: (f) => f.vistas,
            cell: (f) => f.vistas == null ? '—' : `${f0(f.vistas)}${f.vistasMercado != null ? ` / ${f0(f.vistasMercado)}` : ''}` },
        { k: 'fotos', label: 'Fotos', v: (f) => f.fotos, td: (f) => ({ color: f.fotos < 10 ? RED : BLK }) },
    ];
    return (
        <div ref={caja} style={{ border: `1px solid ${BLK}`, borderRadius: R, padding: '12px 14px', margin: '12px 0', background: '#fff', scrollMarginTop: 140 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ fontWeight: 800, fontSize: 14 }}>{inmo} · ¿por qué no reciben leads?{soloNiveles ? ' (sólo destacados)' : ''}</div>
                <button onClick={onClose} style={{ border: `1px solid ${LGT}`, background: '#fff', borderRadius: R, padding: '4px 10px', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12 }}>Cerrar ✕</button>
            </div>
            {err && <div style={{ color: RED, fontSize: 12, marginTop: 8 }}>No se pudo calcular: {err}</div>}
            {!d && !err && <div style={{ color: '#777', fontSize: 12.5, padding: '14px 0' }}>Revisando cada propiedad (precio contra su colonia, búsquedas, portales, ficha)… puede tardar hasta un minuto.</div>}
            {d && (
                <>
                    <div style={{ fontSize: 12, color: '#555', margin: '6px 0 10px' }}>
                        <b>{f0(base.length)}</b> de {f0(d.publicadas)} publicadas sin un lead en 30 días.{!d.scoring && ' El precio contra la colonia y la demanda no alcanzaron a calcularse: vuelve a abrirlo en un minuto.'} Clic en un motivo para filtrar.
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(170px,1fr))', gap: 8, marginBottom: 10 }}>
                        {MOTIVOS.map((m) => {
                            const n = base.filter((f) => f.motivo === m).length;
                            if (!n) return null;
                            return (
                                <div key={m} onClick={() => setMot(mot === m ? null : m)} title={QUE_HACER[m]}
                                    style={{ border: `1px solid ${mot === m ? BLK : LGT}`, borderLeft: `4px solid ${COLOR_MOTIVO[m]}`, borderRadius: R, padding: '8px 10px', cursor: 'pointer', background: mot === m ? '#FAFAFA' : '#fff' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between' }}><b style={{ fontSize: 12 }}>{m}</b><span style={{ fontFamily: 'EB Garamond, serif', fontSize: 20, lineHeight: 1 }}>{n}</span></div>
                                    <div style={{ fontSize: 10.5, color: '#777', marginTop: 3, lineHeight: 1.35 }}>{DESC_MOTIVO[m]} <b>{QUE_HACER[m]}</b></div>
                                </div>
                            );
                        })}
                    </div>
                    <TablaOrden cols={cols} rows={filas} keyOf={(f) => f.id} orden0="motivo" minWidth={1100} />
                    <div style={{ fontSize: 10.5, color: '#888', marginTop: 6, lineHeight: 1.5 }}>
                        Motivo = el primero que aplica en este orden: no difundida → caída en todos → fuera de i24 → recién publicada → cara → sin demanda → ficha débil → casi nadie la ve → sin causa visible.
                        Precio, demanda y competencia: el scoring de avisos (MLS + búsquedas, a 1.5 km).
                    </div>
                </>
            )}
        </div>
    );
}
