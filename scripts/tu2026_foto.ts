// Foto FIJA de «Tu 2026» al cierre de noviembre (Ale, 1-dic-2026): calcula una vez «Tu año» y «Reconocimientos» de
// todas las compañías de la lista (y la demo) y las guarda en src/data/tu2026-foto.json. La API sirve de ahí: el día
// de la Master Experience nadie espera el barrido de la red (~1.5 min en frío por instancia).
//
//   npx esbuild scripts/tu2026_foto.ts --bundle --platform=node --format=cjs --outfile=/tmp/foto.cjs --external:mongodb
//   MONGO_URI=... NODE_PATH=$PWD/node_modules node /tmp/foto.cjs
//
// Lo que es «foto de hoy» (inventario publicado, calidad, precio, asesores sin leads, tareas vencidas) queda con la
// fecha en que se corre. Volver a correrlo sólo si hay que corregir algo.
import { writeFileSync } from 'fs';
import { companiasTu2026, reconocimientos, tuAnio, type Reconocimientos, type TuAnio } from '../src/lib/tu2026';
import { reconocimientosDemo, tuAnioDemo } from '../src/lib/tu2026Demo';

(async () => {
    const ids = await companiasTu2026();
    const anio: Record<string, TuAnio> = {}, rec: Record<string, Reconocimientos> = {};
    const t0 = Date.now();
    let i = 0, fallas = 0;
    const uno = async (id: string) => {
        try {
            const [a, r] = await Promise.all([tuAnio(id), reconocimientos(id)]);
            if (a) anio[id] = a;
            if (r) rec[id] = r;
        } catch (e) { fallas++; console.error('falla', id, (e as Error).message); }
        console.log(`${++i}/${ids.length} ${id} ${Math.round((Date.now() - t0) / 1000)} s`);
    };
    // de 4 en 4: el barrido de la red se hace una vez (caché en memoria) y luego cada compañía son consultas chicas
    for (let k = 0; k < ids.length; k += 4) await Promise.all(ids.slice(k, k + 4).map(uno));
    anio.demo = await tuAnioDemo();
    rec.demo = reconocimientosDemo();
    const out = { generado: new Date().toISOString(), anio, rec };
    writeFileSync(`${process.cwd()}/src/data/tu2026-foto.json`, JSON.stringify(out));
    console.log(`listo: ${Object.keys(anio).length} años, ${Object.keys(rec).length} reconocimientos, ${fallas} fallas, ${Math.round((Date.now() - t0) / 1000)} s`);
    process.exit(0);
})();
