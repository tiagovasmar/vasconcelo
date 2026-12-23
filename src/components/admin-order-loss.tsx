"use client";
import { MoneyField } from "@/components/money-field";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { dateToMs, newKey, parseMoney, todayYmd } from "./admin-form";
import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";

export function AdminOrderLoss({ endpoint, version, lines, paid, totalUsd, totalArs, suggestedCostUsd }: { endpoint: string; version: number; lines: Array<{ id: number; title: string; remaining: number; deliverable: number }>; paid: { USD: number; ARS: number }; totalUsd: number | null; totalArs: number | null; suggestedCostUsd: number | null }) {
  const router = useRouter(); const [quantities, setQuantities] = useState<Record<number, string>>(Object.fromEntries(lines.map((l) => [l.id, String(l.remaining)]))); const [costCurrency, setCostCurrency] = useState("USD"); const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const pending = useRef(false); const attempt = useRef({ signature: "", key: newKey() });
  const field = "min-h-11 w-full rounded border border-ink/30 bg-white px-3 text-base";
  const [usdCredit, setUsdCredit] = useState(String(paid.USD / 100));
  const [arsCredit, setArsCredit] = useState(String(paid.ARS / 100));
  const needsWarning = (parseMoney(usdCredit || "0") ?? 0) > paid.USD || (parseMoney(arsCredit || "0") ?? 0) > paid.ARS;
  return <details className="mt-5 rounded-xl border border-vermilion/30 bg-white p-4" data-testid="registrar-perdida">
    <summary className="cursor-pointer font-semibold text-vermilion">Registrar paquete mayorista perdido</summary>
    <p className="my-3 text-sm">Para una pérdida total dejá seleccionadas todas las unidades pendientes. Se conserva el historial: la venta esperada se da de baja, el costo irrecuperable se registra en el mes de la pérdida y la seña que indiques queda a favor del cliente. No se devuelve stock.</p>
    <form className="grid gap-3" onSubmit={async (event) => {
      event.preventDefault(); if (pending.current) return;
      const fields = new FormData(event.currentTarget); const value = (key: string) => String(fields.get(key) ?? "");
      const costMinor = parseMoney(value("cost"));
      const usd = parseMoney(value("usd") || "0"); const ars = parseMoney(value("ars") || "0"); const revenue = parseMoney(value("revenue")); const rate = parseMoney(value("rate"));
      if (costMinor === null || usd === null || ars === null || (value("revenue").trim() && revenue === null)) { setError("Revisá los importes; podés cargar 0 cuando no corresponde un costo o crédito."); return; }
      const override = usd > paid.USD || ars > paid.ARS;
      const selected = lines.map((l) => ({ lineId: l.id, quantity: Number(quantities[l.id] || 0) })).filter((l) => l.quantity > 0);
      if (!selected.length) { setError("Seleccioná al menos una unidad perdida."); return; }
      const body = { action: "loss", expectedVersion: version, lines: selected, occurredAt: dateToMs(value("date")), reason: value("reason"), reference: value("reference"), costCurrency, costMinor, ...(rate ? { exchangeRateMinor: rate } : {}), ...(revenue !== null ? { revenueAmountMinor: revenue } : {}), alreadyInArgentina: fields.get("arrived") === "on", credits: [{ currency: "USD", amountMinor: usd }, { currency: "ARS", amountMinor: ars }], allowCreditOverride: override };
      const signature = JSON.stringify(body); if (attempt.current.signature !== signature) attempt.current = { signature, key: newKey() };
      if (!window.confirm(`${override ? "ADVERTENCIA: el saldo supera lo cobrado o usa otra moneda. La diferencia se otorgará como crédito comercial, sin registrar dinero recibido. " : ""}¿Registrar la pérdida y guardar ${formatUSD(usd)} y ${formatARS(ars)} a favor del cliente?`)) return;
      pending.current = true; setBusy(true); setError("");
      try {
        const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, idempotencyKey: attempt.current.key }) });
        const result = await response.json(); if (!response.ok) { setError(result.error?.message ?? "No se pudo registrar la pérdida."); return; }
        router.refresh();
      } catch { setError("No se pudo confirmar el registro. Conservamos los datos para reintentar sin duplicarlo."); }
      finally { pending.current = false; setBusy(false); }
    }}><fieldset disabled={busy} className="grid gap-3">
      {lines.map((l) => <label key={l.id} className="flex items-center justify-between gap-3 text-sm"><span>{l.title} · Pendientes: {l.remaining}</span><input type="number" min="0" max={l.remaining} step="1" value={quantities[l.id]} onChange={(e) => setQuantities({ ...quantities, [l.id]: e.target.value })} aria-label={`Unidades perdidas de ${l.title}`} className={`${field} max-w-24`} /></label>)}
      <label className="grid gap-1 text-sm">Fecha real de la pérdida<input name="date" type="date" required defaultValue={todayYmd()} className={field} /></label>
      <label className="grid gap-1 text-sm">Motivo o constancia de la pérdida<textarea name="reason" required minLength={5} maxLength={500} className={`${field} py-2`} /></label>
      <label className="grid gap-1 text-sm">Guía o referencia (opcional)<input name="reference" maxLength={160} className={field} /></label>
      <label className="flex items-center gap-2 text-sm"><input name="arrived" type="checkbox" className="h-5 w-5" />Estas unidades ya habían llegado a Argentina</label>
      <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm">Moneda del costo perdido<select value={costCurrency} onChange={(e) => setCostCurrency(e.target.value)} className={field}><option>USD</option><option>ARS</option></select></label><label className="grid gap-1 text-sm">Costo real irrecuperable<MoneyField currency={costCurrency}><input key={costCurrency} name="cost" required inputMode="decimal" defaultValue={costCurrency === "USD" && suggestedCostUsd !== null ? String(suggestedCostUsd / 100) : "0"} className={field} /></MoneyField></label></div>
      <p className="text-xs text-ink/70">Incluí solo producto, envío, aduana o comisiones que efectivamente perdiste. El sugerido toma los costos cargados; revisalo si se perdió solo una parte. No se crea un segundo pago del gasto.</p>
      <label className="grid gap-1 text-sm">Cotización para el costo USD (ARS por USD, opcional)<MoneyField currency="ARS"><input name="rate" inputMode="decimal" className={field} placeholder="Si lo dejás vacío se usa la cotización histórica del pedido" /></MoneyField></label>
      <label className="grid gap-1 text-sm">Venta a dar de baja en {totalUsd !== null ? "USD" : "ARS"} (opcional)<MoneyField currency={totalUsd !== null ? "USD" : "ARS"}><input name="revenue" inputMode="decimal" className={field} placeholder="Vacío: se calcula por las unidades perdidas" /></MoneyField></label>
      <p className="text-xs">Acuerdo vigente: {totalUsd !== null ? formatUSD(totalUsd) : totalArs !== null ? formatARS(totalArs) : "Sin confirmar"}. Para pérdida total se da de baja todo el acuerdo.</p>
      <h3 className="mt-2 font-semibold">Conservar pagos como saldo a favor</h3>
      <p className="rounded bg-paper-2 p-3 text-sm" data-testid="saldo-perdida-disponible">Pagos disponibles: <b>{formatUSD(paid.USD)} y {formatARS(paid.ARS)}</b>. Se precargan como referencia; podés modificar el saldo que le otorgás.</p>
      <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm">Saldo a favor en USD<MoneyField currency="USD"><input name="usd" inputMode="decimal" value={usdCredit} onChange={(e) => setUsdCredit(e.target.value)} className={field} /></MoneyField></label><label className="grid gap-1 text-sm">Saldo a favor en ARS<MoneyField currency="ARS"><input name="ars" inputMode="decimal" value={arsCredit} onChange={(e) => setArsCredit(e.target.value)} className={field} /></MoneyField></label></div>
      {needsWarning && <p role="status" className="rounded border border-gold bg-gold/15 p-3 text-sm" data-testid="advertencia-saldo-adicional">El saldo supera lo cobrado o está en otra moneda. Podés continuar: se te pedirá confirmación y la diferencia quedará como crédito comercial, sin aumentar lo cobrado.</p>}
      <p className="text-xs">Podés otorgar un saldo mayor que la seña. No se registra un ingreso de dinero nuevo. Dejá 0 o vacío en la moneda que no quieras usar.</p>
      <button className="min-h-11 rounded bg-vermilion px-4 font-semibold text-white">{busy ? "Guardando…" : "Confirmar pérdida y saldo a favor"}</button>
    </fieldset>{error && <p role="alert" className="text-sm text-vermilion">{error}</p>}</form>
  </details>;
}
