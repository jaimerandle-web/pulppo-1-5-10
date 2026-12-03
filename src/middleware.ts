import { tieneStudio } from '@/lib/studioPiloto';
import { NextRequest, NextResponse } from 'next/server';
import { isAllowed } from '@/lib/access';
import { fichaToken, userToken } from '@/lib/token';
import { previewDe } from '@/lib/preview';
import { rutaPauta, soloPauta } from '@/lib/accesoPauta';
import { tokenValido } from '@/lib/datosPiloto';

// Enforcea el acceso en TODAS las rutas/API (no solo en el login). Dos tipos de usuario:
//  - Interno (equipo Pulppo, allowlist) → acceso total.
//  - Externo (master broker) → el panel de su inmobiliaria /mb/{company} + sus APIs + Studio,
//    con /inicio como menú para elegir entre los dos.
//  - Externo (asesor) → SOLO /studio.
//  - Externo de pauta (Habi) → SOLO /1-5-10/pauta.
// La identidad (cookie cm-user) se valida con su firma cm-sig para que no sea suplantable. Edge-safe:
// solo isAllowed (lista estática) + userToken (Web Crypto); la verificación contra Mongo vive en el server.
export async function middleware(req: NextRequest) {
    const email = (req.cookies.get('cm-user')?.value || '').trim().toLowerCase();
    const sig = req.cookies.get('cm-sig')?.value || '';
    const validId = !!email && !!sig && sig === (await userToken(email));

    // Interno con identidad válida → acceso total.
    if (validId && isAllowed(email)) return NextResponse.next();

    // Externo de pauta (Habi) → encerrado en /1-5-10/pauta. Ver lib/accesoPauta.ts.
    if (validId && soloPauta(email)) {
        if (rutaPauta(req.nextUrl.pathname)) return NextResponse.next();
        if (req.nextUrl.pathname.startsWith('/api')) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
        const url = req.nextUrl.clone();
        url.pathname = '/1-5-10/pauta';
        url.search = '';
        return NextResponse.redirect(url);
    }

    // Cron mensual de la foto de asesores externos: se autentica solo (CRON_SECRET o vercel-cron) y no devuelve datos.
    if (req.nextUrl.pathname === '/api/mb-datos/renovar') return NextResponse.next();

    // Pestaña Datos: la URL con clave entra sin sesión (la usa un agente de IA). La API vuelve a validarla.
    if (req.nextUrl.pathname === '/api/mb-datos') {
        const q = req.nextUrl.searchParams;
        if (await tokenValido(q.get('company') || '', q.get('token'))) return NextResponse.next();
    }

    // Acceso público a una ficha (y su "ver más" de comparables) con token válido (link para brokers, sin login).
    const m = req.nextUrl.pathname.match(/^\/ficha\/([^/]+)(?:\/comparables)?\/?$/);
    if (m) {
        const token = req.nextUrl.searchParams.get('token');
        if (token && token === (await fichaToken(decodeURIComponent(m[1])))) return NextResponse.next();
    }

    // Externo (master broker) con identidad válida → encerrado en su panel. cm-company es solo para
    // rutear acá; la barrera real (canAccessCompany) se recalcula server-side en la página y las APIs.
    const company = req.cookies.get('cm-company')?.value || '';
    if (validId && company) {
        const p = req.nextUrl.pathname;
        const ownPanel = p === `/mb/${company}` || p.startsWith(`/mb/${company}/`)
            // acceso de preview a otras inmobiliarias puntuales (lib/preview.ts)
            || previewDe(email).some((c) => p === `/mb/${c}` || p.startsWith(`/mb/${c}/`));
        // `/api/avisos` es la pestaña Destacados de su propio panel: sin esto la inmobiliaria
        // veía "No se pudo calcular. No autorizado" justo en la herramienta hecha para ella.
        // La ruta ya no depende de este filtro para estar protegida: `lib/portales/acceso.ts`
        // recalcula contra Mongo que sólo pueda pedir SU inmobiliaria.
        // Todas las APIs del panel viven bajo /api/mb-* y CADA una valida con canAccessCompany que sólo
        // pida su inmobiliaria. Antes la lista iba ruta por ruta y cada pestaña nueva nacía bloqueada para
        // los master brokers (oct-2026: Búsquedas de NURA y ortografía salían vacías para Mariel, aunque
        // para el equipo interno funcionaban). 🔴 Regla: toda ruta nueva /api/mb-* DEBE llamar a
        // canAccessCompany antes de leer datos.
        const mbApi = p.startsWith('/api/mb-') || p.startsWith('/api/avisos');
        // El titular de la inmobiliaria también es asesor: publica contenido igual que su
        // equipo. Sin esto tenía perfil dentro del bundle de Studio y ninguna ruta que lo
        // llevara a él. /inicio es el menú donde elige entre las dos herramientas que ya
        // son suyas; no le abre nada nuevo.
        // 🔴 Studio es de UNA inmobiliaria. Antes pasaba CUALQUIER master broker, y el menú
        // /inicio se lo ofrecía: María Carrera (9 SQUARE) acabó en el Studio de Diamond House
        // en vez de su panel. Ver lib/studioPiloto.ts.
        const conStudio = tieneStudio(company);
        const suyoTambien = conStudio && (p === '/inicio' || p === '/studio'
            || p.startsWith('/studio/') || p.startsWith('/api/studio'));
        if (ownPanel || mbApi || suyoTambien) return NextResponse.next();
        if (p.startsWith('/api')) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
        const url = req.nextUrl.clone();
        // Sin Studio, /inicio no es su menú (sólo tendría una tarjeta) y además mandarlo ahí
        // era un BUCLE: no está en `suyoTambien`, así que /inicio redirigía a /inicio.
        url.pathname = conStudio ? '/inicio' : `/mb/${company}`;
        url.search = '';
        return NextResponse.redirect(url);
    }

    // Asesor (associate) con identidad válida → encerrado en Studio. Misma lógica que el master
    // broker: cm-asesor solo rutea acá; la barrera real (currentAsesorId) se recalcula server-side.
    const asesor = req.cookies.get('cm-asesor')?.value || '';
    if (validId && asesor) {
        const p = req.nextUrl.pathname;
        if (p === '/studio' || p.startsWith('/studio/') || p.startsWith('/api/studio')) return NextResponse.next();
        if (p.startsWith('/api')) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
        const url = req.nextUrl.clone();
        // Un asesor que abre el link de un panel /mb pudo haber recibido ese acceso DESPUÉS de
        // iniciar sesión (masterExtra.ts): su cookie cm-asesor es vieja y lo encerraba en Studio
        // sin decirle nada (Miriam Cojab, 7-oct-2026). Se le manda a /login para que la sesión se
        // recalcule; si sigue siendo sólo asesor, el login lo regresa a Studio.
        if (p === '/mb' || p.startsWith('/mb/')) {
            url.pathname = '/login';
            url.search = '';
            return NextResponse.redirect(url);
        }
        url.pathname = '/studio/index.html';
        url.search = '';
        return NextResponse.redirect(url);
    }

    if (req.nextUrl.pathname.startsWith('/api')) {
        return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    return NextResponse.redirect(url);
}

// El ícono de la pestaña (src/app/icon.png → /icon.png) va libre: antes el middleware se lo redirigía a los
// master brokers y en su Chrome (Joshua, Windows) salía el globo genérico; los internos sí lo veían.
export const config = {
    matcher: ['/((?!login|api/auth|api/alertas|_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|pulppo-icon.png|tu2026/).*)']
};
