"use client";

import { Sheet } from "@/components/admin-sheet";
import { ReservationEditor } from "./reservation-editor";
import type { SaleProduct } from "./admin-sale-form";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatARS } from "@/lib/format";
import { formatRate, formatUSD } from "@/features/fx/convert";
import type { SaleView } from "@/features/sales/service";
import { AdminForm } from "./admin-form";
import { refreshAdminNotifications } from "./admin-notifications";

const when = (ms: number) => new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(ms));
const money = (pesos: number, dollars?: number | null) => dollars == null ? formatARS(pesos) : formatUSD(dollars);

/** Historial de ventas. Nada se edita ni se borra: lo único posible es anular una venta (devuelve el stock y queda constancia). */
const deliveryPayments = [
  { value: "efectivo", label: "Efectivo" },
  { value: "transferencia", label: "Transferencia" },
  { value: "tarjeta", label: "Tarjeta · un pago" },
  { value: "tarjeta-cuotas", label: "Tarjeta · cuotas" },
];

export function AdminSalesList({ sales, products }: { sales: SaleView[]; products?: SaleProduct[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function anular(id: string) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const res = await fetch(`/api/admin/ventas/${encodeURIComponent(id)}/anular`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data?.error?.message ?? "No se pudo anular."); return; }
      setOpen(null); setReason("");
      refreshAdminNotifications();
      router.refresh();
    } catch { setError("No hay conexión con el servidor. No se anuló nada."); } finally { setBusy(false); }
  }

  if (!sales.length) return <p className="rounded-xl border border-dashed border-ink/40 bg-white/60 p-8 text-center text-ink/70" data-testid="ventas-vacio">Todavía no registraste ventas.</p>;
  return (
    <Sheet label="Ventas" testId="ventas-lista" className="" head={["Venta", "Fecha", "Cliente", "Productos", "Cobro", "Total", "Acciones"]}>
      {sales.map((s) => <tbody key={s.id} data-testid={`venta-${s.id}`}>
        <tr data-off={s.status === "anulada" || undefined}>
          <th scope="row"><Link href={`/admin/ventas/${encodeURIComponent(s.id)}`} className="font-mono font-semibold underline">{s.id}</Link>{s.status === "anulada" && <span className="ml-2 rounded bg-vermilion px-2 py-0.5 text-xs font-bold text-white">ANULADA</span>}
            <small className="break-words">{s.createdByEmail}</small></th>
          <td data-label="Fecha">{s.soldOn ? s.soldOn.split("-").reverse().join("/") : when(s.createdAt)}
            {s.scheduledFor && <small>{s.status === "agendada" ? "Entrega agendada" : "Entrega acordada"} · {s.scheduledFor.split("-").reverse().join("/")}</small>}</td>
          <td data-label="Cliente" data-text=""><div>
            {s.inquiry && <div data-testid="venta-origen"><b>{s.inquiry.name ?? "Sin nombre"}</b> · consulta <Link href={`/admin/consultas/${s.inquiry.id}`} className="font-mono underline underline-offset-4">{s.inquiry.id}</Link>{s.inquiry.kind === "vinculada" ? " (vinculada)" : ""}</div>}
            {s.customerContact && <div>{s.customerContact}</div>}
            {s.customerId && <Link href={`/admin/clientes/${s.customerId}`} className="font-semibold underline">Ver perfil</Link>}
            {s.stockFromImport && <small>Venta de importación</small>}
            {!s.inquiry && !s.customerContact && !s.customerId && <span className="sheet-empty">—</span>}</div></td>
          <td data-label="Productos" data-text="wide"><div>
            {s.lines.map((l, index) => <div key={`${l.productId}-${index}`}><span>{l.quantity} × {l.title}{l.packSize && !/pack de/i.test(l.title) ? ` (pack de ${l.packSize})` : ""} <span className="font-mono text-xs text-ink/70">{l.sku}</span></span><span> · {money(l.unitPriceMinor, l.unitPriceUsdMinor)} {l.packSize ? "por pack" : "c/u"}{l.discountMinor > 0 && <span className="block text-xs font-semibold text-emerald" data-testid={`venta-desc-${l.productId}`}>−{money(l.discountMinor, l.discountUsdMinor)} ({l.discountKind === "combo" ? "combo caja + sobres" : l.discountKind === "transferencia" ? "transferencia" : l.discountKind === "promocion" ? "cupón / promoción" : l.discountKind === "mixto" ? "descuentos combinados" : "descuento"})</span>}</span></div>)}
          </div></td>
          <td data-label="Cobro" data-text=""><div>{s.status === "agendada" || s.paymentMethod === "pendiente" ? "Cobro pendiente" : s.paymentLabel}{s.note && <small>{s.note}</small>}
            {s.receivedMinor !== null && <small>Neto recibido: {money(s.receivedMinor, s.receivedUsdMinor)}{s.installments && ` · ${s.installments} cuotas`}</small>}</div></td>
          <td data-label="Total"><strong>{money(s.totalMinor, s.totalUsdMinor)}</strong>{s.totalUsdMinor != null && s.fxRate10k && <small>{formatARS(s.totalMinor)} · {formatRate(s.fxRate10k)} por USD</small>}</td>
          <td data-label="Acciones" data-text="">{s.status === "anulada" || open === s.id ? <span className="sheet-empty">—</span> : <button type="button" onClick={() => { setOpen(s.id); setError(""); }} className="min-h-11 text-left lg:min-h-8 font-semibold underline hover:text-vermilion" data-testid={`anular-${s.id}`}>{s.status === "agendada" ? (s.stockFromImport ? "Cancelar y liberar unidades…" : "Cancelar y devolver stock…") : "Anular esta venta…"}</button>}</td>
        </tr>
        {(s.status === "agendada" || s.status === "anulada" || open === s.id) && <tr className="sheet-detail"><td colSpan={7}><div>
          {s.status === "agendada" && products && <ReservationEditor key={s.revision} sale={s} products={products} />}
          {s.status === "agendada" && <details className="my-3">
            <summary className="min-h-11 cursor-pointer text-sm font-semibold underline">Confirmar entrega y cobro</summary>
            <AdminForm endpoint={`/api/admin/ventas/${encodeURIComponent(s.id)}/completar`} fields={[
              { name: "soldAt", label: "Fecha efectiva de venta", type: "date", required: true },
              { name: "paymentMethod", label: "Medio de pago", type: "select", required: true, options: deliveryPayments },
              { name: "receivedMinor", label: s.totalUsdMinor != null ? "Importe neto recibido en USD (solo tarjeta)" : "Importe neto recibido (solo tarjeta)", type: s.totalUsdMinor != null ? "usd" : "pesos", optional: true },
              { name: "installments", label: "Cantidad de cuotas (solo tarjeta en cuotas)", type: "int", optional: true },
            ]} submit="Confirmar cobro" ok="Venta confirmada." />
          </details>}
          {s.status === "anulada" ? (
            <p className="mt-1 text-xs text-vermilion">Anulada el {s.voidedAt ? when(s.voidedAt) : ""} por {s.voidedByEmail}: {s.voidReason}. {s.stockFromImport ? "Se liberaron las unidades en camino y volvió al stock lo que había salido de ahí." : "El stock se devolvió."}</p>
          ) : open === s.id ? (
            <div className="mt-3 rounded-lg bg-paper p-3">
              <label htmlFor={`motivo-${s.id}`} className="block text-[.7rem] font-bold uppercase tracking-[.12em] text-ink/70">Motivo de la anulación</label>
              <input id={`motivo-${s.id}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} autoComplete="off" className="mt-1 block min-h-11 w-full rounded-md border border-ink/40 bg-white px-3 text-base" data-testid="motivo-anulacion" />
              <p className="mt-1 text-xs text-ink/65">{s.stockFromImport ? "Libera las unidades en camino y devuelve al stock lo que salió de ahí." : "Devuelve el stock de esta venta."} La venta queda anulada.</p>
              {error && <p role="alert" className="mt-1 text-sm font-semibold text-vermilion">{error}</p>}
              <div className="mt-2 flex gap-3">
                <button type="button" onClick={() => anular(s.id)} disabled={busy} className="min-h-11 rounded-lg bg-vermilion px-4 text-sm font-semibold text-white disabled:opacity-50" data-testid="confirmar-anulacion">{busy ? "Anulando…" : s.status === "agendada" ? "Cancelar entrega" : "Anular venta"}</button>
                <button type="button" onClick={() => { setOpen(null); setReason(""); setError(""); }} className="min-h-11 px-3 text-sm font-semibold underline">Cancelar</button>
              </div>
            </div>
          ) : null}
        </div></td></tr>}
      </tbody>)}
    </Sheet>
  );
}
