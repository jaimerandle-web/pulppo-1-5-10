// Render de las plantillas de Polotno del "Ranking Pulppo" sobre Canvas 2D, en el navegador.
// No usamos el SDK de Polotno (licencia + editor completo) porque las piezas sólo traen
// rectángulos, círculos, líneas, texto e imágenes; esto las reproduce pixel a pixel.
//
// Las plantillas salen de herramientas/plus-ranking/normalizar.py, que deja los huecos con
// nombres fijos (mes, broker1..3, inmo1..3, ph/ini/foto1..3, logo1..5) y marca cada página
// con custom.slide.
import type { Level } from '@/lib/plus';

/* eslint-disable @typescript-eslint/no-explicit-any */
type El = Record<string, any>;
export interface PolotnoDoc { width: number; height: number; pages: { background?: string; custom?: { slide?: Slide }; children: El[] }[] }
export type Slide = 'portada' | Level | 'nuevosElite' | 'consultoria' | 'onboarding';

export interface SlotBroker { first: string; last: string; inmo: string; photo: string | null }
export interface SlotCompany { name: string; logo: string | null }
export interface RankingFill {
    mes: string;               // "Agosto"
    year: number;
    brokers: Record<Level, (SlotBroker | null)[]>;
    /** Los que llegaron a élite por primera vez en el corte del mes. Sin ninguno no hay lámina. */
    nuevosElite: SlotBroker[];
    consultoria: (SlotCompany | null)[];
    onboarding: (SlotCompany | null)[];
}

// ── imágenes ───────────────────────────────────────────────────────
// Todo lo externo pasa por /api/plus/img: no todos los hosts de fotos/logos mandan CORS, y
// una sola imagen sin CORS "ensucia" el canvas y bloquea la descarga del PNG.
// images.pulppo.com sí manda CORS (*) y va directo: hay fotos de perfil de >5 MB que el proxy
// no puede devolver (Vercel corta las respuestas de funciones en 4.5 MB).
const viaProxy = (src: string) => {
    if (!/^https?:\/\//.test(src)) return src;
    if (/^https:\/\/images\.pulppo\.com\//.test(src)) return src;
    return `/api/plus/img?u=${encodeURIComponent(src)}`;
};
const cache = new Map<string, Promise<HTMLImageElement | null>>();
export function loadImg(src: string): Promise<HTMLImageElement | null> {
    const url = viaProxy(src);
    if (!cache.has(url)) {
        cache.set(url, new Promise((res) => {
            const im = new Image();
            im.crossOrigin = 'anonymous';
            im.onload = () => res(im);
            im.onerror = () => res(null);
            im.src = url;
        }));
    }
    return cache.get(url)!;
}

/** ¿El logo tiene fondo transparente? Muestrea el borde: si es opaco (JPG o PNG con fondo
 *  blanco) no se puede pasar a blanco sin volverlo un rectángulo. */
const transp = new Map<HTMLImageElement, boolean>();
function isTransparent(im: HTMLImageElement): boolean {
    if (transp.has(im)) return transp.get(im)!;
    const c = document.createElement('canvas');
    const w = (c.width = Math.min(200, im.naturalWidth)), h = (c.height = Math.max(1, Math.round((w * im.naturalHeight) / im.naturalWidth)));
    const ctx = c.getContext('2d')!;
    ctx.drawImage(im, 0, 0, w, h);
    let clear = 0, n = 0;
    try {
        const a = ctx.getImageData(0, 0, w, h).data;
        const px = (x: number, y: number) => a[(y * w + x) * 4 + 3];
        for (let x = 0; x < w; x += 2) { n += 2; clear += +(px(x, 0) < 20) + +(px(x, h - 1) < 20); }
        for (let y = 0; y < h; y += 2) { n += 2; clear += +(px(0, y) < 20) + +(px(w - 1, y) < 20); }
    } catch { /* canvas sucio: tratar como opaco */ }
    const r = n > 0 && clear / n > 0.6;
    transp.set(im, r);
    return r;
}

// ── texto ──────────────────────────────────────────────────────────
function htmlLines(t: unknown): string[] {
    let s = String(t ?? '');
    if (/<p[\s>]/i.test(s)) s = s.replace(/<\/p>\s*<p[^>]*>/gi, '\n').replace(/<\/?p[^>]*>/gi, '');
    s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    return s.split('\n');
}

function wrap(ctx: CanvasRenderingContext2D, line: string, maxW: number): string[] {
    const out: string[] = [];
    let cur = '';
    for (const w of line.split(/(\s+)/)) {
        const test = cur + w;
        if (cur.trim() && ctx.measureText(test.trimEnd()).width > maxW + 0.5) { out.push(cur.trimEnd()); cur = w.trimStart(); }
        else cur = test;
    }
    out.push(cur.trimEnd());
    return out;
}

function textLines(e: El): string[] {
    const lines = htmlLines(e.text);
    return e.textTransform === 'uppercase' ? lines.map((l) => l.toUpperCase()) : lines;
}

/** Tamaño al que cabe cada renglón sin partirse (mínimo 55% del de diseño). */
function fitSize(ctx: CanvasRenderingContext2D, e: El): number {
    let fs: number = e.fontSize || 16;
    const min = fs * 0.55, lines = textLines(e);
    const weight = e.fontWeight === 'normal' ? '400' : (e.fontWeight || '400');
    const set = () => {
        ctx.font = `${e.fontStyle === 'italic' ? 'italic ' : ''}${weight} ${fs}px "${e.fontFamily}"`;
        ctx.letterSpacing = `${(e.letterSpacing || 0) * fs}px`;
    };
    set();
    while (fs > min && lines.some((l) => ctx.measureText(l).width > e.width)) { fs -= 0.5; set(); }
    ctx.letterSpacing = '0px';
    return fs;
}

function drawText(ctx: CanvasRenderingContext2D, e: El) {
    let fs: number = e._fs ?? e.fontSize ?? 16;
    const weight = e.fontWeight === 'normal' ? '400' : (e.fontWeight || '400');
    const setFont = () => {
        ctx.font = `${e.fontStyle === 'italic' ? 'italic ' : ''}${weight} ${fs}px "${e.fontFamily}"`;
        ctx.letterSpacing = `${(e.letterSpacing || 0) * fs}px`;
    };
    setFont();
    const lines = textLines(e);
    let all: string[];
    if (e.custom?.fit) {
        // Nombres e inmobiliarias: nunca partir el renglón (se encimaría con el de abajo);
        // si no cabe, se achica la letra (ver fitSize; con fitGroup se iguala en el grupo).
        if (e._fs == null) { fs = fitSize(ctx, e); setFont(); }
        all = lines;
    } else {
        all = lines.flatMap((l) => wrap(ctx, l, e.width));
    }
    const lh = fs * (e.lineHeight || 1.2);
    let y0: number = e.y;
    if (e.verticalAlign === 'middle') y0 += (e.height - all.length * lh) / 2;
    else if (e.verticalAlign === 'bottom') y0 += e.height - all.length * lh;
    ctx.fillStyle = e.fill || '#000';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    all.forEach((l, i) => {
        const w = ctx.measureText(l).width;
        let x: number = e.x;
        if (e.align === 'center') x += (e.width - w) / 2;
        else if (e.align === 'right') x += e.width - w;
        ctx.fillText(l, x, y0 + i * lh + lh / 2);
    });
    ctx.letterSpacing = '0px';
}

async function drawImage(ctx: CanvasRenderingContext2D, e: El) {
    if (!e.src) return;
    const im = await loadImg(e.src);
    if (!im) return;
    ctx.save();
    if (e.custom?.logo) {
        // Logo de inmobiliaria: "contain" dentro de la caja, alineado a la izquierda y centrado
        // en vertical. En blanco (silueta) para el fondo oscuro, como en la pieza original.
        const k = Math.min(e.width / im.naturalWidth, e.height / im.naturalHeight);
        const w = im.naturalWidth * k, h = im.naturalHeight * k;
        const x = e.x, y = e.y + (e.height - h) / 2;
        if (isTransparent(im)) {
            const c = document.createElement('canvas');
            c.width = Math.ceil(w * 2); c.height = Math.ceil(h * 2);
            const cx = c.getContext('2d')!;
            cx.drawImage(im, 0, 0, c.width, c.height);
            cx.globalCompositeOperation = 'source-in';
            cx.fillStyle = '#fff';
            cx.fillRect(0, 0, c.width, c.height);
            ctx.drawImage(c, x, y, w, h);
        } else {
            // Logo con fondo: va en una placa blanca para que no se vea un recorte cuadrado.
            const pad = h * 0.12;
            ctx.fillStyle = '#fff';
            ctx.beginPath(); ctx.roundRect(x - pad, y - pad, w + 2 * pad, h + 2 * pad, 4); ctx.fill();
            ctx.drawImage(im, x, y, w, h);
        }
        ctx.restore();
        return;
    }
    let sx = (e.cropX || 0) * im.naturalWidth, sy = (e.cropY || 0) * im.naturalHeight;
    let sw = (e.cropWidth ?? 1) * im.naturalWidth, sh = (e.cropHeight ?? 1) * im.naturalHeight;
    if (/^foto\d$/.test(e.name || '')) {
        // Foto de asesor: recorte "cover" centrado, sesgado hacia arriba (las caras van arriba).
        const r = e.width / e.height;
        if (sw / sh > r) { const nw = sh * r; sx += (sw - nw) / 2; sw = nw; }
        else { const nh = sw / r; sy += (sh - nh) * 0.2; sh = nh; }
    }
    if (e.clipSrc) {
        ctx.beginPath();
        ctx.ellipse(e.x + e.width / 2, e.y + e.height / 2, e.width / 2, e.height / 2, 0, 0, Math.PI * 2);
        ctx.clip();
    } else if (e.cornerRadius) {
        ctx.beginPath(); ctx.roundRect(e.x, e.y, e.width, e.height, e.cornerRadius); ctx.clip();
    }
    ctx.drawImage(im, sx, sy, sw, sh, e.x, e.y, e.width, e.height);
    ctx.restore();
}

function drawFigure(ctx: CanvasRenderingContext2D, e: El) {
    ctx.fillStyle = e.fill || '#000';
    ctx.beginPath();
    if (e.subType === 'circle') ctx.ellipse(e.x + e.width / 2, e.y + e.height / 2, e.width / 2, e.height / 2, 0, 0, Math.PI * 2);
    else if (e.cornerRadius) ctx.roundRect(e.x, e.y, e.width, e.height, e.cornerRadius);
    else ctx.rect(e.x, e.y, e.width, e.height);
    ctx.fill();
}

export async function renderPage(doc: PolotnoDoc, page: PolotnoDoc['pages'][number], scale = 1): Promise<HTMLCanvasElement> {
    const c = document.createElement('canvas');
    c.width = Math.round(doc.width * scale); c.height = Math.round(doc.height * scale);
    const ctx = c.getContext('2d')!;
    ctx.scale(scale, scale);
    ctx.fillStyle = page.background || '#fff';
    ctx.fillRect(0, 0, doc.width, doc.height);
    // Tamaño común por grupo: los tres nombres (y las tres inmobiliarias) de una lámina van al
    // mismo tamaño, el del que menos cabe. Achicar sólo el largo se veía disparejo.
    const groups = new Map<string, El[]>();
    for (const e of page.children) {
        const g = e.custom?.fitGroup;
        if (e.type === 'text' && g && e.visible !== false && String(e.text ?? '').trim()) groups.set(g, [...(groups.get(g) ?? []), e]);
    }
    for (const els of groups.values()) {
        const fs = Math.min(...els.map((e) => fitSize(ctx, e)));
        els.forEach((e) => { e._fs = fs; });
    }
    for (const e of page.children) {
        if (e.visible === false || e.showInExport === false) continue;
        ctx.save();
        ctx.globalAlpha = e.opacity ?? 1;
        if (e.rotation && Math.abs(e.rotation) > 0.01) {
            ctx.translate(e.x, e.y); ctx.rotate((e.rotation * Math.PI) / 180); ctx.translate(-e.x, -e.y);
        }
        if (e.type === 'figure') drawFigure(ctx, e);
        else if (e.type === 'line') { ctx.fillStyle = e.color || '#000'; ctx.fillRect(e.x, e.y, e.width, e.height || 1); }
        else if (e.type === 'text') drawText(ctx, e);
        else if (e.type === 'image') await drawImage(ctx, e);
        ctx.restore();
    }
    return c;
}

// ── llenado ────────────────────────────────────────────────────────
const initials = (b: SlotBroker) => `${b.first.trim()[0] ?? ''}${b.last.trim()[0] ?? ''}`.toUpperCase();

/** Copia de la plantilla con los datos del mes puestos en sus huecos. */
export function fillTemplate(tpl: PolotnoDoc, f: RankingFill): PolotnoDoc {
    const doc: PolotnoDoc = JSON.parse(JSON.stringify(tpl));
    const MES_UP = `${f.mes.toUpperCase()} ${f.year}`;
    for (const page of doc.pages) {
        const slide = page.custom?.slide;
        const by = (n: string) => page.children.find((e) => e.name === n);
        const mes = by('mes'); if (mes) mes.text = MES_UP;
        if (slide === 'portada') {
            const body = by('cuerpo'); if (body) body.text = String(body.text).replace('{{mesNombre}}', f.mes);
        } else if (slide === 'elite' || slide === 'professional' || slide === 'standard') {
            [1, 2, 3].forEach((n) => {
                const b = f.brokers[slide][n - 1];
                const nm = by(`broker${n}`), inmo = by(`inmo${n}`), ph = by(`ph${n}`), ini = by(`ini${n}`), foto = by(`foto${n}`);
                if (!b) { [nm, inmo, ph, ini, foto].forEach((e) => { if (e) e.visible = false; }); return; }
                // El post los parte en dos renglones (<p>nombre</p><p>apellido</p>); la historia
                // en uno. Se respeta lo que traiga la plantilla.
                if (nm) nm.text = /<p/i.test(String(nm.text)) ? `<p>${b.first}</p><p>${b.last}</p>` : `${b.first} ${b.last}`.trim();
                if (inmo) inmo.text = b.inmo ? `/ ${b.inmo.toUpperCase()}` : '';
                if (foto) { foto.src = b.photo ?? ''; foto.visible = !!b.photo; }
                if (ini) ini.text = b.photo ? '' : initials(b);
            });
        } else if (slide === 'consultoria' || slide === 'onboarding') {
            // El «TOP 5» viene dibujado en el fondo: con menos lugares se tapa y se escribe «TOP 4»
            // (o los que haya) para que no se vea un hueco al final de un top 5.
            const llenos = f[slide].filter(Boolean).length;
            const tapa = by('topTapa'), top = by('topTxt');
            if (tapa && top && llenos > 0 && llenos < 5) { tapa.visible = true; top.visible = true; top.text = `TOP ${llenos}`; }
            [1, 2, 3, 4, 5].forEach((n) => {
                const c = f[slide][n - 1], lg = by(`logo${n}`);
                // Lugar vacío (p. ej. sólo 4 en onboarding): tapar el número que trae el fondo.
                const num = by(`num${n}`); if (num) num.visible = !c;
                if (!lg) return;
                lg.src = c?.logo ?? ''; lg.visible = !!c?.logo;
                // Sin logo en Mongo: el nombre en texto en la misma caja, para no dejar el hueco.
                if (c && !c.logo && c.name) {
                    page.children.push({
                        type: 'text', name: `logoTxt${n}`, text: c.name, x: lg.x, y: lg.y, width: lg.width, height: lg.height,
                        fontFamily: 'Nunito Sans', fontSize: Math.round(lg.height * 0.3), fontWeight: '700', fill: '#fff',
                        align: 'left', verticalAlign: 'middle', lineHeight: 1.1, letterSpacing: 0.02, custom: { fit: true },
                    });
                }
            });
        }
    }
    // Nuevos élite: no hay diseño propio en Polotno; se arma sobre la lámina del top élite (mismo
    // panel, barra, ícono y «¡Felicidades!») justo después de ella.
    const iElite = doc.pages.findIndex((p) => p.custom?.slide === 'elite');
    if (iElite >= 0 && f.nuevosElite.length) {
        doc.pages.splice(iElite + 1, 0, nuevosElitePage(tpl.pages[iElite], f, doc.width));
    }
    return doc;
}

/** Lámina «Nuevos · /brokers élite»: la del top élite sin el podio, con los asesores en rejilla
 *  (hasta 3 por renglón), cada uno con foto (o iniciales), nombre e inmobiliaria. */
function nuevosElitePage(base: PolotnoDoc['pages'][number], f: RankingFill, W: number): PolotnoDoc['pages'][number] {
    const page: PolotnoDoc['pages'][number] = JSON.parse(JSON.stringify(base));
    page.custom = { slide: 'nuevosElite' };
    const els = page.children;
    const by = (n: string) => els.find((e) => e.name === n);
    const area = (e: El) => e.width * e.height;
    const figs = els.filter((e) => e.type === 'figure' && !/^ph\d$/.test(e.name || ''));
    const panel = figs.reduce((a, b) => (area(b) > area(a) ? b : a));
    const titulo = by('{{address.neighborhood.name}}'), sub = by('text-1');
    const barra = figs.find((e) => e !== panel && titulo && e.y <= titulo.y && e.y + e.height >= titulo.y + titulo.height * 0.5);
    const ref = { ph: by('ph1'), ini: by('ini1'), foto: by('foto1'), nm: by('broker1'), inmo: by('inmo1') };
    // fuera: el podio (figuras bajo la barra que no son el panel) y los huecos del top 3
    const fuera = new Set<El>(figs.filter((e) => e !== panel && e !== barra));
    for (const e of els) if (/^(ph|ini|foto|broker|inmo)\d$/.test(e.name || '')) fuera.add(e);
    page.children = els.filter((e) => !fuera.has(e));
    const mes = page.children.find((e) => e.name === 'mes'); if (mes) mes.text = `${f.mes.toUpperCase()} ${f.year}`;
    if (titulo) titulo.text = 'NUEVOS';
    if (sub) sub.text = String(sub.text).replace(/BROKERS\s+ELITE/i, 'BROKERS ÉLITE');

    const list = f.nuevosElite;
    const cols = Math.min(3, list.length), rows = Math.ceil(list.length / 3);
    const x0 = panel.x + panel.width * 0.04, x1 = panel.x + panel.width * 0.96;
    const y0 = (sub ? sub.y + sub.height : panel.y) + panel.height * 0.06, y1 = panel.y + panel.height * 0.97;
    const cw = (x1 - x0) / 3, ch = (y1 - y0) / rows;
    const s0 = ref.ph?.width ?? W * 0.19;                      // círculo del diseño
    const nmFs: number = ref.nm?.fontSize ?? 37, inFs: number = ref.inmo?.fontSize ?? 16;
    // El post parte el nombre en dos renglones y la historia lo deja en uno (igual que el top élite).
    const renglones = /<p/i.test(String(ref.nm?.text ?? '')) ? 2 : 1;
    const texto = nmFs * renglones * 1.2 + inFs * 2.4;         // nombre + inmobiliaria
    const s = Math.min(s0, cw * 0.78, ch - texto - 12);
    const k = s / s0;
    const tinta = 'rgba(33,35,34,1)';
    list.forEach((b, i) => {
        const r = Math.floor(i / 3), enFila = Math.min(3, list.length - r * 3);
        const cx = (x0 + x1) / 2 + (i % 3 - (enFila - 1) / 2) * cw;
        const kt = Math.max(k, 0.7), nmH = nmFs * kt * renglones * 1.2;
        const cy = y0 + r * ch + (ch - (s + 12 + texto * kt)) / 2;
        const n = i + 1, x = cx - s / 2;
        page.children.push(
            { ...ref.ph, name: `ph${n}`, x, y: cy, width: s, height: s, visible: true },
            { ...ref.ini, name: `ini${n}`, x, y: cy, width: s, height: s, fontSize: (ref.ini?.fontSize ?? 41) * k, text: b.photo ? '' : initials(b), visible: true },
            { ...ref.foto, name: `foto${n}`, x, y: cy, width: s, height: s, src: b.photo ?? '', visible: !!b.photo },
            { ...ref.nm, name: `nuevo${n}`, x: cx - cw * 0.47, y: cy + s + 12, width: cw * 0.94, height: nmH,
                fontSize: nmFs * kt, lineHeight: 1.2, verticalAlign: 'top', align: 'center', fill: tinta, visible: true,
                text: renglones === 2 ? `<p>${b.first}</p><p>${b.last}</p>` : `${b.first} ${b.last}`.trim(), custom: { fit: true, fitGroup: 'broker' } },
            { ...ref.inmo, name: `nuevoInmo${n}`, x: cx - cw * 0.47, y: cy + s + 12 + nmH + inFs * 0.6, width: cw * 0.94, height: inFs * 1.4,
                align: 'center', fill: tinta, visible: true,
                text: b.inmo ? `/ ${b.inmo.toUpperCase()}` : '', custom: { fit: true, fitGroup: 'inmo' } },
        );
    });
    return page;
}

/** Nombre corto para la pieza: primer nombre completo + primer apellido. */
export function shortName(first: string, last: string): [string, string] {
    const f = first.trim().replace(/\s+/g, ' ');
    // "De la Cruz Pérez" → "De la Cruz": las partículas se pegan al apellido que sigue.
    const PART = /^(de|del|la|las|los|y|san|santa|van|von|di|da)$/i;
    const ws = last.trim().split(/\s+/).filter(Boolean);
    const out: string[] = [];
    for (const w of ws) { out.push(w); if (!PART.test(w)) break; }
    return [f, out.join(' ')];
}

export async function ensureFonts() {
    if (!document.fonts) return;
    if (![...document.fonts].some((ff) => ff.family.replace(/"/g, '') === 'HeldaneTextRegular')) {
        const ff = new FontFace('HeldaneTextRegular', 'url(/plus/ranking/HeldaneTextRegular.otf)');
        document.fonts.add(await ff.load());
    }
    await Promise.all([
        document.fonts.load('40px "HeldaneTextRegular"'),
        document.fonts.load('400 20px "Nunito Sans"'),
    ]);
}
