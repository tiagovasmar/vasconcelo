import fs from "node:fs";
import path from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import { realCatalog } from "../src/content/catalog";
import quotes from "../src/content/real/bandai-mayorista-noviembre.json";
import { adminSettings, productGalleries, productOverrides, wholesaleTiers } from "../src/db/schema";
import { loadOverrides, saveProductChange } from "../src/features/catalog/overrides";
import { listProductCosts, saveProductCost } from "../src/features/costos/product-costs";
import { publishTiers, saveTier } from "../src/features/mayorista/precios";
import { quote, type WholesaleRow } from "../src/features/mayorista/calc";
import { getRules } from "../src/features/mayorista/precios";
import { describeTarget, scriptDb, scriptUrl } from "./lib/env";

/** Importación acotada a las 27 cajas y precios aprobados el 30/11/2026. */
async function main() {
  const ids = quotes.map((q) => q.productId);
  if (new Set(ids).size !== 27) throw new Error("Se esperaban 27 cajas diferentes.");
  for (const q of quotes) {
    const p = realCatalog.products.find((p) => p.id === q.productId);
    if (!p || p.kind !== "box" || p.retired) throw new Error(`Revisá la ficha de caja ${q.productId}.`);
    if (q.wholesaleUsd * 100 < q.landedUsdMinor / 0.73) throw new Error(`El margen no llega al 27%: ${q.productId}.`);
  }
  if (!process.argv.includes("--write") && !process.argv.includes("--verify")) {
    console.log(JSON.stringify(quotes.map((q) => ({ productId: q.productId, costUsd: q.landedUsdMinor / 100, wholesaleUsd: q.wholesaleUsd }))));
    return;
  }
  const db = scriptDb();
  const actor = { id: "bandai-mayorista-20261130", email: "script:bandai-mayorista" };
  try {
    if (process.argv.includes("--write")) {
      const [overrides, galleries, tiers, costs] = await Promise.all([
        db.select().from(productOverrides).where(inArray(productOverrides.productId, ids)),
        db.select().from(productGalleries).where(inArray(productGalleries.productId, ids)),
        db.select().from(wholesaleTiers).where(inArray(wholesaleTiers.productId, ids)),
        db.select().from(adminSettings).where(inArray(adminSettings.key, ids.map((id) => `product_cost:${id}`))),
      ]);
      // No publica otros tramos pendientes ni permite descuentos históricos por debajo del margen aprobado.
      for (const t of tiers.filter((t) => t.minQty > 1)) {
        const q = quotes.find((q) => q.productId === t.productId)!;
        if (t.state === "borrador" || t.unitPriceUsdMinor < q.landedUsdMinor / 0.73) throw new Error(`Revisar tramo existente de ${t.productId}, desde ${t.minQty}.`);
      }
      const folder = path.resolve(".local/backups/bandai-mayorista");
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, `${Date.now()}.json`), JSON.stringify({ createdAt: new Date().toISOString(), target: describeTarget(scriptUrl()), overrides, galleries, tiers, costs, quotes }, null, 2), { flag: "wx" });
      const current = await loadOverrides(db);
      const currentCosts = await listProductCosts(db, ids);
      for (const q of quotes) {
        await saveProductChange(db, realCatalog.products, q.productId, { visible: true, expectedVersion: current.get(q.productId)?.updatedAt ?? 0 }, actor);
        await saveProductCost(db, { productId: q.productId, currency: "USD", amountMinor: q.landedUsdMinor, expectedVersion: currentCosts.get(q.productId)?.version ?? 0 }, actor.email);
        await saveTier(db, { productId: q.productId, minQty: 1, unitPriceUsdMinor: q.wholesaleUsd * 100 }, actor);
        await publishTiers(db, q.productId, actor);
        console.log(JSON.stringify({ productId: q.productId, wholesaleUsd: q.wholesaleUsd, costUsd: q.landedUsdMinor / 100 }));
      }
    }
    const tiers = await db.select().from(wholesaleTiers).where(and(inArray(wholesaleTiers.productId, ids), eq(wholesaleTiers.minQty, 1)));
    const costs = await listProductCosts(db, ids);
    const overrides = await loadOverrides(db);
    for (const q of quotes) {
      const tier = tiers.find((t) => t.productId === q.productId);
      if (!tier || tier.state !== "publicado" || tier.unitPriceUsdMinor !== q.wholesaleUsd * 100 || costs.get(q.productId)?.cost?.amountMinor !== q.landedUsdMinor || overrides.get(q.productId)?.visible === false) throw new Error(`No pasó la verificación: ${q.productId}.`);
    }
    const rows: WholesaleRow[] = quotes.map((q) => {
      const p = realCatalog.products.find((p) => p.id === q.productId)!;
      const t = tiers.find((t) => t.productId === q.productId)!;
      return { productId: p.id, slug: p.slug, sku: p.sku, title: p.title, kind: p.kind, language: p.language, image: null, tiers: [{ minQty: 1, unitUsdMinor: t.unitPriceUsdMinor, unitArsMinor: null }] };
    });
    // Cotización de prueba: no crea pedidos, cobros ni reservas y usa una conversión fija solo para validar el cálculo.
    const testQuote = quote(rows, await getRules(db), ids.map((productId) => ({ productId, quantity: 1 })), 16_800_000);
    if (!testQuote.ok || testQuote.lines.length !== 27) throw new Error(`La cotización de las 27 cajas no pasó: ${testQuote.problems.join(" ")}`);
    console.log(JSON.stringify({ verified: quotes.length, quoteVerifiedBoxes: testQuote.units, onePiece: 17, dragonBall: 10, marginPercent: 27, freightAndCustomsUsd: 28 }));
  } finally { await db.$client.end({ timeout: 5 }); }
}
main().catch((error: unknown) => { const message = error instanceof Error ? error.message : "Error inesperado"; console.error(message.includes("://") ? "Error de conexión o consulta; revisar el respaldo local." : message); process.exitCode = 1; });
