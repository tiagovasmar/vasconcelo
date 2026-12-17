import "server-only";
import { createHash } from "node:crypto";
import { asc, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { costPurchaseItems, singleUnits } from "@/db/schema";
import type { Actor } from "@/features/catalog/overrides";
import { createPurchase, purchaseIdForKey } from "@/features/costos/service";
import { jpyQuote, rmbQuote } from "@/features/fx/ecb";
import { currentRate } from "@/features/fx/service";
import { createInternalArticle } from "@/features/importaciones/internal-articles";
import { saveSupplierPhoto } from "@/features/importaciones/item-media";
import { getTaobaoFeeBps } from "@/features/importaciones/taobao-settings";
import { SaleError } from "@/features/sales/errors";
import { EXCEL_CURRENCIES, allowedPhotoUrl, markError, markWarning, parseSinglesWorkbook, type ExcelCurrency, type ExcelParse, type ExcelRow } from "./excel";
import { GRADER_LABEL, type FieldMeta } from "./modelo";
import { createFromPurchase, duplicateCerts, refreshIdentity } from "./servicio";

/**
 * Importación de singles desde la planilla (ver `excel.ts` y docs/SINGLES-E-HISTORIAS.md):
 *  1. Revisar: lee el archivo, valida cada fila y marca certificaciones que ya existen en la tienda. No escribe nada.
 *  2. Importar: las filas sin errores entran por el MISMO camino que una compra cargada a mano (compra → artículo interno «carta» → renglón →
 *     singles), así el costo, la comisión de Taobao y la trazabilidad funcionan igual. Una compra por moneda. El precio pagado es el costo; el precio
 *     sugerido se guarda aparte y el precio de venta queda VACÍO (lo elige el dueño). Nada se publica.
 *  Reimportar el mismo archivo no duplica: la clave de la compra es el sha256 del archivo y cada unidad genera como mucho un single.
 */
type Q = Db;
const fail = (status: number, message: string): never => { throw new SaleError(status, status === 400 ? "invalid_input" : "order_rule", message); };
const RATE_SCALE = 10_000;
const PHOTO_MAX_BYTES = 8 * 1024 * 1024;
const excelKey = (fileKey: string, currency: ExcelCurrency) => `excel-${fileKey}-${currency}`;

export type ExcelReview = ExcelParse & { fileKey: string; importable: number; units: number; byCurrency: Partial<Record<ExcelCurrency, number>> };

export async function reviewSinglesExcel(db: Q, data: Buffer, filename: string): Promise<ExcelReview> {
  let parsed: ExcelParse;
  try { parsed = await parseSinglesWorkbook(data, filename); } catch { return fail(400, "No pudimos leer el archivo. Subí la planilla en Excel (.xlsx) o CSV."); }
  if (!parsed.sheet) fail(400, "No encontramos una hoja con la columna «carta». Usá la plantilla.");
  if (!parsed.rows.length) fail(400, "La planilla no tiene filas con cartas.");
  if (parsed.missingColumns.length) fail(400, `Faltan columnas obligatorias: ${parsed.missingColumns.join(", ")}.`);
  const fileKey = createHash("sha256").update(data).digest("hex").slice(0, 40);
  // Las cartas que creó ESTE mismo archivo (reimportación) no son duplicados: se reconocen y no se vuelven a crear.
  const ownPurchases = new Set(EXCEL_CURRENCIES.map((c) => purchaseIdForKey(excelKey(fileKey, c))));
  for (const row of parsed.rows) {
    if (!row.certNumber || !row.grader) continue;
    const dup = await duplicateCerts(db, row.grader, row.certNumber);
    if (!dup.length) continue;
    const owners = await db.select({ purchaseId: singleUnits.purchaseId }).from(singleUnits).where(inArray(singleUnits.id, dup.map((d) => d.id)));
    if (owners.every((o) => o.purchaseId && ownPurchases.has(o.purchaseId))) markWarning(row, "Esta carta ya se importó con este mismo archivo: no se duplica.");
    else markError(row, `Ya hay una carta cargada con la certificación ${row.grader} ${row.certNumber}.`);
  }
  const ok = parsed.rows.filter((r) => r.state !== "rojo");
  const byCurrency: Partial<Record<ExcelCurrency, number>> = {};
  for (const r of ok) byCurrency[r.currency] = (byCurrency[r.currency] ?? 0) + r.quantity;
  return { ...parsed, fileKey, importable: ok.length, units: ok.reduce((s, r) => s + r.quantity, 0), byCurrency };
}

/** Descarga una foto SOLO de los hosts de Taobao/Alibaba admitidos (también tras redirecciones), con límite de tamaño y tiempo. null si no se pudo. */
export async function fetchSupplierPhoto(url: string, fetcher: typeof fetch = fetch): Promise<Buffer | null> {
  let current = allowedPhotoUrl(url);
  for (let hop = 0; current && hop < 4; hop++) {
    let res: Response;
    try { res = await fetcher(current, { redirect: "manual", signal: AbortSignal.timeout(10_000), headers: { accept: "image/*" } }); } catch { return null; }
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get("location");
      current = next ? allowedPhotoUrl(new URL(next, current).toString()) : null;
      continue;
    }
    if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("image/")) return null;
    if (Number(res.headers.get("content-length") ?? 0) > PHOTO_MAX_BYTES) return null;
    const reader = res.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > PHOTO_MAX_BYTES) { await reader.cancel().catch(() => {}); return null; }
      chunks.push(value);
    }
    return Buffer.concat(chunks);
  }
  return null;
}

const articleTitle = (r: ExcelRow) => {
  const grade = r.grader && r.grader !== "sin_gradear" ? [r.grader === "otra" ? r.graderOther : r.grader, r.grade].filter(Boolean).join(" ") : null;
  return [r.cardName, grade, [r.setCode, r.cardNumber].filter(Boolean).join(" ")].filter(Boolean).join(" · ").slice(0, 120);
};
const supplierText = (r: ExcelRow) => [r.cardName, r.grader ? GRADER_LABEL[r.grader] : null, r.grade, r.gradeLabel, r.certNumber && `Cert. ${r.certNumber}`,
  r.store && `Tienda: ${r.store}`, r.order && `Pedido: ${r.order}`, r.productUrl, r.notes].filter(Boolean).join(" · ").slice(0, 1500);

/** Pesos por unidad de la moneda (×10.000) y cruces contra el dólar, con las mismas fuentes que el formulario de compras. */
async function ratesFor(db: Q, currency: ExcelCurrency) {
  const ars = await currentRate(db);
  if (!ars.rate10k) fail(503, "No hay cotización del dólar cargada en la tienda: actualizala en Cotización y volvé a importar.");
  const usdToArs10k = ars.rate10k!;
  if (currency === "USD") return { rateToArs10k: usdToArs10k, usdToArs10k, rmbPerUsd10k: null, note: "Dólar de la tienda al importar la planilla" };
  const quote = await (currency === "RMB" ? rmbQuote() : jpyQuote());
  return { rateToArs10k: Math.round(usdToArs10k * RATE_SCALE / quote.rate), usdToArs10k, rmbPerUsd10k: quote.rate,
    note: `${currency}/USD de referencia del BCE (${quote.date}) × dólar de la tienda, al importar la planilla` };
}

export type ExcelImportResult = { purchases: Array<{ id: string; currency: ExcelCurrency; replayed: boolean }>; created: number; existing: number; skipped: number; photos: { saved: number; failed: number }; warnings: string[] };

export async function importSinglesExcel(db: Q, data: Buffer, filename: string, actor: Actor, opts: { now?: number; fetcher?: typeof fetch } = {}): Promise<ExcelImportResult> {
  const now = opts.now ?? Date.now();
  const review = await reviewSinglesExcel(db, data, filename);
  const rows = review.rows.filter((r) => r.state !== "rojo");
  if (!rows.length) fail(400, "Ninguna fila se puede importar: corregí las marcadas en rojo.");
  const groups = new Map<ExcelCurrency, ExcelRow[]>();
  for (const r of rows) groups.set(r.currency, [...(groups.get(r.currency) ?? []), r]);
  const result: ExcelImportResult = { purchases: [], created: 0, existing: 0, skipped: review.rows.length - rows.length, photos: { saved: 0, failed: 0 }, warnings: [] };
  const fee = await getTaobaoFeeBps(db);
  for (const [currency, group] of groups) {
    const rates = await ratesFor(db, currency);
    const articles: string[] = [];
    for (const r of group) {
      const { article } = await createInternalArticle(db, { title: articleTitle(r), category: "carta", code: r.certNumber ?? undefined, note: r.order ? `Pedido ${r.order}` : undefined }, actor, now);
      articles.push(article.id);
    }
    const dates = group.map((r) => r.date).filter((d): d is string => !!d).sort();
    const purchasedAt = dates.length ? Date.parse(`${dates[0]}T12:00:00Z`) : now;
    const stores = [...new Set(group.map((r) => r.store).filter(Boolean))];
    const orders = [...new Set(group.map((r) => r.order).filter(Boolean))];
    const purchase = await createPurchase(db, {
      purchaseName: `Singles desde planilla (${currency})`.slice(0, 90),
      supplier: (stores.length === 1 ? stores[0]! : currency === "RMB" ? "Taobao" : "Varios proveedores").slice(0, 80),
      reference: orders.length ? orders.join(", ").slice(0, 120) : null,
      purchasedAt, currency, rateToArs10k: rates.rateToArs10k, rateNote: rates.note, rmbPerUsd10k: rates.rmbPerUsd10k, usdToArs10k: rates.usdToArs10k,
      taobaoBps: currency === "RMB" ? fee.bps : null, feeConfirmed: false,
      note: `Importada desde la planilla «${filename.slice(0, 80)}». Costos tal como figuran en la planilla.`,
      items: group.map((r, k) => ({ productId: articles[k], quantity: r.quantity, unitPriceOriginalMinor: r.unitPriceMinor! })),
      idempotencyKey: excelKey(review.fileKey, currency),
    }, actor, now, { managedImport: true });
    result.purchases.push({ id: purchase.id, currency, replayed: purchase.replayed });
    const items = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, purchase.id)).orderBy(asc(costPurchaseItems.id));
    if (items.length !== group.length) { result.warnings.push(`La compra ${purchase.id} ya existía con otros renglones: revisala antes de seguir.`); continue; }
    if (!purchase.replayed) {
      for (const [k, r] of group.entries()) {
        if (!r.photoUrl) continue;
        const bytes = await fetchSupplierPhoto(r.photoUrl, opts.fetcher);
        if (!bytes) { result.photos.failed++; continue; }
        try { await saveSupplierPhoto(db, { itemId: items[k].id, unitIndex: r.quantity === 1 ? 1 : null, bytes }, actor.email, now); result.photos.saved++; }
        catch { result.photos.failed++; }
      }
    }
    const made = await createFromPurchase(db, { purchaseId: purchase.id, itemIds: items.map((i) => i.id) }, actor, now);
    result.created += made.created.length;
    result.existing += made.existing;
    if (!made.created.length) continue;
    const singles = await db.select().from(singleUnits).where(inArray(singleUnits.id, made.created));
    await db.transaction(async (tx) => {
      for (const s of singles) {
        const r = group[items.findIndex((i) => i.id === s.itemId)];
        if (!r) continue;
        const values = { cardName: r.cardName, characterName: r.characterName, setName: r.setName, setCode: r.setCode, cardNumber: r.cardNumber, rarity: r.rarity,
          language: r.language, grader: r.grader, grade: r.grader === "sin_gradear" ? null : r.grade, gradeLabel: r.grader === "sin_gradear" ? null : r.gradeLabel,
          certNumber: r.grader === "sin_gradear" ? null : r.certNumber };
        const meta: Record<string, FieldMeta> = {};
        for (const [f, v] of Object.entries(values)) if (v !== null && v !== undefined) meta[f] = { confidence: "alta", source: "proveedor", confirmed: false };
        await tx.update(singleUnits).set({ ...values, graderOther: r.graderOther, fieldsMeta: meta, supplierText: supplierText(r), suggestedPriceUsdMinor: r.suggestedUsdMinor, updatedAt: now })
          .where(eq(singleUnits.id, s.id));
        await refreshIdentity(tx, s.id, now);
      }
    });
  }
  if (result.photos.failed) result.warnings.push(`${result.photos.failed} foto(s) no se pudieron descargar: subilas desde la ficha de cada carta.`);
  return result;
}
