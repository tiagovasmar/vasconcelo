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
  const id = "zh-gongzhu-rongguang-slim-caja";
  const product = realCatalog.products.find((p) => p.id === id);
  if (!product) throw new Error("Falta la presentación Slim en el catálogo.");
  if (!process.argv.includes("--write")) {
    console.log("Destiny Rivals chino · Caja Slim de 15 sobres: USD 55 minorista / USD 42 mayorista. Conserva el stock existente.");
    return;
  }
  const db = scriptDb();
  const actor = { id: "catalogo-destiny-slim", email: "script:catalogo-destiny-slim" };
  try {
    const overrides = await loadOverrides(db);
    const galleries = await loadGalleries(db);
    const tiers = await db.select().from(wholesaleTiers).where(eq(wholesaleTiers.productId, id));
    const backup = {
      productId: id, createdAt: new Date().toISOString(), target: describeTarget(scriptUrl()),
      override: await db.select().from(productOverrides).where(eq(productOverrides.productId, id)),
      gallery: await db.select().from(productGalleries).where(eq(productGalleries.productId, id)), tiers,
    };
    const folder = path.resolve(".local/backups/catalogo-destiny-slim");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, `${Date.now()}.json`), JSON.stringify(backup, null, 2), { flag: "wx" });
    const stock = overrides.get(id)?.stockQuantity ?? product.stockQuantity ?? 0;
    await saveProductChange(db, realCatalog.products, id, {
      title: "Destiny Rivals chino · Caja Slim de 15 sobres",
      description: "Caja Slim en chino simplificado de Chasing Glory Together (共逐荣光, CSV10C), conocida comercialmente como Destiny Rivals chino. Contiene 15 sobres de 5 cartas aleatorias. Es una edición china propia. La foto muestra el diseño del sobre; el precio corresponde a la caja completa.",
      priceUsdMinor: 5500, visible: true, ...(stock > 0 ? {} : { orderOnly: true }),
      expectedVersion: overrides.get(id)?.updatedAt ?? 0,
    }, actor);
    if (!tiers.some((t) => t.minQty === 1 && t.unitPriceUsdMinor === 4200 && t.state === "publicado")) {
      await saveTier(db, { productId: id, minQty: 1, unitPriceUsdMinor: 4200 }, actor);
      await publishTiers(db, id, actor);
    }
    // Respeta una galería propia del dueño, si existe; de lo contrario registra la foto ya publicada del sobre.
    if (!galleries.has(id)) await saveGallery(db, realCatalog.products, id, {
      expectedVersion: 0,
      items: product.images.map(({ src, view }) => ({ src, view, alt: "Sobre de Destiny Rivals chino (Chasing Glory Together); se vende una caja Slim de 15 sobres" })),
    }, actor);
    const [saved] = await db.select().from(productOverrides).where(eq(productOverrides.productId, id));
    console.log(JSON.stringify({ productId: id, title: saved.title, retailUsd: saved.priceUsdMinor! / 100, visible: saved.visible, stockQuantity: saved.stockQuantity, orderOnly: saved.orderOnly, wholesaleUsd: 42, target: describeTarget(scriptUrl()) }));
  } finally { await db.$client.end({ timeout: 5 }); }
}
main().catch(() => { console.error("No se completó la publicación de Destiny Rivals Slim. Revisá la conexión y el respaldo local antes de reintentar."); process.exitCode = 1; });
