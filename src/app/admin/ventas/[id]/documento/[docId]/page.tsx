import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { store } from "@/content/store";
import { getDb } from "@/db/client";
import { saleDocuments } from "@/db/schema";
import { saleBilling } from "@/features/facturacion/service";
import { formatARS } from "@/lib/format";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
const day = new Intl.DateTimeFormat("es-AR", { dateStyle: "long", timeZone: "America/Argentina/Buenos_Aires" });

/** Documento interno imprimible. NO es una factura: no tiene CAE, ni numeración fiscal, ni validez fiscal, y lo dice en cada copia. */
export default async function DocumentoInterno({ params }: { params: Promise<{ id: string; docId: string }> }) {
  const { id, docId } = await params;
  await requireAdmin(`/admin/ventas/${encodeURIComponent(id)}/documento/${encodeURIComponent(docId)}`);
  const db = getDb();
  const [[doc], billing] = await Promise.all([
    db.select().from(saleDocuments).where(and(eq(saleDocuments.id, docId), eq(saleDocuments.saleId, id), eq(saleDocuments.origin, "interno"))),
    saleBilling(db, id),
  ]);
  if (!doc || !billing) notFound();
  const { sale, lines } = billing;
  return (
    <div className="mx-auto max-w-[800px] bg-white px-6 py-8 text-ink print:p-0">
      <div className="mb-4 flex justify-end print:hidden"><PrintButton /></div>
      <p className="border-4 border-vermilion p-3 text-center text-lg font-bold uppercase tracking-wide text-vermilion" data-testid="aviso-sin-validez">Documento interno · sin validez fiscal</p>
      <p className="mt-1 text-center text-xs">No es una factura ni un comprobante fiscal. No tiene CAE ni numeración fiscal.</p>
      {doc.status === "anulado" && <p className="mt-3 border-2 border-ink p-2 text-center font-bold uppercase">Anulado · {doc.voidReason}</p>}
      <header className="mt-6 flex flex-wrap justify-between gap-4">
        <div><p className="text-2xl font-semibold italic">{store.name}</p><p className="text-xs">{store.descriptor}</p></div>
        <div className="text-right text-sm"><p className="font-semibold">{doc.number}</p><p>{day.format(doc.issuedAt)}</p><p>Venta {sale.id}</p></div>
      </header>
      {(sale.customerContact || sale.note) && <p className="mt-4 text-sm">Cliente / referencia: {sale.customerContact ?? sale.note}</p>}
      <table className="no-grid mt-6 w-full text-sm">
        <thead><tr className="border-b border-ink text-left"><th className="py-1">Producto</th><th className="text-right">Cant.</th><th className="text-right">Precio</th><th className="text-right">Desc.</th><th className="text-right">Importe</th></tr></thead>
        <tbody>{lines.map((l) => <tr key={l.id} className="border-b border-ink/20"><td className="py-1">{l.title}</td><td className="text-right">{l.quantity}</td><td className="text-right">{formatARS(l.unitPriceMinor)}</td><td className="text-right">{l.discountMinor ? `−${formatARS(l.discountMinor)}` : ""}</td><td className="text-right">{formatARS(l.lineTotalMinor)}</td></tr>)}</tbody>
        <tfoot><tr className="font-semibold"><td colSpan={4} className="py-2 text-right">Total</td><td className="text-right">{formatARS(doc.amountMinor)}</td></tr></tfoot>
      </table>
      <p className="mt-2 text-xs">Envío no incluido. Importe histórico de la venta.</p>
      {doc.note && <p className="mt-4 text-sm">{doc.note}</p>}
      <p className="mt-10 border-t border-ink/30 pt-2 text-center text-xs uppercase text-vermilion">Documento interno · sin validez fiscal</p>
    </div>
  );
}
