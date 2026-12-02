// «Tu 2026»: cierre de año de la inmobiliaria.
//
//   GET /api/mb-tu2026?company=<id>&vista=anio|reconocimientos
//
// Barrera doble: `canAccessCompany` y el piloto (`lib/tu2026Piloto.ts`: internos ya; masters desde el 3-dic).
// Sirve de la foto FIJA al 30-nov (lib/tu2026Foto.ts); en vivo sólo si la compañía no está en ella.
import { NextRequest, NextResponse } from 'next/server';
import { canAccessCompany, currentUser } from '@/lib/companyAccess';
import { reconocimientos, tuAnio } from '@/lib/tu2026';
import { verTu2026 } from '@/lib/tu2026Piloto';
import { reconocimientosDemo, tuAnioDemo } from '@/lib/tu2026Demo';
import { deFoto } from '@/lib/tu2026Foto';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(req: NextRequest) {
    const company = (req.nextUrl.searchParams.get('company') || '').trim();
    const vista = req.nextUrl.searchParams.get('vista') === 'reconocimientos' ? 'reconocimientos' : 'anio';
    // Inmobiliaria DEMO: datos inventados para presentar la pestaña (sólo equipo interno, como /mb/demo)
    if (company === 'demo') {
        const u = await currentUser();
        if (!u?.internal) return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
        try {
            const d = deFoto('demo', vista) ?? (vista === 'anio' ? await tuAnioDemo() : reconocimientosDemo());
            return NextResponse.json(d, { headers: { 'Cache-Control': 'private, no-store' } });
        } catch (e) {
            console.error('[mb-tu2026 demo]', e);
            return NextResponse.json({ error: 'No se pudo calcular' }, { status: 500 });
        }
    }
    if (!/^[a-f0-9]{24}$/i.test(company)) return NextResponse.json({ error: 'company inválido' }, { status: 400 });
    const u = await currentUser();
    if (!verTu2026(company, !!u?.internal) || !(await canAccessCompany(company))) {
        return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
    }
    try {
        // primero la foto fija del cierre de noviembre; en vivo sólo si la compañía no está en ella
        const d = deFoto(company, vista) ?? (vista === 'anio' ? await tuAnio(company) : await reconocimientos(company));
        if (!d) return NextResponse.json({ error: 'Esta inmobiliaria no está en la lista de clientes' }, { status: 404 });
        // sin comparación contra pares ni contra la red desde el 1-dic-2026: sólo año contra año (lib/tu2026.ts)
        return NextResponse.json(d, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (e) {
        console.error('[mb-tu2026]', e);
        return NextResponse.json({ error: 'No se pudo calcular' }, { status: 500 });
    }
}
