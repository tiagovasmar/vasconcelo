import { isSamurai } from "@/features/costos/samurai";
import { loadSizes } from "@/features/costos/product-size";
import { StockAssignment } from "@/components/stock-assignment";
import { stockAssignmentView } from "@/features/importaciones/dispatch-lines";
import { expenseMoneyFields } from "@/components/expense-money-fields";
import { preorderHours } from "@/features/importaciones/hold-state";
import { senaFor } from "@/features/pedidos/etapas";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminButton, AdminForm, type FormField } from "@/components/admin-form";
import { ImportCustomerSale } from "@/components/import-customer-sale";
import { ImportDocumentForm } from "@/components/import-document-form";
import { PurchaseForm } from "@/components/purchase-form";
import { getDb } from "@/db/client";
import { expenseShares, itemBaseCostMinor, listPurchases } from "@/features/costos/service";
import { availableImportUnits, linkableLines, purchaseRelations } from "@/features/importaciones/service";
import { purchaseDistribution } from "@/features/importaciones/dispatch-lines";
import { listShipments } from "@/features/pedidos/envios";
import { SHIPMENT_LABEL, type ShipmentStatus } from "@/features/pedidos/etapas";
import { formatUSD } from "@/features/fx/convert";
import { currentRate } from "@/features/fx/service";
import { formatARS } from "@/lib/format";
import { expenseAmountText } from "@/lib/taobao-quote";
import { requireAdmin } from "@/server/admin";
import { purchaseProductOptions } from "@/features/importaciones/internal-articles";
import { AdminPurchaseDelete } from "@/components/admin-purchase-delete";
import { purchaseArchiveModes, purchaseDependencies } from "@/features/importaciones/purchase-delete";
import { isRecordArchived } from "@/features/admin/record-archives";
import { eq, inArray } from "drizzle-orm";
import { importTransitParcels, shipments as shipmentsTable } from "@/db/schema";
import { MIAMI_LABEL } from "@/features/importaciones/tracking";
import { AdminTabs } from "@/components/admin-tabs";
import { PurchaseItemMedia } from "@/components/purchase-item-media";
import { listItemMedia } from "@/features/importaciones/item-media";
import { bpsText, getTaobaoFeeBps } from "@/features/importaciones/taobao-settings";

const EP = "/api/admin/compras";
const dispatches = "/admin/compras?vista=despachos";
const section = "space-y-3 rounded-xl border border-ink/20 bg-white p-4 sm:p-5";
const tile = "min-w-0 space-y-3 rounded-lg border border-ink/15 bg-paper-2 p-3";
const date = (ms: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).format(ms);
const money = (minor: number | null) => minor === null ? "Pendiente" : formatARS(minor);
const amount = (minor: number | null) => minor === null ? "" : String(minor / 100).replace(".", ",");
const names = { reventa: "Reventa libre", encargo: "Encargo", vendido: "Ya vendido", personal: "Uso personal" };
const expenseName = (kind: string) => ({ envio: "Envío", impuestos: "Aduana", otros: "Otros", comisiones_compra: "Comisiones de compra" })[kind] ?? kind;
const allocationName = (kind: string) => ({ unidades: "Por unidades", valor: "Por valor", manual: "Manual" })[kind] ?? kind;
const options = (values: Record<string, string>) => Object.entries(values).map(([value, label]) => ({ value, label }));

export default async function PurchaseDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdmin(`/admin/compras/${id}`);
  const db = getDb();
  const [p] = await listPurchases(db, id);
  if (!p) notFound();
  const archived = await isRecordArchived(db, "purchase", id);
  const deps = (await purchaseDependencies(db, [id])).get(id) ?? [];
  const archiveMode = archived ? (await purchaseArchiveModes(db, [id])).get(id) : undefined;
  const products = await purchaseProductOptions(db);
  const title = (id: string) => products.find((p) => p.value === id)?.label ?? id;
  const { allocations, parcels, documents, payments, availablePayments, holds, history } =
    await purchaseRelations(db, p.id, p.items.map((i) => i.id));
  const lines = await linkableLines(db, p.items.map((i) => i.productId));
  const shipments = (await listShipments(db)).filter((s) => s.leg !== "miami");
  const miamiLegs = p.items.length ? await db.select({ t: importTransitParcels, shipment: shipmentsTable }).from(importTransitParcels)
    .innerJoin(shipmentsTable, eq(shipmentsTable.id, importTransitParcels.shipmentId)).where(inArray(importTransitParcels.itemId, p.items.map((i) => i.id))).orderBy(shipmentsTable.createdAt) : [];
  const distribution = p.managedImport ? await purchaseDistribution(db, p.id) : [];
  const holdHours = preorderHours();
  const draft = p.status === "borrador";
  const stockRows = draft && p.managedImport && !archived ? (await stockAssignmentView(db, id)).map((r) => ({ ...r, title: title(r.productId) })) : [];
  const assignable = p.items.map((item) => ({ id: item.id, title: title(item.productId), available: availableImportUnits(item.quantity, allocations.filter((a) => a.itemId === item.id), parcels.map(({ parcel }) => parcel)) })).filter((item) => item.available > 0);
  const saleRate10k = p.managedImport && !archived && assignable.length > 0 ? (await currentRate(db)).rate10k : null;
  const sizes = await loadSizes(db);
  const base = p.items.map((i) => itemBaseCostMinor(p, i.unitPriceOriginalMinor, i.quantity));
  const merchandise = base.reduce((n, x) => n + x, 0);
  const shares = p.expenses.map((e) => e.shares.length ? p.items.map((i) => e.shares.find((s) => s.itemId === i.id)?.shareMinor ?? 0) : expenseShares(p.items, base, e, sizes));
  const total = draft ? merchandise + p.expenses.reduce((n, e) => n + (e.amountMinor ?? 0), 0)
    : p.items.reduce((n, item) => n + (item.totalCostMinor ?? 0), 0);
  const totalUnits = p.items.reduce((n, i) => n + i.quantity, 0);
  const units = (destination?: string) => allocations.filter((a) => !destination || a.destination === destination).reduce((n, a) => n + a.quantity, 0);
  const accepted = parcels.reduce((n, { parcel }) => n + parcel.accepted, 0);
  const reconciled = parcels.reduce((n, { parcel }) => n + parcel.accepted + parcel.missing + parcel.damaged, 0);
  const preparing = shipments.filter((s) => s.status === "preparando");
  const dispatchGroups = [...Map.groupBy(parcels.filter(({ parcel }) => parcel.quantity > 0), ({ shipment }) => shipment.id).values()];
  const paid = payments.reduce((n, { expense }) => n + expense.amountMinor, 0);
  const media = await listItemMedia(db, p.id);
  const taobaoDefault = draft ? bpsText((await getTaobaoFeeBps(db)).bps) : undefined;
  return (
    <div className="mx-auto max-w-[1680px] space-y-5 px-4 py-8 sm:px-8">
      <header>
        <Link href="/admin/compras" className="text-sm font-semibold underline">Volver a compras</Link>
        <h1 className="mt-2 break-words text-3xl font-semibold"><span className="tabular-nums text-emerald" data-testid="numero-compra">#{p.number}</span> · {p.purchaseName || p.supplier}</h1>
        {p.purchaseName && <p className="text-sm">{p.supplier}</p>}
        {!archived && <details key={p.purchaseName ?? ""} className="my-2">
          <summary className="cursor-pointer text-sm font-semibold underline">{p.purchaseName ? "Cambiar nombre" : "Poner nombre a la compra"}</summary>
          <AdminForm compact endpoint={EP} fixed={{ action: "rename", purchaseId: p.id }} fields={[
            { name: "purchaseName", label: "Nombre de la compra", maxLength: 90, defaultValue: p.purchaseName ?? "", help: "Dejalo vacío para volver a mostrar el proveedor." },
          ]} submit="Guardar nombre" />
        </details>}
        <p className="mt-1 break-words text-sm">{p.id} · {date(p.purchasedAt)}{p.reference && ` · Ref. ${p.reference}`} · {p.currency}{p.rateToArs10k && ` · ${p.rateToArs10k / 10_000} ARS por ${p.currency}`}</p>
        <p className="mt-1 text-sm text-ink/75">{reconciled === totalUnits ? `Recepción revisada y finalizada · ${date(history.reduce((n, h) => Math.max(n, h.occurredAt), 0))}` : p.orderedAt ? `Comprado al proveedor · ${date(p.orderedAt)}` : "Compra registrada"}</p>
        {p.note && <p className="mt-2 whitespace-pre-wrap break-words text-sm">{p.note}</p>}
        {/* Acceso directo (A4, Marketing y contenido): historias con los productos publicados de esta compra y, cuando existan, sus singles (`compra=`). */}
        <p className="mt-2 text-sm"><Link href={`/admin/marketing/historias?compra=${encodeURIComponent(p.id)}&productos=${encodeURIComponent([...new Set(p.items.map((i) => i.productId).filter((x): x is string => Boolean(x) && !String(x).startsWith("interno-")))].join(","))}`} prefetch={false} className="font-semibold text-emerald underline underline-offset-4" data-testid="atajo-historias-compra">Historias de esta compra</Link></p>
        {archived && <p className="mt-3 rounded-lg bg-gold/20 p-3 text-sm font-semibold">{archiveMode === "archivada" ? "Esta compra está archivada." : "Esta compra está eliminada."} Sus pagos, costos y stock siguen registrados.</p>}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <AdminPurchaseDelete purchaseId={id} archived={archived} mode={archiveMode} deps={deps} />
          {/* Singles (Agente 3): crea un borrador por unidad de carta con sus fotos y datos de esta compra. */}
          {!archived && <Link href={`/admin/singles?vista=crear-compras&compra=${encodeURIComponent(id)}`} prefetch={false} data-testid="crear-singles" className="inline-flex min-h-11 items-center rounded-lg border border-ink/30 bg-white px-4 text-sm font-semibold hover:border-emerald">Crear publicaciones con IA</Link>}
        </div>
      </header>
      {draft && p.managedImport && !archived && <StockAssignment key={JSON.stringify(stockRows)} purchaseId={id} rows={stockRows} />}
      <AdminTabs label="Secciones de la compra" tabs={[
        ...(p.managedImport ? [{ id: "operar", label: "Despacho y stock", content: <div className="space-y-5">
      {p.managedImport && !archived && <section className={section} aria-labelledby="operar-compra" id="operaciones">
        <h2 id="operar-compra" className="text-lg font-semibold">Despacho, stock y reservas</h2>
        {dispatchGroups.length === 0 && reconciled < totalUnits && <div className="rounded-lg bg-emerald/10 p-3">
          <p className="mb-2 text-sm">Si ya tenés la mercadería, ingresá las unidades en buen estado. Las reservadas quedan para sus clientes.</p>
          <AdminButton endpoint={EP} body={{ action: "receive_purchase", purchaseId: p.id }} label="Recibir compra e ingresar stock" ok="Compra recibida." confirmText="¿Llegaron todas las unidades de esta compra en buen estado?" />
        </div>}
        {dispatchGroups.map((group) => {
          const { shipment } = group[0];
          const pending = group.reduce((sum, { parcel }) => sum + parcel.quantity - parcel.accepted - parcel.missing - parcel.damaged, 0);
          const scheduled = shipment.availableAt !== null;
          return <article key={shipment.id} className={tile}>
            <h3 className="font-semibold">{shipment.label}</h3>
            <p className="text-sm">{SHIPMENT_LABEL[shipment.status as ShipmentStatus]} · {pending} por recibir de esta compra</p>
            {pending > 0 && <AdminButton endpoint={EP} body={{ action: "receive_purchase", purchaseId: p.id, shipmentId: shipment.id }}
              label={scheduled ? "Registrar recepción de esta compra" : "Recibir e ingresar esta compra a stock"}
              ok="Recepción guardada." confirmText="¿Llegaron todas las unidades pendientes de esta compra en buen estado? Se registrará la llegada del despacho y la recepción de esta compra." />}
            {shipment.status !== "recibido_argentina" && shipment.status !== "en_transito" && <details>
              <summary className="cursor-pointer text-sm font-semibold underline">Marcar despacho en camino</summary>
              <AdminForm endpoint="/api/admin/envios" compact fixed={{ action: "status", shipmentId: shipment.id, status: "en_transito" }}
                fields={[{ name: "occurredAt", label: "Fecha de salida", type: "date", required: true }]} submit="Guardar salida" />
            </details>}
            {scheduled && <div className="text-sm">
              <p>Fecha programada para habilitar el stock libre del despacho · {date(shipment.availableAt!)}.</p>
              <AdminButton endpoint="/api/admin/envios" body={{ action: "availability", shipmentId: shipment.id, availableAt: null }} label="Habilitar stock al recibir" ok="Disponibilidad actualizada." confirmText="¿Querés habilitar el stock libre de todo el despacho al confirmar la recepción?" />
            </div>}
            <Link href={`${dispatches}#${shipment.id}`} className="inline-flex min-h-11 items-center text-sm font-semibold underline">Ver despacho y costos</Link>
          </article>;
        })}
        {assignable.length > 0 && <ImportCustomerSale purchaseId={p.id} items={assignable} defaultRate10k={saleRate10k} />}
        <div className="space-y-2" data-testid="destino-despacho">
          <p className="text-sm font-semibold">¿A dónde mandás esta compra?</p>
          <div className="flex flex-wrap gap-2 text-sm font-semibold">
            <Link href={`/admin/compras?vista=miami&compra=${encodeURIComponent(p.id)}`} className="inline-flex min-h-11 items-center rounded-lg border-2 border-ink bg-white px-4 hover:bg-paper-2">Despacho a Miami</Link>
            <Link href={`${dispatches}&compra=${encodeURIComponent(p.id)}#crear-despacho-compras`} className="inline-flex min-h-11 items-center rounded-lg border-2 border-ink bg-white px-4 hover:bg-paper-2">{dispatchGroups.length ? "Despachos a Argentina" : "Despacho a Argentina"}</Link>
          </div>
          <p className="text-xs text-ink/70">A Miami: pasa por tu casilla y después sale en un despacho a Argentina junto con otras compras. A Argentina: viaja directo.</p>
          {dispatchGroups.length > 0 && <a href="#recepcion" className="inline-flex min-h-11 items-center text-sm font-semibold underline">Ver detalle de recepción, faltantes y daños</a>}
        </div>
      </section>}
      {p.managedImport && distribution.length > 0 && <section className={section} id="reparto" aria-labelledby="reparto-titulo">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="reparto-titulo" className="text-lg font-semibold">Reparto entre despachos</h2>
          <Link href={`${dispatches}&compra=${encodeURIComponent(p.id)}#crear-despacho-compras`} className="text-sm font-semibold underline">Asignar lo pendiente a un despacho</Link>
        </div>
        <p className="text-sm text-ink/75">Qué salió, qué llegó y qué falta de cada producto. Las cantidades en un despacho en preparación se pueden corregir desde el despacho; las que ya viajaron o se revisaron quedan fijas.</p>
        {distribution.map((d) => <article key={d.itemId} className={tile} data-testid="reparto-producto">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold">{title(d.productId)}</h3>
            <span className="text-sm">{d.quantity} compradas</span>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4 lg:grid-cols-7">
            {([
              ["Sin despacho a Argentina", d.totals.unassigned], ["En despacho sin salir", d.totals.preparing], ["En tránsito", d.totals.traveling],
              ["Llegó, sin revisar", d.totals.arrivedPending], ["Recibidas buenas", d.totals.good], ["Dañadas", d.totals.damaged], ["Faltantes", d.totals.missing],
            ] as const).map(([label, value]) => <div key={label} className={`rounded-md p-2 ${value ? "bg-white" : "bg-white/50 text-ink/60"}`}><dt className="text-xs">{label}</dt><dd className="text-lg font-bold tabular-nums">{value}</dd></div>)}
          </dl>
          {d.rows.length > 0 && <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-ink/70"><th className="py-1">Despacho</th><th>Estado</th><th className="text-right">Viajan</th><th className="text-right">Buenas</th><th className="text-right">Dañadas</th><th className="text-right">Faltan</th><th className="text-right">Pendientes</th><th className="pl-3">Destino</th></tr></thead>
            <tbody className="divide-y divide-ink/10">{d.rows.map((r) => <tr key={r.parcel.id}>
              <td className="py-1.5"><Link href={`${dispatches}#${r.shipment.id}`} className="font-semibold underline">{r.shipment.label}</Link></td>
              <td>{r.shipment.status === "preparando" ? "Asignado, sin salir" : SHIPMENT_LABEL[r.shipment.status as ShipmentStatus]}</td>
              <td className="text-right tabular-nums">{r.parcel.quantity}</td><td className="text-right tabular-nums">{r.parcel.accepted}</td><td className="text-right tabular-nums">{r.parcel.damaged}</td><td className="text-right tabular-nums">{r.parcel.missing}</td><td className="text-right font-semibold tabular-nums">{r.pending}</td>
              <td className="pl-3 text-xs">{r.destination === "reventa" ? "Stock libre" : r.destination === "personal" ? "Uso personal" : <>Cliente {r.sale && <Link href={`/admin/ventas/${r.sale.saleId}`} className="underline">{r.sale.saleId}{r.sale.contact ? ` · ${r.sale.contact}` : ""}</Link>}{r.order && <Link href={`/admin/pedidos/${r.order.inquiryId}`} className="underline">{r.order.inquiryId}</Link>}</>}</td>
            </tr>)}</tbody>
          </table></div>}
        </article>)}
      </section>}

      {miamiLegs.length > 0 && <section className={section} aria-labelledby="miami-compra">
        <h2 id="miami-compra" className="text-lg font-semibold">Tramo a Miami</h2>
        <ul className="space-y-1 text-sm">{miamiLegs.map(({ t, shipment }) => <li key={t.id}>
          <Link href={`/admin/compras?vista=miami#${shipment.id}`} className="font-semibold underline">{shipment.label}</Link> · {t.quantity} × {title(p.items.find((i) => i.id === t.itemId)?.productId ?? "")} · {MIAMI_LABEL[shipment.status] ?? shipment.status}
          {shipment.status === "recibido_origen" && ` · ${t.quantity - t.forwarded} en Miami, ${t.forwarded} despachadas a Argentina`}
        </li>)}</ul>
      </section>}
        </div> }] : []),
        { id: "resumen", label: "Resumen y costos", content: <div className="space-y-5">
      <section className={section}>
        <h2 className="text-lg font-semibold">Resumen</h2>
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            ["Mercadería", money(merchandise)],
            ...["envio", "impuestos", "otros", ...(p.paidUsdMinor !== null || p.expenses.some(e => e.kind === "comisiones_compra") ? ["comisiones_compra"] : [])].map((k) => {
              const rows = p.expenses.filter((e) => e.kind === k);
              const known = rows.filter((e) => e.amountMinor !== null);
              return [expenseName(k), known.length ? money(known.reduce((n, e) => n + e.amountMinor!, 0)) + (rows.some((e) => e.certainty !== "definitivo") ? " · parcial/estimado" : "") : k === "comisiones_compra" ? money(0) : k === "otros" && !rows.length ? "Sin registrar" : "Pendiente"];
            }),
            [draft ? "Total conocido · provisional" : "Total definitivo", money(total)], ["Egresos vinculados", money(paid)],
            ...(p.paidUsdMinor !== null ? [["Pagado al agente o plataforma", formatUSD(p.paidUsdMinor)]] : []),
            ["Reventa / comprometidas", `${units("reventa")} / ${units("encargo") + units("vendido")}`], ["Aceptadas / compradas", `${accepted} / ${totalUnits}`],
          ].map(([label, value]) => <div key={label} className="min-w-0 rounded-lg bg-paper-2 p-2.5">
            <dt className="text-xs text-ink/75">{label}</dt><dd className="break-words text-sm font-semibold">{value}</dd>
          </div>)}
        </dl>
        <p className="text-sm text-ink/75">{units("personal")} personales · {totalUnits - units()} sin destino · {totalUnits - reconciled} por conciliar.</p>
      </section>

      {draft && <details className={section}>
        <summary className="cursor-pointer text-lg font-semibold">{p.managedImport ? "Editar compra y quitar productos" : "Continuar borrador de Costos como importación"}</summary>
        <PurchaseForm managed draft={p} products={products} taobaoDefault={taobaoDefault} />
      </details>}

      <section className={section} aria-labelledby="fotos-compra" id="fotos">
        <h2 id="fotos-compra" className="text-lg font-semibold">Fotos de los productos</h2>
        <p className="text-sm text-ink/75">Privadas: recortes de las capturas del proveedor (solo referencia) o fotos propias. Las capturas completas nunca se publican.</p>
        <PurchaseItemMedia rows={p.items.map((i) => ({ id: i.id, title: title(i.productId), quantity: i.quantity, media: media.filter((m) => m.itemId === i.id).map((m) => ({ id: m.id, role: m.role, unitIndex: m.unitIndex, source: m.source })) }))} />
      </section>

      <section className={section}>
        <h2 className="text-lg font-semibold">Costos y reparto</h2>
        {parcels.some(({ shipment }) => shipment.freightMinor !== null || shipment.customsMinor !== null) && <p className="text-sm text-ink/75">Los importes de envío y aduana del despacho se reparten por unidad al cerrar los costos. <Link href={dispatches} className="underline">Ver despachos</Link></p>}
        {p.expenses.map((e, k) => <details className={tile} key={e.id}>
          <summary className="cursor-pointer text-sm font-semibold">{expenseName(e.kind)}{e.description && ` · ${e.description}`} · {expenseAmountText(e, formatARS)} · {e.certainty} · {e.kind === "envio" && e.allocation === "unidades" ? "Según el tamaño" : allocationName(e.allocation)}</summary>
          {e.amountMinor !== null && <ul className="space-y-1 text-sm">{p.items.map((i, j) => <li key={i.id}>{title(i.productId)} · {money(shares[k][j])}</li>)}</ul>}
        </details>)}
        {p.items.map((i, k) => <p key={i.id} className="text-sm">{title(i.productId)} · <strong>{money(i.finalUnitCostMinor ?? Math.round((base[k] + shares.reduce((n, s) => n + s[k], 0)) / i.quantity))}</strong> por unidad {draft && "(provisional)"}</p>)}
        {draft && isSamurai(p.supplier) && <p className="text-sm text-ink/75">Compra a Samurai: esto llega hasta EE. UU. Al cerrar se suma el envío a Argentina, que se carga en <Link href={dispatches} className="underline">Despachos</Link>. No hay impuestos aparte.</p>}
        {draft && <AdminButton endpoint={EP} body={{ action: "close", purchaseId: p.id }} label="Cerrar costos" confirmText="Los costos y repartos quedan congelados. ¿Cerrar esta compra?" />}
      </section>

        </div> },
        ...(p.managedImport ? [{ id: "destinos", label: "Destinos", content: <div className="space-y-5">
      {p.managedImport && <section className={section}>
        <h2 className="text-lg font-semibold">Destinos y publicación</h2>
        <p className="text-sm text-ink/75">Asigná cada unidad. Las personales participan en el reparto de gastos y quedan fuera del costo comercial. {holdHours ? `Preventa activa: ${holdHours} h para cargar el comprobante en lotes que ya salieron.` : "La preventa queda en preparación hasta definir la vigencia de la retención y el tratamiento de transferencias tardías."}</p>
        {p.items.map((i) => {
          const own = allocations.filter((a) => a.itemId === i.id);
          const remaining = i.quantity - own.reduce((n, a) => n + a.quantity, 0);
          const orderOptions = lines.orders.filter((l) => l.productId === i.productId).map((l) => ({ value: String(l.id), label: `${l.ref} · ${l.name ?? l.fulfillment} · ${l.quantity} u.` }));
          const saleOptions = lines.sold.filter((l) => l.productId === i.productId && !l.imported && l.status === "registrada").map((l) => ({ value: String(l.id), label: `${l.ref} · ${l.quantity} u.` }));
          const destinationFields: FormField[] = [
            { name: "destination", label: "Destino", type: "select", required: true, options: options(names) },
            { name: "quantity", label: "Unidades", type: "int", required: true },
            { name: "orderLineId", label: "Línea de pedido (encargo o ya vendido)", type: "select", options: orderOptions },
            { name: "saleLineId", label: "Línea de venta (ya vendido)", type: "select", options: saleOptions },
          ];
          return <article key={i.id} className={tile}>
            <h3 className="font-semibold">{title(i.productId)}</h3>
            <p className="text-sm">{i.quantity} compradas · {remaining} sin asignar</p>
            {own.map((a) => {
              const assigned = parcels.filter(({ parcel }) => parcel.allocationId === a.id);
              const order = lines.orders.find((l) => l.id === a.orderLineId);
              const sale = lines.sold.find((l) => l.id === a.saleLineId);
              return <div key={a.id} className="space-y-2 rounded-lg bg-white p-3">
                <p className="text-sm font-semibold">{a.quantity} × {sale?.status === "agendada" ? "Apartado para cliente" : names[a.destination as keyof typeof names]} {order && <Link href={`/admin/pedidos/${order.ref}`} className="underline">{order.ref}</Link>} {sale && <Link href={`/admin/ventas/${sale.ref}`} className="underline">{sale.ref}</Link>}</p>
                {draft && !assigned.length && !sale?.imported && <details>
                  <summary className="cursor-pointer text-sm underline">Editar destino</summary>
                  <AdminForm endpoint={EP} fixed={{ action: "destination", itemId: i.id, id: a.id }} fields={destinationFields.map((f) => ({ ...f, defaultValue: String(a[f.name as "destination" | "quantity" | "orderLineId" | "saleLineId"] ?? "") }))} submit="Guardar destino" />
                  <div className="mt-2"><AdminButton endpoint={EP} body={{ action: "remove_destination", allocationId: a.id }} label="Quitar destino" /></div>
                </details>}
                {a.destination === "reventa" && <details>
                  <summary className="cursor-pointer text-sm underline">Visibilidad · {a.visibility === "preventa" ? (holdHours ? "Preventa" : "Preventa en preparación") : a.visibility === "proximamente" ? "Próximamente" : "Privado"}</summary>
                  <AdminForm endpoint={EP} fixed={{ action: "publication", allocationId: a.id }} fields={[
                    { name: "visibility", label: "Publicar", type: "select", required: true, defaultValue: a.visibility, options: options({ privado: "No mostrar", proximamente: "Próximamente", preventa: holdHours ? "Preventa con precio confirmado" : "Preparar preventa (reservas deshabilitadas)" }) },
                    { name: "offerMinor", label: "Precio unitario confirmado para preventa", type: "pesos", defaultValue: amount(a.offerMinor) },
                  ]} submit="Guardar visibilidad" />
                </details>}
                {p.orderedAt && preparing.length > 0 && <details>
                  <summary className="cursor-pointer text-sm underline">Asignar a un envío · {a.quantity - assigned.reduce((n, x) => n + x.parcel.quantity, 0)} sin asignar</summary>
                  <AdminForm endpoint={EP} fixed={{ action: "parcel", allocationId: a.id }} fields={[
                    { name: "shipmentId", label: "Envío en preparación", type: "select", required: true, options: preparing.map((s) => ({ value: s.id, label: s.label })) },
                    { name: "quantity", label: "Cantidad total en este envío (0 para quitar)", type: "int", required: true },
                  ]} submit="Guardar tramo" />
                </details>}
                {assigned.map(({ parcel, shipment }) => <p key={parcel.id} className="text-xs"><a href={`#recepcion-${parcel.id}`} className="font-semibold underline">{shipment.label}</a> · {parcel.quantity} u. · {SHIPMENT_LABEL[shipment.status as ShipmentStatus]}</p>)}
              </div>;
            })}
            {draft && remaining > 0 && <details>
              <summary className="cursor-pointer text-sm font-semibold">+ Asignar destino</summary>
              <AdminForm endpoint={EP} fixed={{ action: "destination", itemId: i.id }} fields={destinationFields} submit="Asignar unidades" />
            </details>}
          </article>;
        })}
      </section>}

        </div> }] : []),
        { id: "recepcion", label: "Recepción", content: <div className="space-y-5">
      <section className={section} id="recepcion">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Envíos y recepción</h2>
          <Link href={dispatches} className="text-sm font-semibold underline">Ver despachos a Argentina</Link>
        </div>
        {p.managedImport && <details open={!p.orderedAt || undefined}>
          <summary className="cursor-pointer text-sm font-semibold">{p.orderedAt ? "Corregir fecha de compra al proveedor" : "Marcar comprado al proveedor"}</summary>
          <AdminForm endpoint={EP} fixed={{ action: "ordered", purchaseId: p.id }} fields={[{ name: "occurredAt", label: "Fecha real de compra al proveedor", type: "date", required: true, defaultValue: date(p.orderedAt ?? p.purchasedAt) }]} submit="Guardar fecha" />
        </details>}
        {parcels.filter(({ parcel }) => parcel.quantity > 0).map(({ parcel, shipment }) => {
          const a = allocations.find((a) => a.id === parcel.allocationId)!;
          const item = p.items.find((i) => i.id === a.itemId)!;
          const pending = parcel.quantity - parcel.accepted - parcel.missing - parcel.damaged;
          return <article className={tile} key={parcel.id} id={`recepcion-${parcel.id}`}>
            <h3 className="font-semibold"><Link href={`${dispatches}#${shipment.id}`} className="underline">{shipment.label}</Link> · {title(item.productId)}</h3>
            <p className="text-sm">{names[a.destination as keyof typeof names]} · {parcel.quantity} u. · {SHIPMENT_LABEL[shipment.status as ShipmentStatus]}</p>
            <p className="break-words text-sm">{[[shipment.sentAt, "Salida del proveedor"], [shipment.originReceivedAt, "Depósito de origen"], [shipment.transitAt, "Despacho internacional"], [shipment.customsPaidAt, "Pago de impuestos"], [shipment.arrivedAt, "Argentina"]].map(([d, label]) => d ? `${label} ${date(Number(d))}` : "").filter(Boolean).join(" · ")}</p>
            {(shipment.carrier || shipment.trackingNumber) && <p className="break-words text-sm">{shipment.carrier} {shipment.trackingNumber}</p>}
            {shipment.internalNote && <p className="break-words text-sm">{shipment.internalNote}</p>}
            <p className="text-sm">{parcel.accepted} buenas · {parcel.missing} faltantes · {parcel.damaged} dañadas · {pending} pendientes</p>
            {shipment.arrivedAt && <details>
              <summary className="cursor-pointer text-sm font-semibold">{parcel.revision ? "Registrar otra revisión o corrección" : "Revisar recepción"}</summary>
              <p className="my-1 text-xs">Cargá los totales acumulados para este tramo. La diferencia de unidades buenas de reventa genera un movimiento de stock.</p>
              <AdminForm key={parcel.revision} endpoint={EP} fixed={{ action: "receive", parcelId: parcel.id, expectedRevision: parcel.revision }} fields={[
                { name: "accepted", label: "En buen estado", type: "int", required: true, defaultValue: String(parcel.accepted) },
                { name: "missing", label: "Faltantes", type: "int", required: true, defaultValue: String(parcel.missing) },
                { name: "damaged", label: "Dañadas", type: "int", required: true, defaultValue: String(parcel.damaged) },
                { name: "occurredAt", label: "Fecha real de revisión", type: "date", required: true },
                { name: "reason", label: "Motivo o nota de revisión", required: true, maxLength: 160 },
              ]} submit="Registrar revisión" />
            </details>}
          </article>;
        })}
        {history.length > 0 && <details>
          <summary className="cursor-pointer text-sm font-semibold">Historial de recepción</summary>
          <ul className="divide-y divide-ink/10">{history.map((h) => <li className="break-words py-2 text-sm" key={h.operationKey}>
            {date(h.occurredAt)} · Tramo {h.parcelId}, revisión {h.revision} · {h.accepted} buenas, {h.damaged} dañadas, {h.missing} faltantes · {h.reason} · {h.actorEmail}
          </li>)}</ul>
        </details>}
      </section>

        </div> },
        { id: "pagos", label: "Pagos y adjuntos", content: <div className="space-y-5">
      <section className={section}>
        <h2 className="text-lg font-semibold">Reservas de preventa</h2>
        {!holds.length && <p className="text-sm">Todavía no hay solicitudes para esta compra.</p>}
        {holds.map((h) => <div key={h.inquiryId} className={tile}>
          <p className="text-sm"><Link className="font-semibold underline" href={`/admin/pedidos/${h.inquiryId}`}>{h.inquiryId}</Link> · {h.quantity} u. · {money(h.unitPriceMinor)} por unidad</p>
          <p className="text-sm">{h.releasedAt ? "Liberada" : h.track.cancelledAt ? "Pedido cancelado" : h.state?.expired ? "Retención vencida" : h.totals.confirmedMinor >= (senaFor(h.track.agreedMinor) ?? Infinity) ? "Reserva confirmada" : h.totals.pendingReceipts ? "Unidades retenidas · comprobante en revisión" : "Solicitud recibida · unidades retenidas a la espera de comprobante"}</p>
          {!h.releasedAt && (h.state?.expired || h.track.cancelledAt) && <AdminButton endpoint={EP} body={{ action: "release", inquiryId: h.inquiryId }} label="Liberar unidades" confirmText="¿Devolver estas unidades al tramo de reventa?" />}
        </div>)}
      </section>
      <section className={section}>
        <h2 className="text-lg font-semibold">Egresos pagados</h2>
        <p className="text-sm">El costo registrado y lo efectivamente pagado se muestran por separado. Vinculá un egreso existente si ya lo cargaste en Contabilidad.</p>
        <ul className="space-y-1 text-sm">{payments.map(({ expense }) => <li key={expense.id}>{date(expense.paidAt ?? expense.spentAt)} · {expense.description} · {money(expense.amountMinor)}</li>)}</ul>
        {availablePayments.length > 0 && <details>
          <summary className="cursor-pointer font-semibold">Vincular egreso existente</summary>
          <AdminForm endpoint={EP} fixed={{ action: "pay", purchaseId: p.id }} fields={[
            { name: "expenseId", label: "Egreso de Contabilidad", type: "select", required: true, options: availablePayments.map((e) => ({ value: e.id, label: `${date(e.paidAt ?? e.spentAt)} · ${e.description} · ${money(e.amountMinor)}` })) },
          ]} submit="Vincular egreso" />
        </details>}
        <details>
          <summary className="cursor-pointer font-semibold">Registrar nuevo egreso pagado</summary>
          <AdminForm endpoint={EP} fixed={{ action: "pay", purchaseId: p.id }} fields={[
            { name: "description", label: "Concepto", required: true },
            { name: "spentAt", label: "Fecha de pago", type: "date", required: true },
            ...expenseMoneyFields({ amountLabel: "Importe pagado (en la moneda elegida)" }),
            { name: "paymentMethod", label: "Medio", type: "select", required: true, options: options({ transferencia: "Transferencia", efectivo: "Efectivo", tarjeta: "Tarjeta", otro: "Otro" }) },
          ]} submit="Registrar egreso" />
        </details>
      </section>

      <section className={section}>
        <h2 className="text-lg font-semibold">Adjuntos privados</h2>
        <ul className="space-y-2 text-sm">{documents.map((d) => <li key={d.id} className="break-all"><a href={`/api/admin/compras/adjuntos?id=${d.id}`} className="underline" download>{d.filename}</a></li>)}</ul>
        <ImportDocumentForm purchaseId={p.id} />
      </section>
        </div> },
      ]} />
    </div>
  );
}
