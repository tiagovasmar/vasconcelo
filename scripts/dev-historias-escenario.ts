import { describeTarget, isLocalTarget, scriptDb, scriptUrl } from "./lib/env";
import { recordExport, saveCampaign } from "../src/features/marketing/campanas";
import { demoSingles } from "../src/features/marketing/demo";
import { planCampaign } from "../src/features/marketing/plan";
import { snapshotOf } from "../src/features/marketing/precios";
import { storyItemFromSingle } from "../src/features/marketing/privacidad";
import type { StoryItem } from "../src/features/marketing/tipos";

/**
 * Escenario FICTICIO de las historias de Instagram para la vista local descartable: una campaña guardada y una descarga en el historial,
 * con los singles de DEMOSTRACIÓN (placas dibujadas con la palabra DEMO, precios inventados). Nunca fotos reales.
 * Se niega a correr fuera de una base local descartable.
 */
async function main() {
  const url = scriptUrl();
  if (!isLocalTarget(url) || new URL(url).port === "54400" || process.env.ENTORNO_LOCAL !== "1" || process.env.ENTORNO_DESCARTABLE !== "1") { console.error(`Rechazado: ${describeTarget(url)} no es una base local descartable.`); process.exit(1); }
  const db = scriptDb();
  const email = process.env.ADMIN_EMAIL || "dueno.preview@example.com";
  const rate10k = 14_000_000; // cotización FICTICIA solo para este escenario
  const items = demoSingles().map((s) => storyItemFromSingle(s, rate10k)).filter((i): i is StoryItem => Boolean(i)).map((i) => ({ ...i, key: `demo:${i.id}`, source: "demo" as const }));
  const stories = planCampaign(items, { order: "precio-desc", noRepeat: true });
  const campaign = await saveCampaign(db, {
    name: "Demo · nuevos ingresos (ficticia)", template: "campana", items: items.map((i) => ({ source: i.source, id: i.id })), stories,
    settings: { priceMode: "ambas", order: "precio-desc", noRepeat: true, featuredKeys: [], instagram: "", web: "vasconcelo.shop" },
    fx: { rate10k, asOf: Date.now() - 86_400_000 }, prices: snapshotOf(items),
  }, { email });
  await recordExport(db, { campaignId: campaign.id, kind: "zip", fileNames: ["01-Nuevos-Ingresos.png", "02-Gengar-Demo10.png"], itemKeys: items.slice(0, 2).map((i) => i.key), templates: ["nuevos", "premium"], final: false, visualPriceEdits: false }, { email });
  console.log(`Escenario de historias listo: /admin/marketing/historias?campana=${campaign.id}`);
  await db.$client.end({ timeout: 5 });
}
main().catch((e) => { console.error(e); process.exit(1); });
