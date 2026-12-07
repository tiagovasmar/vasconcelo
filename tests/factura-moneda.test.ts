import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { realCatalog } from "@/content/real";
import { accountingExpenses, costExpenses, expenseDetails } from "@/db/schema";
import { registerManualExpense } from "@/features/contabilidad/ledger";
import { registerExpenseInCurrency } from "@/features/contabilidad/moneda";
import { loadTemplate, saveTemplate } from "@/features/contabilidad/plantillas";
import { createPurchase } from "@/features/costos/service";
import { matchInvoiceLine, parseInvoiceAmount, parseSamuraiInvoice, type PdfText } from "@/features/importaciones/factura-samurai";
import { openTestDb, type TestDb } from "./helpers/pg";

/** Tanda del 06/12/2026 (3): factura PDF de Samurai → borrador de compra, y moneda en todos los gastos. Datos ficticios (sin datos personales). */
const actor = { id: "admin", email: "admin@example.test" };
const T = Date.parse("2026-12-03T12:00:00-03:00");
let db: TestDb;
let n = 0;
const key = () => `factura-moneda-${String(++n).padStart(8, "0")}`;

/** Texto con posición tal como sale de una factura de Samurai (tabla y resumen; se omiten los datos de facturación). */
const t = (x: number, y: number, str: string): PdfText => ({ page: 1, x, y, str });
const INVOICE: PdfText[] = [
  t(56, 774, "Invoice"), t(364, 778, "#124775"), t(446, 740, "December 3, 2026"), t(56, 577, "Paid in full: 65,982 JPY"),
  t(60, 558, "Product"), t(239, 558, "Quantity"), t(316, 558, "Unit price"), t(388, 558, "Tax"), t(507, 558, "Total"),
  t(60, 537, "Disney Lorcana Attack of the Vine"), t(60, 525, "Japanese Booster Box"), t(274, 537, "1"), t(316, 537, "5,362 JPY"), t(379, 537, "0 JPY"), t(485, 537, "5,362 JPY"),
  t(60, 504, "Disney Lorcana Hyperia City"), t(60, 492, "Japanese Booster Box"), t(60, 480, "JAN: 4904810093602"), t(274, 504, "1"), t(316, 504, "6,079 JPY"), t(379, 504, "0 JPY"), t(485, 504, "6,079 JPY"),
  t(60, 426, "M6 Storm Emeralda Booster Box"), t(60, 413, "Japanese Pokemon Card - Sealed"), t(274, 426, "2"), t(316, 426, "6,901 JPY"), t(379, 426, "0 JPY"), t(480, 426, "13,802 JPY"),
  t(60, 393, "FB-02 Blazing Aura Japanese"), t(60, 380, "Dragon Ball Booster Box - Sealed"), t(274, 393, "1"), t(316, 393, "5,564 JPY"), t(379, 393, "0 JPY"), t(485, 393, "5,564 JPY"),
  t(373, 295, "Products"), t(482, 295, "30,807 JPY"),
  t(374, 276, "Shipping"), t(487, 276, "7,292 JPY"),
  t(292, 258, "US import duties and taxes"), t(385, 245, "(DDP)"), t(487, 258, "6,131 JPY"),
  t(283, 227, "Merchandise Processing Fee"), t(385, 214, "(MPF)"), t(495, 227, "216 JPY"),
  t(281, 196, "Payment processing fee (5%)"), t(487, 196, "3,299 JPY"),
  t(385, 177, "Points"), t(507, 177, "0 JPY"),
  t(335, 156, "Amount Due"), t(465, 156, "47,745 JPY"),
];

beforeEach(async () => {
  db = await openTestDb({ max: 5 });
  n = 0;
});

describe("Factura de Samurai", () => {
  it("lee número, fecha, renglones (con nombres en dos líneas y JAN) y cargos, y controla las sumas", () => {
    const inv = parseSamuraiInvoice(INVOICE);
    expect(inv.reference).toBe("#124775");
    expect(inv.issuedOn).toBe("2026-12-03");
    expect(inv.currency).toBe("JPY");
    expect(inv.lines.map((l) => [l.name, l.quantity, l.unitMinor])).toEqual([
      ["Disney Lorcana Attack of the Vine Japanese Booster Box", 1, 536_200],
      ["Disney Lorcana Hyperia City Japanese Booster Box", 1, 607_900],
      ["M6 Storm Emeralda Booster Box Japanese Pokemon Card - Sealed", 2, 690_100],
      ["FB-02 Blazing Aura Japanese Dragon Ball Booster Box - Sealed", 1, 556_400],
    ]);
    expect(inv.lines[1].jan).toBe("4904810093602");
    expect(inv.charges.map((c) => [c.key, c.amountMinor])).toEqual([["shipping", 729_200], ["duties", 613_100], ["mpf", 21_600], ["payment_fee", 329_900], ["points", 0]]);
    expect(inv.warnings).toEqual([]);
  });

  it("avisa si los renglones no suman el subtotal (falta un producto)", () => {
    const inv = parseSamuraiInvoice(INVOICE.filter((i) => i.y !== 393 && i.y !== 380));
    expect(inv.warnings.join(" ")).toMatch(/no suman el subtotal/);
  });

  it("propone el producto del catálogo por código y nombre, y respeta lo recordado", () => {
    const products = realCatalog.products.map((p) => ({ id: p.id, title: p.title, sku: p.sku, kind: p.kind, language: p.language }));
    const ids = parseSamuraiInvoice(INVOICE).lines.map((l) => matchInvoiceLine(l, products).productId);
    expect(ids).toEqual(["lorcana-attack-of-the-vine-ja", "lorcana-hyperia-city-ja", "storm-caja", "dragon-ball-fb02-ja"]);
    expect(matchInvoiceLine({ name: "Some Unknown Japanese Booster Box" }, products).productId).toBeNull();
    expect(matchInvoiceLine({ name: "Some Unknown Japanese Booster Box" }, products, { "some unknown japanese booster box": "storm-caja" })).toMatchObject({ productId: "storm-caja", confidence: "recordado" });
  });

  it("interpreta importes con separador de miles y decimales", () => {
    expect(parseInvoiceAmount("13,802 JPY")).toEqual({ minor: 1_380_200, currency: "JPY" });
    expect(parseInvoiceAmount("1,234.50 USD")).toEqual({ minor: 123_450, currency: "USD" });
    expect(parseInvoiceAmount("-500 JPY")).toEqual({ minor: -50_000, currency: "JPY" });
  });
});

describe("Gastos de la compra en su moneda", () => {
  const base = { supplier: "Samurai Sword Tokyo", purchasedAt: T, currency: "JPY", rateToArs10k: 91_500, rmbPerUsd10k: 1_500_000, usdToArs10k: 13_725_000,
    items: [{ productId: "storm-caja", quantity: 2, unitPriceOriginalMinor: 690_100 }, { productId: "storm-sobre", quantity: 1, unitPriceOriginalMinor: 556_400 }] };

  it("pasa a pesos los gastos en yenes y en dólares con las cotizaciones de la compra y guarda el original", async () => {
    const { id } = await createPurchase(db, { ...base, idempotencyKey: key(), expenses: [
      { kind: "envio", currency: "JPY", amountMinor: 729_200, allocation: "unidades", certainty: "definitivo" },
      { kind: "otros", currency: "USD", amountMinor: 1_000, allocation: "valor", certainty: "definitivo" },
      { kind: "otros", currency: "ARS", amountMinor: 50_000, allocation: "unidades", certainty: "definitivo" },
      { kind: "impuestos", currency: "JPY", amountMinor: 30_000, allocation: "manual", certainty: "definitivo", manual: { "0": 10_000, "1": 20_000 } },
    ] }, actor, T, { managedImport: true });
    const rows = await db.select().from(costExpenses).where(eq(costExpenses.purchaseId, id)).orderBy(costExpenses.id);
    // ¥7.292 × $9,15 = $66.721,80 · USD 10 × $1.372,50 = $13.725 · $500 queda igual.
    expect(rows.map((r) => [r.currency, r.amountOriginalMinor, r.amountMinor])).toEqual([["JPY", 729_200, 6_672_180], ["USD", 1_000, 1_372_500], ["ARS", 50_000, 50_000], ["JPY", 30_000, 274_500]]);
    // El reparto manual se escribió en yenes y se guarda en pesos sumando exacto.
    expect(JSON.parse(rows[3].manualJson!)).toEqual({ "0": 91_500, "1": 183_000 });
    expect(JSON.parse(rows[3].manualOriginalJson!)).toEqual({ "0": 10_000, "1": 20_000 });
  });

  it("rechaza un gasto en una moneda que la compra no tiene y un reparto manual que no suma", async () => {
    await expect(createPurchase(db, { ...base, idempotencyKey: key(), expenses: [{ kind: "otros", currency: "RMB", amountMinor: 100, allocation: "unidades", certainty: "definitivo" }] }, actor, T, { managedImport: true }))
      .rejects.toMatchObject({ code: "invalid_input" });
    await expect(createPurchase(db, { ...base, idempotencyKey: key(), expenses: [{ kind: "otros", currency: "JPY", amountMinor: 100, allocation: "manual", certainty: "definitivo", manual: { "0": 10 } }] }, actor, T, { managedImport: true }))
      .rejects.toMatchObject({ code: "invalid_input" });
  });
});

describe("Gastos de Contabilidad en pesos o dólares", () => {
  const email = actor.email;
  it("un gasto manual en USD guarda dólares y cotización, y suma en pesos", async () => {
    const id = key();
    await registerManualExpense(db, { idempotencyKey: id, spentAt: T, amountMinor: 2_000, currency: "USD", rateText: "1.400", description: "Dominio", category: "general", accountId: "banco-usd" }, email);
    const [e] = await db.select().from(accountingExpenses).where(eq(accountingExpenses.id, id));
    const [d] = await db.select().from(expenseDetails).where(eq(expenseDetails.expenseId, id));
    expect(e.amountMinor).toBe(2_800_000);
    expect(d).toMatchObject({ currency: "USD", amountUsdMinor: 2_000, exchangeRate10k: 14_000_000, accountId: "banco-usd" });
    // Reintento con la misma clave: no duplica aunque cambie la cotización.
    await expect(registerManualExpense(db, { idempotencyKey: id, spentAt: T, amountMinor: 2_000, currency: "USD", rateText: "1.500", description: "Dominio", category: "general", accountId: "banco-usd" }, email)).resolves.toMatchObject({ replayed: true });
  });

  it("el gasto por pagar o pagado del resumen acepta dólares", async () => {
    const id = key();
    await db.transaction((tx) => registerExpenseInCurrency(tx, { idempotencyKey: id, spentAt: T, amountMinor: 1_500, currency: "USD", rateText: "1000", description: "Hosting", category: "general", paymentMethod: "transferencia" }, email));
    const [e] = await db.select().from(accountingExpenses).where(eq(accountingExpenses.id, id));
    const [d] = await db.select().from(expenseDetails).where(eq(expenseDetails.expenseId, id));
    expect(e.amountMinor).toBe(1_500_000);
    expect(d).toMatchObject({ currency: "USD", amountUsdMinor: 1_500, accountId: "banco-usd" });
  });

  it("una plantilla en dólares carga el gasto del mes en dólares", async () => {
    const { templateId } = await saveTemplate(db, { description: "Shopify", category: "general", accountId: "banco-usd", currency: "USD", amountMinor: 3_900, day: 5 }, email);
    const month = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).format(T).slice(0, 7);
    const { expenseId } = await loadTemplate(db, { templateId, month, spentAt: T, rateText: "1000" }, email);
    const [d] = await db.select().from(expenseDetails).where(eq(expenseDetails.expenseId, expenseId));
    expect(d).toMatchObject({ currency: "USD", amountUsdMinor: 3_900 });
  });
});
