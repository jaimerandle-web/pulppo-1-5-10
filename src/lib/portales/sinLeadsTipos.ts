// Tipos de «¿Por qué no reciben leads?» SIN mongodb: los importa la UI ('use client').
export const MOTIVOS = ['No se muestra', 'Recién publicada', 'Cara', 'Sin demanda', 'Ficha débil', 'Casi nadie la ve', 'Sin causa visible'] as const;
export type Motivo = (typeof MOTIVOS)[number];
export interface SinLeadFila {
    codigo: string; id: string; tipo: string; op: string; precio: number | null; colonia: string | null; asesor: string;
    dias: number | null; nivelI24: string | null; enLinea: string[];
    vistas: number | null; vistasMercado: number | null; fotos: number; calidad: number | null;
    precioVsZona: number | null; demanda: number | null; competencia: number | null;
    motivo: Motivo; senales: string[]; error: string | null;
}
export interface SinLeadsView { inmo: string; generado: string; publicadas: number; filas: SinLeadFila[]; scoring: boolean }

