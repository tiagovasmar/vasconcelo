import propuesta from "../src/content/real/propuesta-mayorista.json";
import bandaiMayorista from "../src/content/real/bandai-mayorista-noviembre.json";
import { realCatalog } from "../src/content/catalog";
import { wholesaleTiers } from "../src/db/schema";
import { mayorista } from "../src/content/politicas";
import { loadOverrides, saveProductChange } from "../src/features/catalog/overrides";
import { getRules, publishTiers, saveRules, saveTier } from "../src/features/mayorista/precios";
import { describeTarget, isLocalTarget, scriptDb, scriptUrl } from "./lib/env";

/**
 * Deja la base de DESARROLLO LOCAL lista para probar `/mayorista-directo` como cliente. Se niega a correr contra una base remota.
 *  - Publica SOLO los precios mayoristas ya aprobados (los mismos que replica `dev-pedidos`: propuesta no borrador, cajas Bandai, VSTAR Universe y la Slim china),
 *    y solo en productos que todavía no tienen ningún tramo: nunca pisa un precio existente ni publica los borradores nuevos de diciembre.
 *  - Si el catálogo mayorista está cerrado o sin reglas, lo abre con reglas de PRUEBA (mínimo 3 cajas) marcadas como tales. Si ya hay reglas, no las toca.
 * Uso: `npx tsx --conditions=react-server scripts/mayorista-directo-local.ts`
 */
async function main() {
  const url = scriptUrl();
  if (!isLocalTarget(url)) { console.error(`Rechazado: ${describeTarget(url)} no es una base local.`); process.exit(1); }
  const db = scriptDb();
  const actor = { id: "mayorista-directo-local", email: "script:mayorista-directo-local" };
  const now = Date.now();
  const existing = new Set((await db.selectDistinct({ id: wholesaleTiers.productId }).from(wholesaleTiers)).map((r) => r.id));
  const approved: Array<{ id: string; tiers: Array<[number, number]> }> = [
    ...propuesta.filter((p) => !p.draft).map((p) => ({ id: p.id, tiers: p.tiers as Array<[number, number]> })),
    ...bandaiMayorista.map((q) => ({ id: q.productId, tiers: [[1, q.wholesaleUsd]] as Array<[number, number]> })),
    { id: "vstar-universe-caja", tiers: [[1, 150]] },
    { id: "zh-gongzhu-rongguang-slim-caja", tiers: [[1, 42]] },
  ];
  let published = 0;
  const skipped: string[] = [];
  for (const { id, tiers } of approved) {
    if (!realCatalog.products.some((p) => p.id === id)) continue;
    if (existing.has(id)) { skipped.push(id); continue; } // ya tiene precio (publicado o borrador): se conserva tal cual
    for (const [minQty, usd] of tiers) await saveTier(db, { productId: id, minQty, unitPriceUsdMinor: Math.round(usd * 100) }, actor, now);
    await publishTiers(db, id, actor, now);
    const current = (await loadOverrides(db)).get(id);
    if (current?.visible === false) await saveProductChange(db, realCatalog.products, id, { visible: true, expectedVersion: current.updatedAt }, actor);
    existing.add(id);
    published++;
  }
  const rules = await getRules(db);
  if (!rules.open || rules.minBoxes === null) {
    await saveRules(db, {
      minBoxes: rules.minBoxes ?? 3, minUnits: rules.minUnits, minAmountMinor: rules.minAmountMinor, combine: rules.combine ?? "producto",
      delayText: rules.delayText ?? "entre 8 y 15 días (dato local de prueba)", delayFrom: rules.delayFrom ?? "la confirmación de la seña",
      refundPeriod: rules.refundPeriod ?? "Pendiente de definición (dato local de prueba)", cancellationPolicy: rules.cancellationPolicy ?? mayorista.cancellationPolicy, open: true,
    }, actor, now);
    console.log("Catálogo mayorista abierto con reglas de prueba locales (mínimo 3 cajas).");
  }
  console.log(`Base local ${describeTarget(url)}: ${published} productos con precio aprobado publicados; ${skipped.length} conservados sin cambios (ya tenían precio).`);
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
