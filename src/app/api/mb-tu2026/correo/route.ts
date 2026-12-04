// «Tu 2026» → Reconocimientos → correo de felicitación a cada broker (lib/tu2026Correo.ts).
//
//   GET  /api/mb-tu2026/correo?company=<id>            → a qué correo le llega a cada quien
//   GET  ...&preview=<emailPulppo>                      → el HTML del correo (para verlo antes)
//   POST { company, email, prueba, textos, piezas[] }  → manda UN correo (prueba = a quien está logueado)
//
// Barreras: la de la pestaña (`verTu2026` + `canAccessCompany`) y además `correoTu2026` (hoy sólo internos).
// El destinatario NUNCA viene del cliente: se busca el broker en los reconocimientos de ESA inmobiliaria.
import { NextRequest, NextResponse } from 'next/server';
import { canAccessCompany, currentUser } from '@/lib/companyAccess';
import { verTu2026, correoTu2026 } from '@/lib/tu2026Piloto';
import { deFoto } from '@/lib/tu2026Foto';
import { reconocimientos, type Reconocimientos } from '@/lib/tu2026';
import { reconocimientosDemo } from '@/lib/tu2026Demo';
import { asunto, buzonDe, correoHtml, destinos, personas, type TextosCorreo } from '@/lib/tu2026Correo';
import { sendEmail, type Adjunto } from '@/lib/sendgrid';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function acceso(company: string) {
    const u = await currentUser();
    if (!u) return { error: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
    if (company === 'demo' ? !u.internal : (!/^[a-f0-9]{24}$/i.test(company) || !verTu2026(company, u.internal) || !(await canAccessCompany(company))))
        return { error: NextResponse.json({ error: 'No autorizado' }, { status: 403 }) };
    if (!correoTu2026(u.internal)) return { error: NextResponse.json({ error: 'El envío por correo todavía no está abierto' }, { status: 403 }) };
    const d = (deFoto(company, 'reconocimientos') as Reconocimientos | null)
        ?? (company === 'demo' ? reconocimientosDemo() : await reconocimientos(company));
    if (!d) return { error: NextResponse.json({ error: 'Sin reconocimientos para esta inmobiliaria' }, { status: 404 }) };
    // a dónde le llega la prueba y las respuestas: equipo Pulppo = su correo; master = su correo personal
    const yo = u.internal ? u.email : await buzonDe(u.email);
    return { u, d, yo };
}

/** alejandra@pulppo.com → «Alejandra» (sólo para el nombre visible del remitente) */
const nombreDe = (e: string) => e.split('@')[0].split(/[._-]/)[0].replace(/^./, (c) => c.toUpperCase());

const origen = (req: NextRequest) => process.env.PUBLIC_ORIGIN || req.nextUrl.origin;

export async function GET(req: NextRequest) {
    const company = (req.nextUrl.searchParams.get('company') || '').trim();
    const a = await acceso(company);
    if ('error' in a) return a.error;
    const ps = personas(a.d);
    const prev = req.nextUrl.searchParams.get('preview');
    if (prev) {
        const x = ps.find((p) => p.email === prev);
        if (!x) return NextResponse.json({ error: 'Ese broker no está en los reconocimientos' }, { status: 404 });
        const sp = req.nextUrl.searchParams;
        const t: TextosCorreo = { firma: sp.get('firma') || a.d.masters[0] || '', cargo: sp.get('cargo') || 'Master Broker', mensaje: sp.get('mensaje') || '' };
        return new NextResponse(correoHtml(x, a.d, t, origen(req), { diploma: !!x.diploma, redes: x.premios.length ? 2 : 0 }), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    // la demo inventa a sus brokers: no se busca a nadie en Mongo
    const dest = company === 'demo'
        ? Object.fromEntries(ps.map((p) => [p.email, { to: p.email, personal: false }]))
        : await destinos(ps.map((p) => p.email));
    return NextResponse.json({ yo: a.yo, destinos: dest });
}

interface Body { company?: string; email?: string; prueba?: boolean; textos?: Partial<TextosCorreo>; piezas?: { nombre?: string; base64?: string; tipo?: string }[] }

export async function POST(req: NextRequest) {
    let b: Body;
    try { b = await req.json(); } catch { return NextResponse.json({ error: 'JSON inválido' }, { status: 400 }); }
    const company = String(b.company || '').trim();
    const a = await acceso(company);
    if ('error' in a) return a.error;
    const x = personas(a.d).find((p) => p.email === b.email);
    if (!x) return NextResponse.json({ error: 'Ese broker no está en los reconocimientos de esta inmobiliaria' }, { status: 404 });
    if (company === 'demo' && !b.prueba) return NextResponse.json({ error: 'La demo sólo manda pruebas' }, { status: 400 });

    const to = b.prueba ? a.yo : (await destinos([x.email]))[x.email].to;
    const t: TextosCorreo = {
        firma: String(b.textos?.firma ?? '').slice(0, 120),
        cargo: String(b.textos?.cargo ?? '').slice(0, 120),
        mensaje: String(b.textos?.mensaje ?? '').slice(0, 1200),
    };
    // adjuntos dibujados en el navegador: diploma (PDF) + piezas para redes (JPEG); máx. 7 y ~1.1 MB cada uno
    const piezas: Adjunto[] = [];
    for (const p of (b.piezas ?? []).slice(0, 7)) {
        const c = String(p.base64 ?? '');
        if (!c || c.length > 1_500_000 || !/^[A-Za-z0-9+/=]+$/.test(c)) continue;
        const pdf = p.tipo === 'pdf';
        const nombre = String(p.nombre ?? 'pieza').replace(/[^\p{L}\p{N} ()º.,-]/gu, '').slice(0, 120) || 'pieza';
        piezas.push({ filename: `${nombre}.${pdf ? 'pdf' : 'jpg'}`, type: pdf ? 'application/pdf' : 'image/jpeg', content: c });
    }
    try {
        const r = await sendEmail({
            to, replyTo: a.yo,
            // equipo Pulppo: sale de SU correo (Ale: «que salgan de mi mail»); master: a nombre de su inmobiliaria
            ...(a.u.internal && /@pulppo\.com$/i.test(a.u.email)
                ? { fromEmail: a.u.email, fromName: `${nombreDe(a.u.email)} · Pulppo` }
                : { fromName: `${a.d.inmobiliaria} · Pulppo` }),
            subject: `${b.prueba ? '[PRUEBA] ' : ''}${asunto(x, a.d)}`,
            html: correoHtml(x, a.d, t, origen(req), { diploma: piezas.some((p) => p.type === 'application/pdf'), redes: piezas.filter((p) => p.type === 'image/jpeg').length }),
            attachments: piezas, categories: ['tu2026-reconocimientos', ...(b.prueba ? ['prueba'] : [])],
        });
        console.log('[tu2026-correo]', JSON.stringify({ por: a.u.email, company, broker: x.email, to, prueba: !!b.prueba, piezas: piezas.length, id: r.messageId }));
        return NextResponse.json({ ok: true, to, messageId: r.messageId });
    } catch (e) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'No se pudo enviar' }, { status: 502 });
    }
}
