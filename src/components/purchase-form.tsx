"use client";

import { PurchasePhotos } from "./purchase-photos";
import { savedTaobaoRate, taobaoFee } from "@/lib/taobao-fee";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { formatUSD } from "@/features/fx/convert";
import { quoteAmount, quoteDecimal, usdFromRmb } from "@/lib/taobao-quote";
import { dateToMs, newKey, parseMoney, todayYmd } from "./admin-form";

type Opt = { value: string; label: string };
type ItemRow = { productId: string; search?: string; photoLabel?: string; quantity: string; price: string; invoiceKey?: string };
type ExpRow = { kind: string; currency: string; amount: string; allocation: string; manual: string[]; certainty: string; description: string };
type InvoiceLine = { name: string; key: string; quantity: number; unitMinor: number; totalMinor: number; productId: string | null; confidence: string };
type Invoice = {
  reference: string | null; issuedOn: string | null; currency: string; supplier: string; duplicate: string | null; warnings: string[];
  lines: InvoiceLine[]; productsMinor: number | null; totalMinor: number | null; charges: Array<{ key: string; label: string; amountMinor: number }>;
};
type ListLineResult = { raw: string; quantity: number; code: string | null; priceMinor: number | null; priceHint: "unit" | "total" | null; key: string;
  productId: string | null; confidence: string; candidates: Array<{ id: string; title: string }> };
type Draft = {
  id: string; supplier: string; purchasedAt: number; currency: string; rateToArs10k: number | null;
  rateNote: string | null; reference: string | null; note: string | null;
  rmbPerUsd10k: number | null; usdToArs10k: number | null; paidUsdMinor: number | null;
  items: Array<{ productId: string; quantity: number; unitPriceOriginalMinor: number }>;
  expenses: Array<{ kind: string; amountMinor: number | null; allocation: string; manualJson: string | null; certainty: string; description: string | null; currency?: string; amountOriginalMinor?: number | null; manualOriginalJson?: string | null }>;
};
const dateString = (ms: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).format(ms);
const readMoney = (value: string) => /[-−]/.test(value) ? null : parseMoney(value);
const moneyText = (minor: number | null) => minor === null ? "" : String(minor / 100).replace(".", ",");
const rateText = (rate: number | null | undefined) => rate ? String(rate / 10_000).replace(".", ",") : "";
const emptyExpense = (currency = "ARS", kind = "envio", certainty = "definitivo"): ExpRow => ({ kind, currency, amount: "", allocation: "unidades", manual: [], certainty, description: "" });
const CURRENCY_LABEL: Record<string, string> = { ARS: "Pesos (ARS)", USD: "Dólares (USD)", JPY: "Yenes (JPY)", RMB: "Yuanes (RMB)" };
const pesosText = (minor: number) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(minor / 100);

const field = "block min-h-11 w-full rounded-md border border-ink/40 bg-white px-3 text-base outline-none focus:border-emerald focus:ring-2 focus:ring-emerald/30";
const lbl = "block text-[.7rem] font-bold uppercase tracking-[.12em] text-ink/70";

/**
 * Alta de una compra o lote (solo panel): proveedor, moneda y cotización usada, artículos con su precio original y gastos compartidos, cada uno con su REGLA de reparto
 * (por unidades, por valor o manual). Queda en borrador; el costo final por unidad se calcula y congela al confirmarla.
 */
export type PurchasePrefill = {
  items: Array<{ productId: string; quantity: number }>;
  suggestions: Array<{ productId: string; orderLineId: number; quantity: number }>;
  orders: string[];
};

export function PurchaseForm({ products, defaultStock = false, draft, managed = false, supplierNames = [], prefill }: { products: Opt[]; defaultStock?: boolean; draft?: Draft; managed?: boolean; supplierNames?: string[]; prefill?: PurchasePrefill }) {
  const router = useRouter();
  const supplierList = useId();
  const productList = useId();
  const [rmbRate, setRmbRate] = useState(rateText(draft?.rmbPerUsd10k));
  const [usdRate, setUsdRate] = useState(rateText(draft?.usdToArs10k ?? (draft?.currency === "USD" ? draft.rateToArs10k : null)));
  const [paidUsd, setPaidUsd] = useState(moneyText(draft?.paidUsdMinor ?? null));
  const savedFee = draft?.expenses.find(x => x.kind === "comisiones_compra" && savedTaobaoRate(x.description));
  const [taobao,setTaobao] = useState(!!savedFee);
  const [feeRate,setFeeRate] = useState(savedTaobaoRate(savedFee?.description) ?? "3");
  const [feeConfirmed,setFeeConfirmed] = useState(savedFee?.certainty === "definitivo");
  const [photoNotice,setPhotoNotice] = useState("");
  const [autoRate, setAutoRate] = useState(!draft);
  const [quote, setQuote] = useState<{ loading: boolean; date?: string; missing?: boolean } | null>(null);
  const crossQuotes = useRef<{ RMB?: number; JPY?: number }>({});
  const [quoteAttempt, setQuoteAttempt] = useState(draft ? 0 : 1);
  const [ownStock, setOwnStock] = useState(defaultStock);
  const [purchaseName, setPurchaseName] = useState("");
  const [supplier, setSupplier] = useState(draft?.supplier ?? "");
  const [date, setDate] = useState(draft ? dateString(draft.purchasedAt) : todayYmd());
  const [currency, setCurrency] = useState(draft?.currency ?? "RMB");
  const currencyRef = useRef(currency);
  const [rate, setRate] = useState(draft?.rateToArs10k ? String(draft.rateToArs10k / 10_000).replace(".", ",") : "");
  const [rateNote, setRateNote] = useState(draft?.rateNote ?? "");
  const [reference, setReference] = useState(draft?.reference ?? "");
  const [note, setNote] = useState(draft?.note ?? (prefill ? `Lista de compra para ${prefill.orders.join(", ")}`.slice(0, 500) : ""));
  const [items, setItems] = useState<ItemRow[]>(draft?.items.map((i) => ({ productId: i.productId, quantity: String(i.quantity), price: moneyText(i.unitPriceOriginalMinor) }))
    ?? prefill?.items.map((i) => ({ productId: i.productId, quantity: String(i.quantity), price: "" }))
    ?? [{ productId: "", quantity: "", price: "" }]);
  const [expOpen, setExpOpen] = useState(() => (draft?.expenses?.length ?? 0) > 0);
  const [exps, setExps] = useState<ExpRow[]>(() => {
    if (!managed) return [];
    const rows = draft?.expenses.filter((e) => e.kind !== "comisiones_compra").map((e) => {
      const original = (e.currency ?? "ARS") !== "ARS";
      const manual = JSON.parse((original ? e.manualOriginalJson : null) ?? e.manualJson ?? "{}") as Record<string, number>;
      return { kind: e.kind, currency: e.currency ?? "ARS", amount: moneyText(original ? e.amountOriginalMinor ?? null : e.amountMinor), allocation: e.allocation, certainty: e.certainty, description: e.description ?? "", manual: draft.items.map((_, i) => moneyText(manual[i] ?? null)) };
    }) ?? [];
    return rows;
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const key = useRef(newKey());
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [listText, setListText] = useState("");
  const [listPrice, setListPrice] = useState<"unit" | "total">("unit");
  const [listResult, setListResult] = useState<{ lines: ListLineResult[]; start: number; notes: string[] } | null>(null);
  const invoiceFile = useRef<File | null>(null);

  const [productOptions, setProductOptions] = useState<Opt[]>(products);
  /** Renglones con un problema (índice → qué falta): se marcan en rojo y se explican debajo. */
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const setItem = (i: number, patch: Partial<ItemRow>) => {
    setItems((a) => a.map((x, k) => (k === i ? { ...x, ...patch } : x)));
    setRowErrors((errors) => { if (!(i in errors)) return errors; const next = { ...errors }; delete next[i]; return next; });
  };
  const setExp = (i: number, patch: Partial<ExpRow>) => setExps((a) => a.map((x, k) => (k === i ? { ...x, ...patch } : x)));

  useEffect(() => {
    if (!managed || !quoteAttempt) return;
    let active = true;
    fetch("/api/admin/proveedores/cotizacion-rmb?compras=1", { method: "POST" })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const data = await res.json() as { rmb: { rate: number; date: string } | null; jpy?: { rate: number; date: string } | null; usdToArs10k: number | null };
        if (!active) return;
        crossQuotes.current = { RMB: data.rmb?.rate, JPY: data.jpy?.rate ?? undefined };
        const cross = currencyRef.current === "JPY" ? data.jpy : currencyRef.current === "RMB" ? data.rmb : null;
        if (cross) setRmbRate((current) => quoteAttempt > 1 ? rateText(cross.rate) : current || rateText(cross.rate));
        if (data.usdToArs10k) setUsdRate((current) => quoteAttempt > 1 ? rateText(data.usdToArs10k) : current || rateText(data.usdToArs10k));
        setQuote({ loading: false, date: (currencyRef.current === "JPY" ? data.jpy : data.rmb)?.date, missing: (currencyRef.current === "JPY" ? !data.jpy : !data.rmb) || !data.usdToArs10k });
      })
      .catch(() => { if (active) setQuote({ loading: false, missing: true }); });
    return () => { active = false; };
  }, [managed, quoteAttempt]);

  const rmbPerUsd10k = quoteDecimal(rmbRate, 4);
  const parseRate = (value: string) => /^\d+(?:[,.]\d{1,4})?$/.test(value.trim()) ? Math.round(Number(value.replace(",", ".")) * 10_000) : null;
  const usdToArs10k = parseRate(usdRate);
  const automaticRate = currency === "USD" ? usdRate : rmbPerUsd10k && usdToArs10k ? rateText(Math.round(usdToArs10k * 10_000 / rmbPerUsd10k)) : "";
  const appliedRate = managed && autoRate ? automaticRate : rate;
  const originalTotal = items.reduce((sum, item) => sum + (readMoney(item.price) ?? 0) * (/^\d+$/.test(item.quantity.trim()) ? Number(item.quantity) : 0), 0);
  const usdRateUsed = currency === "USD" ? parseRate(appliedRate) : usdToArs10k;
  const productUsd = currency === "USD" ? originalTotal : currency === "RMB" || currency === "JPY" ? rmbPerUsd10k && usdFromRmb(originalTotal, rmbPerUsd10k)
    : usdRateUsed && Math.round(originalTotal * 10_000 / usdRateUsed);
  const paidUsdMinor = readMoney(paidUsd);
  const useFee = managed && currency === "RMB" && taobao && !paidUsd.trim();
  const taobaoBps = useFee ? quoteDecimal(feeRate,2) : null;
  const validFee = taobaoBps && taobaoBps <= 10000 && Number.isSafeInteger(originalTotal);
  const fee = validFee ? taobaoFee(originalTotal,taobaoBps) : 0;
  /** Monedas para los gastos: pesos, dólares y la moneda de la compra. Se convierten con las cotizaciones de arriba. */
  const expenseCurrencies = ["ARS", "USD", ...(currency === "RMB" || currency === "JPY" ? [currency] : [])];
  const expenseRate = (cur: string) => cur === "ARS" ? 10_000 : cur === currency ? parseRate(appliedRate) : cur === "USD" ? usdRateUsed : null;
  const expensePesos = (x: ExpRow) => {
    const amount = readMoney(x.amount);
    const r = expenseRate(x.currency);
    return amount === null || !r ? null : Math.round(amount * r / 10_000);
  };

  /** Lee la factura PDF de Samurai en el servidor y completa el formulario. No guarda nada: el dueño revisa y toca «Guardar compra». */
  async function readInvoice(file: File) {
    setReading("Leyendo la factura…");
    setMsg(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/admin/compras/factura", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setReading(null); setMsg({ ok: false, text: data?.error?.message ?? "No pudimos leer la factura." }); return; }
      const inv = data as Invoice;
      invoiceFile.current = file;
      setInvoice(inv);
      setExpOpen(true);
      setSupplier(supplierNames.find((n) => /samurai/i.test(n)) ?? inv.supplier);
      if (inv.issuedOn) setDate(inv.issuedOn);
      if (inv.reference) setReference(`Pedido ${inv.reference}`);
      const cur = ["RMB", "JPY", "USD", "ARS"].includes(inv.currency) ? inv.currency : "JPY";
      setTaobao(false); setPhotoNotice(""); setPaidUsd("");
      setCurrency(cur);
      currencyRef.current = cur;
      setAutoRate(true);
      const cross = crossQuotes.current[cur as "RMB" | "JPY"];
      if (cross) setRmbRate(rateText(cross));
      setItems(inv.lines.map((l) => ({ productId: l.productId ?? "", search: l.productId ? undefined : l.name, quantity: String(l.quantity), price: moneyText(l.unitMinor), invoiceKey: l.key })));
      // Renglones de la factura sin producto: se marcan desde ya, con el dato que falta, para no descubrirlo recién al guardar.
      setRowErrors(Object.fromEntries(inv.lines.flatMap((l, k) => l.productId ? [] : [[k, "este producto de la factura no está en el catálogo: elegí uno existente o creá un artículo interno"]])));
      const exp = (kind: string, allocation: string, label: string, amountMinor: number): ExpRow => ({ kind, currency: cur, amount: moneyText(amountMinor), allocation, manual: [], certainty: "definitivo", description: label.slice(0, 120) });
      const rows: ExpRow[] = [];
      for (const c of inv.charges) {
        if (c.amountMinor <= 0) continue;
        if (c.key === "shipping") rows.push(exp("envio", "unidades", `Samurai · ${c.label}`, c.amountMinor));
        else if (c.key === "duties" || c.key === "mpf") rows.push(exp("impuestos", "valor", `Samurai · ${c.label}`, c.amountMinor));
        else if (c.key !== "points") rows.push(exp("otros", "valor", `Samurai · ${c.label}`, c.amountMinor));
      }
      setExps(rows);
      setReading(null);
    } catch {
      setReading(null);
      setMsg({ ok: false, text: "No hay conexión. Volvé a elegir el PDF." });
    }
  }

  /** Lee la lista pegada del proveedor («2x m6a 560») y agrega los productos al formulario. No guarda nada. */
  async function readList() {
    if (!listText.trim() || reading) return;
    setReading("Leyendo la lista…");
    setMsg(null);
    try {
      const res = await fetch("/api/admin/compras/lista", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: listText }) });
      const data = await res.json().catch(() => ({}));
      setReading(null);
      if (!res.ok) { setMsg({ ok: false, text: data?.error?.message ?? "No pudimos leer la lista." }); return; }
      const lines = (data as { lines: ListLineResult[] }).lines;
      const notes: string[] = [];
      const rows: ItemRow[] = lines.map((l) => {
        let unit = l.priceMinor;
        if (unit !== null && (l.priceHint ?? listPrice) === "total") {
          if (unit % l.quantity) notes.push(`«${l.raw}»: el total no se divide justo entre ${l.quantity}; revisá el precio unitario.`);
          unit = Math.round(unit / l.quantity);
        }
        return { productId: l.productId ?? "", search: l.productId ? undefined : (l.code ?? l.raw), quantity: String(l.quantity), price: moneyText(unit), invoiceKey: l.key };
      });
      // Si el formulario no tiene productos todavía, la lista los reemplaza; si ya hay, se agregan al final.
      const blank = items.every((it) => !it.productId && !it.price.trim() && !(it.search ?? "").trim());
      const start = blank ? 0 : items.length;
      setItems(blank ? rows : [...items, ...rows]);
      setListResult({ lines, start, notes });
    } catch {
      setReading(null);
      setMsg({ ok: false, text: "No hay conexión. Volvé a intentar." });
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || reading) return;
    if (useFee && !validFee) { setMsg({ok:false,text:"Revisá la comisión de Taobao (más de 0 y hasta 100%)."}); return; }
    const purchasedAt = dateToMs(date);
    if (!supplier.trim() || purchasedAt === null) { setMsg({ ok: false, text: "Completá el proveedor y la fecha." }); return; }
    const rate10k = currency === "ARS" ? null : parseRate(appliedRate);
    if (managed && paidUsd.trim() && (!paidUsdMinor || !usdRateUsed || productUsd === null || paidUsdMinor < productUsd)) {
      setMsg({ ok: false, text: "Revisá las cotizaciones y el total en USD. El total pagado tiene que cubrir el valor de la mercadería." });
      return;
    }
    if (currency !== "ARS" && (rate10k === null || rate10k <= 0)) { setMsg({ ok: false, text: "Cargá la cotización usada (pesos por cada unidad de la moneda)." }); return; }
    const body = {
      ...(!draft && managed ? { purchaseName, ownStock } : {}), supplier: supplier.trim(), purchasedAt, currency, rateToArs10k: rate10k,
      rateNote: rateNote.trim() || (managed && autoRate && quote?.date && (currency === "RMB" || currency === "JPY") ? `USD/${currency} BCE del ${quote.date} · dólar del panel` : null), reference, note,
      ...(managed ? { rmbPerUsd10k, usdToArs10k: usdRateUsed, paidUsdMinor, taobaoBps, feeConfirmed } : {}),
      items: items.map((i) => ({ productId: i.productId, quantity: /^\d+$/.test(i.quantity.trim()) ? Number(i.quantity) : NaN, unitPriceOriginalMinor: readMoney(i.price) ?? NaN })),
      expenses: exps.map((x) => ({ kind: x.kind, currency: x.currency, amountMinor: x.certainty === "pendiente" ? null : readMoney(x.amount) ?? NaN, description: x.description, certainty: x.certainty, allocation: x.allocation, manual: x.allocation === "manual" ? Object.fromEntries(x.manual.map((m, k) => [String(k), m.trim() ? readMoney(m) ?? NaN : 0])) : null })),
      ...(prefill && !draft ? { suggestions: prefill.suggestions } : {}),
      idempotencyKey: key.current,
    };
    const problems: Record<number, string> = {};
    body.items.forEach((it, k) => {
      const missing = [
        !it.productId && (items[k].search?.trim() ? "el producto no está en el catálogo: elegí uno existente o creá un artículo interno" : "falta elegir el producto"),
        (!Number.isInteger(it.quantity) || it.quantity < 1) && "falta la cantidad (número entero, mínimo 1)",
        !Number.isFinite(it.unitPriceOriginalMinor) && "falta el precio unitario",
      ].filter(Boolean);
      if (missing.length) problems[k] = missing.join(" · ");
    });
    if (Object.keys(problems).length) {
      setRowErrors(problems);
      const first = Number(Object.keys(problems)[0]);
      setMsg({ ok: false, text: `Revisá ${Object.keys(problems).length === 1 ? "el renglón marcado" : `los ${Object.keys(problems).length} renglones marcados`} en rojo. Renglón ${first + 1}${items[first].search ? ` («${items[first].search}»)` : ""}: ${problems[first]}. El resto de los datos se conserva.` });
      document.getElementById(`c-p-${first}`)?.focus();
      return;
    }
    setRowErrors({});
    if (body.expenses.some((x) => x.certainty !== "pendiente" && (!Number.isFinite(x.amountMinor) || Object.values(x.manual ?? {}).some((m) => !Number.isFinite(m))))) { setMsg({ ok: false, text: "Revisá el importe de los gastos." }); return; }
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(managed ? "/api/admin/compras" : "/api/admin/costos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: managed ? draft ? "edit" : "create" : "create_purchase", purchaseId: draft?.id, ...body }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const rows = (data?.error?.details as { rows?: number[] } | undefined)?.rows;
        if (Array.isArray(rows)) setRowErrors(Object.fromEntries(rows.map((r) => [r, "este producto no está en el catálogo: elegí uno existente o creá un artículo interno"])));
        setMsg({ ok: false, text: data?.error?.message ?? "No se pudo guardar la compra." });
        return;
      }
      setMsg({ ok: true, text: data.replayed ? "Esa compra ya estaba cargada." : "Compra guardada en borrador. Revisala y confirmala para calcular los costos." });
      key.current = newKey();
      if (managed) {
        if (draft) router.refresh();
        else {
          // Factura importada: queda adjunta (privada) a la compra y se recuerda qué producto corresponde a cada nombre. Si falla, la compra ya está guardada.
          if (invoice && invoiceFile.current && !data.replayed) {
            const form = new FormData();
            form.append("file", invoiceFile.current);
            form.append("purchaseId", data.id);
            await fetch("/api/admin/compras/adjuntos", { method: "POST", body: form }).catch(() => undefined);
          }
          if (invoice || listResult || photoNotice) {
            // Factura o lista pegada: se recuerda qué producto eligió el dueño para cada nombre o código.
            const pairs = items.filter((it) => it.invoiceKey && it.productId).map((it) => ({ key: it.invoiceKey!, productId: it.productId }));
            if (pairs.length) await fetch("/api/admin/compras/factura", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pairs }) }).catch(() => undefined);
          }
          router.push(`/admin/compras/${data.id}`);
        }
        return;
      }
      setSupplier(""); setItems([{ productId: "", quantity: "", price: "" }]); setExps([]); setRate(""); setRateNote("");
      router.refresh();
    } catch {
      setMsg({ ok: false, text: "No hay conexión. No se guardó nada: lo que cargaste sigue acá, reintentá." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" data-testid="form-compra">
      {prefill && !draft && <p className="rounded-lg bg-emerald/10 p-3 text-sm" data-testid="borrador-desde-lista">
        Borrador precargado desde la lista de compra ({prefill.orders.length} {prefill.orders.length === 1 ? "pedido" : "pedidos"}). Completá proveedor, moneda, cotización, precios y gastos.
        Podés sumar artículos para stock propio u otros pedidos. Al guardar, cada pedido muestra la asignación sugerida para que la revises y confirmes: guardar no marca nada como asignado.
      </p>}
      {managed && !draft && !prefill && <PurchasePhotos disabled={busy || !!reading}
        occupied={!!(supplier || reference || note || paidUsd || exps.length || items.some(i=>i.productId || i.search || i.price || i.quantity))}
        onReading={setReading} onApply={r=>{
          setInvoice(null); invoiceFile.current = null; setListResult(null); setMsg(null);
          setSupplier(r.supplier); setDate(r.date ?? ""); setReference(r.reference);
          setNote(r.references.length && !r.reference ? r.references.join(", ").slice(0,500) : "");
          setCurrency(r.currency); currencyRef.current=r.currency; setAutoRate(true); setRate(""); setRateNote("");
          setRmbRate(rateText(crossQuotes.current[r.currency as "RMB"|"JPY"]));
          setPaidUsd(""); setExps([]); setTaobao(r.taobao && !r.feeIncluded); setFeeRate("3"); setFeeConfirmed(false);
          setItems(r.lines.map((l,i)=>({
            productId:r.matches[i].productId ?? "", invoiceKey:r.matches[i].key,
            search:r.matches[i].productId ? undefined : l.name || l.original,
            photoLabel:[l.reference,l.name,l.original].filter(Boolean).join(" · "),
            quantity:l.quantity ? String(l.quantity) : "",price:moneyText(l.unitMinor)
          })));
          setRowErrors(Object.fromEntries(r.lines.flatMap((l,i)=>!r.matches[i].productId || l.uncertain ?
            [[i, !r.matches[i].productId ? "elegí un producto o creá un artículo interno" : "verificá los datos leídos"]] : [])));
          setPhotoNotice(["Revisá productos, cantidades y precios antes de guardar.", ...r.warnings,
            r.duplicates.length ? "Posibles pedidos ya cargados: "+r.duplicates.join(", ") : ""].join(" "));
        }} />}
      {photoNotice && <p className="rounded-lg bg-gold/20 p-3 text-sm">{photoNotice}</p>}
      {managed && !draft && <div className="rounded-lg border-2 border-dashed border-emerald/50 bg-emerald/5 p-3" data-testid="importar-factura">
        <label htmlFor="c-factura" className="text-sm font-semibold">Cargar desde la factura de Samurai (PDF)</label>
        <p className="text-xs text-ink/75">Completa proveedor, fecha, número de pedido, productos, precios en yenes y los cargos de la factura. Revisá y tocá «Guardar compra». El PDF queda adjunto a la compra.</p>
        <input id="c-factura" type="file" accept="application/pdf,.pdf" disabled={Boolean(reading)} onChange={(e) => { const f = e.target.files?.[0]; if (f) void readInvoice(f); e.target.value = ""; }}
          className="mt-2 block min-h-11 w-full text-sm file:mr-3 file:min-h-11 file:rounded-lg file:border-0 file:bg-ink file:px-4 file:font-semibold file:text-paper" />
        {reading && <p role="status" className="mt-2 text-sm">{reading}</p>}
        {invoice && <InvoiceSummary invoice={invoice} items={items} />}
      </div>}
      {managed && !draft && <details className="rounded-lg border-2 border-dashed border-emerald/50 bg-emerald/5 p-3" data-testid="pegar-lista" open={Boolean(listResult) || undefined}>
        <summary className="cursor-pointer text-sm font-semibold">Pegar lista del proveedor (ej.: «2x m6a 560»)</summary>
        <p className="mt-1 text-xs text-ink/75">Un producto por renglón, con cantidad, código y precio, como te lo mandan: «2x m6a 560», «op14 x3 95», «1 caja sv8a 72». El precio va en la moneda de la compra ({currency}). Se busca el código en el catálogo; lo que no se encuentra queda para que elijas el producto, y la próxima vez se recuerda.</p>
        <label htmlFor="c-lista" className="sr-only">Lista del proveedor</label>
        <textarea id="c-lista" value={listText} onChange={(e) => setListText(e.target.value)} rows={5} placeholder={"2x m6a 560\n3x op14 95\n1x fb02 80"} className={`${field} font-mono text-sm`} />
        <fieldset className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <legend className="sr-only">El precio de cada renglón es</legend>
          <span className="font-semibold">El precio de cada renglón es:</span>
          <label className="inline-flex min-h-11 items-center gap-2"><input type="radio" name="lista-precio" checked={listPrice === "unit"} onChange={() => setListPrice("unit")} /> por unidad</label>
          <label className="inline-flex min-h-11 items-center gap-2"><input type="radio" name="lista-precio" checked={listPrice === "total"} onChange={() => setListPrice("total")} /> total del renglón</label>
        </fieldset>
        <button type="button" onClick={() => void readList()} disabled={!listText.trim() || Boolean(reading)} className="mt-1 min-h-11 rounded-lg bg-ink px-4 text-sm font-semibold text-paper disabled:opacity-50">Cargar productos de la lista</button>
        {listResult && <ListSummary result={listResult} items={items} currency={currency} onPick={(row, id) => setItem(row, { productId: id, search: undefined })} />}
      </details>}
      {managed && !draft && !prefill && <label className="flex cursor-pointer items-start gap-3 rounded-lg bg-emerald/10 p-3 text-sm">
        <input type="checkbox" className="mt-0.5 size-5 accent-emerald" checked={ownStock} onChange={(e) => setOwnStock(e.target.checked)} />
        <span><b>Todo para stock propio</b><span className="block mt-1">Asigna los productos del catálogo a Próximamente. Si también comprás para clientes, dejalo sin marcar y repartí las unidades al guardar.</span></span>
      </label>}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="sm:col-span-2">
          {managed && !draft && <label className={lbl}>Nombre de la compra (opcional)<input value={purchaseName} onChange={(e) => setPurchaseName(e.target.value)} maxLength={90} placeholder="Ej. Reposición diciembre" className={field} /></label>}
          <label htmlFor="c-prov" className={lbl}>Proveedor</label>
          <input id="c-prov" value={supplier} onChange={(e) => setSupplier(e.target.value)} list={supplierNames.length ? supplierList : undefined} className={field} />
          {supplierNames.length > 0 && <datalist id={supplierList}>{supplierNames.map((name) => <option key={name} value={name} />)}</datalist>}
        </div>
        <div><label htmlFor="c-fecha" className={lbl}>Fecha de compra</label><input id="c-fecha" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} /></div>
        <div><label htmlFor="c-mon" className={lbl}>Moneda del precio original</label><select id="c-mon" value={currency} onChange={(e) => {
          const next = e.target.value;
          setCurrency(next);
          setTaobao(false); setFeeConfirmed(false);
          currencyRef.current = next;
          if (!managed) return;
          setAutoRate(true);
          const cross = crossQuotes.current[next as "RMB" | "JPY"];
          if (cross) setRmbRate(rateText(cross)); else if (next === "RMB" || next === "JPY") setRmbRate("");
        }} className={field}><option value="RMB">RMB (yuan)</option><option value="JPY">JPY (yen)</option><option value="USD">USD</option><option value="ARS">ARS</option></select></div>
        {currency !== "ARS" && <div><label htmlFor="c-cot" className={lbl}>Cotización usada ($ por {currency})</label><input id="c-cot" inputMode="decimal" value={appliedRate} onChange={(e) => { setRate(e.target.value); setAutoRate(false); }} placeholder="Ej.: 210" className={field} /></div>}
        {currency !== "ARS" && <div className="sm:col-span-3"><label htmlFor="c-cotnota" className={lbl}>De dónde sale la cotización (opcional)</label><input id="c-cotnota" value={rateNote} onChange={(e) => setRateNote(e.target.value)} className={field} /></div>}
      </div>

      {managed && <div className="rounded-lg bg-paper-2 p-3">
        <div className="grid gap-3 sm:grid-cols-2">
          {(currency === "RMB" || currency === "JPY") && <label className={lbl}>{currency === "JPY" ? "Yenes por USD" : "Renminbi por USD"}<input inputMode="decimal" value={rmbRate} onChange={(e) => setRmbRate(e.target.value)} className={field} /></label>}
          {currency !== "USD" && <label className={lbl}>Pesos por USD<input inputMode="decimal" value={usdRate} onChange={(e) => setUsdRate(e.target.value)} className={field} /></label>}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-ink/75">
          <button type="button" className="min-h-11 font-semibold underline" disabled={quote?.loading} onClick={() => {
            setAutoRate(true);
            setQuote({ loading: true });
            setQuoteAttempt((attempt) => Math.max(attempt + 1, 2));
          }}>Usar cotizaciones actuales</button>
          <span role="status">{quote?.loading || (!quote && !draft) ? "Buscando cotizaciones…" : quote?.missing ? "Falta una cotización automática. Podés completarla a mano." : quote?.date && (currency === "RMB" || currency === "JPY") ? `USD/${currency} de referencia del BCE · ${quote.date}` : "Podés ajustar los valores según el cambio que usaste."}</span>
        </div>
      </div>}

      {managed && <div className="grid gap-3 sm:grid-cols-2">
        <label className={lbl}>Referencia del proveedor<input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} className={field} /></label>
        <label className={lbl}>Notas internas<textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className={field} /></label>
      </div>}
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Artículos ({currency}, precio unitario original)</legend>
        <datalist id={productList}>{productOptions.map((p) => <option key={p.value} value={p.label}>{p.value}</option>)}</datalist>
        {items.map((it, i) => (
          <div key={i} className={rowErrors[i] ? "rounded-lg border-2 border-vermilion bg-vermilion/5 p-2" : undefined} data-testid={rowErrors[i] ? "renglon-con-error" : undefined}>
          {it.photoLabel && <p className="mb-1 break-words text-xs text-ink/75">Foto · {it.photoLabel}</p>}
          <div className="grid gap-2 sm:grid-cols-[3fr_1fr_1fr_auto]">
            <div><label htmlFor={`c-p-${i}`} className="sr-only">Producto {i + 1}</label><input id={`c-p-${i}`} type="search" list={productList} autoComplete="off" placeholder="Escribí un nombre o SKU" aria-invalid={rowErrors[i] ? true : undefined} aria-describedby={rowErrors[i] ? `c-err-${i}` : undefined} value={it.search ?? productOptions.find((p) => p.value === it.productId)?.label ?? ""} onChange={(e) => {
              const search = e.target.value;
              const match = productOptions.find((p) => p.label === search || p.value === search);
              setItem(i, { search: match?.label ?? search, productId: match?.value ?? "" });
            }} className={field} /></div>
            <div><label htmlFor={`c-q-${i}`} className="sr-only">Cantidad {i + 1}</label><input id={`c-q-${i}`} inputMode="numeric" placeholder="Cantidad" value={it.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} className={field} /></div>
            <div><label htmlFor={`c-pr-${i}`} className="sr-only">Precio unitario {i + 1}</label><input id={`c-pr-${i}`} inputMode="decimal" placeholder={`Precio (${currency})`} value={it.price} onChange={(e) => setItem(i, { price: e.target.value })} className={field} /></div>
            <button type="button" disabled={items.length <= 1} onClick={() => {
              setItems((a) => a.filter((_, k) => k !== i));
              setRowErrors((errors) => Object.fromEntries(Object.entries(errors).flatMap(([k, v]) => Number(k) === i ? [] : [[Number(k) > i ? Number(k) - 1 : Number(k), v]])));
              setExps((a) => a.map((x) => ({ ...x, manual: items.map((_, k) => x.manual[k] ?? "").filter((_, k) => k !== i) })));
            }} className="min-h-11 rounded-lg border border-ink/30 px-3 text-sm disabled:opacity-50" aria-label={`Quitar artículo ${i + 1}`}>Quitar</button>
          </div>
          {rowErrors[i] && <p id={`c-err-${i}`} className="mt-1 text-sm font-semibold text-vermilion">Renglón {i + 1}: {rowErrors[i]}.</p>}
          {managed && !it.productId && (it.search ?? "").trim().length >= 2 && <InternalArticleCreator name={(it.search ?? "").trim()} onCreated={(option) => {
            setProductOptions((list) => list.some((o) => o.value === option.value) ? list : [...list, option]);
            setItem(i, { productId: option.value, search: undefined });
          }} />}
          </div>
        ))}
        <button type="button" onClick={() => setItems((a) => [...a, { productId: "", quantity: "", price: "" }])} className="min-h-11 rounded-lg border border-ink/40 px-4 text-sm font-semibold">+ Agregar artículo</button>
      </fieldset>

      {managed && <div className="space-y-2 rounded-lg bg-paper-2 p-3">
        <p className="text-sm">Mercadería <b>{currency === "ARS" ? new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(originalTotal / 100) : quoteAmount(originalTotal, currency === "RMB" || currency === "JPY" ? currency : "USD")}</b>{currency !== "USD" && productUsd !== null && ` · ${formatUSD(productUsd)}`}</p>
        {currency === "RMB" && <div className="rounded-md bg-white p-3 text-sm">
          <label className="flex min-h-11 items-center gap-2 font-semibold"><input type="checkbox" checked={taobao} className="size-5 accent-emerald" onChange={e=>{setTaobao(e.target.checked);setFeeConfirmed(false);}}/>Aplicar comisión de Taobao</label>
          {taobao && (useFee ? <>
            <label className="flex items-center gap-2">Porcentaje (%)<input className={field+" max-w-24"} inputMode="decimal" value={feeRate} onChange={e=>{setFeeRate(e.target.value);setFeeConfirmed(false);}}/></label>
            {validFee ? <p className="mt-2" aria-live="polite">Comisión {quoteAmount(fee,"RMB")} · <b>Con comisión {quoteAmount(originalTotal+fee,"RMB")}</b>{rmbPerUsd10k ? " · "+formatUSD(usdFromRmb(originalTotal+fee,rmbPerUsd10k)) : ""}</p> : <p>Ingresá un porcentaje válido.</p>}
            <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={feeConfirmed} onChange={e=>setFeeConfirmed(e.target.checked)} />Confirmar porcentaje definitivo</label>
            <p className="text-xs">Se reparte por valor. Hasta confirmar el porcentaje queda como estimación.</p>
          </> : <p>Usamos el total real en USD. El porcentaje de Taobao queda desactivado para evitar duplicarlo.</p>)}
        </div>}
        <label className={lbl}>Total pagado al agente o plataforma (USD, opcional)<input inputMode="decimal" value={paidUsd} onChange={(e) => setPaidUsd(e.target.value)} className={field} /></label>
        <p className="text-xs text-ink/75">Incluí la mercadería y el cargo del agente o la plataforma. Cargá el envío internacional y la aduana por separado.</p>
        {paidUsdMinor !== null && productUsd !== null && paidUsdMinor >= productUsd && <p className="text-sm" aria-live="polite">Diferencia por comisiones <b>{formatUSD(paidUsdMinor - productUsd)}</b> · se reparte según el valor de cada artículo.</p>}
      </div>}

      <details className="space-y-2" open={expOpen} onToggle={(e) => setExpOpen(e.currentTarget.open)} data-testid="gastos-compra">
        <summary className="cursor-pointer text-sm font-semibold">Envío, impuestos y otros gastos de esta compra{exps.some((x) => x.amount.trim()) ? ` (${exps.filter((x) => x.amount.trim()).length})` : ""}</summary>
        {managed && <p className="text-xs text-ink/70">Cada gasto va en la moneda en que lo pagaste (pesos, dólares o {currency === "RMB" || currency === "JPY" ? currency : "la moneda de la compra"}) y se pasa a pesos con las cotizaciones de arriba. Si después armás un despacho con esta compra y le cargás envío e impuestos, se usan los del despacho y estos no se cuentan dos veces; los demás gastos (comisiones) se suman siempre.</p>}
        <fieldset className="space-y-2">
        <p className="text-xs text-ink/70">Cada gasto se reparte entre los artículos con la regla que elijas; el reparto queda guardado fila por fila y suma exactamente el gasto. Nada se reparte en silencio.</p>
        {exps.map((x, i) => (
          <div key={i} className="rounded-lg bg-paper-2 p-3">
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] sm:items-end">
              <div><label htmlFor={`g-k-${i}`} className={lbl}>Tipo</label><select id={`g-k-${i}`} value={x.kind} onChange={(e) => setExp(i, { kind: e.target.value })} className={field}><option value="envio">Envío</option><option value="impuestos">Aduana e impuestos</option><option value="otros">Otros (comisiones, cargos)</option></select></div>
              <div><label htmlFor={`g-c-${i}`} className={lbl}>Moneda</label><select id={`g-c-${i}`} value={x.currency} onChange={(e) => setExp(i, { currency: e.target.value })} className={field}>
                {[...new Set([...expenseCurrencies, x.currency])].map((c) => <option key={c} value={c}>{CURRENCY_LABEL[c] ?? c}</option>)}
              </select></div>
              <div><label htmlFor={`g-a-${i}`} className={lbl}>Importe ({x.currency})</label><input id={`g-a-${i}`} inputMode="decimal" disabled={x.certainty === "pendiente"} placeholder="0" value={x.amount} onChange={(e) => setExp(i, { amount: e.target.value })} className={field} /></div>
              <div><label htmlFor={`g-r-${i}`} className={lbl}>Cómo se reparte</label><select id={`g-r-${i}`} value={x.allocation} onChange={(e) => setExp(i, { allocation: e.target.value, manual: items.map(() => "") })} className={field}><option value="unidades">Por unidades</option><option value="valor">Por valor</option><option value="manual">Manual</option></select></div>
              <button type="button" onClick={() => setExps((a) => a.filter((_, k) => k !== i))} className="min-h-11 rounded-lg border border-ink/30 px-3 text-sm" aria-label={`Quitar gasto ${i + 1}`}>Quitar</button>
            </div>
            {x.currency !== "ARS" && x.certainty !== "pendiente" && readMoney(x.amount) !== null && <p className="mt-1 text-xs text-ink/75" aria-live="polite">{expensePesos(x) === null ? `Falta la cotización para pasar ${x.currency} a pesos.` : `≈ ${pesosText(expensePesos(x)!)} con la cotización de arriba`}</p>}
            {x.currency !== currency && x.currency !== "ARS" && x.currency !== "USD" && <p className="mt-1 text-xs font-semibold text-vermilion">Este gasto está en {x.currency} y la compra no: pasalo a pesos o a dólares.</p>}
            {managed && <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <label className={lbl}>Estado del gasto<select className={field} value={x.certainty} onChange={(e) => setExp(i, { certainty: e.target.value })}>
                <option value="pendiente">Pendiente</option><option value="estimado">Estimado</option><option value="definitivo">Definitivo</option>
              </select></label>
              <label className={lbl}>Concepto<input value={x.description} onChange={(e) => setExp(i, { description: e.target.value })} maxLength={120} className={field} /></label>
            </div>}
            {x.certainty !== "pendiente" && x.allocation === "manual" && <div className="mt-2 grid gap-2 sm:grid-cols-3">{items.map((it, k) => <div key={k}><label htmlFor={`g-m-${i}-${k}`} className="block text-xs">En {x.currency}, para el artículo {k + 1}{it.productId ? ` (${productOptions.find((p) => p.value === it.productId)?.label ?? ""})` : ""}</label><input id={`g-m-${i}-${k}`} inputMode="decimal" value={x.manual[k] ?? ""} onChange={(e) => setExp(i, { manual: items.map((_, q) => (q === k ? e.target.value : x.manual[q] ?? "")) })} className={field} /></div>)}</div>}
          </div>
        ))}
        <button type="button" onClick={() => setExps((a) => [...a, emptyExpense(currency)])} className="min-h-11 rounded-lg border border-ink/40 px-4 text-sm font-semibold">+ Agregar gasto</button>
        </fieldset>
      </details>

      <div>
        <button type="submit" disabled={busy || !!reading} className="min-h-11 rounded-lg bg-ink px-5 text-sm font-semibold text-paper hover:bg-emerald disabled:opacity-50">{busy ? "Guardando…" : "Guardar compra (borrador)"}</button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-sm font-semibold ${msg.ok ? "text-emerald" : "text-vermilion"}`}>{msg.text}</p>}
      </div>
    </form>
  );
}

/** Resultado de leer la factura: controles de suma, productos sin asociar y el aviso de no cargar dos veces el envío. */
function ListSummary({ result, items, currency, onPick }: { result: { lines: ListLineResult[]; start: number; notes: string[] }; items: ItemRow[]; currency: string; onPick: (row: number, productId: string) => void }) {
  const money = (minor: number) => currency === "ARS" ? pesosText(minor) : quoteAmount(minor, currency === "RMB" || currency === "JPY" ? currency : "USD");
  const rows = result.lines.map((l, k) => ({ l, row: result.start + k, item: items[result.start + k] }));
  const pending = rows.filter((r) => r.item && !r.item.productId);
  const total = rows.reduce((n, r) => n + (r.item ? (readMoney(r.item.price) ?? 0) * (Number(r.item.quantity) || 0) : 0), 0);
  return <div className="mt-3 space-y-2 text-sm" data-testid="lista-leida">
    <p><b>{rows.length} {rows.length === 1 ? "renglón" : "renglones"}</b> · {rows.length - pending.length} con producto · total de productos <b>{money(total)}</b></p>
    {rows.some((r) => r.l.priceMinor === null) && <p className="font-semibold text-vermilion">Hay renglones sin precio: completalo abajo.</p>}
    {result.notes.map((n) => <p key={n} className="font-semibold text-vermilion">{n}</p>)}
    {pending.length > 0 && <div className="rounded-md bg-gold/25 p-2">
      <p className="font-semibold">Elegí el producto para:</p>
      <ul className="mt-1 space-y-2">{pending.map(({ l, row }) => <li key={row}>
        <span className="font-mono">{l.raw}</span>{l.confidence === "varios" ? " · hay más de uno con ese código" : " · no encontramos ese código"}
        {l.candidates.length > 0 && <span className="mt-1 flex flex-wrap gap-2">{l.candidates.map((c) => <button key={c.id} type="button" onClick={() => onPick(row, c.id)} className="min-h-11 rounded-md border border-ink/30 bg-white px-3 text-left text-xs font-semibold">{c.title}</button>)}</span>}
      </li>)}</ul>
      <p className="mt-1 text-xs">También podés escribir el nombre en el renglón de abajo. Al guardar, se recuerda para ese código.</p>
    </div>}
  </div>;
}

function InvoiceSummary({ invoice, items }: { invoice: Invoice; items: ItemRow[] }) {
  const money = (minor: number | null) => minor === null ? "—" : quoteAmount(minor, invoice.currency === "RMB" || invoice.currency === "JPY" ? invoice.currency : "USD");
  const missing = invoice.lines.filter((l) => items.some((it) => it.invoiceKey === l.key && !it.productId));
  const shipping = invoice.charges.find((c) => c.key === "shipping")?.amountMinor ?? 0;
  const taxes = invoice.charges.filter((c) => c.key === "duties" || c.key === "mpf").reduce((n, c) => n + c.amountMinor, 0);
  const points = invoice.charges.find((c) => c.key === "points" && c.amountMinor !== 0);
  return <div className="mt-3 space-y-2 text-sm" data-testid="factura-leida">
    <p><b>Factura {invoice.reference ?? ""}</b> · {invoice.lines.length} {invoice.lines.length === 1 ? "producto" : "productos"} · productos {money(invoice.productsMinor)} · total pagado <b>{money(invoice.totalMinor)}</b></p>
    {invoice.warnings.length === 0 ? <p className="font-semibold text-emerald">Los renglones y cargos suman el total de la factura.</p>
      : <ul className="list-disc pl-5 font-semibold text-vermilion">{invoice.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
    {invoice.charges.some((c) => c.key !== "points" && c.amountMinor !== 0) && <div className="rounded-md bg-paper-2 p-2" data-testid="cargos-factura">
      <p className="font-semibold">Cargos cargados abajo, en «Envío, impuestos y otros gastos»:</p>
      <ul className="mt-1 space-y-0.5 tabular-nums">{invoice.charges.filter((c) => c.key !== "points" && c.amountMinor !== 0).map((c) => <li key={c.key + c.label} className="flex justify-between gap-3">
        <span>{c.label} · <span className="text-ink/70">{c.key === "shipping" ? "Envío, por unidades" : c.key === "duties" || c.key === "mpf" ? "Aduana e impuestos, por valor" : "Otros, por valor"}</span></span><b>{money(c.amountMinor)}</b>
      </li>)}</ul>
    </div>}
    {invoice.duplicate && <p className="rounded-md bg-vermilion/10 p-2 font-semibold text-vermilion">Ya hay una compra con este número de pedido: <a href={`/admin/compras/${invoice.duplicate}`} className="underline">{invoice.duplicate}</a>. Revisá antes de guardar otra.</p>}
    {missing.length > 0 && <div className="rounded-md bg-gold/25 p-2"><p className="font-semibold">Falta el producto en {missing.length === 1 ? "este renglón" : `estos ${missing.length} renglones`} (marcados abajo):</p><ul className="list-disc pl-5">{missing.map((l) => <li key={l.key}>{l.name}</li>)}</ul><p className="text-xs">Elegí un producto del catálogo o, si no lo vendés en la tienda (una carta suelta, un accesorio), creá un artículo interno desde el renglón. La próxima factura con ese nombre ya lo va a proponer.</p></div>}
    {points && <p className="font-semibold text-vermilion">La factura descuenta puntos ({money(points.amountMinor)}): restalo a mano de algún precio.</p>}
    {(shipping > 0 || taxes > 0) && <p className="text-xs text-ink/75">Cuando armes el despacho a Miami con esta compra, cargale envío {money(shipping)} e impuestos {money(taxes)} (los mismos de la factura): se usan esos y no se cuentan dos veces.</p>}
  </div>;
}

/**
 * Alta de un artículo interno desde el renglón (carta suelta, accesorio u otro producto que no se vende en la tienda): sirve para registrar la compra y su costo
 * sin publicarlo. Si ya existe uno con el mismo nombre y tipo, se reutiliza. Al guardar la compra se recuerda la asociación con el nombre de la factura.
 */
function InternalArticleCreator({ name, onCreated }: { name: string; onCreated: (option: Opt) => void }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(name);
  const [category, setCategory] = useState(/\b(card|carta|sar|ar|sr|ur|psa)\b/i.test(name) ? "carta" : /sleeve|top ?loader|binder|deck box|playmat|folio|funda/i.test(name) ? "accesorio" : "otro");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  if (!open) return <button type="button" onClick={() => { setTitle(name); setOpen(true); }} className="mt-1 min-h-10 text-sm font-semibold text-emerald underline" data-testid="crear-articulo-interno">
    + Crear «{name.length > 50 ? `${name.slice(0, 50)}…` : name}» como artículo interno (no se publica en la tienda)
  </button>;
  async function create() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/compras", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "internal_article", title, category }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data?.error?.message ?? "No se pudo crear el artículo."); return; }
      const a = data.article as { id: string; title: string; category: string; code: string | null };
      onCreated({ value: a.id, label: `${a.title} · interno (${a.category === "carta" ? "Carta individual" : a.category === "accesorio" ? "Accesorio" : "Otro artículo"})` });
    } catch {
      setError("No hay conexión. Volvé a intentar.");
    } finally {
      setBusy(false);
    }
  }
  return <div className="mt-2 grid gap-2 rounded-md bg-paper-2 p-2 sm:grid-cols-[2fr_1fr_auto]" data-testid="form-articulo-interno">
    <div><label htmlFor={`${id}-t`} className={lbl}>Nombre del artículo interno</label><input id={`${id}-t`} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} className={field} /></div>
    <div><label htmlFor={`${id}-c`} className={lbl}>Tipo</label><select id={`${id}-c`} value={category} onChange={(e) => setCategory(e.target.value)} className={field}>
      <option value="carta">Carta individual</option><option value="accesorio">Accesorio</option><option value="otro">Otro artículo</option>
    </select></div>
    <div className="flex items-end gap-2">
      <button type="button" disabled={busy || title.trim().length < 2} onClick={() => void create()} className="min-h-11 rounded-lg bg-emerald px-3 text-sm font-semibold text-paper disabled:opacity-50">{busy ? "Creando…" : "Crear y usar"}</button>
      <button type="button" onClick={() => setOpen(false)} className="min-h-11 px-2 text-sm underline">Cancelar</button>
    </div>
    <p className="text-xs text-ink/75 sm:col-span-3">Sirve para registrar la compra y su costo. No aparece en la tienda ni tiene precio de venta.</p>
    {error && <p role="alert" className="text-sm font-semibold text-vermilion sm:col-span-3">{error}</p>}
  </div>;
}
