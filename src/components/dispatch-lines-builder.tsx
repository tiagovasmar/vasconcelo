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
 * Arriba del botón se ve el resumen de lo elegido; mientras se prepara, las cantidades se pueden corregir. El servidor vuelve a validar lo pendiente de cada renglón.
 */
export function DispatchLinesBuilder({ purchases, shipmentId, initialPurchaseId, leg = "argentina" }: { purchases: DispatchablePurchase[]; shipmentId?: string; initialPurchaseId?: string; leg?: "argentina" | "miami" }) {
  const miami = leg === "miami";
  const noun = miami ? "envío a Miami" : "despacho";
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [open, setOpen] = useState<string[]>(initialPurchaseId ? [initialPurchaseId] : []);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [search, setSearch] = useState("");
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
  // Lo que impide guardar, dicho en palabras: antes el botón quedaba gris sin explicar por qué (p. ej. sin nombre del despacho o con una cantidad inválida en una compra plegada).
  const issues = [
    ...(chosen.length === 0 ? ["Elegí al menos una cantidad en algún producto."] : []),
    ...(labelMissing ? [`Escribí el nombre del ${noun} (al menos 2 letras).`] : []),
    ...invalid.map((item) => {
      const p = purchases.find((x) => x.items.includes(item))!;
      return `«${item.title}» de ${p.purchaseName ?? p.reference ?? p.id}: escribiste ${qty[item.itemId]}, el máximo pendiente es ${item.pending}.`;
    }),
  ];
  const matching = purchases.filter((p) => `#${p.number ?? ""} ${p.purchaseName ?? ""} ${p.supplier} ${p.reference ?? ""} ${p.id} ${p.wholesaleOrders.map((o) => `${o.id} ${o.name ?? ""}`).join(" ")} ${p.items.map((i) => i.title).join(" ")}`.toLowerCase().includes(search.trim().toLowerCase()));

  function set(itemId: number, value: string) {
    key.current = newKey();
    setQty((old) => ({ ...old, [itemId]: value }));
  }
  function selectAllPending(p: DispatchablePurchase) {
    key.current = newKey();
    setQty((old) => ({ ...old, ...Object.fromEntries(p.items.map((i) => [i.itemId, String(i.pending)])) }));
    setOpen((old) => old.includes(p.id) ? old : [...old, p.id]);
  }
  function clear(p: DispatchablePurchase) {
    key.current = newKey();
    setQty((old) => ({ ...old, ...Object.fromEntries(p.items.map((i) => [i.itemId, ""])) }));
  }

  async function save() {
    if (busy) return;
    if (issues.length) {
      setShowIssues(true);
      const bad = invalid[0] ? purchases.find((x) => x.items.includes(invalid[0])) : undefined;
      if (bad) setOpen((old) => old.includes(bad.id) ? old : [...old, bad.id]);
      if (labelMissing) labelRef.current?.focus();
      return;
    }
    setShowIssues(false);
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
        key.current = newKey();
      router.refresh();
    } catch {
      setError("Se cortó la conexión. Podés reintentar: la misma operación no asigna unidades dos veces.");
    } finally {
      setBusy(false);
    }
  }

  const grouped = [...Map.groupBy(chosen, (c) => c.purchase.id).values()];

  const body = <div className="space-y-3">
      {!shipmentId && <label className="block text-sm font-semibold">Nombre del {noun}
        <input ref={labelRef} aria-invalid={showIssues && labelMissing} aria-describedby={showIssues && labelMissing ? `${prefix}-label-error` : undefined}
          className={`block min-h-11 w-full rounded-md border bg-white px-3 font-normal ${showIssues && labelMissing ? "border-vermilion ring-2 ring-vermilion/30" : "border-ink/40"}`} required minLength={2} maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} placeholder={miami ? "Ej.: Japón → Miami · caja 1" : "Ej.: Despacho 1 · Miami → Argentina"} />
        {showIssues && labelMissing && <span id={`${prefix}-label-error`} className="block text-xs font-normal text-vermilion">Falta el nombre del {noun}.</span>}
      </label>}
      <p className="text-sm text-ink/75">Elegí una compra entera, o abrila para poner cantidades.</p>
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
                className="min-h-11 min-w-0 flex-1 text-left text-sm" aria-label={`${expanded ? "Ocultar" : "Ver productos de"} ${p.purchaseName ? p.purchaseName + " · " : ""}${p.supplier}${p.reference ? ` · ${p.reference}` : ""}`}>
                <span aria-hidden>{expanded ? "▾" : "▸"} </span><b>{p.number ? `#${p.number} · ` : ""}{p.purchaseName && `${p.purchaseName} · `}{p.supplier}{p.reference && ` · ${p.reference}`}</b>
                <span className="block text-xs text-ink/75">{dateLabel.format(p.date)} · {p.pending ? `${p.pending} u. ${miami ? "sin enviar" : "para despachar"}` : p.items.some((i) => i.inTransitMiami) ? "Todavía viaja a Miami" : "Sin unidades para despachar"}{p.wholesaleOrders.length > 0 && ` · Para ${p.wholesaleOrders.map((o) => o.name ?? o.id).join(", ")}`}</span>
                {selected > 0 && <b className="block text-xs text-emerald">{selected} elegidas</b>}
              </button>
              <div className="flex shrink-0 gap-2">
                {selected < p.pending && <button type="button" onClick={() => selectAllPending(p)} className="min-h-11 rounded-md border border-emerald px-3 text-sm font-semibold text-emerald hover:bg-emerald hover:text-paper">Elegir todo</button>}
                {selected > 0 && <button type="button" onClick={() => clear(p)} className="min-h-11 px-2 text-sm underline">Limpiar</button>}
              </div>
            </div>
            {expanded && p.wholesaleOrders.length > 0 && (
              <div className="mt-2 rounded-md border-l-2 border-emerald bg-emerald/5 px-3 py-2 text-xs">
                <p className="font-semibold text-emerald">Pedidos mayoristas de esta compra</p>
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
            )}
            {expanded && <table id={`${prefix}-${p.id}`} className="mt-2 w-full text-sm">
              <thead><tr className="text-left text-xs text-ink/70"><th className="py-1 font-semibold">Producto</th><th className="py-1 text-right font-semibold">Cuántas viajan</th></tr></thead>
              <tbody className="divide-y divide-ink/10">
                {p.items.map((item) => {
                  const bad = invalid.includes(item);
                  return <tr key={item.itemId} className="align-middle">
                    <td className="py-2 pr-2">{item.title}
                      <span className="block text-xs text-ink/70">{item.pending} disponibles de {item.quantity}{item.inDispatches.length > 0 && ` · ${item.inDispatches.map((d) => `${d.quantity} en ${d.label} (${d.miami ? MIAMI_STATUS[d.status] ?? d.status : STATUS[d.status] ?? d.status})`).join(" · ")}`}</span>
                      {!miami && Boolean(item.inMiami) && <b className="block text-xs text-emerald">{item.inMiami} esperando en Miami</b>}
                      {!miami && Boolean(item.inTransitMiami) && <span className="block text-xs">{item.inTransitMiami} viajando a Miami: se despachan cuando lleguen</span>}</td>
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
      <div className={chosen.length ? "rounded-lg bg-paper-2 p-3 text-sm" : ""} aria-live="polite">
        {chosen.length > 0 && <>
          <p className="font-semibold">{total} unidades de {grouped.length} {grouped.length === 1 ? "compra" : "compras"}</p>
          <ul className="mt-1 space-y-1" data-testid="resumen-despacho">
            {grouped.map((rows) => <li key={rows[0].purchase.id}><b>{rows[0].purchase.number ? `#${rows[0].purchase.number} · ` : ""}{rows[0].purchase.purchaseName ?? rows[0].purchase.reference ?? rows[0].purchase.supplier}</b>
              <ul className="ml-4 list-disc">{rows.map((r) => <li key={r.item.itemId}>{r.quantity} × {r.item.title}{r.quantity < r.item.pending ? ` (quedan ${r.item.pending - r.quantity} pendientes)` : ""}</li>)}</ul>
            </li>)}
          </ul>
        </>}
      </div>
      {showIssues && issues.length > 0 && <div role="alert" className="rounded-lg border border-vermilion/40 bg-vermilion/5 p-3 text-sm" data-testid="despacho-faltantes">
        <p className="font-semibold text-vermilion">Antes de guardar, completá:</p>
        <ul className="ml-4 list-disc">{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
      </div>}
      {error && <p role="alert" className="text-sm text-vermilion">{error}</p>}
      <button type="button" disabled={busy} onClick={save} className="min-h-11 rounded-lg bg-emerald px-5 text-sm font-semibold text-paper disabled:opacity-50">{busy ? "Guardando…" : `${shipmentId ? `Sumar al ${noun}` : `Crear ${noun}`}${total ? ` (${total} u.)` : ""}`}</button>
    </div>;
  return shipmentId ? <details className="mt-3 border-t border-ink/10 pt-3">
    <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold underline underline-offset-4">Sumar productos de compras</summary>
    <div className="mt-2">{body}</div>
  </details> : body;
}
