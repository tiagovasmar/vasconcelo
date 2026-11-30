import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { realCatalog } from "../src/content/catalog";
import { productGalleries, productOverrides, wholesaleTiers } from "../src/db/schema";
import { loadGalleries, loadOverrides, saveProductChange } from "../src/features/catalog/overrides";
import { saveGallery } from "../src/features/catalog/gallery";
import { publishTiers, saveTier } from "../src/features/mayorista/precios";
import { describeTarget, scriptDb, scriptUrl } from "./lib/env";

/** Publica únicamente esta presentación existente; no despliega código ni aplica migraciones. */
async function main() {
  const id = "vstar-universe-caja";
  const product = realCatalog.products.find((p) => p.id === id);
  if (!product) throw new Error("Falta VSTAR Universe en el catálogo.");
  if (!process.argv.includes("--write")) {
    console.log("VSTAR Universe · Caja de 10 sobres: USD 235 minorista / USD 150 mayorista. Conserva el stock existente.");
    return;
  }
  const db = scriptDb();
  const actor = { id: "catalogo-vstar-universe", email: "script:catalogo-vstar-universe" };
  try {
    const overrides = await loadOverrides(db);
    const galleries = await loadGalleries(db);
    const tiers = await db.select().from(wholesaleTiers).where(eq(wholesaleTiers.productId, id));
    const backup = {
      productId: id, createdAt: new Date().toISOString(), target: describeTarget(scriptUrl()),
      override: await db.select().from(productOverrides).where(eq(productOverrides.productId, id)),
      gallery: await db.select().from(productGalleries).where(eq(productGalleries.productId, id)), tiers,
    };
    const folder = path.resolve(".local/backups/catalogo-vstar-universe");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, `${Date.now()}.json`), JSON.stringify(backup, null, 2), { flag: "wx" });
    const stock = overrides.get(id)?.stockQuantity ?? product.stockQuantity ?? 0;
    await saveProductChange(db, realCatalog.products, id, {
      title: "VSTAR Universe · Caja de 10 sobres",
      description: product.description,
      priceUsdMinor: 23500, visible: true, ...(stock > 0 ? {} : { orderOnly: true }),
      expectedVersion: overrides.get(id)?.updatedAt ?? 0,
    }, actor);
    if (!tiers.some((t) => t.minQty === 1 && t.unitPriceUsdMinor === 15000 && t.state === "publicado")) {
      await saveTier(db, { productId: id, minQty: 1, unitPriceUsdMinor: 15000 }, actor);
      await publishTiers(db, id, actor);
    }
    // Respeta una galería propia del dueño, si existe; de lo contrario registra la foto ya publicada del sobre.
    if (!galleries.has(id)) await saveGallery(db, realCatalog.products, id, {
      expectedVersion: 0,
      items: product.images.map(({ src, view }) => ({ src, view, alt: "Sobre japonés de VSTAR Universe (S12a); se vende la caja completa de 10 sobres" })),
    }, actor);
    const [saved] = await db.select().from(productOverrides).where(eq(productOverrides.productId, id));
    console.log(JSON.stringify({ productId: id, title: saved?.title ?? product.title, retailUsd: (saved?.priceUsdMinor ?? product.priceUsdMinor!) / 100, visible: saved?.visible ?? product.active, stockQuantity: saved?.stockQuantity ?? product.stockQuantity, orderOnly: saved?.orderOnly ?? product.orderOnly, wholesaleUsd: 150, target: describeTarget(scriptUrl()) }));
  } finally { await db.$client.end({ timeout: 5 }); }
}
main().catch((error: unknown) => { const message = error instanceof Error ? error.message : "Error inesperado"; console.error(message.includes("://") ? "Error de conexión o consulta; revisar causa local" : message); process.exitCode = 1; });
