import { publicUpcoming } from "@/features/importaciones/public-upcoming";
import { isInStock } from "@/features/catalog/commercial";
import OfferLink from "next/link";
import { AdminCampaigns } from "@/components/admin-campaigns";
import { campaignAdminState } from "@/features/promos/campaign-service";
import { AdminComboSettings, type ComboCandidate } from "@/components/admin-combo-settings";
import { catalog } from "@/content/catalog";
import { languageLabel } from "@/content/schema";
import { getDb } from "@/db/client";
import { listAllProducts } from "@/features/catalog/data";
import { currentRate } from "@/features/fx/service";
import { COMBO_HEADLINE } from "@/features/promos/combo";
import { getComboConfig } from "@/features/promos/settings";
import { formatARS } from "@/lib/format";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";

const when = (ms: number, who: string | null) => `${new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(ms))}${who ? ` por ${who}` : ""}`;

export default async function Promociones() {
  await requireAdmin("/admin/promociones");
  const db = getDb();
  const fx = await currentRate(db);
  const [products, setting, campaigns, incoming] = await Promise.all([listAllProducts(fx, db), getComboConfig(db), campaignAdminState(db), publicUpcoming()]);
  const retired = new Set(catalog.products.filter((p) => p.retired).map((p) => p.id));
  const availability = (p: (typeof products)[number]) => isInStock(p) ? 0 : incoming.has(p.id) ? 1 : 2;
  const choices = products.filter(p => !retired.has(p.id) && p.kind !== "single")
    .sort((a,b)=>availability(a)-availability(b) || a.title.localeCompare(b.title,"es"))
    .map(p=>({id:p.id, title:p.title, sku:p.sku, availability: isInStock(p) ? "En stock · " + p.stockQuantity : incoming.has(p.id) ? "Próximamente" : !p.active ? "Borrador" : p.orderOnly ? "Por encargo" : "Sin stock"}));
  const cand = (kind: "box" | "booster"): ComboCandidate[] =>
    products.filter((p) => p.kind === kind && !retired.has(p.id)).sort((a, b) => a.title.localeCompare(b.title, "es"))
      .map((p) => ({ id: p.id, title: p.title, sku: p.sku, language: languageLabel[p.language], priceLabel: p.priceMinor === null ? "precio pendiente" : formatARS(p.priceMinor), stockLabel: p.stockQuantity === null ? "stock pendiente" : p.stockQuantity === 0 ? "sin stock" : `stock ${p.stockQuantity}` }));
  const known = new Set(products.map((p) => p.id));
  return (
    <div className="mx-auto max-w-[1680px] px-4 py-8 sm:px-8 sm:py-10">
      <p className="eyebrow text-emerald">Panel del dueño</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Promociones</h1>
      <OfferLink className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-emerald px-4 font-semibold text-white" href="/admin/marketing/ofertas">Crear imagen de oferta</OfferLink>
      <p className="mt-2 max-w-3xl text-sm text-ink/75">Administrá los descuentos, sus productos y condiciones. Cada cambio queda en el historial y los pedidos anteriores conservan el beneficio recibido.</p>
      <nav aria-label="Opciones de promociones" className="mt-5 grid gap-3 sm:grid-cols-3">
        {[["#cupones-descuentos", "Cupones y descuentos", "Con código o automáticos, para minorista, mayorista o ambos."], ["#caja-sobres", "Caja + sobres", "Activación y selección de las cajas y sobres participantes."], ["#condiciones-promociones", "Condiciones de aplicación", "Vigencia, límites, acumulación y conservación del descuento."]].map(([href, title, detail]) => <a key={href} href={href} className="rounded-xl border border-ink/20 bg-white p-4 hover:border-emerald"><b className="text-emerald">{title}</b><p className="mt-1 text-sm text-ink/75">{detail}</p></a>)}
      </nav>
      <div id="cupones-descuentos" className="scroll-mt-4">
      <AdminCampaigns now={campaigns.now} campaigns={campaigns.campaigns} products={choices} />
      </div>
      <section id="caja-sobres" className="scroll-mt-4" aria-label="Configurar caja más sobres">
      <h2 className="text-xl font-bold">Promoción caja + sobres</h2>
      <AdminComboSettings
        enabled={setting.config.enabled}
        boxes={cand("box")}
        boosters={cand("booster")}
        boxIds={setting.config.boxIds.filter((id) => known.has(id))}
        boosterIds={setting.config.boosterIds.filter((id) => known.has(id))}
        version={setting.updatedAt ?? 0}
        updatedLabel={setting.updatedAt ? when(setting.updatedAt, setting.updatedByEmail) : null}
        headline={COMBO_HEADLINE}
      />
      </section>
      <section id="condiciones-promociones" className="mt-8 scroll-mt-4 rounded-xl border border-ink/20 bg-white p-5" aria-labelledby="condiciones-promociones-title">
        <h2 id="condiciones-promociones-title" className="text-xl font-semibold">Condiciones de aplicación</h2>
        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
          {[["Beneficio", "Porcentaje o importe fijo en USD o ARS. Con código funciona como cupón; sin código se aplica automáticamente."], ["Productos y mínimos", "Todos los productos o una selección. Podés exigir un importe mínimo, una cantidad mínima o que estén todos los productos seleccionados."], ["Canal y fechas", "Minorista, mayorista o ambos. Inicio y fin en hora argentina; la activación respeta esas fechas."], ["Cupos", "Límite total de pedidos que reciben el beneficio. Se consume una vez al generar el pedido; cancelarlo no devuelve el uso."], ["Acumulación", "Solo se acumulan beneficios combinables. Los no combinables compiten y se aplica el mejor descuento; nunca supera el valor de los productos participantes."], ["Cambios", "Podés editar, pausar o archivar. Los pedidos anteriores conservan el descuento que recibieron y cada modificación queda registrada."]].map(([label, text]) => <div key={label}><dt className="font-semibold">{label}</dt><dd className="mt-1 text-ink/75">{text}</dd></div>)}
        </dl>
      </section>
    </div>
  );
}
