"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { newKey } from "./admin-form";

export type DispatchablePurchase = {
  id: string; number?: number; purchaseName?: string; supplier: string; reference: string | null; date: number; pending: number;
  wholesaleOrders: Array<{ id: string; name: string | null; date: number; items: Array<{ productId: string; title: string; quantity: number }> }>;
  items: Array<{ itemId: number; productId: string; title: string; quantity: number; pending: number; inMiami?: number; inTransitMiami?: number; inDispatches: Array<{ shipmentId: string; label: string; status: string; quantity: number; miami?: boolean }> }>;
};
const dateLabel = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });
const STATUS: Record<string, string> = { preparando: "en preparación", enviado_proveedor: "salió del proveedor", recibido_origen: "en depósito de origen", en_transito: "en tránsito", recibido_argentina: "llegó a Argentina" };
const MIAMI_STATUS: Record<string, string> = { preparando: "armándose", enviado_proveedor: "en viaje a Miami", recibido_origen: "en Miami" };
const input = "min-h-11 w-20 rounded-md border border-ink/40 bg-white px-2 text-right tabular-nums";

/**
 * Selector de renglones para armar un despacho: cada compra se despliega y se elige cuántas unidades de cada renglón viajan.
 * Antes de guardar muestra el resumen por compra, producto y cantidad. El servidor vuelve a validar lo pendiente de cada renglón.
 */
export function DispatchLinesBuilder({ purchases, shipmentId, initialPurchaseId, leg = "argentina" }: { purchases: DispatchablePurchase[]; shipmentId?: string; initialPurchaseId?: string; leg?: "argentina" | "miami" }) {
  const miami = leg === "miami";
  const noun = miami ? "envío a Miami" : "despacho";
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [open, setOpen] = useState<string[]>(initialPurchaseId ? [initialPurchaseId] : []);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [search, setSearch] = useState("");
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showIssues, setShowIssues] = useState(false);
  const labelRef = useRef<HTMLInputElement>(null);
  const key = useRef(newKey());
  const prefix = shipmentId ? `add-${shipmentId}` : "nuevo";

  const chosen = useMemo(() => purchases.flatMap((p) => p.items.flatMap((item) => {
    const n = Number(qty[item.itemId] ?? 0);
    return Number.isInteger(n) && n > 0 ? [{ purchase: p, item, quantity: n }] : [];
  })), [purchases, qty]);
  const invalid = purchases.flatMap((p) => p.items).filter((item) => {
    const raw = qty[item.itemId];
    if (raw === undefined || raw === "") return false;
    const n = Number(raw);
    return !Number.isInteger(n) || n < 0 || n > item.pending;
  });
  const total = chosen.reduce((n, c) => n + c.quantity, 0);
  const labelMissing = !shipmentId && label.trim().length < 2;
  // Lo que impide revisar, dicho en palabras: antes el botón quedaba gris sin explicar por qué (p. ej. sin nombre del despacho o con una cantidad inválida en una compra plegada).
  const issues = [
    ...(chosen.length === 0 ? ["Elegí al menos una cantidad en algún producto."] : []),
    ...(labelMissing ? [`Escribí el nombre del ${noun} (al menos 2 letras).`] : []),
    ...invalid.map((item) => {
      const p = purchases.find((x) => x.items.includes(item))!;
      return `«${item.title}» de ${p.purchaseName ?? p.reference ?? p.id}: escribiste ${qty[item.itemId]}, el máximo pendiente es ${item.pending}.`;
    }),
  ];
  const matching = purchases.filter((p) => `#${p.number ?? ""} ${p.purchaseName ?? ""} ${p.supplier} ${p.reference ?? ""} ${p.id} ${p.wholesaleOrders.map((o) => `${o.id} ${o.name ?? ""}`).join(" ")} ${p.items.map((i) => i.title).join(" ")}`.toLowerCase().includes(search.trim().toLowerCase()));

  function startReview() {
    if (issues.length) {
      setShowIssues(true);
      const bad = invalid[0] ? purchases.find((x) => x.items.includes(invalid[0])) : undefined;
      if (bad) setOpen((old) => old.includes(bad.id) ? old : [...old, bad.id]);
      if (labelMissing) labelRef.current?.focus();
      return;
    }
    setShowIssues(false);
    setReview(true);
  }
  function set(itemId: number, value: string) {
    key.current = newKey();
    setReview(false);
    setQty((old) => ({ ...old, [itemId]: value }));
  }
  function selectAllPending(p: DispatchablePurchase) {
    key.current = newKey();
    setReview(false);
    setQty((old) => ({ ...old, ...Object.fromEntries(p.items.map((i) => [i.itemId, String(i.pending)])) }));
    setOpen((old) => old.includes(p.id) ? old : [...old, p.id]);
  }
  function clear(p: DispatchablePurchase) {
    key.current = newKey();
    setReview(false);
    setQty((old) => ({ ...old, ...Object.fromEntries(p.items.map((i) => [i.itemId, ""])) }));
  }

  async function save() {
    if (busy || !chosen.length || invalid.length) return;
    setBusy(true);
    setError("");
    const lines = chosen.map((c) => ({ itemId: c.item.itemId, quantity: c.quantity, expectedPending: c.item.pending }));
    try {
      const res = await fetch("/api/admin/envios", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(shipmentId ? { action: "lines", shipmentId, operationKey: key.current, lines } : { action: "create_dispatch_lines", label, idempotencyKey: key.current, lines, leg }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) { setError(data?.error?.message ?? `No se pudo guardar el ${noun}.`); return; }
      setQty({});
      setLabel("");
      setReview(false);
      key.current = newKey();
      router.refresh();
    } catch {
      setError("Se cortó la conexión. Podés reintentar: la misma operación no asigna unidades dos veces.");
    } finally {
      setBusy(false);
    }
  }

  const grouped = [...Map.groupBy(chosen, (c) => c.purchase.id).values()];

  return <details className="mt-3 border-t border-ink/10 pt-3" open={Boolean(initialPurchaseId) || !shipmentId || undefined}>
    <summary className="cursor-pointer text-sm font-semibold">{shipmentId ? "Sumar productos de compras" : `Nuevo ${noun}: elegí productos y cantidades`}</summary>
    <div className="mt-2 space-y-3">
      {!shipmentId && <label className="block text-sm font-semibold">Nombre del {noun}
        <input ref={labelRef} aria-invalid={showIssues && labelMissing} aria-describedby={showIssues && labelMissing ? `${prefix}-label-error` : undefined}
          className={`block min-h-11 w-full rounded-md border bg-white px-3 font-normal ${showIssues && labelMissing ? "border-vermilion ring-2 ring-vermilion/30" : "border-ink/40"}`} required minLength={2} maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} placeholder={miami ? "Ej.: Japón → Miami · caja 1" : "Ej.: Despacho 1 · Miami → Argentina"} />
        {showIssues && labelMissing && <span id={`${prefix}-label-error`} className="block text-xs font-normal text-vermilion">Falta el nombre del {noun}.</span>}
      </label>}
      <p className="text-xs text-ink/75">{miami
        ? "Desplegá cada compra y escribí cuántas unidades salen hacia Miami en este despacho. En Miami podés juntar varios envíos y compras hechas allá en un mismo despacho a Argentina."
        : "Desplegá cada compra y escribí cuántas unidades viajan a Argentina en este despacho. Lo que ya llegó a Miami sale primero; lo que todavía viaja a Miami no se puede despachar hasta que llegue. Las unidades apartadas para clientes conservan su vínculo."}</p>
      {purchases.length > 4 && <label className="block text-sm">Buscar por compra, producto, cliente o pedido
        <input className="block min-h-11 w-full rounded border border-ink/40 px-2" type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>}
      <ul className="divide-y divide-ink/10 rounded-lg border border-ink/15">
        {matching.map((p) => {
          const expanded = open.includes(p.id);
          const selected = p.items.reduce((n, i) => n + (Number(qty[i.itemId]) > 0 ? Number(qty[i.itemId]) : 0), 0);
          return <li key={p.id} className="p-3" data-testid={`compra-${p.id}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" aria-expanded={expanded} aria-controls={`${prefix}-${p.id}`} onClick={() => setOpen((old) => expanded ? old.filter((x) => x !== p.id) : [...old, p.id])}
                className="min-h-11 text-left text-sm" aria-label={`${expanded ? "Ocultar" : "Ver productos de"} ${p.purchaseName ? p.purchaseName + " · " : ""}${p.supplier}${p.reference ? ` · ${p.reference}` : ""}`}>
                <span aria-hidden>{expanded ? "▾" : "▸"} </span><b>{p.number ? `#${p.number} · ` : ""}{p.purchaseName && `${p.purchaseName} · `}{p.supplier}{p.reference && ` · ${p.reference}`}</b>
                <span className="block text-xs text-ink/75">{dateLabel.format(p.date)} · {p.id} · {p.pending} u. {miami ? "sin enviar" : "para despachar"}{selected > 0 && ` · ${selected} elegidas`}</span>
              </button>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => selectAllPending(p)} className="min-h-11 rounded-md border border-emerald px-3 text-sm font-semibold text-emerald hover:bg-emerald hover:text-paper">Seleccionar todo lo pendiente de esta compra</button>
                {selected > 0 && <button type="button" onClick={() => clear(p)} className="min-h-11 px-2 text-sm underline">Limpiar</button>}
              </div>
            </div>
            {p.wholesaleOrders.length > 0 ? (
              <div className="mt-2 rounded-md border-l-2 border-emerald bg-emerald/5 px-3 py-2 text-xs">
                <p className="font-semibold text-emerald">Pedidos mayoristas · Total asignado en esta compra</p>
                <ul className="divide-y divide-emerald/15">
                  {p.wholesaleOrders.map((order) => (
                    <li key={order.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-1.5">
                      <Link href={`/admin/pedidos/${order.id}`} target="_blank" rel="noopener noreferrer" prefetch={false}
                        className="break-words font-semibold text-emerald underline underline-offset-2" title="Abrir pedido en otra pestaña">
                        {order.name && `${order.name} · `}{order.id} ↗
                      </Link>
                      <span className="text-ink/75">Pedido del {dateLabel.format(order.date)}</span>
                      <span className="min-w-0 flex-[1_1_16rem] break-words">{order.items.map((i) => `${i.quantity} × ${i.title}`).join(" · ")}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : <p className="mt-1 text-xs text-ink/65">Sin pedidos mayoristas asignados</p>}
            {expanded && <table id={`${prefix}-${p.id}`} className="mt-2 w-full text-sm">
              <thead><tr className="text-left text-xs text-ink/70"><th className="py-1 font-semibold">Producto</th><th className="py-1 px-2 text-right font-semibold">Comprado</th><th className="py-1 pl-3 font-semibold">Ya en despachos</th><th className="py-1 text-right font-semibold">Pendiente</th><th className="py-1 text-right font-semibold">En este {miami ? "envío" : "despacho"}</th></tr></thead>
              <tbody className="divide-y divide-ink/10">
                {p.items.map((item) => {
                  const bad = invalid.includes(item);
                  return <tr key={item.itemId} className="align-middle">
                    <td className="py-2 pr-2">{item.title}</td>
                    <td className="py-2 text-right tabular-nums">{item.quantity}</td>
                    <td className="py-2 pl-3 text-xs text-ink/75">{item.inDispatches.length ? item.inDispatches.map((d) => `${d.quantity} en ${d.label} (${d.miami ? MIAMI_STATUS[d.status] ?? d.status : STATUS[d.status] ?? d.status})`).join(" · ") : "—"}
                      {!miami && Boolean(item.inMiami) && <b className="block text-emerald">{item.inMiami} esperando en Miami</b>}
                      {!miami && Boolean(item.inTransitMiami) && <span className="block">{item.inTransitMiami} viajando a Miami (se despachan cuando lleguen)</span>}</td>
                    <td className="py-2 text-right font-semibold tabular-nums">{item.pending}</td>
                    <td className="py-2 text-right">
                      <span className="inline-flex items-center gap-1">
                        <input aria-label={`${item.title} de ${p.id}: cantidad para este ${noun}`} inputMode="numeric" type="number" min={0} max={item.pending} disabled={!item.pending}
                          className={`${input} ${bad ? "border-vermilion ring-2 ring-vermilion/30" : ""}`} value={qty[item.itemId] ?? ""} placeholder="0" onChange={(e) => set(item.itemId, e.target.value)} />
                        <button type="button" disabled={!item.pending} onClick={() => set(item.itemId, String(item.pending))} className="min-h-11 px-1 text-xs underline disabled:opacity-40">Todo</button>
                      </span>
                      {bad && <span className="block text-xs text-vermilion">Máximo {item.pending}</span>}
                    </td>
                  </tr>;
                })}
              </tbody>
            </table>}
          </li>;
        })}
      </ul>
      <div className="rounded-lg bg-paper-2 p-3 text-sm" aria-live="polite">
        {chosen.length === 0 ? <p className="text-ink/75">Todavía no elegiste unidades.</p> : <>
          <p className="font-semibold">Resumen antes de guardar · {total} unidades de {grouped.length} {grouped.length === 1 ? "compra" : "compras"}</p>
          <ul className="mt-1 space-y-1" data-testid="resumen-despacho">
            {grouped.map((rows) => <li key={rows[0].purchase.id}><b>{rows[0].purchase.number ? `#${rows[0].purchase.number} · ` : ""}{rows[0].purchase.purchaseName ?? rows[0].purchase.reference ?? rows[0].purchase.supplier}</b> <span className="text-xs text-ink/70">{rows[0].purchase.id}</span>
              <ul className="ml-4 list-disc">{rows.map((r) => <li key={r.item.itemId}>{r.quantity} × {r.item.title}{r.quantity < r.item.pending ? ` (quedan ${r.item.pending - r.quantity} pendientes)` : ""}</li>)}</ul>
            </li>)}
          </ul>
        </>}
      </div>
      {showIssues && issues.length > 0 && <div role="alert" className="rounded-lg border border-vermilion/40 bg-vermilion/5 p-3 text-sm" data-testid="despacho-faltantes">
        <p className="font-semibold text-vermilion">Antes de revisar, completá:</p>
        <ul className="ml-4 list-disc">{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
      </div>}
      {error && <p role="alert" className="text-sm text-vermilion">{error}</p>}
      {!review
        ? <button type="button" onClick={startReview} className="min-h-11 rounded-lg bg-ink px-4 text-sm font-semibold text-paper">Revisar {noun} ({total} u.)</button>
        : <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={busy} onClick={save} className="min-h-11 rounded-lg bg-emerald px-4 text-sm font-semibold text-paper disabled:opacity-50">{busy ? "Guardando…" : shipmentId ? `Confirmar y sumar ${total} u.` : `Confirmar y crear ${noun} (${total} u.)`}</button>
          <button type="button" disabled={busy} onClick={() => setReview(false)} className="min-h-11 px-2 text-sm underline">Volver a editar</button>
        </div>}
    </div>
  </details>;
}
