import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { requireAdmin } from "@/server/admin";
import { store } from "@/content/store";
import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";
import { singleDetail } from "@/features/singles/panel";
import { cardDataOf, titleOf } from "@/features/singles/productos";
import { CARD_FIELDS, buildDescriptions, buildSeo, buildTags } from "@/features/singles/modelo";
import { AdminSingleEditor } from "@/components/admin-single-editor";

export const dynamic = "force-dynamic";

export default async function SingleAdmin({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdmin(`/admin/singles/${id}`);
  const d = await singleDetail(getDb(), id.slice(0, 20));
  if (!d) notFound();
  const { row, state: s } = d;
  const card = cardDataOf(s.row);
  const reference = s.photos.some((p) => p.authorized && p.photoSource === "proveedor_referencia");
  const desc = buildDescriptions(card, s.meta, { photoIsReference: reference });
  const title = titleOf(s);
  const seo = buildSeo(title, desc.short, store.name);
  const c = row.cost;

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-6">
      <p className="eyebrow text-emerald"><Link href="/admin/singles" className="hover:underline">Singles</Link></p>
      <AdminSingleEditor
        id={s.row.id}
        title={title}
        display={row.display}
        displayLabel={row.displayLabel}
        status={s.row.status}
        source={s.row.source}
        aiStatus={s.row.aiStatus}
        aiNotes={s.row.aiNotes}
        aiConfigured={d.ai.configured}
        values={Object.fromEntries(CARD_FIELDS.map((f) => [f, s.row[f] === null ? "" : String(s.row[f])]))}
        graderOther={s.row.graderOther ?? ""}
        meta={s.meta}
        customTitle={s.row.customTitle ?? ""}
        customDescription={s.row.customDescription ?? ""}
        priceUsdMinor={s.row.priceUsdMinor}
        suggestedPriceUsdMinor={row.suggestedPriceUsdMinor}
        suggestedProvisional={row.cost.kind === "provisional"}
        manualCostUsdMinor={s.row.manualCostUsdMinor}
        reservedFor={s.row.reservedFor}
        received={s.row.receivedAt !== null}
        arrived={s.arrived}
        errors={row.errors}
        warnings={row.warnings}
        photos={s.photos.map((p) => ({ id: p.id, view: p.view, origin: p.origin, photoSource: p.photoSource, authorized: p.authorized, lowResolution: p.lowResolution, crop: p.crop as { x: number; y: number; w: number; h: number } | null, rotation: p.rotation ?? 0, published: Boolean(p.publicSrc) }))}
        slug={s.row.slug}
        sold={Boolean(s.sale)}
      />

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-ink/15 bg-white p-4" aria-labelledby="costos">
          <h2 id="costos" className="text-lg font-semibold">Costo y margen <span className="text-xs font-normal text-ink/60">(solo panel)</span></h2>
          <p className="mt-1 text-sm">
            {c.kind === "definitivo" ? "Costo definitivo." : c.kind === "provisional" ? <b className="text-amber-800">Costo provisional: faltan gastos de la compra.</b> : <b className="text-amber-800">Costo pendiente.</b>}
          </p>
          {c.breakdown.length > 0 && (
            <table className="mt-2 w-full text-sm">
              <tbody>
                {c.breakdown.map((b) => <tr key={b.label} className="border-b border-ink/10"><td className="py-1">{b.label}</td><td className="py-1 text-right tabular-nums">{formatARS(b.arsMinor)}</td></tr>)}
                {c.finalArsMinor !== null && <tr className="font-semibold"><td className="py-1">Costo final por unidad</td><td className="py-1 text-right tabular-nums">{formatARS(c.finalArsMinor)}</td></tr>}
              </tbody>
            </table>
          )}
          {c.missing.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs text-ink/70">{c.missing.map((m) => <li key={m}>{m}</li>)}</ul>}
          <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
            <dt className="text-ink/60">Costo de adquisición</dt><dd className="text-right tabular-nums">{c.acquisitionUsdMinor !== null ? formatUSD(c.acquisitionUsdMinor) : "—"}</dd>
            <dt className="text-ink/60">Costo final</dt><dd className="text-right tabular-nums">{c.finalUsdMinor !== null ? formatUSD(c.finalUsdMinor) : "—"}</dd>
            <dt className="text-ink/60">Precio de venta</dt><dd className="text-right tabular-nums">{row.priceUsdMinor !== null ? formatUSD(row.priceUsdMinor) : "—"}</dd>
            <dt className="text-ink/60">Ganancia</dt><dd className="text-right tabular-nums">{row.profitUsdMinor !== null ? formatUSD(row.profitUsdMinor) : "—"}</dd>
            <dt className="text-ink/60">Margen</dt><dd className="text-right tabular-nums">{row.marginPct !== null ? `${row.marginPct.toLocaleString("es-AR")}%` : "—"}</dd>
          </dl>
          <p className="mt-2 text-xs text-ink/60">
            El costo está en pesos y se pasa a dólares con {c.rateSource === "compra" ? "la cotización registrada en la compra" : c.rateSource === "vigente" ? "la cotización vigente (la compra no tiene una propia)" : "— no hay cotización"}
            {c.rate10k ? ` ($ ${(c.rate10k / 10000).toLocaleString("es-AR")} por dólar)` : ""}. Ganancia = precio − costo final; margen = ganancia ÷ precio. Cuando la compra se cierre, el costo se actualiza solo; el precio no cambia.
          </p>
        </section>

        <section className="rounded-xl border border-ink/15 bg-white p-4" aria-labelledby="cadena">
          <h2 id="cadena" className="text-lg font-semibold">Trazabilidad</h2>
          <ol className="mt-2 space-y-1 text-sm">
            <li>Compra: {s.purchase ? <Link href={`/admin/compras/${encodeURIComponent(s.purchase.id)}`} className="font-semibold underline underline-offset-4">#{s.purchase.number} · {s.purchase.supplier}</Link> : "— (creada desde fotografías)"}</li>
            {s.item && <li>Renglón: {s.row.supplierText?.split(" · ")[0] ?? s.item.productId} · {s.item.quantity} u.</li>}
            {s.row.unitIndex && <li>Unidad: {s.row.unitIndex} de {s.item?.quantity ?? "?"}</li>}
            <li>Carta: <code>{s.row.id}</code> · SKU <code>{s.row.sku}</code></li>
            <li>Publicación: {s.row.publishedAt ? <Link href={`/singles/${s.row.slug}`} className="underline underline-offset-4">/singles/{s.row.slug}</Link> : "sin publicar"}</li>
            <li>Venta: {s.sale ? <Link href={`/admin/ventas/${s.sale.saleId}`} className="font-semibold underline underline-offset-4">{s.sale.saleId}</Link> : "—"}</li>
          </ol>
          {s.item && <p className="mt-2 text-xs text-ink/60">Unidades del renglón: {s.ownStockUnits} en stock propio · {s.committedElsewhere} asignadas a pedidos u otros destinos.</p>}
          <h3 className="mt-3 text-sm font-semibold">Seguimiento interno</h3>
          {s.tracking.length ? (
            <ul className="mt-1 text-sm">{s.tracking.map((t) => <li key={t.shipmentId}><Link href={`/admin/compras?vista=${t.leg === "miami" ? "miami" : "despachos"}#${t.shipmentId}`} className="underline underline-offset-4">{t.label}</Link> · {t.status}{t.trackingNumber ? ` · ${t.carrier ?? ""} ${t.trackingNumber}` : ""}</li>)}</ul>
          ) : <p className="mt-1 text-sm text-ink/60">{s.arrived ? "Está en Argentina." : "Todavía no viaja en ningún despacho."}</p>}
          <h3 className="mt-3 text-sm font-semibold">Verificación oficial</h3>
          {d.verification
            ? <p className="mt-1 text-sm"><a href={d.verification.url} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">{d.verification.label} ↗</a> <span className="text-xs text-ink/60">La foto no prueba autenticidad: verificá el número en el sitio de la empresa.</span></p>
            : <p className="mt-1 text-sm text-ink/60">{s.row.grader === "PCG" || s.row.grader === "TAG" ? "Esta empresa no tiene un enlace de verificación documentado: verificá en su sitio con el número." : "Sin número de certificación confirmado."}</p>}
        </section>
      </div>

      <section className="mt-4 rounded-xl border border-ink/15 bg-white p-4" aria-labelledby="vista">
        <h2 id="vista" className="text-lg font-semibold">Vista previa de la publicación</h2>
        <p className="mt-1 text-xs text-ink/60">Se arma sola con los datos confirmados (los dudosos no entran). Podés reemplazar el título y la descripción arriba.</p>
        <p className="mt-3 text-xl font-semibold">{title}</p>
        <p className="mt-1 text-sm">{s.row.customDescription || desc.long}</p>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">{desc.features.map(([k, v]) => <div key={k} className="contents"><dt className="text-ink/60">{k}</dt><dd>{v}</dd></div>)}</dl>
        <p className="mt-3 text-xs text-ink/60">SEO: «{seo.title}» — {seo.description}</p>
        <p className="mt-1 text-xs text-ink/60">Etiquetas: {buildTags(card, s.meta).join(", ") || "—"} · Slug: /singles/{s.row.slug} · Categoría: Carta individual</p>
      </section>
    </div>
  );
}
