// «Tu 2026» → Reconocimientos: el correo de felicitación que recibe CADA broker (premios + diploma).
//
// - A qué correo: `personal.email` del perfil del asesor (93% lo tiene); si no, su correo de Pulppo.
//   El correo de Pulppo es su usuario de la plataforma y casi nadie lo lee.
// - Sin montos: usa `valorRed`/`detalleRed` (lo mismo que las piezas para redes). Un correo se reenvía.
// - El contenido sale del servidor (la foto fija); del cliente sólo llegan la firma, el mensaje del nivel y las
//   piezas para redes ya dibujadas (el canvas vive en el navegador).
import type { Diploma, Ganador, NivelKey, Premio, Reconocimientos } from './tu2026';
import { datoRed } from './tu2026Red';
import { getDb } from './data';

export interface Destino { to: string; personal: boolean }

/** Correo de envío por asesor (llave: su correo de Pulppo). */
export async function destinos(emails: string[]): Promise<Record<string, Destino>> {
    const out: Record<string, Destino> = {};
    if (!emails.length) return out;
    const db = await getDb();
    const ags = await db.collection('agents').find({ email: { $in: emails } }, { projection: { email: 1, 'personal.email': 1 } }).toArray();
    const pers = new Map(ags.map((a) => [String(a.email).toLowerCase(), String((a.personal as { email?: string } | undefined)?.email ?? '').trim().toLowerCase()]));
    for (const e of emails) {
        const p = pers.get(e.toLowerCase()) ?? '';
        out[e] = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(p) ? { to: p, personal: true } : { to: e, personal: false };
    }
    return out;
}

/** El buzón que de verdad lee quien está logueado (master: su correo personal si lo tiene; equipo Pulppo: el suyo). */
export async function buzonDe(email: string): Promise<string> {
    if (/@pulppo\.com$/i.test(email) === false) return email;
    const db = await getDb();
    const a = await db.collection('agents').findOne({ $or: [{ email }, { 'personal.email': email }], status: 'active' },
        { projection: { 'personal.email': 1 }, collation: { locale: 'en', strength: 2 } });
    const p = String((a?.personal as { email?: string } | undefined)?.email ?? '').trim().toLowerCase();
    return /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(p) ? p : email;
}

export interface Persona { email: string; first: string; nombre: string; premios: { p: Premio; g: Ganador }[]; diploma: Diploma | null }

/** Todos los que reciben correo: el equipo activo (diploma) y quien esté en un podio. */
export function personas(d: Reconocimientos): Persona[] {
    const m = new Map<string, Persona>();
    const P = (email: string, first: string, nombre: string) => m.get(email) ?? m.set(email, { email, first, nombre, premios: [], diploma: null }).get(email)!;
    for (const x of d.equipo) P(x.email, x.first, x.nombre).diploma = x;
    for (const p of d.premios) for (const g of p.podio) P(g.email, g.first, g.nombre).premios.push({ p, g });
    return [...m.values()].sort((a, b) => b.premios.length - a.premios.length || a.nombre.localeCompare(b.nombre, 'es'));
}

export interface TextosCorreo { firma: string; cargo: string; mensaje: string }

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const LUGAR = ['', 'Primer lugar', 'Segundo lugar', 'Tercer lugar'];
const NIVEL: Record<NivelKey, string> = { elite: 'Broker Élite', professional: 'Broker Profesional', standard: 'Broker Estándar' };
const SERIF = "'EB Garamond', Georgia, 'Times New Roman', serif", SANS = "'Nunito Sans', Arial, Helvetica, sans-serif";

export function asunto(x: Persona, d: Reconocimientos): string {
    return x.premios.length
        ? `¡Felicidades, ${x.first}! Tu reconocimiento ${d.año} en ${d.inmobiliaria}`
        : `${x.first}, tu diploma ${d.año} de ${d.inmobiliaria}`;
}

export function correoHtml(x: Persona, d: Reconocimientos, t: TextosCorreo, origen: string, adj: { diploma: boolean; redes: number }): string {
    const dip = x.diploma;
    const nums = dip ? ([['Cierres', dip.cierres], ['Visitas', dip.visitas], ['Captaciones', dip.captaciones], ['Exclusivas', dip.exclusivas]] as const) : [];
    const conNums = nums.some(([, v]) => v > 0);
    const orden = [...x.premios].sort((a, b) => a.g.lugar - b.g.lugar);
    const premios = orden.map(({ p, g }) => {
        const lugar = !p.varios && p.podio.length > 1 ? LUGAR[g.lugar] ?? '' : '';
        // 2º y 3º: el «por qué» del premio es del primer lugar («quien más…»); a ellos se les dice su lugar
        const porque = !p.varios && g.lugar > 1 ? `Quedaste en ${(LUGAR[g.lugar] ?? '').toLowerCase()} del equipo en este premio.` : p.porque;
        // el correo le habla de tú: «…que te escribieron», no «…que le escribieron» (eso es de la pieza para redes)
        const dato = datoRed(p, g).replace('que le escribieron', 'que te escribieron');
        return `<tr><td style="padding:0 0 12px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F3F3F3;">
            <tr><td style="padding:20px 22px;">
              <div style="width:32px;height:3px;background:#F6BE00;line-height:3px;font-size:0;">&nbsp;</div>
              ${lugar ? `<div style="font-family:${SANS};font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#212322;margin-top:12px;">${esc(lugar)}</div>` : ''}
              <div style="font-family:${SERIF};font-size:26px;line-height:1.15;color:#212322;margin-top:${lugar ? 4 : 12}px;">${esc(p.titulo)}</div>
              <div style="font-family:${SANS};font-size:14px;line-height:1.5;color:rgba(33,35,34,.75);margin-top:6px;">${esc(porque)}</div>
              ${dato ? `<div style="font-family:${SANS};font-size:14px;font-weight:700;color:#212322;margin-top:8px;">${esc(dato)}</div>` : ''}
            </td></tr>
          </table></td></tr>`;
    }).join('');
    const intro = x.premios.length
        ? `${d.inmobiliaria} cierra ${d.año} y tu nombre está entre los mejores del equipo. ${x.premios.length === 1 ? 'Te llevas este reconocimiento' : `Te llevas ${x.premios.length} reconocimientos`}:`
        : `${d.inmobiliaria} cierra ${d.año} y queremos agradecerte lo que hiciste este año con el equipo.`;

    return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(asunto(x, d))}</title>
<link href="https://fonts.googleapis.com/css2?family=EB+Garamond&family=Nunito+Sans:wght@400;700&display=swap" rel="stylesheet">
<style>@media (max-width:620px){ .px{padding-left:20px!important;padding-right:20px!important} .h1{font-size:34px!important} .num td{display:inline-block!important;width:50%!important;padding:10px 0!important} }</style>
</head><body style="margin:0;padding:0;background:#ECECEC;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#ECECEC;"><tr><td align="center" style="padding:24px 10px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;">
  <tr><td class="px" style="background:#212322;padding:22px 36px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td style="font-family:${SANS};font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#ffffff;">Reconocimientos ${d.año}</td>
      <td align="right"><img src="${origen}/tu2026/pulppo-blanco.png" alt="Pulppo" height="22" style="display:block;height:22px;width:auto;border:0;"></td>
    </tr></table>
  </td></tr>
  <tr><td class="px" style="padding:36px 36px 8px 36px;">
    <div style="font-family:${SANS};font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#212322;">${esc(d.inmobiliaria)}</div>
    <div style="width:36px;height:2px;background:#F6BE00;line-height:2px;font-size:0;margin:10px 0 14px 0;">&nbsp;</div>
    <div class="h1" style="font-family:${SERIF};font-size:42px;line-height:1.05;color:#212322;">${x.premios.length ? `¡Felicidades, ${esc(x.first)}!` : `Gracias, ${esc(x.first)}.`}</div>
    <div style="font-family:${SANS};font-size:15px;line-height:1.55;color:rgba(33,35,34,.75);margin-top:14px;">${esc(intro)}</div>
  </td></tr>
  ${premios ? `<tr><td class="px" style="padding:18px 36px 6px 36px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${premios}</table></td></tr>` : ''}
  ${conNums ? `<tr><td class="px" style="padding:14px 36px 4px 36px;">
    <div style="font-family:${SANS};font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#212322;margin-bottom:10px;">Tu ${d.año} en números</div>
    <table class="num" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #D0D3D4;border-bottom:1px solid #D0D3D4;"><tr>
      ${nums.map(([l, v]) => `<td width="25%" style="padding:14px 0;"><div style="font-family:${SERIF};font-size:30px;line-height:1;color:#212322;">${v}</div><div style="font-family:${SANS};font-size:12px;color:rgba(33,35,34,.6);margin-top:4px;">${l}</div></td>`).join('')}
    </tr></table></td></tr>` : ''}
  ${dip ? `<tr><td class="px" style="padding:22px 36px 4px 36px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td width="76" valign="top" style="padding-right:16px;"><img src="${origen}/tu2026/nivel-${dip.nivel}.png" alt="${esc(NIVEL[dip.nivel])}" width="64" height="64" style="display:block;width:64px;height:64px;border:0;"></td>
      <td valign="top">
        <div style="font-family:${SANS};font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#212322;">${esc(NIVEL[dip.nivel])}${dip.subio ? ' · subiste este año' : ''}</div>
        <div style="font-family:${SANS};font-size:15px;line-height:1.55;color:#212322;margin-top:6px;">${esc(t.mensaje)}</div>
      </td>
    </tr></table></td></tr>` : ''}
  <tr><td class="px" style="padding:26px 36px 8px 36px;">
    <div style="font-family:${SERIF};font-size:22px;color:#212322;">${esc(t.firma || d.inmobiliaria)}</div>
    <div style="font-family:${SANS};font-size:13px;color:rgba(33,35,34,.6);margin-top:2px;">${esc([t.cargo, d.inmobiliaria].filter(Boolean).join(' · '))}</div>
  </td></tr>
  ${adj.diploma || adj.redes ? `<tr><td class="px" style="padding:18px 36px 6px 36px;">
    <div style="font-family:${SANS};font-size:13px;line-height:1.5;color:#212322;background:#F3F3F3;padding:14px 16px;">
      <b>Te adjuntamos ${[adj.diploma ? 'tu diploma (PDF)' : '', adj.redes ? 'tus piezas para redes (post e historia, sin montos)' : ''].filter(Boolean).join(' y ')}</b>${adj.redes ? ' para que lo compartas.' : '.'}
    </div></td></tr>` : ''}
  <tr><td class="px" style="padding:26px 36px 30px 36px;">
    <div style="border-top:1px solid #D0D3D4;padding-top:14px;font-family:${SANS};font-size:12px;line-height:1.5;color:rgba(33,35,34,.6);">
      Te lo envía ${esc(d.inmobiliaria)} a través de Pulppo. Cifras del ${esc(d.corte)} de ${d.año}.
    </div>
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
}
