import { DispatchTracking } from "@/components/admin-dispatch-tracking";
import { hiddenDispatches } from "@/features/importaciones/dispatch-visibility";
import { MiamiNextLeg } from "@/components/miami-next-leg";
import { loadSizes } from "@/features/costos/product-size";
import { nextLegs } from "@/features/importaciones/miami-next";
import { SHIPMENT_LABEL } from "@/features/pedidos/etapas";
import { formatUSD } from "@/features/fx/convert";
import { freightCents } from "@/lib/miami-weight";
import Link from "next/link";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { AdminForm } from "@/components/admin-form";
import { DispatchCard, DispatchOption, dispatchBox as card, NewDispatch } from "@/components/dispatch-card";
import { DispatchQuantity } from "@/components/dispatch-quantity";
import { DispatchLinesBuilder } from "@/components/dispatch-lines-builder";
import { legCostText, ShipmentCostForm } from "@/components/shipment-cost-form";
import { productTitles } from "@/features/importaciones/internal-articles";
import { SplitTable } from "@/components/admin-purchase-dispatches";
import { getDb } from "@/db/client";
import { costExpenses, costPurchaseItems, costPurchases, importParcels, importTransitParcels, shipments as shipmentsTable } from "@/db/schema";
import { when } from "@/features/consultas/ui";
import { dispatchablePurchases } from "@/features/importaciones/dispatch-lines";
import { shipmentSplits } from "@/features/importaciones/order-assignments";
import { MIAMI_LABEL } from "@/features/importaciones/tracking";

const STEPS = ["Preparado", "En viaje", "En Miami", "Salió a Argentina"];
const EP = "/api/admin/envios";

/**
 * Despachos a Miami: primer tramo de las compras que pasan por Miami. Cada envío lleva unidades de una o varias compras; su envío (yenes o dólares) se
 * reparte según el tamaño de cada producto y ya incluye los impuestos (se pueden cargar aparte, pero no se piden). Al llegar a Miami las unidades quedan esperando y se suman a un despacho a Argentina, que puede juntar varios envíos y compras hechas en Miami.
 */
export async function miamiDispatches({ selectedPurchase }: { selectedPurchase?: string }) {
  const db = getDb();
  const legs = await db.select().from(shipmentsTable).where(eq(shipmentsTable.leg, "miami")).orderBy(desc(shipmentsTable.createdAt));
  const units = legs.length ? await db.select({ t: importTransitParcels, item: costPurchaseItems, purchase: costPurchases }).from(importTransitParcels)
    .innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importTransitParcels.itemId)).innerJoin(costPurchases, eq(costPurchases.id, costPurchaseItems.purchaseId))
    .where(inArray(importTransitParcels.shipmentId, legs.map((l) => l.id))).orderBy(importTransitParcels.id) : [];
  const purchases = await dispatchablePurchases(db, "miami");
  const titles = await productTitles(db);
  const title = (productId: string) => titles.get(productId) ?? productId;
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
  const sizes = await loadSizes(db);
  const plans = await nextLegs(db, legs.map((l) => l.id));
  const nextIds = [...plans.values()].flatMap((n) => n.dispatchIds);
  const onward = nextIds.length ? await db.select().from(shipmentsTable).where(inArray(shipmentsTable.id, nextIds)) : [];
  const onwardUnits = new Map(nextIds.length ? (await db.select({ id: importParcels.shipmentId, n: sql<number>`sum(${importParcels.quantity})`.mapWith(Number) }).from(importParcels)
    .where(inArray(importParcels.shipmentId, nextIds)).groupBy(importParcels.shipmentId)).map((r) => [r.id, r.n]) : []);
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
    // Solo quedan pendientes si la factura de la compra trae impuestos y todavía no se confirmaron en este tramo.
    const customsPending = split?.units ? split.customsMinor === null : false;
    const costsPending = total > 0 && (s.freightMinor === null || customsPending);
    const content = <div className="space-y-3">
      <ul className="divide-y divide-ink/10 text-sm" aria-label="Unidades del envío a Miami">
        {mine.map(({ t, item, purchase }) => <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5" data-testid="miami-renglon">
          <span className="min-w-0 flex-1"><span className="block font-semibold leading-snug">{!prep && `${t.quantity} × `}{title(item.productId)}</span>
            <Link href={`/admin/compras/${purchase.id}`} className="text-xs text-ink/70 underline">Compra #{purchase.number} · {purchase.supplier}{purchase.reference && ` · ${purchase.reference}`}</Link></span>
          {prep ? <DispatchQuantity key={t.quantity} endpoint={EP} body={{ action: "transit_parcel", shipmentId: s.id, itemId: item.id }} title={title(item.productId)} quantity={t.quantity} />
            : <span className="text-xs tabular-nums">{s.status === "recibido_origen" ? [[t.quantity - t.forwarded, "en Miami"], [t.forwarded, "ya despachadas a Argentina"]].filter(([n]) => n).map(([n, label]) => `${n} ${label}`).join(" · ") : "Viajando a Miami"}</span>}
        </li>)}
        {!mine.length && <li className="py-2 text-ink/75">Sin unidades todavía.</li>}
      </ul>
      {prep && purchases.length > 0 && <DispatchLinesBuilder shipmentId={s.id} purchases={purchases} leg="miami" />}
    </div>;
    const costs = <div className="space-y-3">
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt>Envío a Miami</dt><dd className="font-semibold">{legCostText(s.freightCurrency ?? (s.freightUsdMinor !== null ? "USD" : null), s.freightOriginalMinor ?? s.freightUsdMinor, s.freightMinor)}</dd></div>
        <div><dt>Impuestos del tramo</dt><dd className="font-semibold">{s.customsMinor === null && !customsPending ? "Incluidos en el envío" : legCostText(s.customsCurrency, s.customsOriginalMinor, s.customsMinor)}</dd></div>
      </dl>
      {customsPending && <p className="text-sm">La compra tiene impuestos en su factura. Cargalos acá, o poné 0 si ya están incluidos.</p>}
      <div className="border-t border-ink/10 pt-3"><ShipmentCostForm shipment={s} leg="miami" suggest={s.freightMinor === null && s.customsMinor === null ? suggestionFor(s.id) : undefined} /></div>
      {split && split.units > 0 && <DispatchOption label="Ver cómo se reparte entre las unidades"><SplitTable split={split} titles={titles} sizes={sizes} /></DispatchOption>}
    </div>;
    const tracking = <div className="space-y-3 text-sm">
      <ul className="space-y-1">
        <li>Creado · {when(s.createdAt)}</li>
        {s.sentAt && <li>{MIAMI_LABEL.enviado_proveedor} · {when(s.sentAt)}</li>}
        {s.originReceivedAt && <li>{MIAMI_LABEL.recibido_origen} · {when(s.originReceivedAt)}</li>}
      </ul>
      <DispatchTracking shipment={s} hidden={done(s.id) ? undefined : hiddenIds.has(s.id)} />
      <p className="text-xs text-ink/70">Código interno {s.id}</p>
    </div>;
    const waiting = s.status === "recibido_origen" ? total - forwarded : 0;
    const plan = plans.get(s.id);
    const sent = onward.filter((d) => plan?.dispatchIds.includes(d.id));
    const toArgentina = <div className="space-y-3 text-sm">
      {(waiting > 0 || (s.status !== "recibido_origen" && total > 0)) && <>
        <p>{waiting > 0 ? "Se paga por kilo, todo incluido. Si no mandás todo junto, lo que quede en Miami lo despachás después en otro."
          : "Podés dejar anotados el peso y el precio por kilo. Se suma a los costos cuando llegue a Miami y lo despaches."}</p>
        <MiamiNextLeg key={waiting} id={s.id} saved={plan} another={sent.length > 0} waiting={waiting > 0 ? mine.filter((u) => u.t.quantity > u.t.forwarded).map((u) => ({ itemId: u.item.id, title: title(u.item.productId), quantity: u.t.quantity - u.t.forwarded })) : []} />
      </>}
      {!sent.length && !waiting && s.status === "recibido_origen" && <p className="text-ink/75">Las unidades ya siguieron en <Link href="/admin/compras?vista=despachos" className="underline">Despacho a Argentina</Link>.</p>}
      {!total && <p className="text-ink/75">Sumale productos primero.</p>}
    </div>;
    const children = sent.length > 0 && <ul className="w-full space-y-2 border-l-4 border-emerald/40 pl-3 text-sm" aria-label="Despachos a Argentina de este envío">
      {sent.map((d) => <li key={d.id} data-testid="tramo-argentina">
        <Link href={`/admin/compras?vista=despachos#${d.id}`} className="font-semibold text-emerald underline">{d.label}</Link>
        <span className="block text-ink/75">{onwardUnits.get(d.id) === 1 ? "1 unidad" : `${onwardUnits.get(d.id) ?? 0} unidades`} · {SHIPMENT_LABEL[d.status as keyof typeof SHIPMENT_LABEL] ?? d.status} · envío {legCostText(d.freightCurrency, d.freightOriginalMinor, d.freightMinor)}</span></li>)}
    </ul>;
    const action = !total ? <p className="text-sm text-ink/75">Sumale productos desde «Ver detalle».</p>
      : waiting > 0 ? <><DispatchOption key="argentina" primary label={sent.length ? "Crear otro despacho a Argentina" : "Crear despacho a Argentina"} testId="abrir-miami-argentina">{toArgentina}</DispatchOption>
        <Link href="/admin/compras?vista=despachos&nuevo=1#crear-despacho-compras" className="inline-flex min-h-11 items-center text-sm underline underline-offset-4">Juntarlo con otras compras</Link></>
      : next ? <DispatchOption key={next.status} primary label={next.label}><AdminForm endpoint={EP} compact fixed={{ action: "status", shipmentId: s.id, status: next.status }} fields={[
        { name: "occurredAt", label: next.date, type: "date", required: true },
        { name: "publicNote", label: "Nota para el cliente (opcional)", optional: true },
      ]} submit="Guardar" ok="Envío actualizado." /></DispatchOption> : undefined;
    return <DispatchCard key={s.id} id={s.id} testId="envio-miami" title={s.label} status={MIAMI_LABEL[s.status] ?? s.status}
      summary={<>{total} unidades{s.status === "recibido_origen" && <> · <b>{waiting} esperando en Miami</b></>}</>}
      steps={STEPS} done={done(s.id) ? 4 : s.status === "recibido_origen" ? 2 : prep ? 0 : 1} costPending={costsPending}
      tracking={{ carrier: s.carrier, number: s.trackingNumber, live: s.status !== "recibido_origen" }} action={children || action ? <>{children}{action}</> : undefined} tabs={[
        { id: "contenido", label: "Productos", content, badge: String(total) },
        { id: "costos", label: "Costos", content: costs, badge: costsPending ? "Pendiente" : undefined },
        ...(waiting > 0 ? [] : [{ id: "argentina", label: "Miami → Argentina", content: toArgentina, badge: plan && !sent.length ? formatUSD(freightCents(plan)) : undefined }]),
        { id: "seguimiento", label: "Fechas y seguimiento", content: tracking },
      ]} />;
  }

  const inMiami = legs.filter((l) => l.status === "recibido_origen").map((l) => l.id);
  const waitingUnits = units.reduce((n, u) => n + (inMiami.includes(u.t.shipmentId) ? u.t.quantity - u.t.forwarded : 0), 0);
  return { travelling: legs.filter((l) => l.status === "enviado_proveedor").length, waitingUnits, node: <>
    <NewDispatch id="crear-despacho-miami" label="Nuevo despacho a Miami" open={Boolean(selectedPurchase)}>
      {purchases.length > 0 ? <DispatchLinesBuilder key={selectedPurchase ?? ""} purchases={purchases} initialPurchaseId={selectedPurchase} leg="miami" /> : <p className="text-sm text-ink/75">No hay compras con unidades sin enviar.</p>}
    </NewDispatch>
    <section className="mt-4" aria-labelledby="miami-activos">
      <h3 id="miami-activos" className="font-semibold">En curso{active.length > 0 && ` (${active.length})`}</h3>
      {active.length ? active.map(legCard) : <p className="mt-2 text-sm text-ink/75">No hay despachos a Miami en curso.</p>}
    </section>
    {hidden.length > 0 && <details className={card}>
        <summary className="cursor-pointer font-semibold">Ocultos ({hidden.length})</summary>
        <p className="mt-2 text-sm">Siguen activos y conservan el seguimiento de cada pedido.</p>
        {hidden.map(legCard)}
      </details>}
      {history.length > 0 && <details className={card}>
      <summary className="cursor-pointer font-semibold">Ya salieron a Argentina ({history.length})</summary>
      {history.map(legCard)}
    </details>}
  </> };
}
