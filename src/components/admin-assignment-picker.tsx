"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useMemo, useRef, useState } from "react";
import { newKey } from "@/components/admin-form";
import { ageLabel, arDate, searchCandidates, suggestedQuantity, type AssignCandidate } from "@/features/importaciones/assignment-candidates";
import { quoteAmount } from "@/lib/taobao-quote";
import { formatARS } from "@/lib/format";

export type PickerCandidate = AssignCandidate & {
  label: string; currency: string; unitPriceOriginalMinor: number; finalUnitCostMinor: number | null;
  assigned: number; assignedHere: number; shipping: string; image: string | null;
};

const unitPrice = (currency: string, minor: number) => currency === "ARS" ? formatARS(minor) : currency === "USD"
  ? `US$${new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(minor / 100)}`
  : quoteAmount(minor, currency === "JPY" ? "JPY" : "RMB");
const btn = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-base font-semibold disabled:cursor-not-allowed disabled:opacity-40";

/**
 * Elegir de qué compra salen las unidades de una línea, pensado primero para el celular: compras recientes (10 días) arriba, la más nueva primero,
 * las anteriores detrás de un botón y un buscador que recorre todas. Asignar es explícito (botón «Asignar»); el servidor vuelve a validar lo disponible.
 */
export function AdminAssignmentPicker({ endpoint, lineId, lineTitle, room, candidates, recentIds, olderCount, fallback, proposal, now, confirmText }: {
  endpoint: string; lineId: number; lineTitle: string; room: number; candidates: PickerCandidate[]; recentIds: number[]; olderCount: number; fallback: boolean;
  proposal: { itemId: number; quantity: number } | null; now: number; confirmText?: string;
}) {
  const [showOlder, setShowOlder] = useState(false);
  const [query, setQuery] = useState("");
  const searchId = useId();
  const recent = useMemo(() => candidates.filter((c) => recentIds.includes(c.itemId)), [candidates, recentIds]);
  const older = useMemo(() => candidates.filter((c) => !recentIds.includes(c.itemId)), [candidates, recentIds]);
  const results = useMemo(() => searchCandidates(candidates, query), [candidates, query]);
  const searching = query.trim().length > 0;
  return (
    <div className="mt-3" data-testid="elegir-compra">
      <p className="text-sm font-semibold">Asignar unidades de una compra <span className="font-normal text-ink/75">· faltan {room}</span></p>
      {candidates.length > 1 && <div className="mt-2">
        <label htmlFor={searchId} className="sr-only">Buscar compra</label>
        <input id={searchId} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar compra: #24, nombre, proveedor o referencia"
          className="block min-h-11 w-full rounded-md border border-ink/40 bg-white px-3 text-base outline-none focus:border-emerald focus:ring-2 focus:ring-emerald/30" data-testid="buscar-compra" />
      </div>}
      {searching ? <div className="mt-2 space-y-2" data-testid="resultados-compra">
        <p className="text-xs text-ink/75">{results.length ? `${results.length} ${results.length === 1 ? "compra coincide" : "compras coinciden"} (entre todas, también las anteriores).` : `Ninguna compra con unidades libres de «${lineTitle}» coincide con «${query.trim()}».`}</p>
        {results.map((c) => <PurchaseCard key={c.itemId} c={c} endpoint={endpoint} lineId={lineId} lineTitle={lineTitle} room={room} now={now} confirmText={confirmText} />)}
      </div> : <>
        {fallback && <p className="mt-2 text-xs text-ink/75">No hay compras de los últimos 10 días con unidades libres: te mostramos la más reciente.</p>}
        <div className="mt-2 space-y-2" data-testid="compras-recientes">
          {recent.map((c) => <PurchaseCard key={c.itemId} c={c} endpoint={endpoint} lineId={lineId} lineTitle={lineTitle} room={room} now={now} confirmText={confirmText}
            proposed={proposal?.itemId === c.itemId ? proposal.quantity : undefined} />)}
        </div>
        {olderCount > 0 && <button type="button" onClick={() => setShowOlder((v) => !v)} aria-expanded={showOlder}
          className="mt-2 min-h-11 w-full rounded-lg border border-ink/30 px-4 text-sm font-semibold hover:bg-paper-2 sm:w-auto" data-testid="ver-anteriores">
          {showOlder ? "Mostrar solo compras recientes" : `Ver compras anteriores (${olderCount})`}
        </button>}
        {showOlder && <div className="mt-2 space-y-2" data-testid="compras-anteriores">
          {older.map((c) => <PurchaseCard key={c.itemId} c={c} endpoint={endpoint} lineId={lineId} lineTitle={lineTitle} room={room} now={now} confirmText={confirmText}
            proposed={proposal?.itemId === c.itemId ? proposal.quantity : undefined} />)}
        </div>}
      </>}
    </div>
  );
}

function PurchaseCard({ c, endpoint, lineId, lineTitle, room, now, confirmText, proposed }: {
  c: PickerCandidate; lineTitle: string; endpoint: string; lineId: number; room: number; now: number; confirmText?: string; proposed?: number;
}) {
  const router = useRouter();
  const max = Math.min(room, c.free);
  // Al asignar desde otra compra, router.refresh() conserva el estado local aunque falten menos unidades.
  const [chosenQty, setQty] = useState<number | null>(null);
  const qty = Math.min(max, chosenQty ?? proposed ?? suggestedQuantity(room, c.free));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const key = useRef(newKey());
  const heading = `#${c.number} · ${c.supplier}${c.name ? ` — ${c.name}` : c.reference ? ` · ${c.reference}` : ""}`;
  async function assign() {
    if (busy || qty < 1 || qty > max) return;
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "assign_purchase", orderLineId: lineId, itemId: c.itemId, quantity: qty, idempotencyKey: key.current }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setMsg({ ok: false, text: data?.error?.message ?? "No se pudo asignar. Intentá de nuevo." }); return; }
      setMsg({ ok: true, text: data?.replayed ? "Ya estaba asignado: no se duplicó." : `Asignadas ${qty} u.` });
      key.current = newKey();
      router.refresh();
    } catch {
      setMsg({ ok: false, text: "No hay conexión con el servidor. No se asignó nada: reintentá." });
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className={`rounded-lg border p-3 ${proposed ? "border-emerald bg-emerald/5" : "border-ink/15 bg-white"}`} data-testid="compra-candidata" data-item={c.itemId}>
      <div className="flex gap-3">
        {c.image
          // eslint-disable-next-line @next/next/no-img-element -- miniatura chica del catálogo, sin optimizador
          ? <img src={c.image} alt="" width={48} height={48} className="size-12 shrink-0 rounded-md border border-ink/10 bg-paper-2 object-contain p-0.5" loading="lazy" />
          : <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-md border border-ink/10 bg-paper-2 text-xs font-semibold text-ink/60">#{c.number}</span>}
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold leading-snug"><Link href={`/admin/compras/${c.purchaseId}`} className="hover:underline">{heading}</Link></p>
          {c.name && c.reference && <p className="text-xs text-ink/70">{c.reference}</p>}
          <p className="text-xs text-ink/75">{arDate(c.effectiveAt)} · {ageLabel(c.effectiveAt, now)}</p>
          <p className="mt-0.5">{lineTitle} · <b>{c.free} disponibles</b> de {c.quantity}{c.assignedHere > 0 && ` · ${c.assignedHere} ya en este pedido`}{c.assigned - c.assignedHere > 0 && ` · ${c.assigned - c.assignedHere} asignadas a otros`}</p>
          <p className="text-xs text-ink/75">Costo unitario {unitPrice(c.currency, c.unitPriceOriginalMinor)}{c.currency !== "ARS" && c.finalUnitCostMinor !== null && ` (${formatARS(c.finalUnitCostMinor)} puesto)`} · {c.shipping}</p>
        </div>
      </div>
      {proposed && <p className="mt-2 text-xs font-semibold text-emerald">Propuesta: es la única compra con unidades libres. Revisá la cantidad y tocá «Asignar».</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center rounded-lg border border-ink/30" role="group" aria-label="Unidades a asignar">
          <button type="button" className={btn} onClick={() => setQty(Math.max(1, qty - 1))} disabled={qty <= 1 || busy} aria-label="Una unidad menos">−</button>
          <span className="min-w-8 text-center font-semibold tabular-nums" aria-live="polite" data-testid="cantidad">{qty}</span>
          <button type="button" className={btn} onClick={() => setQty(Math.min(max, qty + 1))} disabled={qty >= max || busy} aria-label="Una unidad más">+</button>
        </div>
        <button type="button" onClick={assign} disabled={busy || max < 1} className="min-h-11 flex-1 rounded-lg bg-ink px-5 text-sm font-semibold text-paper hover:bg-emerald disabled:opacity-50 sm:flex-none" data-testid="asignar">
          {busy ? "Asignando…" : "Asignar"}
        </button>
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-1 text-sm font-semibold ${msg.ok ? "text-emerald" : "text-vermilion"}`}>{msg.text}</p>}
    </article>
  );
}
