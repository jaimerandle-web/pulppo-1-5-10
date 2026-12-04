// Diploma de «Tu 2026» dibujado en canvas (carta horizontal) → PDF de una página, para ADJUNTARLO al correo de
// cada broker. Reproduce `diplomaHtml` de MBTu2026.tsx (que sigue siendo el de imprimir): mismas medidas en
// pulgadas, a 200 dpi. Sólo navegador.
import { ensureFonts, loadImg } from '@/app/plus/rankingRender';

const BLK = '#212322', YEL = '#F6BE00', LGT = '#F3F3F3', MUTED = 'rgba(33,35,34,.6)';
const DPI = 200, W = 11 * DPI, H = 8.5 * DPI;
const pt = (n: number) => (n / 72) * DPI, px = (n: number) => (n / 96) * DPI, inch = (n: number) => n * DPI;

export interface DiplomaCanvas {
    nombre: string; año: number; inmobiliaria: string; logo: string | null;
    nivelLabel: string; nivelImg: string; subio: string | null;
    texto: string; hechos: string[]; lugarFecha: string; firma: string; cargo: string;
}

function partir(ctx: CanvasRenderingContext2D, t: string, maxW: number): string[] {
    const out: string[] = [];
    let cur = '';
    for (const w of t.split(/\s+/)) {
        const n = cur ? `${cur} ${w}` : w;
        if (ctx.measureText(n).width > maxW && cur) { out.push(cur); cur = w; } else cur = n;
    }
    if (cur) out.push(cur);
    return out;
}

export async function pintarDiploma(x: DiplomaCanvas): Promise<HTMLCanvasElement> {
    await ensureFonts();
    await document.fonts.load('700 40px "Nunito Sans"');
    const HEL = '"HeldaneTextRegular", "EB Garamond", serif', NUN = '"Nunito Sans", Arial, sans-serif';
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d')! as CanvasRenderingContext2D & { letterSpacing?: string };
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);

    // franja del badge (3.4 in)
    const BW = inch(3.4);
    ctx.fillStyle = LGT; ctx.fillRect(0, 0, BW, H);
    const bimg = await loadImg(x.nivelImg);
    const bs = inch(2.3), gap = px(18), lblH = pt(20) * 1.3;
    const top = (H - (bs + gap + lblH)) / 2;
    if (bimg) {
        const s = Math.min(bs / bimg.naturalWidth, bs / bimg.naturalHeight);
        const w = bimg.naturalWidth * s, h = bimg.naturalHeight * s;
        ctx.drawImage(bimg, (BW - w) / 2, top + (bs - h) / 2, w, h);
    }
    ctx.fillStyle = BLK; ctx.font = `400 ${pt(20)}px ${HEL}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(x.nivelLabel, BW / 2, top + bs + gap + lblH / 2);
    ctx.textAlign = 'left';

    // cuerpo
    const X0 = BW + inch(0.7), XF = W - inch(0.7), Y0 = inch(0.6), YF = H - inch(0.7);
    const topH = px(56);
    const logo = x.logo ? await loadImg(x.logo) : null;
    if (logo) {
        const s = Math.min(px(64) / logo.naturalHeight, px(220) / logo.naturalWidth);
        const w = logo.naturalWidth * s, h = logo.naturalHeight * s;
        ctx.drawImage(logo, X0, Y0 + (topH - h) / 2, w, h);
    } else {
        ctx.font = `700 ${pt(14)}px ${NUN}`; ctx.fillText(x.inmobiliaria, X0, Y0 + topH / 2);
    }
    const pl = await loadImg('/tu2026/pulppo-negro.png');
    if (pl) { const h = px(40), w = (pl.naturalWidth * h) / pl.naturalHeight; ctx.drawImage(pl, XF - w, Y0 + (topH - h) / 2, w, h); }

    let y = Y0 + topH + inch(0.45);
    ctx.font = `700 ${pt(11)}px ${NUN}`; ctx.letterSpacing = `${pt(11) * 0.14}px`;
    ctx.fillText(`DIPLOMA ${x.año}`, X0, y + pt(11) * 0.7); ctx.letterSpacing = '0px';
    y += pt(11) * 1.4 + px(14);
    ctx.fillStyle = YEL; ctx.fillRect(X0, y, px(48), px(3));
    y += px(3) + px(22) + inch(0.1);
    ctx.fillStyle = MUTED; ctx.font = `400 ${pt(12)}px ${NUN}`;
    ctx.fillText('Se otorga a', X0, y + pt(12) * 0.7); y += pt(12) * 1.4 + px(6);
    ctx.fillStyle = BLK; ctx.font = `400 ${pt(40)}px ${HEL}`;
    for (const ln of partir(ctx, x.nombre, XF - X0)) { ctx.fillText(ln, X0, y + pt(40) * 0.55); y += pt(40) * 1.1; }
    if (x.subio) {
        y += px(8); ctx.font = `700 ${pt(11)}px ${NUN}`;
        ctx.fillText(`Este año subió de nivel: ${x.subio}`, X0, y + pt(11) * 0.7); y += pt(11) * 1.4;
    }
    y += inch(0.22);
    ctx.font = `400 ${pt(12)}px ${NUN}`;
    for (const ln of partir(ctx, x.texto, Math.min(inch(6), XF - X0))) { ctx.fillText(ln, X0, y + pt(12) * 0.8); y += pt(12) * 1.6; }
    if (x.hechos.length) {
        y += inch(0.18); ctx.fillStyle = MUTED; ctx.font = `400 ${pt(11)}px ${NUN}`;
        for (const ln of partir(ctx, x.hechos.join(' · '), XF - X0)) { ctx.fillText(ln, X0, y + pt(11) * 0.7); y += pt(11) * 1.4; }
    }

    // pie: lugar y fecha, firma y sello (pegados abajo)
    const fcH = pt(11) * 1.4, fnH = Math.max(pt(16), pt(12) * 1.4);
    const raya = YF - fcH - fnH - px(8);
    ctx.fillStyle = MUTED; ctx.font = `400 ${pt(11)}px ${NUN}`;
    ctx.fillText(x.lugarFecha, X0, raya - inch(0.2) - pt(11) * 0.7);
    ctx.fillStyle = BLK; ctx.fillRect(X0, raya, inch(4.5), Math.max(1, pt(0.5)));
    ctx.font = `700 ${pt(12)}px ${NUN}`; ctx.fillText(x.firma || ' ', X0, raya + px(8) + fnH / 2);
    ctx.fillStyle = MUTED; ctx.font = `400 ${pt(11)}px ${NUN}`; ctx.fillText(x.cargo, X0, raya + px(8) + fnH + fcH / 2);
    const se = await loadImg('/tu2026/sello-pulppo.png');
    if (se) { const w = inch(1.22), h = (se.naturalHeight * w) / se.naturalWidth; ctx.drawImage(se, XF + inch(0.23) - w, YF + inch(0.1) - h, w, h); }

    ctx.fillStyle = BLK; ctx.fillRect(0, H - px(10), W, px(10));
    return cv;
}

/** PDF mínimo de una página carta horizontal con la imagen JPEG a página completa. */
export function pdfDeJpeg(jpg: Uint8Array, w: number, h: number): Uint8Array {
    const enc = new TextEncoder();
    const parts: Uint8Array[] = [], offs: number[] = [];
    let len = 0;
    const push = (b: Uint8Array | string) => { const u = typeof b === 'string' ? enc.encode(b) : b; parts.push(u); len += u.length; };
    const obj = (n: number, body: (Uint8Array | string)[]) => { offs[n] = len; push(`${n} 0 obj\n`); body.forEach(push); push('\nendobj\n'); };
    push('%PDF-1.4\n');
    obj(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
    obj(2, ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>']);
    obj(3, ['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 792 612] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>']);
    obj(4, [`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`, jpg, '\nendstream']);
    const c = 'q 792 0 0 612 0 0 cm /Im0 Do Q';
    obj(5, [`<< /Length ${c.length} >>\nstream\n${c}\nendstream`]);
    const xref = len;
    push(`xref\n0 6\n0000000000 65535 f \n${offs.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(len);
    let i = 0;
    for (const p of parts) { out.set(p, i); i += p.length; }
    return out;
}

export function aBase64(u: Uint8Array): string {
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
    return btoa(s);
}

/** Canvas → PDF en base64, listo para adjuntar. */
export async function diplomaPdfBase64(x: DiplomaCanvas): Promise<string> {
    const cv = await pintarDiploma(x);
    const b64 = cv.toDataURL('image/jpeg', 0.9).split(',')[1];
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return aBase64(pdfDeJpeg(bin, cv.width, cv.height));
}
