// Pantalla mientras el servidor arma el panel (lib/mb.ts lee inventario, leads, mercado y cierres en vivo:
// en las inmobiliarias grandes son varios segundos). Antes la página se quedaba en blanco y los brokers
// reportaban «reportes vacíos» y «botones que no hacen nada» (dic-2026).
export default function Loading() {
    return (
        <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Nunito Sans', sans-serif", color: '#212322', background: '#fff' }}>
            <div style={{ textAlign: 'center', padding: 16 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/pulppo-wordmark-black.png" alt="Pulppo" style={{ height: 22, display: 'block', margin: '0 auto 18px' }} />
                <div style={{ width: 44, height: 2, background: '#F6BE00', margin: '0 auto 14px', animation: 'mbcarga 1.2s ease-in-out infinite' }} />
                <div style={{ fontFamily: 'EB Garamond, serif', fontSize: 22 }}>Preparando tu panel…</div>
                <div style={{ fontSize: 12, color: 'rgba(0,0,0,.6)', marginTop: 6 }}>Calculamos tus datos en vivo; puede tardar unos segundos.</div>
                <style>{'@keyframes mbcarga{0%,100%{transform:scaleX(.4)}50%{transform:scaleX(1.6)}}'}</style>
            </div>
        </div>
    );
}
