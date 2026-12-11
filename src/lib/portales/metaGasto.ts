// Gasto de Meta B2C por mes (dic-2026). Ale: «meta tendríamos que sacarlo con el token». La línea «facebook» del Sheet es
// EXACTAMENTE la suma de las campañas cuyo nombre empieza con «B2C» (verificado feb–ago 2026 al peso); las B2B
// (reclutamiento de master brokers) no son de portales y no entran. Sin IVA (Meta cobra el IVA aparte).
// Con META_ACCESS_TOKEN en Vercel va en vivo (caché 6 h); si no, lee la foto metaGasto.json
// (`node scripts/meta_gasto.mjs` la refresca con ~/pulppo-automation/creds/meta_token.txt).
import { unstable_cache } from 'next/cache';
import foto from './metaGasto.json';

const CUENTA = 'act_352522417013101';

async function enVivo(token: string): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    let url: string | null = `https://graph.facebook.com/v21.0/${CUENTA}/insights?level=campaign&fields=campaign_name,spend&time_increment=monthly&limit=1000`
        + `&time_range=${encodeURIComponent(JSON.stringify({ since: '2026-01-01', until: new Date().toISOString().slice(0, 10) }))}&access_token=${encodeURIComponent(token)}`;
    while (url) {
        const r = await fetch(url, { cache: 'no-store' });
        if (!r.ok) throw new Error(`Meta ${r.status}`);
        const j = await r.json() as { data: Array<{ campaign_name: string; spend: string; date_start: string }>; paging?: { next?: string } };
        for (const x of j.data) if (/^b2c/i.test(x.campaign_name)) out[x.date_start.slice(0, 7)] = (out[x.date_start.slice(0, 7)] ?? 0) + Number(x.spend);
        url = j.paging?.next ?? null;
    }
    return Object.fromEntries(Object.entries(out).map(([m, v]) => [m, Math.round(v)]));
}

/** gasto B2C de Meta por mes YYYY-MM (el mes en curso: lo gastado a la fecha) */
export async function metaB2CPorMes(): Promise<{ meses: Record<string, number>; fuente: 'vivo' | 'foto'; generado: string }> {
    const token = process.env.META_ACCESS_TOKEN;
    if (token) {
        try {
            const meses = await unstable_cache(() => enVivo(token), ['meta-b2c-gasto-v1'], { revalidate: 21600 })();
            return { meses, fuente: 'vivo', generado: new Date().toISOString() };
        } catch { /* cae a la foto */ }
    }
    return { meses: foto.meses as Record<string, number>, fuente: 'foto', generado: foto.generado };
}
