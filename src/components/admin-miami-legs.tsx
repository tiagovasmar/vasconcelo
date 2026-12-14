import { DispatchTracking } from "@/components/admin-dispatch-tracking";
import { hiddenDispatches } from "@/features/importaciones/dispatch-visibility";
import Link from "next/link";
import { desc, eq, inArray } from "drizzle-orm";
import { AdminButton, AdminForm } from "@/components/admin-form";
import { AdminTabs } from "@/components/admin-tabs";
import { DispatchLinesBuilder } from "@/components/dispatch-lines-builder";
import { legCostText, ShipmentCostForm } from "@/components/shipment-cost-form";
import { SplitTable } from "@/components/admin-purchase-dispatches";
import { catalog } from "@/content/catalog";
import { getDb } from "@/db/client";
import { costExpenses, costPurchaseItems, costPurchases, importTransitParcels, shipments as shipmentsTable } from "@/db/schema";
import { when } from "@/features/consultas/ui";
import { dispatchablePurchases } from "@/features/importaciones/dispatch-lines";
import { shipmentSplits } from "@/features/importaciones/order-assignments";
import { MIAMI_LABEL } from "@/features/importaciones/tracking";

const card = "mt-6 rounded-xl border border-ink/15 bg-white p-4 sm:p-5";
const EP = "/api/admin/envios";
const title = (productId: string) => catalog.products.find((p) => p.id === productId)?.title ?? productId;

/**
 * Despachos a Miami: primer tramo de las compras que pasan por Miami. Cada envío lleva unidades de una o varias compras; su envío (yenes o dólares) y sus impuestos
 * se reparten por unidad. Al llegar a Miami las unidades quedan esperando y se suman a un despacho a Argentina, que puede juntar varios envíos y compras hechas en Miami.
 */
export async function AdminMiamiLegs({ selectedPurchase }: { selectedPurchase?: string }) {
  const db = getDb();
  const legs = await db.select().from(shipmentsTable).where(eq(shipmentsTable.leg, "miami")).orderBy(desc(shipmentsTable.createdAt));
  const units = legs.length ? await db.select({ t: importTransitParcels, item: costPurchaseItems, purchase: costPurchases }).from(importTransitParcels)
    .innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importTransitParcels.itemId)).innerJoin(costPurchases, eq(costPurchases.id, costPurchaseItems.purchaseId))
    .where(inArray(importTransitParcels.shipmentId, legs.map((l) => l.id))).orderBy(importTransitParcels.id) : [];
  const purchases = await dispatchablePurchases(db, "miami");
  const splits = await shipmentSplits(db, legs.map((l) => l.id));
  const purchaseIds = [...new Set(units.map((u) => u.purchase.id))];
  const expenses = purchaseIds.length ? await db.select().from(costExpenses).where(inArray(costExpenses.purchaseId, purchaseIds)) : [];
  const allItems = purchaseIds.length ? await db.select({ id: costPurchaseItems.id, purchaseId: costPurchaseItems.purchaseId, quantity: costPurchaseItems.quantity }).from(costPurchaseItems).where(inArray(costPurchaseItems.purchaseId, purchaseIds)) : [];
  /**
   * Sugerencia desde la factura: si el envío lleva UNA compra entera (todas sus unidades) y esa compra tiene envío o impuestos cargados en su moneda (p. ej. la
   * factura de Samurai), se proponen esos importes con la cotización de la compra. Solo completa el formulario: el dueño lo revisa y guarda.
   */
  const suggestionFor = (legId: string) => {
    const mine = units.filter((u) => u.t.shipmentId === legId);
    const ids = [...new Set(mine.map((u) => u.purchase.id))];
    if (ids.length !== 1) return undefined;
    const purchase = mine[0].purchase;
    const total = allItems.filter((i) => i.purchaseId === purchase.id).reduce((n, i) => n + i.quantity, 0);
    if (mine.reduce((n, u) => n + u.t.quantity, 0) !== total) return undefined;
    const pick = (kind: string) => {
      const rows = expenses.filter((e) => e.purchaseId === purchase.id && e.kind === kind && e.amountMinor !== null);
      if (!rows.length || new Set(rows.map((e) => e.currency)).size !== 1) return undefined;
      const currency = rows[0].currency;
      if (currency !== "ARS" && currency !== purchase.currency && !(currency === "USD" && purchase.usdToArs10k)) return undefined;
      const rate10k = currency === "ARS" ? null : currency === purchase.currency ? purchase.rateToArs10k : purchase.usdToArs10k;
      return { currency, amountMinor: rows.reduce((n, e) => n + (e.amountOriginalMinor ?? e.amountMinor ?? 0), 0), rate10k };
    };
    const freight = pick("envio"), customs = pick("impuestos");
    return freight || customs ? { freight, customs, source: `${purchase.supplier}${purchase.reference ? ` · ${purchase.reference}` : ""}` } : undefined;
  };
  const done = (id: string) => {
    const mine = units.filter((u) => u.t.shipmentId === id);
    return legs.find((l) => l.id === id)?.status === "recibido_origen" && mine.length > 0 && mine.every((u) => u.t.forwarded >= u.t.quantity);
  };
  const current = legs.filter((l) => !done(l.id));
  const hiddenIds = await hiddenDispatches(db, current.map((s) => s.id));
  const active = current.filter((s) => !hiddenIds.has(s.id));
  const hidden = current.filter((s) => hiddenIds.has(s.id));
  const history = legs.filter((l) => done(l.id));

  function legCard(s: (typeof legs)[number]) {
    const prep = s.status === "preparando";
    const mine = units.filter((u) => u.t.shipmentId === s.id);
    const total = mine.reduce((n, u) => n + u.t.quantity, 0);
    const forwarded = mine.reduce((n, u) => n + u.t.forwarded, 0);
    const next = prep ? { status: "enviado_proveedor", label: "Registrar salida hacia Miami", date: "Fecha de salida" } : s.status === "enviado_proveedor" ? { status: "recibido_origen", label: "Registrar llegada a Miami", date: "Fecha de llegada a Miami" } : null;
    const split = splits.get(s.id);
    const content = <div className="space-y-3">
      <ul className="divide-y divide-ink/10 text-sm" aria-label="Unidades del envío a Miami">
        {mine.map(({ t, item, purchase }) => <li key={t.id} className="rounded-md py-2" data-testid="miami-renglon">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span><b>{t.quantity} × {title(item.productId)}</b> <span className="text-xs text-ink/70">· <Link href={`/admin/compras/${purchase.id}`} className="underline">#{purchase.number} · {purchase.supplier}{purchase.reference && ` · ${purchase.reference}`}</Link></span></span>
            <span className="text-xs tabular-nums">{prep ? "Se está armando" : s.status === "recibido_origen" ? `${t.quantity - t.forwarded} en Miami · ${t.forwarded} ya despachadas a Argentina` : "Viajando a Miami"}</span>
          </div>
          {prep && <div className="mt-1 flex flex-wrap items-end gap-3">
            <AdminForm endpoint={EP} compact idempotent={false} fixed={{ action: "transit_parcel", shipmentId: s.id, itemId: item.id }} fields={[
              { name: "quantity", label: `Corregir cantidad de ${title(item.productId)}`, type: "int", required: true, defaultValue: String(t.quantity) },
            ]} submit="Guardar cantidad" ok="Cantidad corregida." />
            <AdminButton endpoint={EP} body={{ action: "transit_parcel", shipmentId: s.id, itemId: item.id, quantity: 0 }} label={`Quitar ${title(item.productId)}`}
              confirmText={`¿Quitar ${t.quantity} unidades de este envío a Miami? Vuelven a quedar sin enviar en su compra.`} />
          </div>}
        </li>)}
        {!mine.length && <li className="py-2 text-ink/75">Sin unidades todavía.</li>}
      </ul>
      {prep && purchases.length > 0 && <DispatchLinesBuilder shipmentId={s.id} purchases={purchases} leg="miami" />}
    </div>;
    const costs = <div className="space-y-3">
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt>Envío a Miami</dt><dd className="font-semibold">{legCostText(s.freightCurrency ?? (s.freightUsdMinor !== null ? "USD" : null), s.freightOriginalMinor ?? s.freightUsdMinor, s.freightMinor)}</dd></div>
        <div><dt>Impuestos del tramo</dt><dd className="font-semibold">{legCostText(s.customsCurrency, s.customsOriginalMinor, s.customsMinor)}</dd></div>
      </dl>
      {split && split.units > 0 && <SplitTable split={split} />}
      <div className="border-t border-ink/10 pt-3"><ShipmentCostForm shipment={s} leg="miami" suggest={s.freightMinor === null && s.customsMinor === null ? suggestionFor(s.id) : undefined} /></div>
    </div>;
    const tracking = <div className="space-y-3 text-sm">
      <p className="text-xs text-ink/75">{s.id}</p>
      <ul className="space-y-1">
        <li>Creado · {when(s.createdAt)}</li>
        {s.sentAt && <li>{MIAMI_LABEL.enviado_proveedor} · {when(s.sentAt)}</li>}
        {s.originReceivedAt && <li>{MIAMI_LABEL.recibido_origen} · {when(s.originReceivedAt)}</li>}
      </ul>

    </div>;
    return <section key={s.id} id={s.id} className={card} data-testid="envio-miami">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-lg font-semibold">{s.label}</h3>
        <span className="rounded-full bg-gold/30 px-3 py-1 text-sm font-semibold ring-1 ring-gold" data-testid="envio-estado">{MIAMI_LABEL[s.status] ?? s.status}</span>
      </div>
      <p className="mt-1 text-sm text-ink/75">{total} unidades{s.status === "recibido_origen" && <> · <b>{total - forwarded} esperando en Miami</b>{forwarded > 0 && ` · ${forwarded} ya despachadas a Argentina`}</>}</p>
        <DispatchTracking shipment={s} hidden={done(s.id) ? undefined : hiddenIds.has(s.id)} />
      {s.status === "recibido_origen" && total > forwarded && <p className="mt-2 text-sm">
        <Link href="/admin/compras?vista=despachos#crear-despacho-compras" className="font-semibold underline">Armar un despacho a Argentina</Link> con lo que está en Miami (podés juntarlo con otros envíos y compras hechas en Miami).
      </p>}
      {next && total > 0 && <div className="mt-3 rounded-lg bg-emerald/10 p-3">
        <AdminForm endpoint={EP} compact fixed={{ action: "status", shipmentId: s.id, status: next.status }} fields={[
          { name: "occurredAt", label: next.date, type: "date", required: true },
          { name: "publicNote", label: "Nota para el cliente (opcional)", optional: true },
        ]} submit={next.label} ok="Envío actualizado." />
      </div>}
      <AdminTabs label={`Secciones de ${s.label}`} tabs={[
        { id: "contenido", label: "Contenido", content, badge: String(total) },
        { id: "costos", label: "Envío e impuestos", content: costs, badge: s.freightMinor === null ? "Pendiente" : undefined },
        { id: "seguimiento", label: "Fechas", content: tracking },
      ]} />
    </section>;
  }

  return <div className="mx-auto max-w-[1000px] px-4 py-8 sm:px-8 sm:py-10">
    <p className="eyebrow text-emerald">Panel del dueño</p>
    <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Compras e importaciones</h1>
    <p className="mt-2 text-sm text-ink/75">Primer tramo cuando la compra pasa por Miami: el envío del proveedor a tu casilla en Miami. El envío (en yenes o dólares) y los impuestos de este tramo se reparten entre las unidades que viajan. Cuando llegan, las sumás a un despacho a Argentina.</p>
    <section className={card} aria-label="Nuevo envío a Miami">
      <h2 className="text-lg font-semibold">Armar un despacho a Miami</h2>
      {purchases.length > 0 ? <DispatchLinesBuilder key={selectedPurchase ?? ""} purchases={purchases} initialPurchaseId={selectedPurchase} leg="miami" /> : <p className="text-sm text-ink/75">No hay compras con unidades sin enviar.</p>}
    </section>
    <section className="mt-6" aria-labelledby="miami-activos">
      <h2 id="miami-activos" className="text-lg font-semibold">Envíos a Miami activos</h2>
      {active.length ? active.map(legCard) : <p className="mt-2 text-sm text-ink/75">No hay envíos a Miami activos visibles.</p>}
    </section>
    {hidden.length > 0 && <details className={card}>
        <summary className="cursor-pointer font-semibold">Despachos ocultos ({hidden.length})</summary>
        <p className="mt-2 text-sm">Siguen activos y conservan el seguimiento de cada pedido.</p>
        {hidden.map(legCard)}
      </details>}
      {history.length > 0 && <details className={card}>
      <summary className="cursor-pointer font-semibold">Envíos a Miami ya despachados a Argentina ({history.length})</summary>
      {history.map(legCard)}
    </details>}
  </div>;
}
