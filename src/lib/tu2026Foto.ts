// «Tu 2026» FIJO al cierre de noviembre (Ale, 1-dic-2026): la API sirve de la foto que genera scripts/tu2026_foto.ts.
// Así el día de la Master Experience nadie espera el barrido de la red. Si una compañía no está en la foto (alta
// nueva, o falló al generarla), la API cae al cálculo en vivo, que da lo mismo porque el corte también es fijo.
import foto from '@/data/tu2026-foto.json';
import type { Reconocimientos, TuAnio } from './tu2026';

const F = foto as unknown as { generado: string; anio: Record<string, TuAnio>; rec: Record<string, Reconocimientos> };

export function deFoto(companyId: string, vista: 'anio' | 'reconocimientos'): TuAnio | Reconocimientos | null {
    return (vista === 'anio' ? F.anio[companyId] : F.rec[companyId]) ?? null;
}
