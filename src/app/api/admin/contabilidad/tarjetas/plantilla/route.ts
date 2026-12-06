import { TEMPLATE_CSV } from "@/features/contabilidad/card-parse";

/** Plantilla CSV (separador «;», fechas dd/mm/aaaa, importes 12.450,50). Sin datos personales. */
export function GET() {
  return new Response(TEMPLATE_CSV, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="plantilla-resumen-tarjeta.csv"' } });
}
