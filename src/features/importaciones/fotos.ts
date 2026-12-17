import { z } from "zod/v4";

/**
 * Compras cargadas desde capturas con IA (16/12/2026). Lógica PURA (sirve en el navegador y en el servidor):
 *  - el esquema que se le pide a la IA (todo texto de la captura es dato: lo decide el prompt de `fotos-ia.ts`);
 *  - normalización de cada tanda (importes como texto → centavos enteros, números de pedido SIEMPRE como texto, yen/yuan, renglones descartados);
 *  - unión de tandas (capturas superpuestas, pedidos que continúan, productos iguales en pedidos distintos);
 *  - reparto EXACTO de un descuento general y estado de cada renglón.
 * Nada de esto guarda ni modifica importes en silencio: cada cambio lo propone y lo aplica el dueño.
 */

export const PLATFORMS = ["taobao", "tmall", "alibaba_1688", "samurai", "tienda_japonesa", "whatsapp", "particular", "otro"] as const;
export const LINE_KINDS = ["caja", "sobre", "caja_especial", "kit", "carta", "carta_gradeada", "accesorio", "otro"] as const;
export const GAMES = ["pokemon", "one_piece", "dragon_ball", "lorcana", "otro"] as const;
export type Platform = (typeof PLATFORMS)[number];
export type LineKind = (typeof LINE_KINDS)[number];

const box = z.object({
  image: z.number().int().describe("Número de imagen (1, 2, …) donde está la foto del artículo"),
  x: z.number().describe("Borde izquierdo de la foto del artículo, fracción 0-1 del ancho"),
  y: z.number().describe("Borde superior, fracción 0-1 del alto"),
  w: z.number().describe("Ancho, fracción 0-1"),
  h: z.number().describe("Alto, fracción 0-1"),
});

/** Salida estructurada que se le pide a la IA. Importes como texto decimal («84.50», sin separador de miles) para no perder centavos. */
export const PhotoOutput = z.object({
  images: z.array(z.object({
    index: z.number().int(),
    kind: z.enum(["pedido", "carrito", "lista_precios", "factura", "comprobante", "producto", "otro"]),
    continuesPrevious: z.boolean().describe("true si la imagen continúa un pedido que empezó en la imagen anterior"),
    sameAsImage: z.number().int().nullable().describe("Si muestra exactamente lo mismo que otra imagen, su número"),
  })),
  supplier: z.string().nullable().describe("Tienda o vendedor principal"),
  platform: z.enum(PLATFORMS),
  currency: z.enum(["RMB", "JPY", "USD", "ARS", "unknown"]),
  currencyEvidence: z.string().nullable().describe("Lo que indica la moneda: 元, 円, CNY, JPY, US$, «¥ en Taobao», etc."),
  date: z.string().nullable().describe("Fecha de la compra AAAA-MM-DD"),
  feeIncluded: z.boolean().describe("true si ya figura un cargo de servicio/comisión de la plataforma o del agente"),
  orders: z.array(z.object({
    reference: z.string().nullable().describe("Número de pedido EXACTO como texto (puede tener 19 dígitos o más)"),
    store: z.string().nullable(),
    date: z.string().nullable(),
    status: z.enum(["pagado", "cancelado", "reembolsado", "pendiente", "desconocido"]),
    merchandise: z.string().nullable().describe("Subtotal de productos antes de descuentos generales"),
    discount: z.string().nullable().describe("Descuento general del pedido (cupones, rebajas), positivo"),
    shipping: z.string().nullable().describe("Envío cobrado por el vendedor"),
    fees: z.string().nullable().describe("Comisión o cargo de servicio de la plataforma/agente"),
    taxes: z.string().nullable(),
    totalPaid: z.string().nullable().describe("Total efectivamente pagado del pedido (实付款)"),
  })),
  lines: z.array(z.object({
    image: z.number().int().describe("Imagen donde aparece el renglón"),
    order: z.string().nullable().describe("Número de pedido al que pertenece"),
    store: z.string().nullable(),
    originalName: z.string().describe("Nombre tal como aparece, sin precios ni cantidades"),
    translatedName: z.string().describe("Nombre comercial en inglés con formato (Booster Box, Slim Box, Jumbo Box, Booster Pack, carta)"),
    code: z.string().nullable().describe("Código de colección: SV8a, M6, OP-14, FB02, CSV5C…"),
    language: z.enum(["ja", "zh", "zh-TW", "en", "ko", "es", "otro"]).nullable(),
    game: z.enum(GAMES),
    kind: z.enum(LINE_KINDS),
    boxSize: z.enum(["slim", "jumbo", "normal"]).nullable(),
    variant: z.string().nullable(),
    packsPerBox: z.number().int().nullable().describe("Sobres que trae cada caja (NO es la cantidad comprada)"),
    grade: z.string().nullable(),
    grader: z.string().nullable().describe("PSA, BGS, CGC, ARS…"),
    certNumber: z.string().nullable(),
    quantity: z.number().int().nullable().describe("Unidades compradas (×N)"),
    unitPrice: z.string().nullable().describe("Precio unitario efectivamente cobrado (no el tachado)"),
    listPrice: z.string().nullable().describe("Precio tachado u original, solo informativo"),
    lineTotal: z.string().nullable().describe("Subtotal del renglón si aparece"),
    status: z.enum(["comprado", "cancelado", "recomendado", "reembolsado"]),
    photos: z.array(box),
    confidence: z.enum(["alta", "media", "baja"]),
    doubt: z.string().nullable(),
  })),
  warnings: z.array(z.string()),
});
export type PhotoOutput = z.infer<typeof PhotoOutput>;

export type Crop = { x: number; y: number; w: number; h: number };
export type CaptureRef = { capture: number } & Crop;
export type Currency = "RMB" | "JPY" | "USD" | "ARS" | "unknown";
export type Excluded = "cancelado" | "recomendado" | "reembolsado" | "repetido" | "ignorado" | null;

export type ReviewLine = {
  id: string;
  /** Capturas (índice global) donde aparece el renglón. */
  captures: number[];
  photos: CaptureRef[];
  originalName: string; translatedName: string; code: string | null; language: string | null; game: string; kind: LineKind;
  boxSize: string | null; variant: string | null; packsPerBox: number | null; grade: string | null; grader: string | null; certNumber: string | null;
  reference: string | null; store: string | null;
  quantity: number | null; unitMinor: number | null; listMinor: number | null; lineTotalMinor: number | null;
  confidence: "alta" | "media" | "baja"; notes: string[]; excluded: Excluded;
  memoryKey: string;
};
export type ReviewOrder = {
  reference: string | null; store: string | null; date: string | null; status: string;
  merchandiseMinor: number | null; discountMinor: number | null; shippingMinor: number | null; feesMinor: number | null; taxesMinor: number | null; totalPaidMinor: number | null;
};
export type BatchReview = {
  supplier: string; platform: Platform; currency: Currency; date: string | null; feeIncluded: boolean;
  orders: ReviewOrder[]; lines: ReviewLine[]; warnings: string[];
  images: PhotoOutput["images"];
};
export type LineMatch = { productId: string | null; confidence: "recordado" | "propuesto" | null };
export type PhotoReview = Omit<BatchReview, "images"> & { matches: LineMatch[]; captureCount: number; taobao: boolean };

const CHINESE: Platform[] = ["taobao", "tmall", "alibaba_1688"];
const JAPANESE: Platform[] = ["samurai", "tienda_japonesa"];
export const isTaobao = (platform: string) => platform === "taobao" || platform === "tmall";
const clean = (s: string | null | undefined, max: number) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** «84.50» → 8450. Estricto: sin separador de miles; coma o punto decimal con hasta 2 decimales. Ilegible → null. */
export function photoMinor(value: string | null | undefined): number | null {
  const v = (value ?? "").trim().replace(/^[¥￥$€]|[元円]$/g, "").trim();
  if (!/^\d{1,10}(?:[.,]\d{1,2})?$/.test(v)) return null;
  const [int, dec = ""] = v.split(/[.,]/);
  const n = Number(int) * 100 + Number(dec.padEnd(2, "0"));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
const amount0 = (value: string | null | undefined) => (value ?? "").trim() === "0" || /^0+(?:[.,]0+)?$/.test((value ?? "").trim()) ? 0 : photoMinor(value);

/** Número de pedido: SIEMPRE texto (los de Taobao pasan los 19 dígitos y Number los rompe). */
export function cleanReference(value: string | null | undefined): string | null {
  const v = (value ?? "").replace(/[\s:#：]/g, "").replace(/^(?:pedido|order|订单号|订单编号|注文番号)/i, "");
  return /^[A-Za-z0-9-]{4,60}$/.test(v) ? v : null;
}

/** Clave para recordar la asociación nombre leído → producto (misma tabla que factura y lista, prefijo propio). */
export function photoMemoryKey(originalName: string, variant?: string | null): string {
  const n = `${originalName} ${variant ?? ""}`.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
  return `foto:${n}`.slice(0, 160);
}

/** Yen o yuan: el símbolo ¥ solo no alcanza. Decide con la evidencia escrita y la plataforma; si no hay forma de saberlo, «unknown». */
export function decideCurrency(platform: Platform, read: Currency, evidence: string | null): { currency: Currency; warning: string | null } {
  const e = (evidence ?? "").toLowerCase();
  const yuan = /元|cny|rmb|人民币|yuan/.test(e);
  const yen = /円|jpy|日元|yen/.test(e);
  if (yuan && yen) return { currency: "unknown", warning: "La captura muestra yuanes y yenes. Elegí la moneda de la compra." };
  if (yuan) return { currency: "RMB", warning: read === "JPY" ? "La lectura decía yenes, pero la captura indica yuanes (元/CNY): se usa RMB." : null };
  if (yen) return { currency: "JPY", warning: read === "RMB" ? "La lectura decía yuanes, pero la captura indica yenes (円/JPY): se usa JPY." : null };
  if (/us\$|usd|u\$s/.test(e)) return { currency: "USD", warning: null };
  if (CHINESE.includes(platform)) return { currency: "RMB", warning: read === "JPY" ? "¥ en una plataforma china se toma como yuan (RMB). Revisalo." : null };
  if (JAPANESE.includes(platform)) return { currency: "JPY", warning: read === "RMB" ? "¥ en una tienda japonesa se toma como yen (JPY). Revisalo." : null };
  if (read === "RMB" || read === "JPY") return { currency: "unknown", warning: "No se distingue si ¥ es yen o yuan. Elegí la moneda de la compra." };
  return { currency: read, warning: read === "unknown" ? "No se identificó la moneda. Elegila antes de guardar." : null };
}

const validDate = (d: string | null | undefined) => d && /^\d{4}-\d{2}-\d{2}$/.test(d) && z.iso.date().safeParse(d).success ? d : null;
const clamp01 = (n: number) => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));
function cleanBox(b: { image: number; x: number; y: number; w: number; h: number }, images: number): (Crop & { image: number }) | null {
  if (!Number.isInteger(b.image) || b.image < 1 || b.image > images) return null;
  const x = clamp01(b.x), y = clamp01(b.y);
  const w = Math.min(clamp01(b.w), 1 - x), h = Math.min(clamp01(b.h), 1 - y);
  return w >= 0.02 && h >= 0.01 ? { image: b.image, x, y, w, h } : null;
}
const fold = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/** Identidad de un renglón para detectar repetidos por capturas superpuestas. Incluye el pedido: lo mismo en pedidos distintos NO es repetido. */
export const lineIdentity = (l: Pick<ReviewLine, "reference" | "originalName" | "translatedName" | "variant" | "quantity" | "unitMinor">) =>
  JSON.stringify([l.reference ?? "", fold(l.originalName || l.translatedName), fold(l.variant ?? ""), l.quantity, l.unitMinor]);

/**
 * Normaliza una tanda leída. `captures` = índices globales de las imágenes de la tanda (en orden); `previousReference` = último pedido de la tanda anterior
 * (si la primera imagen continúa ese pedido, los renglones sin número lo heredan).
 */
export function normalizeBatch(input: PhotoOutput, opts: { captures: number[]; previousReference?: string | null; batch?: number } = { captures: [0] }): BatchReview {
  const warnings = input.warnings.slice(0, 8).map((s) => clean(s, 250)).filter(Boolean);
  const platform = (PLATFORMS as readonly string[]).includes(input.platform) ? input.platform : "otro";
  const { currency, warning } = decideCurrency(platform, input.currency, input.currencyEvidence);
  if (warning) warnings.push(warning);
  const images = opts.captures.length;
  const continues = input.images.find((i) => i.index === 1)?.continuesPrevious ?? false;
  const inherited = continues ? cleanReference(opts.previousReference) : null;
  const orders: ReviewOrder[] = input.orders.map((o) => ({
    reference: cleanReference(o.reference), store: clean(o.store, 80) || null, date: validDate(o.date), status: o.status,
    merchandiseMinor: photoMinor(o.merchandise), discountMinor: amount0(o.discount), shippingMinor: amount0(o.shipping),
    feesMinor: amount0(o.fees), taxesMinor: amount0(o.taxes), totalPaidMinor: photoMinor(o.totalPaid),
  }));
  const singleOrder = orders.length === 1 ? orders[0].reference : null;
  const seen = new Set<string>();
  const lines: ReviewLine[] = input.lines.map((l, k) => {
    const notes: string[] = [];
    let reference = cleanReference(l.order);
    if (l.order && !reference) notes.push(`Número de pedido ilegible («${clean(l.order, 40)}»).`);
    if (!reference && (inherited && l.image === 1)) { reference = inherited; notes.push("Continúa el pedido de la captura anterior."); }
    if (!reference) reference = singleOrder;
    const quantity = l.quantity !== null && Number.isInteger(l.quantity) && l.quantity > 0 && l.quantity <= 100_000 ? l.quantity : null;
    let unitMinor = photoMinor(l.unitPrice);
    const listMinor = photoMinor(l.listPrice);
    const lineTotalMinor = photoMinor(l.lineTotal);
    if (quantity && lineTotalMinor) {
      if (!unitMinor && lineTotalMinor % quantity === 0) { unitMinor = lineTotalMinor / quantity; notes.push("Precio unitario calculado con el subtotal del renglón."); }
      else if (unitMinor && unitMinor * quantity !== lineTotalMinor) {
        if (lineTotalMinor % quantity === 0 && unitMinor === listMinor) { unitMinor = lineTotalMinor / quantity; notes.push("Se ignoró el precio tachado: se usó el subtotal cobrado."); }
        else if (unitMinor === lineTotalMinor && quantity > 1) { unitMinor = lineTotalMinor % quantity === 0 ? lineTotalMinor / quantity : null; notes.push("El precio leído parecía el total del renglón: se dividió por la cantidad."); }
        else notes.push("Precio unitario × cantidad no coincide con el subtotal del renglón.");
      }
    }
    if (unitMinor && listMinor && unitMinor === listMinor && lineTotalMinor === null && l.confidence !== "alta") notes.push("Verificá que no sea el precio tachado.");
    if (quantity && l.packsPerBox && quantity === l.packsPerBox && (l.kind === "caja" || l.kind === "caja_especial")) notes.push(`¿Compraste ${quantity} cajas? ${l.packsPerBox} es la cantidad de sobres por caja.`);
    const order = orders.find((o) => o.reference && o.reference === reference);
    if (unitMinor && quantity && quantity > 1 && order?.totalPaidMinor === unitMinor) notes.push("El precio coincide con el total del pedido: revisá que sea el unitario.");
    if (currency === "JPY" && unitMinor && unitMinor % 100) notes.push("Un precio en yenes con centavos: ¿no será en yuanes?");
    if (l.doubt) notes.push(clean(l.doubt, 200));
    const photos = l.photos.map((b) => cleanBox(b, images)).filter((b): b is Crop & { image: number } => !!b).slice(0, 20)
      .map(({ image, ...crop }) => ({ capture: opts.captures[image - 1], ...crop }));
    const image = Number.isInteger(l.image) && l.image >= 1 && l.image <= images ? l.image : 1;
    const base = {
      id: `${opts.batch ?? 0}-${k}`, captures: [...new Set([opts.captures[image - 1], ...photos.map((p) => p.capture)])], photos,
      originalName: clean(l.originalName, 150), translatedName: clean(l.translatedName, 150) || clean(l.originalName, 150),
      code: clean(l.code, 30) || null, language: l.language, game: l.game, kind: l.kind, boxSize: l.boxSize, variant: clean(l.variant, 80) || null,
      packsPerBox: l.packsPerBox, grade: clean(l.grade, 20) || null, grader: clean(l.grader, 20) || null, certNumber: clean(l.certNumber, 40) || null,
      reference, store: clean(l.store, 80) || order?.store || null, quantity, unitMinor, listMinor, lineTotalMinor,
      confidence: l.confidence, notes, memoryKey: photoMemoryKey(clean(l.originalName, 150) || clean(l.translatedName, 150), l.variant),
    };
    const cancelled = order && (order.status === "cancelado" || order.status === "reembolsado") ? order.status : null;
    let excluded: Excluded = l.status !== "comprado" ? l.status : cancelled;
    const id = lineIdentity(base);
    if (!excluded && seen.has(id)) { excluded = "repetido"; notes.push(reference ? "Aparece dos veces en el mismo pedido (capturas superpuestas)." : "Posible repetido por capturas superpuestas: incluilo si es otra compra."); }
    if (!excluded) seen.add(id);
    return { ...base, excluded };
  });
  const dropped = lines.filter((l) => l.excluded && l.excluded !== "repetido").length;
  if (dropped) warnings.push(`${dropped === 1 ? "Un renglón quedó" : `${dropped} renglones quedaron`} fuera (cancelado, reembolsado o recomendado). Podés incluirlos si corresponde.`);
  return { supplier: clean(input.supplier, 80) || (isTaobao(platform) ? "Taobao" : ""), platform, currency, date: validDate(input.date), feeIncluded: input.feeIncluded, orders, lines, warnings, images: input.images };
}

/** Une las tandas en una sola revisión: repetidos entre capturas, pedidos que siguen en otra tanda y avisos sin repetir. */
export function mergeBatches(parts: Array<{ batch: BatchReview; matches: LineMatch[] }>, captureCount: number): PhotoReview {
  const lines: ReviewLine[] = [];
  const matches: LineMatch[] = [];
  const seen = new Set<string>();
  const warnings: string[] = [];
  const orders: ReviewOrder[] = [];
  const currencies = new Set<Currency>();
  for (const { batch, matches: m } of parts) {
    currencies.add(batch.currency);
    for (const w of batch.warnings) if (!warnings.includes(w)) warnings.push(w);
    for (const o of batch.orders) {
      const same = o.reference ? orders.find((x) => x.reference === o.reference) : orders.find((x) => !x.reference && !o.reference && x.store === o.store && x.totalPaidMinor === o.totalPaidMinor);
      if (!same) { orders.push({ ...o }); continue; }
      for (const key of Object.keys(o) as (keyof ReviewOrder)[]) if (same[key] === null && o[key] !== null) (same as Record<string, unknown>)[key] = o[key];
    }
    batch.lines.forEach((l, k) => {
      const line = { ...l, notes: [...l.notes] };
      const id = lineIdentity(line);
      if (!line.excluded && seen.has(id)) {
        line.excluded = "repetido";
        line.notes.push(line.reference ? "Ya leído en otra captura del mismo pedido (capturas superpuestas)." : "Posible repetido de otra captura: incluilo si es otra compra.");
      }
      if (!line.excluded) seen.add(id);
      lines.push(line);
      matches.push(m[k] ?? { productId: null, confidence: null });
    });
  }
  const real = [...currencies].filter((c) => c !== "unknown");
  const currency: Currency = real.length === 1 && !currencies.has("unknown") ? real[0] : real.length === 1 ? real[0] : "unknown";
  if (real.length > 1) warnings.push("Las capturas tienen monedas distintas. Separá las compras por moneda.");
  const first = parts[0]?.batch;
  const platform = first?.platform ?? "otro";
  const dates = [...new Set(parts.map((p) => p.batch.date).filter(Boolean))] as string[];
  if (dates.length > 1) warnings.push(`Hay fechas distintas (${dates.join(", ")}). Se usa la más temprana.`);
  const suppliers = [...new Set(parts.map((p) => p.batch.supplier).filter(Boolean))];
  const ordered = [...dates].sort();
  const date = ordered[0] ?? null;
  if (!date) warnings.push("Completá la fecha de compra.");
  return {
    supplier: isTaobao(platform) ? (platform === "tmall" ? "Tmall" : "Taobao") : suppliers[0] ?? "", platform, currency: real.length > 1 ? "unknown" : currency, date,
    feeIncluded: parts.some((p) => p.batch.feeIncluded), orders, lines, matches, warnings, captureCount, taobao: isTaobao(platform) && currency === "RMB",
  };
}

/** Al partir un renglón por centavos, cada ejemplar conserva su recorte en el orden original. */
export function photosForSplit(line: Pick<ReviewLine, "kind" | "photos">, total: number, start: number, quantity: number) {
  if (quantity === total) return line.photos;
  if (line.kind === "carta_gradeada" && line.photos.length === total) return line.photos.slice(start, start + quantity);
  // La referencia compartida corresponde al renglón completo, incluso después del reparto.
  return line.photos.slice(0, 1);
}

/**
 * Lleva la suma de los renglones a `target` (centavos) repartiendo la diferencia en proporción al valor, sin perder ni sobrar un centavo.
 * Primero ajusta el precio unitario de cada renglón; si sobra algún centavo que no se puede expresar con precios enteros, separa unidades de un
 * renglón con 1 centavo de diferencia (renglón partido). Devuelve los renglones nuevos con el índice del renglón original.
 */
export function distributeToTotal(rows: Array<{ quantity: number; unitMinor: number }>, target: number): Array<{ source: number; quantity: number; unitMinor: number }> {
  const sum = rows.reduce((n, r) => n + BigInt(r.quantity) * BigInt(r.unitMinor), 0n);
  const T = BigInt(target);
  if (!rows.length || sum <= 0n || T <= 0n || rows.some((r) => r.quantity < 1 || r.unitMinor < 1)) throw new Error("Nada para repartir.");
  if (T < BigInt(rows.reduce((n, r) => n + r.quantity, 0))) throw new Error("El total no alcanza para un centavo por unidad.");
  const unit = rows.map((r) => {
    const num = BigInt(r.unitMinor) * T;
    const u = (num * 2n + sum) / (sum * 2n);
    return u < 1n ? 1n : u;
  });
  let rest = T - rows.reduce((n, r, i) => n + BigInt(r.quantity) * unit[i], 0n);
  const out: Array<{ source: number; quantity: number; unitMinor: bigint }> = rows.map((r, i) => ({ source: i, quantity: r.quantity, unitMinor: unit[i] }));
  // 1) un renglón de una sola unidad absorbe toda la diferencia (sin partir nada)
  if (rest !== 0n) {
    const single = out.filter((r) => r.quantity === 1 && r.unitMinor + rest >= 1n).sort((a, b) => Number(b.unitMinor - a.unitMinor))[0];
    if (single) { single.unitMinor += rest; rest = 0n; }
  }
  // 2) si no, se reparten centavos de a una unidad empezando por los renglones con más unidades (parte a lo sumo los necesarios)
  const order = out.map((_, i) => i).sort((a, b) => out[b].quantity - out[a].quantity || a - b);
  for (const i of order) {
    if (rest === 0n) break;
    const sign = rest > 0n ? 1n : -1n;
    const row = out[i];
    if (row.unitMinor + sign < 1n) continue;
    const abs = rest > 0n ? rest : -rest;
    const k = Number(abs < BigInt(row.quantity) ? abs : BigInt(row.quantity));
    if (k === row.quantity) row.unitMinor += sign;
    else {
      row.quantity -= k;
      out.push({ source: row.source, quantity: k, unitMinor: row.unitMinor + sign });
    }
    rest -= sign * BigInt(k);
  }
  if (rest !== 0n) throw new Error("No se pudo repartir exacto.");
  return out.sort((a, b) => a.source - b.source || (a.unitMinor < b.unitMinor ? -1 : 1)).map((r) => ({ ...r, unitMinor: Number(r.unitMinor) }));
}

/** Importe neto de mercadería que se pagó en un pedido: total pagado menos envío, cargos e impuestos; si no hay total, subtotal menos descuento. */
export function orderNetMerchandise(o: ReviewOrder): number | null {
  if (o.totalPaidMinor !== null) {
    const net = o.totalPaidMinor - (o.shippingMinor ?? 0) - (o.feesMinor ?? 0) - (o.taxesMinor ?? 0);
    return net > 0 ? net : null;
  }
  if (o.merchandiseMinor !== null) return o.merchandiseMinor - (o.discountMinor ?? 0) > 0 ? o.merchandiseMinor - (o.discountMinor ?? 0) : null;
  return null;
}

export type RowState = "verde" | "amarillo" | "rojo" | "ignorado";
/** Estado de un renglón de la tabla: rojo falta algo o es inconsistente, amarillo dudoso sin revisar, verde identificado. */
export function rowState(r: { excluded?: Excluded; quantity: string; price: string; productId: string; notes?: string[]; confidence?: string; matchConfidence?: string | null; reviewed?: boolean }): RowState {
  if (r.excluded) return "ignorado";
  if (!/^\d+$/.test(r.quantity.trim()) || Number(r.quantity) < 1 || !r.price.trim() || !r.productId) return "rojo";
  if (!r.reviewed && ((r.notes?.length ?? 0) > 0 || (r.confidence && r.confidence !== "alta") || r.matchConfidence === "propuesto")) return "amarillo";
  return "verde";
}

/** Agrupa renglones por pedido (o por tienda si no hay número) para registrar una compra por pedido. */
export const groupKey = (l: { reference: string | null; store: string | null }) => l.reference ?? (l.store ? `tienda:${l.store}` : "sin-pedido");
