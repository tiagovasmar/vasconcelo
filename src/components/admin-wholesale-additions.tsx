"use client";

import { MoneyField } from "@/components/money-field";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { dateToMs, newKey, parseMoney, todayYmd } from "./admin-form";
import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";

type Product = { id: string; title: string; sku: string; stock?: number; storeUsd?: number | null };
type Line = { productId: string; quantity: string; price: string };
/** Suma productos al pedido: por encargo (viajan con el resto) o, con `source="stock"`, de lo que ya hay en Argentina (se descuenta al confirmar). */
export function AdminWholesaleAdditions({ endpoint, version, products, blocked, agreedUsd, agreedArs, needsRate, source = "encargo" }: {
  endpoint: string; version: number; products: Product[]; blocked: string | null; agreedUsd: number | null; agreedArs: number | null; needsRate: boolean; source?: "encargo" | "stock";
}) {
  const router = useRouter();
  const own = source === "stock";
  const stockOf = (id: string) => products.find((p) => p.id === id)?.stock ?? 0;
  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const pending = useRef(false);
  const operation = useRef({ content: "", key: newKey() });
  const total = lines.reduce((n, l) => n + (parseMoney(l.price) ?? 0) * Number(l.quantity || 0), 0);
  const change = (index: number, patch: Partial<Line>) => setLines((old) => old.map((l, i) => i === index ? { ...l, ...patch } : l));
  const intro = own
    ? "Lo que ya tenés en Argentina. Al confirmar se descuenta de tu stock y se suma al total del pedido, en cualquier etapa. Si después lo quitás o cancelás el pedido, vuelve al stock."
    : "Disponible hasta que salga el primer paquete hacia Argentina. Los productos nuevos quedan identificados con su fecha y se suman al importe acordado; los pagos anteriores se conservan.";
  const Box = own ? "details" : "section";
  return <Box className={own ? "mt-4 rounded-xl border-2 border-emerald/40 bg-white" : "mt-6 rounded-xl border border-ink/15 bg-white p-4 sm:p-5"} data-testid={own ? "agregar-stock-mayorista" : "ampliar-mayorista"}>
    {own ? <summary className="flex min-h-12 cursor-pointer items-center px-4 text-base font-bold">📦 Agregar productos de tu stock</summary> : <h2 className="text-base font-semibold">Agregar productos al pedido</h2>}
    <div className={own ? "border-t border-ink/10 p-4" : undefined}>
    <p className="mt-1 text-sm text-ink/75">{intro}</p>
    {blocked ? <p className="mt-3 text-sm">{blocked}</p> : <form className="mt-3 grid gap-3" onSubmit={async (event) => {
      event.preventDefault();
      if (pending.current) return;
      const data = new FormData(event.currentTarget);
      const payload = { lines: lines.map((l) => ({ productId: l.productId, quantity: Number(l.quantity), unitUsdMinor: parseMoney(l.price) })), reason: String(data.get("reason") ?? ""), occurredAt: dateToMs(String(data.get("date"))), ...(needsRate ? { rateMinor: parseMoney(String(data.get("rate"))) } : {}) };
      if (!payload.lines.length || payload.lines.some((l) => !l.unitUsdMinor || !Number.isInteger(l.quantity) || l.quantity < 1)) { setMessage("Agregá productos con cantidad y precio válidos."); return; }
      const short = own ? payload.lines.find((l) => l.quantity > stockOf(l.productId)) : undefined;
      if (short) { setMessage(`De «${products.find((p) => p.id === short.productId)?.title}» tenés ${stockOf(short.productId)} en stock.`); return; }
      const content = JSON.stringify(payload);
      if (operation.current.content !== content) operation.current = { content, key: newKey() };
      if (!window.confirm(`¿Agregar estos productos por ${formatUSD(total)}? Se actualizará el saldo del pedido.${own ? " Las unidades se descuentan de tu stock ahora." : ""}`)) return;
      pending.current = true; setBusy(true); setMessage("");
      try {
        const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "wholesale_add_products", source, ...payload, expectedVersion: version, idempotencyKey: operation.current.key }) });
        const result = await res.json().catch(() => ({}));
        if (!res.ok) { setMessage(result?.error?.message ?? "No se pudo guardar el agregado."); return; }
        setMessage(own ? "Productos agregados y descontados de tu stock." : "Productos agregados. Se actualizaron el total y el saldo del pedido."); setLines([]); operation.current = { content: "", key: newKey() }; router.refresh();
      } catch { setMessage("No se pudo confirmar la operación. Conservamos los datos para reintentar sin duplicar."); }
      finally { pending.current = false; setBusy(false); }
    }}>
      <label className="grid gap-1 text-sm">Buscar producto por nombre o código
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} className="min-h-11 rounded border border-ink/30 p-2" />
      </label>
      {search.trim().length >= 2 && <ul className="max-h-56 overflow-y-auto rounded border border-ink/20">{products.filter((p) => `${p.title} ${p.sku}`.toLowerCase().includes(search.trim().toLowerCase()) && !lines.some((l) => l.productId === p.id)).slice(0, 30).map((p) => <li key={p.id}><button type="button" disabled={busy} className="w-full p-2 text-left text-sm hover:bg-paper-2" onClick={() => { setLines((old) => [...old, { productId: p.id, quantity: "1", price: "" }]); setSearch(""); }}>{p.title} · {p.sku}{own && <b> · {p.stock} en stock</b>}</button></li>)}</ul>}
      {own && !products.length && <p className="text-sm">No tenés productos con stock cargado.</p>}
      {lines.map((l, index) => <fieldset key={l.productId} className="grid gap-2 rounded border border-ink/20 p-3 sm:grid-cols-3"><legend className="text-sm font-semibold">{products.find((p) => p.id === l.productId)?.title}</legend>
        <label className="grid content-start gap-1 text-sm">Cantidad{own && ` (hay ${stockOf(l.productId)})`}<input required type="number" min="1" max={own ? stockOf(l.productId) : 999} step="1" value={l.quantity} disabled={busy} onChange={(e) => change(index, { quantity: e.target.value })} className="min-h-11 rounded border p-2" /></label>
        <label className="grid gap-1 text-sm">Precio unitario en USD<MoneyField currency="USD"><input required inputMode="decimal" value={l.price} disabled={busy} onChange={(e) => change(index, { price: e.target.value })} className="min-h-11 rounded border p-2" /></MoneyField>
          {own && products.find((p) => p.id === l.productId)?.storeUsd ? <span className="text-xs text-ink/75">En la tienda: {formatUSD(products.find((p) => p.id === l.productId)!.storeUsd!)}</span> : null}</label>
        <button type="button" disabled={busy} onClick={() => setLines((old) => old.filter((_, i) => i !== index))} className="text-sm underline">Quitar del agregado</button>
      </fieldset>)}
      <label className="grid gap-1 text-sm">Fecha real del agregado<input name="date" required type="date" defaultValue={todayYmd()} className="min-h-11 rounded border p-2" /></label>
      <label className="grid gap-1 text-sm">Motivo o referencia<input name="reason" required minLength={3} maxLength={400} defaultValue={own ? "El cliente sumó productos del stock" : undefined} placeholder="El cliente sumó productos antes del despacho" className="min-h-11 rounded border p-2" /></label>
      {needsRate && <label className="grid gap-1 text-sm">Cotización acordada: pesos por dólar<MoneyField currency="ARS"><input name="rate" required inputMode="decimal" className="min-h-11 rounded border p-2" /></MoneyField></label>}
      <p className="text-sm font-semibold">Importe adicional: {formatUSD(total)}{agreedUsd !== null ? ` · Nuevo total acordado: ${formatUSD(agreedUsd + total)}` : agreedArs !== null ? ` · Se sumará al total acordado de ${formatARS(agreedArs)} usando la cotización guardada del pedido.` : " · El total final sigue pendiente de confirmación."}</p>
      <button disabled={busy || !lines.length} className="min-h-11 rounded bg-ink px-4 py-2 font-semibold text-white disabled:opacity-50">{busy ? "Guardando…" : "Confirmar agregado"}</button>
      {message && <p role="status" className="text-sm">{message}</p>}
    </form>}
    </div>
  </Box>;
}
