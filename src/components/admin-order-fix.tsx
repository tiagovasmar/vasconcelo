"use client";

import { MoneyField } from "@/components/money-field";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { newKey, parseMoney } from "./admin-form";
import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";

type Product = { id: string; title: string; sku: string };
export type FixLine = { fromStock?: boolean; lineId: number; productId: string; title: string; sku: string; quantity: number; unit: number | null; min: number; removable: boolean; reasons: string[] };
type Row = { quantity: string; price: string };
type Added = { productId: string; quantity: string; price: string };

const toInput = (minor: number | null) => minor === null ? "" : String(minor / 100);
const saved = (l: FixLine): Row => ({ quantity: String(l.quantity), price: toInput(l.unit) });

/**
 * «Corregir productos del pedido»: cambiar cantidades o precios, quitar productos y sumar los que faltaron, en cualquier etapa.
 * El servidor valida los mínimos (entregadas, asignadas desde compras que no se marcaron como faltantes) y recalcula el total; esta vista solo arma la propuesta.
 */
export function AdminOrderFix({ endpoint, version, currency, agreed, lines, products, blocked }: {
  endpoint: string; version: number; currency: "USD" | "ARS"; agreed: number | null; lines: FixLine[]; products: Product[]; blocked: string | null;
}) {
  const router = useRouter();
  const money = (n: number) => currency === "USD" ? formatUSD(n) : formatARS(n);
  const initial = () => Object.fromEntries(lines.map((l) => [l.lineId, saved(l)])) as Record<number, Row>;
  const [rows, setRows] = useState<Record<number, Row>>(initial);
  const [added, setAdded] = useState<Added[]>([]);
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState<"calcular" | "mantener" | "fijar">("calcular");
  const [manual, setManual] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const operation = useRef({ content: "", key: newKey() });
  // Después de guardar (o de un cambio en otra pestaña) llegan renglones nuevos: se vuelve a partir de lo guardado.
  const [seenVersion, setSeenVersion] = useState(version);
  if (seenVersion !== version) { setSeenVersion(version); setRows(initial()); }

  const edits = lines.flatMap((l) => {
    const r = rows[l.lineId] ?? saved(l);
    const quantity = Number(r.quantity);
    const unit = r.price.trim() === "" ? null : parseMoney(r.price);
    if (quantity === l.quantity && unit === l.unit) return [];
    return [{ line: l, quantity, unit }];
  });
  const adds = added.map((a) => ({ productId: a.productId, quantity: Number(a.quantity), unit: a.price.trim() === "" ? null : parseMoney(a.price) }));
  const unpriced = edits.some((e) => (e.unit === null && e.quantity > 0) || (e.line.unit === null && e.line.quantity > 0)) || adds.some((a) => a.unit === null);
  const delta = edits.reduce((n, e) => n + e.quantity * (e.unit ?? 0) - e.line.quantity * (e.line.unit ?? 0), 0) + adds.reduce((n, a) => n + a.quantity * (a.unit ?? 0), 0);
  const nothing = !edits.length && !adds.length && mode !== "fijar";
  const nextTotal = mode === "fijar" ? parseMoney(manual) : mode === "mantener" || agreed === null ? agreed : unpriced ? null : agreed + delta;

  async function submit() {
    const invalid = edits.find((e) => !Number.isInteger(e.quantity) || e.quantity < 0 || Number.isNaN(e.unit as number)) ?? null;
    if (invalid) { setMessage({ error: true, text: `Revisá la cantidad y el precio de «${invalid.line.title}».` }); return; }
    const low = edits.find((e) => e.quantity < e.line.min);
    if (low) { setMessage({ error: true, text: `«${low.line.title}» no puede quedar en menos de ${low.line.min} (${low.line.reasons.join(", ")}).` }); return; }
    if (adds.some((a) => !Number.isInteger(a.quantity) || a.quantity < 1)) { setMessage({ error: true, text: "Los productos agregados necesitan una cantidad de 1 o más." }); return; }
    if (mode === "calcular" && unpriced) { setMessage({ error: true, text: "Hay productos sin precio: elegí «Dejar el total como está» o fijá el total nuevo." }); return; }
    if (mode === "fijar" && parseMoney(manual) === null) { setMessage({ error: true, text: "Escribí el total nuevo." }); return; }
    const payload = {
      reason: reason.trim(),
      lines: edits.map((e) => ({ lineId: e.line.lineId, quantity: e.quantity, unitPrice: e.unit })),
      add: adds.map((a) => ({ productId: a.productId, quantity: a.quantity, unitPrice: a.unit })),
      total: mode === "fijar" ? { mode, amount: parseMoney(manual) } : { mode },
    };
    const content = JSON.stringify(payload);
    if (operation.current.content !== content) operation.current = { content, key: newKey() };
    const summary = [...edits.map((e) => e.quantity === 0 ? `Quitar ${e.line.title}` : `${e.line.title}: ${e.line.quantity} → ${e.quantity}`), ...added.map((a) => `Agregar ${a.quantity} × ${products.find((p) => p.id === a.productId)?.title}`)];
    if (!window.confirm(`¿Guardar la corrección?\n\n${summary.join("\n")}\n\nTotal acordado: ${agreed === null ? "a confirmar" : money(agreed)} → ${nextTotal === null ? "a confirmar" : money(nextTotal)}`)) return;
    setBusy(true); setMessage(null);
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "fix_lines", version, idempotencyKey: operation.current.key, ...payload }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setMessage({ error: true, text: data?.error?.message ?? "No se pudo guardar la corrección." }); return; }
      setMessage({ error: false, text: "Corrección guardada. Se actualizaron los productos y el total del pedido." });
      setAdded([]); setReason(""); setMode("calcular"); setManual(""); operation.current = { content: "", key: newKey() };
      router.refresh();
    } catch {
      setMessage({ error: true, text: "Se cortó la conexión. Podés reintentar sin duplicar." });
    } finally { setBusy(false); }
  }

  const input = "min-h-11 w-full rounded border border-ink/30 bg-white p-2";
  return <details className="mt-4 rounded-xl border-2 border-ink/20 bg-white" data-testid="corregir-pedido" onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) setRows(initial()); }}>
    <summary className="flex min-h-12 cursor-pointer items-center px-4 text-base font-bold">✏️ Corregir productos del pedido</summary>
    <div className="grid gap-4 border-t border-ink/10 p-4">
      <p className="text-sm text-ink/75">Para cuando algo no llegó, faltó o se cargó mal: cambiá cantidades o precios, quitá productos (cantidad 0) o agregá los que faltan. Los pagos se conservan y la corrección queda en el historial. No avisa al cliente. Solo lo agregado de tu stock mueve stock: si bajás la cantidad o lo quitás, vuelve.</p>
      {blocked ? <p className="rounded-lg bg-gold/20 p-3 text-sm font-semibold">{blocked}</p> : <>
        <ul className="grid gap-3">
          {lines.map((l) => {
            const r = rows[l.lineId] ?? saved(l);
            const changed = edits.some((e) => e.line.lineId === l.lineId);
            const removing = Number(r.quantity) === 0;
            return <li key={l.lineId} className={`grid gap-2 rounded-lg border p-3 sm:grid-cols-[minmax(0,1fr)_7rem_9rem_auto] sm:items-end ${removing ? "border-vermilion/50 bg-vermilion/5" : changed ? "border-emerald bg-emerald/5" : "border-ink/15"}`} data-testid="corregir-linea">
              <div className="min-w-0 text-sm">
                <p className={`font-semibold ${removing ? "line-through" : ""}`}>{l.title}</p>
                <p className="text-xs text-ink/70">{l.sku} · {l.fromStock ? "de tu stock · " : ""}hoy {l.quantity} u.{l.unit !== null ? ` a ${money(l.unit)}` : " · sin precio"}</p>
                {l.min > 0 && <p className="text-xs font-semibold text-ink/80">Mínimo {l.min}: {l.reasons.join(", ")}.</p>}
              </div>
              <label className="grid gap-1 text-xs font-semibold">Cantidad
                <input type="number" min={l.min} max={999} step={1} value={r.quantity} disabled={busy} data-testid="corregir-cantidad"
                  onChange={(e) => setRows((old) => ({ ...old, [l.lineId]: { ...(old[l.lineId] ?? saved(l)), quantity: e.target.value } }))} className={input} />
              </label>
              <label className="grid gap-1 text-xs font-semibold">Precio unitario ({currency === "USD" ? "USD" : "$"})
                <MoneyField currency={currency}><input inputMode="decimal" value={r.price} disabled={busy} placeholder="Sin precio"
                  onChange={(e) => setRows((old) => ({ ...old, [l.lineId]: { ...(old[l.lineId] ?? saved(l)), price: e.target.value } }))} className={input} /></MoneyField>
              </label>
              <div className="flex gap-2 text-sm">
                {l.min === 0 && l.removable && !removing && <button type="button" disabled={busy} className="min-h-11 px-1 underline" onClick={() => setRows((old) => ({ ...old, [l.lineId]: { ...(old[l.lineId] ?? saved(l)), quantity: "0" } }))}>Quitar</button>}
                {changed && <button type="button" disabled={busy} className="min-h-11 px-1 underline" onClick={() => setRows((old) => ({ ...old, [l.lineId]: saved(l) }))}>Deshacer</button>}
              </div>
            </li>;
          })}
        </ul>

        <div className="grid gap-2">
          <label className="grid gap-1 text-sm font-semibold">Agregar un producto que faltó
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nombre o código" className={input} data-testid="corregir-buscar" />
          </label>
          {search.trim().length >= 2 && <ul className="max-h-56 overflow-y-auto rounded border border-ink/20" data-testid="corregir-resultados">
            {products.filter((p) => `${p.title} ${p.sku}`.toLowerCase().includes(search.trim().toLowerCase()) && !added.some((a) => a.productId === p.id) && !lines.some((l) => l.productId === p.id && !l.fromStock)).slice(0, 30)
              .map((p) => <li key={p.id}><button type="button" disabled={busy} className="w-full p-2 text-left text-sm hover:bg-paper-2" onClick={() => { setAdded((old) => [...old, { productId: p.id, quantity: "1", price: "" }]); setSearch(""); }}>{p.title} · {p.sku}</button></li>)}
          </ul>}
          {added.map((a, index) => <fieldset key={a.productId} className="grid gap-2 rounded-lg border border-emerald bg-emerald/5 p-3 sm:grid-cols-[minmax(0,1fr)_7rem_9rem_auto] sm:items-end" data-testid="corregir-agregado">
            <legend className="sr-only">Producto agregado</legend>
            <p className="text-sm font-semibold">+ {products.find((p) => p.id === a.productId)?.title}</p>
            <label className="grid gap-1 text-xs font-semibold">Cantidad<input type="number" min={1} max={999} value={a.quantity} disabled={busy} onChange={(e) => setAdded((old) => old.map((x, i) => i === index ? { ...x, quantity: e.target.value } : x))} className={input} /></label>
            <label className="grid gap-1 text-xs font-semibold">Precio unitario ({currency === "USD" ? "USD" : "$"})<MoneyField currency={currency}><input inputMode="decimal" value={a.price} disabled={busy} placeholder="Sin precio" onChange={(e) => setAdded((old) => old.map((x, i) => i === index ? { ...x, price: e.target.value } : x))} className={input} /></MoneyField></label>
            <button type="button" disabled={busy} className="min-h-11 px-1 text-sm underline" onClick={() => setAdded((old) => old.filter((_, i) => i !== index))}>Sacar</button>
          </fieldset>)}
        </div>

        <fieldset className="grid gap-2 rounded-lg bg-paper-2 p-3 text-sm">
          <legend className="px-1 font-semibold">Total acordado {agreed === null ? "(a confirmar)" : `(hoy ${money(agreed)})`}</legend>
          <label className="flex items-center gap-2"><input type="radio" name="fix-total" checked={mode === "calcular"} onChange={() => setMode("calcular")} disabled={busy} className="size-5" />
            Recalcular con la diferencia{!unpriced && agreed !== null && (edits.length || adds.length) ? `: ${delta >= 0 ? "+" : "−"}${money(Math.abs(delta))} → ${money(agreed + delta)}` : ""}</label>
          <label className="flex items-center gap-2"><input type="radio" name="fix-total" checked={mode === "mantener"} onChange={() => setMode("mantener")} disabled={busy} className="size-5" />Dejar el total como está</label>
          <label className="flex flex-wrap items-center gap-2"><input type="radio" name="fix-total" checked={mode === "fijar"} onChange={() => setMode("fijar")} disabled={busy} className="size-5" />Fijar el total nuevo
            {mode === "fijar" && <MoneyField currency={currency}><input inputMode="decimal" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="0" className="min-h-11 w-40 rounded border border-ink/30 bg-white p-2" aria-label="Total nuevo" /></MoneyField>}</label>
          {mode === "calcular" && unpriced && <p className="text-xs font-semibold text-vermilion">Hay productos sin precio: para recalcular cargá el precio, o elegí otra opción.</p>}
          {nextTotal !== null && agreed !== null && nextTotal < agreed && <p className="text-xs text-ink/75">Si lo cobrado supera el total nuevo, la diferencia queda como excedente del cliente (no se devuelve sola).</p>}
        </fieldset>

        <label className="grid gap-1 text-sm font-semibold">Motivo
          <input value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={400} placeholder="No llegaron 2 cajas de Aura Seeker" className={input} data-testid="corregir-motivo" />
        </label>
        <button type="button" disabled={busy || nothing || reason.trim().length < 3} onClick={() => void submit()} data-testid="corregir-guardar"
          className="min-h-12 rounded-md bg-ink px-4 font-semibold text-paper disabled:opacity-50">{busy ? "Guardando…" : "Guardar corrección"}</button>
      </>}
      {message && <p role={message.error ? "alert" : "status"} className={`text-sm font-semibold ${message.error ? "text-vermilion" : "text-emerald"}`}>{message.text}</p>}
    </div>
  </details>;
}
