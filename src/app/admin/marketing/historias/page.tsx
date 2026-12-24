import type { Metadata } from "next";
import { StoryEditor } from "@/components/marketing/story-editor";
import { getDb } from "@/db/client";
import { readStorefrontConfig } from "@/features/admin/storefront";
import { currentRate } from "@/features/fx/service";
import { getCampaign, getStoryInstagram } from "@/features/marketing/campanas";
import { demoAllowed, loadByRefs, loadCandidates, loadRequestedItems, parseIdList, singlesForPurchase } from "@/features/marketing/fuentes";
import { detectChanges } from "@/features/marketing/precios";
import { isNewsKind, loadNews, parseNewsDays } from "@/features/marketing/novedades";
import { requireAdmin } from "@/server/admin";
import { cropStatus } from "@/features/ia/recorte";
import { activeStoreOffers } from "@/features/marketing/ofertas-tienda";
import { getStoryCrops } from "@/features/marketing/recortes";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Generar historias de Instagram" };

/**
 * Generador de historias. Entradas: `?singles=id1,id2` (desde Singles), `?productos=id1,…` (catálogo), `?demo=…` (solo vista ficticia),
 * `?campana=camp-…` (abrir una guardada), `?plantilla=estado` (p. ej. «VENDIDO» desde una venta).
 */
export default async function HistoriasPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  await requireAdmin("/admin/marketing/historias");
  const db = getDb();
  const fx = await currentRate(db);
  const fxSnap = { rate10k: fx.rate10k, asOf: fx.asOf, source: fx.source, mode: fx.mode };
  const campaignId = typeof sp.campana === "string" && /^camp-[a-f0-9]{12}$/.test(sp.campana) ? sp.campana : null;
  const campaign = campaignId ? await getCampaign(db, campaignId) : null;
  const purchaseId = typeof sp.compra === "string" && /^[A-Za-z0-9_.:-]{1,120}$/.test(sp.compra) ? sp.compra : null;
  // Historias rápidas: `?novedades=proximos|stock|nuevos|precios&dias=15` arma la selección con datos reales del panel.
  const newsKind = !campaign && isNewsKind(sp.novedades) ? sp.novedades : null;
  const news = newsKind ? await loadNews(db, fx, newsKind, parseNewsDays(sp.dias)) : null;
  const fromUrl = campaign ? [] : news ? news.items : await loadRequestedItems(db, fx, { singles: parseIdList(sp.singles), productos: parseIdList(sp.productos), demo: parseIdList(sp.demo) });
  const fromPurchase = purchaseId && !campaign ? await singlesForPurchase(db, fx, purchaseId) : [];
  const requested = campaign ? await loadByRefs(db, fx, campaign.items) : [...fromPurchase.filter((i) => !fromUrl.some((u) => u.key === i.key)), ...fromUrl];
  const candidates = await loadCandidates(db, fx);
  const storefront = (await readStorefrontConfig(db)).config;
  const instagram = await getStoryInstagram(db, storefront.instagram);
  const stale = campaign ? detectChanges({ fx: { ...fxSnap, rate10k: campaign.fx.rate10k, asOf: campaign.fx.asOf }, prices: campaign.prices }, { fx: fxSnap, items: requested }) : null;
  const savedCrops = await getStoryCrops(db);
  const storeOffers = await activeStoreOffers(db);
  const template = typeof sp.plantilla === "string" ? sp.plantilla : null;
  // Datos ficticios para probar el generador: solo con el lector simulado o en una base descartable (nunca en producción).
  const lab = demoAllowed();
  return (
    <div className="px-3 py-5 sm:px-6 lg:py-6">
      <StoryEditor
        key={campaign?.id ?? (news ? `novedades-${news.kind}-${news.days}` : "nueva")}
        initialItems={requested}
        candidates={candidates.filter((c) => !requested.some((r) => r.key === c.key))}
        fx={fxSnap}
        defaults={{ instagram, web: "vasconcelo.shop" }}
        campaign={campaign}
        stale={stale ? { fxChanged: stale.fxChanged, changed: stale.changes.map((c) => c.key) } : null}
        initialTemplate={template}
        missing={campaign ? campaign.items.length - requested.length : 0}
        lab={lab}
        storeOffers={storeOffers}
        cropAi={cropStatus().configured}
        savedCrops={Object.fromEntries([...requested, ...candidates].flatMap((i) => (savedCrops[i.key] ? [[i.key, savedCrops[i.key]]] : [])))}
        news={news ? { kind: news.kind, days: news.days, count: news.items.length, note: news.note } : null}
      />
    </div>
  );
}
