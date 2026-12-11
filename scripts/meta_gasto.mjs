// Refresca src/lib/portales/metaGasto.json: gasto de Meta de las campañas B2C por mes (sin IVA).
// Uso: node scripts/meta_gasto.mjs   (token en ~/pulppo-automation/creds/meta_token.txt)
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
const token = readFileSync(`${homedir()}/pulppo-automation/creds/meta_token.txt`, 'utf8').trim();
const out = {};
let url = `https://graph.facebook.com/v21.0/act_352522417013101/insights?level=campaign&fields=campaign_name,spend&time_increment=monthly&limit=1000`
    + `&time_range=${encodeURIComponent(JSON.stringify({ since: '2026-01-01', until: new Date().toISOString().slice(0, 10) }))}&access_token=${encodeURIComponent(token)}`;
while (url) {
    const j = await (await fetch(url)).json();
    if (j.error) throw new Error(j.error.message);
    for (const x of j.data) if (/^b2c/i.test(x.campaign_name)) out[x.date_start.slice(0, 7)] = (out[x.date_start.slice(0, 7)] ?? 0) + Number(x.spend);
    url = j.paging?.next ?? null;
}
const meses = Object.fromEntries(Object.entries(out).sort().map(([m, v]) => [m, Math.round(v)]));
writeFileSync(new URL('../src/lib/portales/metaGasto.json', import.meta.url), JSON.stringify({ generado: new Date().toISOString(), meses }, null, 2) + '\n');
console.log(meses);
