"use client";

import { MoneyField } from "@/components/money-field";
import { PurchasePhotos, type AiCapture } from "./purchase-photos";
import { AiItemsTable, AiReviewSummary, type AiInfo, type AiIntent, type DuplicateHit, type OrderCheck } from "./purchase-ai-review";
import { distributeToTotal, photosForSplit, groupKey, type PhotoReview } from "@/features/importaciones/fotos";
import { savedTaobaoRate, taobaoFee } from "@/lib/taobao-fee";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { formatUSD } from "@/features/fx/convert";
import { quoteAmount, quoteDecimal, usdFromRmb } from "@/lib/taobao-quote";
import { dateToMs, newKey, parseMoney, todayYmd } from "./admin-form";

type Opt = { value: string; label: string };
type ItemRow = { productId: string; search?: string; quantity: string; price: string; invoiceKey?: string; ai?: AiInfo };
/** `group`: pedido al que pertenece el gasto leído de una captura (para «separar una compra por pedido»). */
type ExpRow = { kind: string; currency: string; amount: string; allocation: string; manual: string[]; certainty: string; description: string; group?: string };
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
const emptyExpense = (currency = "ARS", kind = "envio", certainty = "definitivo"): ExpRow => ({ kind, currency, amount: "", allocation: kind === "impuestos" ? "valor" : "unidades", manual: [], certainty, description: "" });
const CURRENCY_LABEL: Record<string, string> = { ARS: "Pesos (ARS)", USD: "Dólares (USD)", JPY: "Yenes (JPY)", RMB: "Yuanes (RMB)" };
const pesosText = (minor: number) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(minor / 100);
const yuan = (minor: number) => `¥${new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(minor / 100)}`;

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

export function PurchaseForm({ products, defaultStock = false, draft, managed = false, supplierNames = [], prefill, taobaoDefault = "3" }: { products: Opt[]; defaultStock?: boolean; draft?: Draft; managed?: boolean; supplierNames?: string[]; prefill?: PurchasePrefill; taobaoDefault?: string }) {
  const router = useRouter();
  const supplierList = useId();
  const productList = useId();
  const [rmbRate, setRmbRate] = useState(rateText(draft?.rmbPerUsd10k));
  const [usdRate, setUsdRate] = useState(rateText(draft?.usdToArs10k ?? (draft?.currency === "USD" ? draft.rateToArs10k : null)));
  const [paidUsd, setPaidUsd] = useState(moneyText(draft?.paidUsdMinor ?? null));
  const savedFee = draft?.expenses.find(x => x.kind === "comisiones_compra" && savedTaobaoRate(x.description));
  const [taobao,setTaobao] = useState(!!savedFee);
  const [feeRate,setFeeRate] = useState(savedTaobaoRate(savedFee?.description)?.replace(".", ",") ?? taobaoDefault);
  const [feeConfirmed,setFeeConfirmed] = useState(savedFee?.certainty === "definitivo");
  /** Compra leída con IA: revisión, capturas (en el navegador hasta guardar), posibles duplicadas y cómo agrupar los pedidos. */
  const [aiReview, setAiReview] = useState<PhotoReview | null>(null);
  const [aiCaptures, setAiCaptures] = useState<AiCapture[]>([]);
  const [aiDuplicates, setAiDuplicates] = useState<DuplicateHit[]>([]);
  const [grouping, setGrouping] = useState<"una" | "separar">("una");
  const [aiNotice, setAiNotice] = useState("");
  const [created, setCreated] = useState<Array<{ id: string; label: string }>>([]);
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
  const originalTotal = items.reduce((sum, item) => sum + (item.ai?.excluded ? 0 : (readMoney(item.price) ?? 0) * (/^\d+$/.test(item.quantity.trim()) ? Number(item.quantity) : 0)), 0);
  const aiMode = items.some((i) => i.ai);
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
      setTaobao(false); setAiReview(null); setAiNotice(""); setPaidUsd("");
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
      const blank = aiMode || items.every((it) => !it.productId && !it.price.trim() && !(it.search ?? "").trim());
      if (aiMode) { setAiReview(null); setAiNotice(""); setExps((a) => a.filter((x) => !x.group)); }
      const start = blank ? 0 : items.length;
      setItems(blank ? rows : [...items, ...rows]);
      setListResult({ lines, start, notes });
    } catch {
      setReading(null);
      setMsg({ ok: false, text: "No hay conexión. Volvé a intentar." });
    }
  }

  /** Renglón agregado a mano dentro de la tabla de IA (sin captura). */
  const manualAiRow = (): ItemRow => ({ productId: "", quantity: "", price: "", ai: { reviewed: true, excluded: null, intent: null, matchConfidence: null, line: {
    id: `manual-${Date.now()}`, captures: [], photos: [], originalName: "", translatedName: "Agregado a mano", code: null, language: null, game: "otro", kind: "otro", boxSize: null, variant: null, packsPerBox: null,
    grade: null, grader: null, certNumber: null, reference: null, store: null, quantity: null, unitMinor: null, listMinor: null, lineTotalMinor: null, confidence: "alta", notes: [], excluded: null, memoryKey: "" } } });
  const money = (minor: number) => currency === "ARS" ? pesosText(minor) : quoteAmount(minor, currency === "RMB" || currency === "JPY" ? currency : "USD");

  /** Pasa la lectura de las capturas al formulario: proveedor, fecha, pedidos, moneda, renglones y cargos del vendedor. No guarda nada. */
  function applyAi(r: PhotoReview, caps: AiCapture[]) {
    setInvoice(null); invoiceFile.current = null; setListResult(null); setMsg(null); setCreated([]); setAiNotice("");
    setAiReview(r); setAiCaptures(caps); setGrouping("una"); setAiDuplicates([]);
    const cur = r.currency === "unknown" ? currency : r.currency;
    if (r.supplier) setSupplier(r.supplier);
    if (r.date) setDate(r.date);
    const refs = [...new Set(r.lines.filter((l) => !l.excluded).map((l) => l.reference).filter(Boolean))] as string[];
    const refText = refs.join(", ");
    setReference(refText.length <= 120 ? refText : "");
    setNote(refText.length > 120 ? `Pedidos: ${refText}`.slice(0, 500) : "");
    setCurrency(cur); currencyRef.current = cur; setAutoRate(true); setRate(""); setRateNote("");
    if (cur === "RMB" || cur === "JPY") setRmbRate(rateText(crossQuotes.current[cur]));
    setPaidUsd(""); setTaobao(r.taobao && !r.feeIncluded); setFeeRate(taobaoDefault); setFeeConfirmed(false);
    const rows: ExpRow[] = [];
    for (const o of r.orders) {
      if (o.status === "cancelado" || o.status === "reembolsado") continue;
      const group = groupKey({ reference: o.reference, store: o.store });
      const tag = o.reference ? `pedido …${o.reference.slice(-6)}` : o.store ?? "captura";
      const charge = (amount: number | null, description: string) => { if (amount) rows.push({ ...emptyExpense(cur, "otros"), amount: moneyText(amount), allocation: "valor", description: `${description} · ${tag}`.slice(0, 120), group }); };
      charge(o.shippingMinor, "Envío del vendedor");
      charge(o.feesMinor, "Comisión de la plataforma (incluida en la captura)");
      charge(o.taxesMinor, "Impuestos cobrados por el vendedor");
    }
    setExps(rows); setExpOpen(rows.length > 0);
    setItems(r.lines.map((l, i) => ({
      productId: r.matches[i]?.productId ?? "", search: r.matches[i]?.productId ? undefined : (l.translatedName || l.originalName),
      quantity: l.quantity ? String(l.quantity) : "", price: moneyText(l.unitMinor), invoiceKey: l.memoryKey || undefined,
      ai: { line: l, matchConfidence: r.matches[i]?.confidence ?? null, reviewed: false, excluded: l.excluded, intent: null },
    })));
    setRowErrors({});
    if (r.currency === "unknown") setMsg({ ok: false, text: "No se pudo saber la moneda (¿yen o yuan?). Elegila arriba antes de guardar." });
    const total = r.lines.reduce((n, l) => n + (!l.excluded && l.quantity && l.unitMinor ? l.quantity * l.unitMinor : 0), 0);
    void fetch("/api/admin/compras/fotos/duplicados", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      supplier: r.supplier, date: r.date, currency: r.currency === "unknown" ? null : r.currency, totalMinor: total || null, references: refs.filter((x) => /^[A-Za-z0-9-]{4,60}$/.test(x)).slice(0, 50),
    }) }).then((res) => res.ok ? res.json() : null).then((d) => { if (d?.duplicates) setAiDuplicates(d.duplicates); }).catch(() => undefined);
  }

  const setAiRow = (i: number, patch: Partial<ItemRow>, ai?: Partial<AiInfo>) => {
    setItems((a) => a.map((x, k) => (k === i ? { ...x, ...patch, ...(ai && x.ai ? { ai: { ...x.ai, ...ai } } : {}) } : x)));
    setRowErrors((errors) => { if (!(i in errors)) return errors; const next = { ...errors }; delete next[i]; return next; });
  };

  /** Descuento general del pedido: baja los precios en proporción al valor y la suma queda EXACTA en lo pagado (puede partir un renglón por un centavo). */
  function distribute(c: OrderCheck) {
    if (c.netMinor === null || c.diffMinor === null || c.diffMinor <= 0) return;
    if (exps.some((x) => x.allocation === "manual")) { setMsg({ ok: false, text: "Hay gastos con reparto manual: pasalos a «por valor» o «por unidades» antes de repartir el descuento." }); return; }
    const src = c.rows.map((i) => ({ quantity: /^\d+$/.test(items[i].quantity.trim()) ? Number(items[i].quantity) : 0, unitMinor: readMoney(items[i].price) ?? 0 }));
    if (src.some((x) => x.quantity < 1 || x.unitMinor < 1)) { setMsg({ ok: false, text: "Completá la cantidad y el precio de los renglones del pedido antes de repartir." }); return; }
    let out: ReturnType<typeof distributeToTotal>;
    try { out = distributeToTotal(src, c.netMinor); } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "No se pudo repartir." }); return; }
    const next: ItemRow[] = [];
    items.forEach((it, i) => {
      const k = c.rows.indexOf(i);
      if (k < 0) { next.push(it); return; }
      let offset = 0;
      out.filter((o) => o.source === k).forEach((o, j) => {
        const ai = it.ai;
        const line = ai && { ...ai.line, photos: photosForSplit(ai.line, src[k].quantity, offset, o.quantity) };
        next.push({ ...it, quantity: String(o.quantity), price: moneyText(o.unitMinor),
          ai: ai && line ? { ...ai, split: j > 0 || ai.split, line } : undefined });
        offset += o.quantity;
      });
    });
    setItems(next); setRowErrors({}); setMsg(null);
    setAiNotice(`Descuento de ${money(c.diffMinor)} repartido por valor en ${c.label}: los productos suman exactamente ${money(c.netMinor)}.${next.length > items.length ? " Se partió un renglón para no perder un centavo." : ""}`);
  }

  function addCharge(c: OrderCheck) {
    if (c.diffMinor === null || c.diffMinor >= 0) return;
    setExps((a) => [...a, { ...emptyExpense(currency, "otros"), amount: moneyText(-c.diffMinor!), allocation: "valor", description: `Diferencia con lo pagado · ${c.label}`.slice(0, 120), group: c.key }]);
    setExpOpen(true);
    setAiNotice(`Se agregó ${money(-c.diffMinor)} como gasto «Otros» de ${c.label}.${taobao ? " Si esa diferencia es la comisión de la plataforma, desactivá «Aplicar comisión de Taobao» para no contarla dos veces." : ""}`);
  }

  /** Crea artículos internos para los renglones sin producto: interno, «pendiente de producto de tienda» o carta marcada para singles. */
  async function createArticles(list: number[], intent: Exclude<AiIntent, null>): Promise<string | null> {
    for (const i of list) {
      const l = items[i]?.ai?.line;
      if (!l) continue;
      const category = intent === "single" || l.kind === "carta" || l.kind === "carta_gradeada" ? "carta" : l.kind === "accesorio" ? "accesorio" : "otro";
      const note = intent === "single" ? "[single] Creado desde una compra con IA para publicar como single." : intent === "tienda_pendiente" ? "[pendiente-producto-tienda] Falta darlo de alta en el catálogo de la tienda." : undefined;
      try {
        const res = await fetch("/api/admin/compras", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "internal_article", title: (items[i].search?.trim() || l.translatedName || l.originalName).slice(0, 120), category, code: l.code ?? undefined, note }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return data?.error?.message ?? "No se pudo crear el artículo.";
        const a = data.article as { id: string; title: string; category: string; code: string | null };
        const option = { value: a.id, label: `${a.title} · interno (${a.category === "carta" ? "Carta individual" : a.category === "accesorio" ? "Accesorio" : "Otro artículo"})${a.code ? ` · ${a.code}` : ""}` };
        setProductOptions((o) => o.some((x) => x.value === option.value) ? o : [...o, option]);
        setAiRow(i, { productId: a.id, search: undefined }, { intent, reviewed: true, matchConfidence: null });
      } catch { return "No hay conexión. Volvé a intentar."; }
    }
    return null;
  }

  /** Lo que la IA leyó del renglón (va a `ai_data` de sus fotos; lo usan los singles). Sin datos personales. */
  const aiDataOf = (it: ItemRow) => {
    const l = it.ai!.line;
    return { originalName: l.originalName, translatedName: l.translatedName, code: l.code, variant: l.variant, language: l.language, game: l.game, kind: l.kind, boxSize: l.boxSize,
      grade: l.grade, grader: l.grader, certNumber: l.certNumber, reference: l.reference, store: l.store, unitPriceOriginalMinor: readMoney(it.price), currency, intent: it.ai!.intent };
  };
  /** Cartas gradeadas: una foto por ejemplar (unidad 1…n) cuando hay tantas fotos como unidades; si no, la foto es del renglón. */
  const photosOf = (it: ItemRow, capture: number) => {
    const l = it.ai!.line;
    const q = /^\d+$/.test(it.quantity.trim()) ? Number(it.quantity) : 0;
    const perUnit = l.kind === "carta_gradeada" && (l.photos.length === q || q === 1);
    return (perUnit ? l.photos : l.photos.slice(0, 1)).flatMap((p, k) => p.capture === capture ? [{ crop: { x: p.x, y: p.y, w: p.w, h: p.h }, unitIndex: perUnit ? Math.min(q, k + 1) : null }] : []);
  };
  /** Guarda las capturas (privadas) y los recortes de cada renglón, una captura por pedido HTTP. Devuelve cuántas fallaron. */
  async function uploadAiMedia(purchaseId: string, rows: ItemRow[]) {
    let failed = 0;
    for (const [c, cap] of aiCaptures.entries()) {
      const entries = rows.flatMap((it, position) => it.ai && it.ai.line.captures.includes(c) ? [{ position, photos: photosOf(it, c), aiData: aiDataOf(it) }] : []);
      if (!entries.length) continue;
      const form = new FormData();
      form.append("file", cap.blob, "captura.jpg");
      form.append("purchaseId", purchaseId);
      form.append("manifest", JSON.stringify({ items: entries }));
      const ok = await fetch("/api/admin/compras/fotos/guardar", { method: "POST", body: form }).then((r) => r.ok).catch(() => false);
      if (!ok) failed++;
    }
    return failed;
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
    // Los renglones ignorados (cancelados, recomendados, repetidos o descartados a mano) no se guardan. `kept[k]` = posición en el formulario.
    const kept = items.flatMap((it, i) => it.ai?.excluded ? [] : [i]);
    if (!kept.length) { setMsg({ ok: false, text: "No quedó ningún renglón para guardar: incluí al menos uno." }); return; }
    const itemBody = (i: number) => ({ productId: items[i].productId, quantity: /^\d+$/.test(items[i].quantity.trim()) ? Number(items[i].quantity) : NaN, unitPriceOriginalMinor: readMoney(items[i].price) ?? NaN });
    const problems: Record<number, string> = {};
    kept.forEach((i) => {
      const it = itemBody(i);
      const missing = [
        !it.productId && (items[i].search?.trim() ? "el producto no está en el catálogo: elegí uno existente o creá un artículo interno" : "falta elegir el producto"),
        (!Number.isInteger(it.quantity) || it.quantity < 1) && "falta la cantidad (número entero, mínimo 1)",
        !Number.isFinite(it.unitPriceOriginalMinor) && "falta el precio unitario",
      ].filter(Boolean);
      if (missing.length) problems[i] = missing.join(" · ");
    });
    if (Object.keys(problems).length) {
      setRowErrors(problems);
      const first = Number(Object.keys(problems)[0]);
      setMsg({ ok: false, text: `Revisá ${Object.keys(problems).length === 1 ? "el renglón marcado" : `los ${Object.keys(problems).length} renglones marcados`} en rojo. Renglón ${first + 1}${items[first].search ? ` («${items[first].search}»)` : ""}: ${problems[first]}. El resto de los datos se conserva.` });
      document.getElementById(aiMode ? `ia-p-${first}` : `c-p-${first}`)?.focus();
      return;
    }
    setRowErrors({});
    const expBody = (x: ExpRow, rows: number[]) => ({ kind: x.kind, currency: x.currency, amountMinor: x.certainty === "pendiente" ? null : readMoney(x.amount) ?? NaN, description: x.description, certainty: x.certainty, allocation: x.allocation, manual: x.allocation === "manual" ? Object.fromEntries(rows.map((i, k) => [String(k), (x.manual[i] ?? "").trim() ? readMoney(x.manual[i]) ?? NaN : 0])) : null });
    const bodyFor = (rows: number[], expRows: ExpRow[], extra: Record<string, unknown>) => ({
      ...(!draft && managed ? { purchaseName, ownStock } : {}), supplier: supplier.trim(), purchasedAt, currency, rateToArs10k: rate10k,
      rateNote: rateNote.trim() || (managed && autoRate && quote?.date && (currency === "RMB" || currency === "JPY") ? `USD/${currency} BCE del ${quote.date} · dólar del panel` : null), reference, note,
      ...(managed ? { rmbPerUsd10k, usdToArs10k: usdRateUsed, paidUsdMinor, taobaoBps, feeConfirmed } : {}),
      items: rows.map(itemBody), expenses: expRows.map((x) => expBody(x, rows)),
      ...(prefill && !draft ? { suggestions: prefill.suggestions } : {}),
      idempotencyKey: key.current, ...extra,
    });
    if (exps.some((x) => x.certainty !== "pendiente" && (!Number.isFinite(readMoney(x.amount) ?? NaN) || (x.allocation === "manual" && kept.some((i) => (x.manual[i] ?? "").trim() && readMoney(x.manual[i]) === null))))) { setMsg({ ok: false, text: "Revisá el importe de los gastos." }); return; }
    const groups = aiMode && grouping === "separar" ? [...new Set(kept.map((i) => groupKey(items[i].ai!.line)))] : [];
    if (groups.length > 1) return submitSeparate(groups, kept, bodyFor);
    const body = bodyFor(kept, exps, {});
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(managed ? "/api/admin/compras" : "/api/admin/costos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: managed ? draft ? "edit" : "create" : "create_purchase", purchaseId: draft?.id, ...body }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const rows = (data?.error?.details as { rows?: number[] } | undefined)?.rows;
        if (Array.isArray(rows)) setRowErrors(Object.fromEntries(rows.map((r) => [kept[r] ?? r, "este producto no está en el catálogo: elegí uno existente o creá un artículo interno"])));
        setMsg({ ok: false, text: data?.error?.message ?? "No se pudo guardar la compra." });
        return;
      }
      setMsg({ ok: true, text: data.replayed ? "Esa compra ya estaba cargada." : "Compra guardada en borrador. Revisala y confirmala para calcular los costos." });
      if (managed) {
        if (draft) { key.current = newKey(); router.refresh(); }
        else {
          // Factura importada: queda adjunta (privada) a la compra y se recuerda qué producto corresponde a cada nombre. Si falla, la compra ya está guardada.
          if (invoice && invoiceFile.current && !data.replayed) {
            const form = new FormData();
            form.append("file", invoiceFile.current);
            form.append("purchaseId", data.id);
            await fetch("/api/admin/compras/adjuntos", { method: "POST", body: form }).catch(() => undefined);
          }
          const failed = aiMode ? await uploadAiMedia(data.id, kept.map((i) => items[i])) : 0;
          await rememberPairs(kept);
          key.current = newKey();
          if (failed) { setMsg({ ok: true, text: `Compra guardada. ${failed === 1 ? "Una captura no se pudo guardar" : `${failed} capturas no se pudieron guardar`}: agregá las fotos desde el detalle.` }); setCreated([{ id: data.id, label: "Ver la compra" }]); return; }
          router.push(`/admin/compras/${data.id}`);
        }
        return;
      }
      key.current = newKey();
      setSupplier(""); setItems([{ productId: "", quantity: "", price: "" }]); setExps([]); setRate(""); setRateNote("");
      router.refresh();
    } catch {
      setMsg({ ok: false, text: "No hay conexión. No se guardó nada: lo que cargaste sigue acá, reintentá." });
    } finally {
      setBusy(false);
    }
  }

  /** Factura, lista pegada o capturas: se recuerda qué producto eligió el dueño para cada nombre o código (la próxima vez se propone solo). */
  async function rememberPairs(rows: number[]) {
    if (!invoice && !listResult && !aiMode) return;
    const pairs = rows.map((i) => items[i]).filter((it) => it.invoiceKey && it.productId).map((it) => ({ key: it.invoiceKey!, productId: it.productId }));
    if (pairs.length) await fetch("/api/admin/compras/factura", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pairs: pairs.slice(0, 100) }) }).catch(() => undefined);
  }

  /**
   * «Separar una compra por proveedor o número de pedido»: crea una compra por pedido, en orden, cada una con su referencia, sus renglones y sus cargos.
   * Idempotente: cada compra usa la clave base + su número; si algo falla a la mitad, reintentar no duplica las que ya se crearon.
   */
  async function submitSeparate(groups: string[], kept: number[], bodyFor: (rows: number[], expRows: ExpRow[], extra: Record<string, unknown>) => Record<string, unknown>) {
    if (exps.some((x) => !x.group)) { setMsg({ ok: false, text: "Al separar por pedido, los gastos agregados a mano se cargan después en cada compra. Quitalos o registrá todo como una sola compra." }); return; }
    if (paidUsd.trim()) { setMsg({ ok: false, text: "El total pagado en USD es de toda la compra: para separar por pedido, cargalo después en cada una o registrá una sola compra." }); return; }
    setBusy(true); setMsg(null);
    const done: Array<{ id: string; label: string }> = [];
    let failedMedia = 0;
    try {
      for (const [n, g] of groups.entries()) {
        const rows = kept.filter((i) => groupKey(items[i].ai!.line) === g);
        const first = items[rows[0]].ai!.line;
        const store = (first.store ?? "").trim();
        const body = bodyFor(rows, exps.filter((x) => x.group === g), {
          supplier: (store.length >= 2 ? store : supplier.trim()).slice(0, 80), reference: first.reference ?? null, note: note || null,
          idempotencyKey: `${key.current}-p${n + 1}`, ...(purchaseName.trim() ? { purchaseName: `${purchaseName.trim()} (${n + 1}/${groups.length})`.slice(0, 90) } : {}),
        });
        const res = await fetch("/api/admin/compras", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create", ...body }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const bad = (data?.error?.details as { rows?: number[] } | undefined)?.rows;
          if (Array.isArray(bad)) setRowErrors(Object.fromEntries(bad.map((r) => [rows[r] ?? r, "este producto no está en el catálogo: elegí uno existente o creá un artículo interno"])));
          setCreated(done);
          setMsg({ ok: false, text: `${done.length ? `Se guardaron ${done.length} de ${groups.length} compras. ` : ""}${first.reference ? `Pedido ${first.reference}` : "Una compra"}: ${data?.error?.message ?? "no se pudo guardar"}. Corregí y volvé a tocar «Guardar»: las ya guardadas no se duplican.` });
          return;
        }
        done.push({ id: data.id, label: first.reference ? `Pedido ${first.reference}` : store || `Compra ${n + 1}` });
        if (!data.replayed) failedMedia += await uploadAiMedia(data.id, rows.map((i) => items[i]));
      }
      await rememberPairs(kept);
      key.current = newKey();
      setCreated(done);
      setMsg({ ok: true, text: `Se registraron ${done.length} compras en borrador, una por pedido.${failedMedia ? ` ${failedMedia} capturas no se pudieron guardar: agregá las fotos desde cada compra.` : ""}` });
      router.refresh();
    } catch {
      setCreated(done);
      setMsg({ ok: false, text: `No hay conexión. ${done.length ? `Se guardaron ${done.length} de ${groups.length} compras; ` : ""}reintentá: las ya guardadas no se duplican.` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="scroll-mt-24 space-y-4" data-testid="form-compra">
      {prefill && !draft && <p className="rounded-lg bg-emerald/10 p-3 text-sm" data-testid="borrador-desde-lista">
        Borrador precargado desde la lista de compra ({prefill.orders.length} {prefill.orders.length === 1 ? "pedido" : "pedidos"}). Completá proveedor, moneda, cotización, precios y gastos.
        Podés sumar artículos para stock propio u otros pedidos. Al guardar, cada pedido muestra la asignación sugerida para que la revises y confirmes: guardar no marca nada como asignado.
      </p>}
      {managed && !draft && !prefill && <PurchasePhotos disabled={busy || !!reading}
        occupied={!!(supplier || reference || note || paidUsd || exps.length || items.some((i) => i.productId || i.search || i.price || i.quantity))}
        onReading={setReading} onApply={applyAi} />}
      {created.length > 0 && <div role="status" className="rounded-lg bg-emerald/10 p-3 text-sm" data-testid="compras-creadas">
        <p className="font-semibold">Compras guardadas:</p>
        <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">{created.map((c) => <li key={c.id}><a href={`/admin/compras/${c.id}`} className="font-semibold underline">{c.label}</a></li>)}</ul>
      </div>}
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
      <div id="compra-manual" className="grid scroll-mt-24 gap-3 sm:grid-cols-4">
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
        {currency !== "ARS" && <div><label htmlFor="c-cot" className={lbl}>Cotización usada ($ por {currency})</label><MoneyField currency="ARS"><input id="c-cot" inputMode="decimal" value={appliedRate} onChange={(e) => { setRate(e.target.value); setAutoRate(false); }} placeholder="Ej.: 210" className={field} /></MoneyField></div>}
        {currency !== "ARS" && <div className="sm:col-span-3"><label htmlFor="c-cotnota" className={lbl}>De dónde sale la cotización (opcional)</label><input id="c-cotnota" value={rateNote} onChange={(e) => setRateNote(e.target.value)} className={field} /></div>}
      </div>

      {managed && <div className="rounded-lg bg-paper-2 p-3">
        <div className="grid gap-3 sm:grid-cols-2">
          {(currency === "RMB" || currency === "JPY") && <label className={lbl}>{currency === "JPY" ? "Yenes por USD" : "Renminbi por USD"}<MoneyField currency={currency}><input inputMode="decimal" value={rmbRate} onChange={(e) => setRmbRate(e.target.value)} className={field} /></MoneyField></label>}
          {currency !== "USD" && <label className={lbl}>Pesos por USD<MoneyField currency="ARS"><input inputMode="decimal" value={usdRate} onChange={(e) => setUsdRate(e.target.value)} className={field} /></MoneyField></label>}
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
        {aiMode && <>
          {aiNotice && <p role="status" className="rounded-lg bg-emerald/10 p-2 text-sm">{aiNotice}</p>}
          <AiItemsTable currency={currency} rows={items} captures={aiCaptures} products={productOptions} productList={productList} money={money} onChange={setAiRow} onCreate={createArticles} />
          {Object.keys(rowErrors).length > 0 && <ul className="space-y-0.5 text-sm font-semibold text-vermilion" data-testid="renglon-con-error">{Object.entries(rowErrors).map(([k, v]) => <li key={k}>Renglón {Number(k) + 1}: {v}.</li>)}</ul>}
          {aiReview && <AiReviewSummary review={aiReview} rows={items} money={money} duplicates={aiDuplicates} grouping={grouping} onGrouping={setGrouping} onDistribute={distribute} onAddCharge={addCharge} />}
          <button type="button" onClick={() => setItems((a) => [...a, manualAiRow()])} className="min-h-11 rounded-lg border border-ink/40 px-4 text-sm font-semibold">+ Agregar renglón</button>
        </>}
        {!aiMode && items.map((it, i) => (
          <div key={i} className={rowErrors[i] ? "rounded-lg border-2 border-vermilion bg-vermilion/5 p-2" : undefined} data-testid={rowErrors[i] ? "renglon-con-error" : undefined}>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_auto] items-end gap-2 sm:grid-cols-[3fr_1fr_1fr_auto] [&>div]:min-w-0 [&>div:first-child]:col-span-full sm:[&>div:first-child]:col-span-1">
            <div><label htmlFor={`c-p-${i}`} className="sr-only">Producto {i + 1}</label><input id={`c-p-${i}`} type="search" list={productList} autoComplete="off" placeholder="Escribí un nombre o SKU" aria-invalid={rowErrors[i] ? true : undefined} aria-describedby={rowErrors[i] ? `c-err-${i}` : undefined} value={it.search ?? productOptions.find((p) => p.value === it.productId)?.label ?? ""} onChange={(e) => {
              const search = e.target.value;
              const match = productOptions.find((p) => p.label === search || p.value === search);
              setItem(i, { search: match?.label ?? search, productId: match?.value ?? "" });
            }} className={field} /></div>
            <div><label htmlFor={`c-q-${i}`} className="text-xs sm:sr-only">Cantidad<span className="sr-only"> {i + 1}</span></label><input id={`c-q-${i}`} inputMode="numeric" placeholder="Cantidad" value={it.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} className={field} /></div>
            <div><label htmlFor={`c-pr-${i}`} className="text-xs sm:sr-only">Precio unitario<span className="sr-only"> {i + 1}</span></label><MoneyField currency={currency}><input id={`c-pr-${i}`} inputMode="decimal" placeholder={`Precio (${currency})`} value={it.price} onChange={(e) => setItem(i, { price: e.target.value })} className={field} /></MoneyField></div>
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
        {!aiMode && <button type="button" onClick={() => setItems((a) => [...a, { productId: "", quantity: "", price: "" }])} className="min-h-11 rounded-lg border border-ink/40 px-4 text-sm font-semibold">+ Agregar artículo</button>}
      </fieldset>

      {managed && <div className="space-y-2 rounded-lg bg-paper-2 p-3">
        <p className="text-sm">Mercadería <b>{currency === "ARS" ? new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(originalTotal / 100) : quoteAmount(originalTotal, currency === "RMB" || currency === "JPY" ? currency : "USD")}</b>{currency !== "USD" && productUsd !== null && ` · ${formatUSD(productUsd)}`}</p>
        {currency === "RMB" && <div className="rounded-md bg-white p-3 text-sm" data-testid="comision-taobao">
          <label className="flex min-h-11 items-center gap-2 font-semibold"><input type="checkbox" checked={taobao} className="size-5 accent-emerald" onChange={e=>{setTaobao(e.target.checked);setFeeConfirmed(false);}}/>Aplicar comisión de Taobao</label>
          {taobao && aiReview?.feeIncluded && <p className="rounded bg-gold/25 p-2 text-xs font-semibold">La captura muestra un cargo de la plataforma: la comisión podría estar incluida. Si es así, desactivá esta casilla para no contarla dos veces.</p>}
          {!taobao && aiReview?.feeIncluded && <p className="text-xs text-ink/75">La captura ya muestra la comisión o un cargo de la plataforma: no se agrega de nuevo.</p>}
          {taobao && (useFee ? <>
            <label className="flex items-center gap-2">Porcentaje (%)<input className={field+" max-w-24"} inputMode="decimal" value={feeRate} onChange={e=>{setFeeRate(e.target.value);setFeeConfirmed(false);}} aria-label="Porcentaje de la comisión de Taobao"/></label>
            {validFee ? <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 tabular-nums sm:grid-cols-[auto_auto]" aria-live="polite">
              <dt>Mercadería</dt><dd className="text-right">{yuan(originalTotal)}</dd>
              <dt>Comisión Taobao {feeRate.replace(".", ",")}%</dt><dd className="text-right">{yuan(fee)}</dd>
              <dt className="font-bold">Total de compra</dt><dd className="text-right font-bold">{yuan(originalTotal + fee)}</dd>
              {rmbPerUsd10k ? <><dt>Equivalente USD</dt><dd className="text-right">{formatUSD(usdFromRmb(originalTotal + fee, rmbPerUsd10k))}</dd></> : null}
              {parseRate(appliedRate) ? <><dt>Equivalente ARS</dt><dd className="text-right">{pesosText(Math.round((originalTotal + fee) * parseRate(appliedRate)! / 10_000))}</dd></> : null}
            </dl> : <p>Ingresá un porcentaje válido.</p>}
            <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={feeConfirmed} onChange={e=>setFeeConfirmed(e.target.checked)} />Confirmar comisión como definitiva</label>
            <p className="text-xs text-ink/75">Se calcula sobre la mercadería neta (con descuentos), se reparte por valor y entra en el costo de cada unidad. Se recalcula al cambiar cantidades, precios o el porcentaje. Hasta confirmarla queda como estimación (y la compra no se puede cerrar).</p>
          </> : <p>Usamos la diferencia real con el total pagado en USD. El porcentaje de Taobao queda desactivado para no duplicar la comisión.</p>)}
        </div>}
        <label className={lbl}>Total pagado al agente o plataforma (USD, opcional)<MoneyField currency="USD"><input inputMode="decimal" value={paidUsd} onChange={(e) => setPaidUsd(e.target.value)} className={field} /></MoneyField></label>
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
              <div><label htmlFor={`g-k-${i}`} className={lbl}>Tipo</label><select id={`g-k-${i}`} value={x.kind} onChange={(e) => setExp(i, { kind: e.target.value, allocation: e.target.value === "impuestos" ? "valor" : "unidades" })} className={field}><option value="envio">Envío</option><option value="impuestos">Aduana e impuestos</option><option value="otros">Otros (comisiones, cargos)</option></select></div>
              <div><label htmlFor={`g-c-${i}`} className={lbl}>Moneda</label><select id={`g-c-${i}`} value={x.currency} onChange={(e) => setExp(i, { currency: e.target.value })} className={field}>
                {[...new Set([...expenseCurrencies, x.currency])].map((c) => <option key={c} value={c}>{CURRENCY_LABEL[c] ?? c}</option>)}
              </select></div>
              <div><label htmlFor={`g-a-${i}`} className={lbl}>Importe ({x.currency})</label><MoneyField currency={x.currency}><input id={`g-a-${i}`} inputMode="decimal" disabled={x.certainty === "pendiente"} placeholder="0" value={x.amount} onChange={(e) => setExp(i, { amount: e.target.value })} className={field} /></MoneyField></div>
              <div><label htmlFor={`g-r-${i}`} className={lbl}>Cómo se reparte</label><select id={`g-r-${i}`} value={x.allocation} onChange={(e) => setExp(i, { allocation: e.target.value, manual: items.map(() => "") })} className={field}><option value="unidades">{x.kind === "envio" ? "Según el tamaño" : "Por unidades"}</option><option value="valor">Por valor</option><option value="manual">Manual</option></select></div>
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
            {x.certainty !== "pendiente" && x.allocation === "manual" && <div className="mt-2 grid gap-2 sm:grid-cols-3">{items.map((it, k) => <div key={k}><label htmlFor={`g-m-${i}-${k}`} className="block text-xs">En {x.currency}, para el artículo {k + 1}{it.productId ? ` (${productOptions.find((p) => p.value === it.productId)?.label ?? ""})` : ""}</label><MoneyField currency={x.currency}><input id={`g-m-${i}-${k}`} inputMode="decimal" value={x.manual[k] ?? ""} onChange={(e) => setExp(i, { manual: items.map((_, q) => (q === k ? e.target.value : x.manual[q] ?? "")) })} className={field} /></MoneyField></div>)}</div>}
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
        <span>{c.label} · <span className="text-ink/70">{c.key === "shipping" ? "Envío, según el tamaño" : c.key === "duties" || c.key === "mpf" ? "Aduana e impuestos, por valor" : "Otros, por valor"}</span></span><b>{money(c.amountMinor)}</b>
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
