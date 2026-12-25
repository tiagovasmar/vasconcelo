"use client";

import { useEffect, useMemo, useState } from "react";
import { MoneyField } from "@/components/money-field";
import { AdminOrderProductPhoto } from "@/components/admin-order-product-photo";
import { estimateCost, PARTS, type EstimateBasis, type EstimatePart, type EstimateSample } from "@/features/costos/estimador";
import type { EstimateProduct } from "@/features/costos/estimador-datos";
import { suggestedPrice } from "@/features/singles/modelo";
import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";
import { parseMoney } from "@/lib/money-input";

const LABEL: Record<EstimatePart, string> = { commission: "Comisión de compra", freight: "Envío", customs: "Impuestos", other: "Otros gastos" };
const BASIS: Record<EstimateBasis, string> = { mismo: "lo que ya pagaste por este producto", parecidos: "productos del mismo tipo e idioma", idioma: "productos del mismo idioma", todos: "todas tus compras" };
const input = "block min-h-11 w-full rounded-md border border-ink/40 bg-white px-3 text-base";
const normal = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Calculadora: producto de la tienda + precio de compra → comisión, envío, impuestos y costo final aproximados. No guarda nada. */
export function CostEstimator({ products, samples, rate10k }: { products: EstimateProduct[]; samples: EstimateSample[]; rate10k: number | null }) {
  const [query, setQuery] = useState("");
  const [id, setId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [rates, setRates] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const product = products.find((p) => p.id === id) ?? null;
  const foreign = currency === "RMB" || currency === "JPY";
  const wanted = foreign && rates[currency] === undefined && !failed;

  useEffect(() => {
    if (!wanted) return;
    let live = true;
    fetch("/api/admin/proveedores/cotizacion-rmb?compras=1", { method: "POST" }).then((r) => r.ok ? r.json() : Promise.reject()).then((d) => {
      if (!live) return;
      const text = (q: { rate: number } | null) => q ? String(q.rate / 10_000).replace(".", ",") : "";
      setRates((old) => ({ RMB: text(d.rmb), JPY: text(d.jpy), ...old }));
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [wanted]);

  const found = useMemo(() => {
    const terms = normal(query).split(/\s+/).filter(Boolean);
    return terms.length ? products.filter((p) => terms.every((t) => normal(p.title).includes(t))).slice(0, 12) : [];
  }, [query, products]);
  const minor = parseMoney(amount);
  const perUsd = foreign ? Number((rates[currency] ?? "").replace(",", ".")) : currency === "ARS" ? (rate10k ?? 0) / 10_000 : 1;
  const goods = minor && perUsd > 0 ? minor / perUsd : null;
  const result = product && goods ? estimateCost({ productId: product.id, kind: product.kind, language: product.language, size: product.size }, goods, samples) : null;
  const both = (usd: number) => <><b className="tabular-nums">{formatUSD(Math.round(usd))}</b>{rate10k && <span className="block text-xs text-ink/70 tabular-nums">{formatARS(Math.round(usd * rate10k / 10_000))}</span>}</>;
  const suggested = result && !result.missing.length ? suggestedPrice(Math.round(result.total)) : null;

  return <section aria-labelledby="calculadora-costo" className="mt-4 border border-ink/20 bg-white p-4" data-testid="calculadora-costo">
    <h2 id="calculadora-costo" className="text-lg font-semibold">Calcular cuánto me va a costar</h2>
    <p className="text-sm text-ink/75">Elegí el producto y poné a cuánto lo comprás. El resto se estima con lo que ya pagaste por otros.</p>
    <div className="mt-3 grid gap-4 lg:grid-cols-2">
      <div className="space-y-3">
        {product ? <div className="flex items-center gap-3 border border-ink/15 p-2"><AdminOrderProductPhoto src={product.image ?? undefined} title={product.title} /><b className="min-w-0 flex-1 leading-snug">{product.title}</b>
          <button type="button" className="min-h-11 px-2 text-sm font-semibold underline" onClick={() => { setId(null); setQuery(""); }}>Cambiar</button></div>
          : <div><label className="text-sm font-semibold">Producto de la tienda<input type="search" className={input} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ej.: slim" /></label>
            {found.length > 0 && <ul className="mt-1 max-h-64 overflow-y-auto border border-ink/20">{found.map((p) => <li key={p.id}><button type="button" className="flex min-h-11 w-full items-center gap-2 px-2 py-1 text-left text-sm hover:bg-paper-2" onClick={() => setId(p.id)}><AdminOrderProductPhoto src={p.image ?? undefined} title={p.title} size={36} />{p.title}</button></li>)}</ul>}
            {query.trim() && !found.length && <p className="mt-1 text-sm">No hay productos con ese nombre.</p>}</div>}
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm font-semibold">Precio de compra c/u<MoneyField currency={currency}><input inputMode="decimal" className={input} value={amount} onChange={(e) => setAmount(e.target.value)} /></MoneyField></label>
          <label className="text-sm font-semibold">Moneda<select className={input} value={currency} onChange={(e) => { setCurrency(e.target.value); setFailed(false); }}><option value="USD">Dólares</option><option value="RMB">Yuanes</option><option value="JPY">Yenes</option><option value="ARS">Pesos</option></select></label>
        </div>
        {foreign && <label className="block text-sm font-semibold">{currency === "RMB" ? "Yuanes" : "Yenes"} por dólar<input inputMode="decimal" className={input} value={rates[currency] ?? ""} onChange={(e) => setRates((r) => ({ ...r, [currency]: e.target.value }))} />
          <span className="font-normal text-ink/75">{failed ? "No pudimos traer la referencia de hoy: escribila." : "Referencia de hoy. Poné la de tu agente si es otra."}</span></label>}
        {currency === "ARS" && !rate10k && <p className="text-sm text-vermilion">Falta la cotización del dólar: cargá el precio en dólares.</p>}
      </div>
      <div aria-live="polite">{!result ? <p className="text-sm text-ink/75">Acá vas a ver el costo aproximado.</p> : <>
        <dl className="divide-y divide-ink/10 text-sm" data-testid="calculadora-resultado">
          <div className="flex items-start justify-between gap-3 py-2"><dt>Precio de compra</dt><dd className="text-right">{both(result.goods)}</dd></div>
          {PARTS.filter((p) => p !== "other" || (result.parts.other?.amount ?? 0) > 0).map((p) => { const part = result.parts[p]; return <div key={p} className="flex items-start justify-between gap-3 py-2">
            <dt>{LABEL[p]}{part?.pct ? ` (${part.pct.toFixed(0)} %)` : ""}<span className="block text-xs text-ink/70">{part ? `Según ${BASIS[part.basis]}${part.basis === "mismo" ? "" : ` (${part.products})`} · ${part.units} u.` : "Sin compras cargadas para estimarlo"}</span></dt>
            <dd className="text-right">{part ? both(part.amount) : "Pendiente"}</dd></div>; })}
          <div className="flex items-start justify-between gap-3 py-3 text-base"><dt className="font-semibold">{result.missing.length ? "Costo hasta ahora" : "Costo final aproximado"}</dt><dd className="text-right">{both(result.total)}</dd></div>
        </dl>
        {suggested && <p className="border-t border-ink/20 pt-2 text-sm">Para ganar 57 % de la venta: <b>{formatUSD(suggested)}</b>.{product?.priceUsdMinor ? <> Hoy lo vendés a <b>{formatUSD(product.priceUsdMinor)}</b>: te deja {((product.priceUsdMinor - result.total) / product.priceUsdMinor * 100).toFixed(0)} %.</> : ""}</p>}
        {!product?.sizeKnown && <p className="mt-2 text-xs text-ink/75">El tamaño de este producto es estimado ({product?.size} cartas): el envío puede variar.</p>}
      </>}</div>
    </div>
    <p className="mt-3 text-xs text-ink/70">Es una cuenta aproximada: no guarda nada ni cambia tus costos o precios.</p>
  </section>;
}
