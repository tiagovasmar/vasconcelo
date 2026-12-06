import Link from "next/link";
import { AdminForm } from "@/components/admin-form";
import { DOC_TYPES, PAYMENT_KINDS, PAYMENT_METHODS, type saleBilling } from "@/features/facturacion/service";
import { formatARS } from "@/lib/format";

type Billing = NonNullable<Awaited<ReturnType<typeof saleBilling>>>;
const day = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });
const usd = (m: number) => `US$ ${(m / 100).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const box = "mt-6 rounded-xl border border-ink/15 bg-white p-4 sm:p-5";

/** Cobros y comprobante de una venta (detalle). Documentar y cobrar son registros separados. */
export function SaleBilling({ b }: { b: Billing }) {
  const { sale, lines, payments, documents, collection } = b;
  const active = documents.find((d) => d.status === "vigente") ?? null;
  const accountName = new Map(b.accounts.map((a) => [a.id, `${a.name} (${a.currency})`]));
  const canCollect = sale.status !== "anulada" && collection.mode !== "pedido" && (collection.mode !== "partes" || collection.pendingMinor > 0);
  const gross = lines.reduce((n, l) => n + l.unitPriceMinor * l.quantity, 0);
  const discount = lines.reduce((n, l) => n + l.discountMinor, 0);

  return <>
    <section id="cobros" className={box} aria-labelledby="h-cobros" data-testid="cobros-venta">
      <h2 id="h-cobros" className="scroll-mt-24 text-lg font-semibold">Cobros</h2>
      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
        <div className="rounded-lg bg-paper-2 p-3"><dt className="text-ink/70">Total de la venta</dt><dd className="text-xl font-semibold tabular-nums" data-testid="cobro-total">{formatARS(sale.totalMinor)}</dd></div>
        <div className="rounded-lg bg-paper-2 p-3"><dt className="text-ink/70">Cobrado</dt><dd className="text-xl font-semibold tabular-nums text-emerald" data-testid="cobro-cobrado">{collection.collectedMinor === null ? "En el pedido" : formatARS(collection.collectedMinor)}</dd></div>
        <div className="rounded-lg bg-paper-2 p-3"><dt className="text-ink/70">Pendiente</dt><dd className="text-xl font-semibold tabular-nums text-vermilion" data-testid="cobro-pendiente">{collection.mode === "pedido" ? "—" : formatARS(collection.pendingMinor)}</dd></div>
      </dl>
      <p className="mt-2 text-xs text-ink/75">
        {collection.mode === "partes" ? "Cobro en partes: lo cobrado es la suma de los cobros confirmados de abajo (seña, saldo). Cada cobro entra a caja en su fecha."
          : collection.mode === "pedido" ? <>Esta venta viene del pedido <Link className="underline" href={`/admin/pedidos/${b.inquiryId}`}>{b.inquiryId}</Link>: sus señas, saldos y comprobantes de pago se registran ahí para no contarlos dos veces.</>
            : sale.status === "agendada" ? "Venta agendada: se considera cobrada cuando se registra la entrega, salvo que cargues cobros acá."
              : "Registrada como cobrada en su totalidad al cargarla (así se tratan las ventas anteriores). Si en realidad cobraste una seña, registrala: desde ese momento lo cobrado sale de los cobros cargados."}
      </p>
      {payments.length > 0 && <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[620px] text-sm">
        <thead><tr className="text-left text-xs text-ink/70"><th className="py-1">Fecha</th><th>Tipo</th><th>Medio · cuenta</th><th className="text-right">Importe</th><th className="pl-3">Estado</th></tr></thead>
        <tbody className="divide-y divide-ink/10">{payments.map((p) => <tr key={p.id} className={p.status === "anulado" ? "text-ink/50 line-through decoration-ink/30" : ""}>
          <td className="py-2">{day.format(p.paidAt)}<span className="block text-xs text-ink/60">{p.id}</span></td>
          <td>{PAYMENT_KINDS[p.kind as keyof typeof PAYMENT_KINDS] ?? p.kind}</td>
          <td>{PAYMENT_METHODS[p.method as keyof typeof PAYMENT_METHODS] ?? p.method} · {accountName.get(p.accountId ?? "") ?? "sin cuenta"}</td>
          <td className="text-right tabular-nums">{formatARS(p.amountMinor)}{p.currency === "USD" && p.amountUsdMinor && <span className="block text-xs text-ink/65">{usd(p.amountUsdMinor)} a {(p.exchangeRate10k! / 10_000).toLocaleString("es-AR")} $/US$</span>}</td>
          <td className="pl-3">{p.status === "anulado" ? <span title={p.voidReason ?? ""}>Anulado: {p.voidReason}</span> : "Confirmado"}</td>
        </tr>)}</tbody>
      </table></div>}
      {payments.filter((p) => p.status === "confirmado").map((p) => <details key={p.id} className="mt-2 text-sm"><summary className="cursor-pointer underline">Anular el cobro {p.id} ({formatARS(p.amountMinor)})</summary>
        <div className="mt-2"><AdminForm endpoint="/api/admin/facturacion" fixed={{ action: "void_payment", paymentId: p.id }} idempotent={false} compact submit="Anular cobro" ok="Cobro anulado." confirmText="¿Anular este cobro? Queda como historia y deja de contar como cobrado."
          fields={[{ name: "reason", label: "Motivo", required: true, maxLength: 300 }]} /></div>
      </details>)}
      {canCollect && <details className="mt-4 rounded-lg border border-ink/15 p-3" open={collection.mode === "partes"}>
        <summary className="cursor-pointer font-semibold">Registrar un cobro (seña o saldo)</summary>
        <div className="mt-3"><AdminForm endpoint="/api/admin/facturacion" fixed={{ action: "payment", saleId: sale.id }} submit="Registrar cobro" ok="Cobro registrado." testId="form-cobro" fields={[
          { name: "kind", label: "Tipo", type: "select", required: true, defaultValue: collection.mode === "partes" ? "saldo" : "sena", options: Object.entries(PAYMENT_KINDS).map(([value, label]) => ({ value, label })) },
          { name: "method", label: "Medio", type: "select", required: true, options: Object.entries(PAYMENT_METHODS).map(([value, label]) => ({ value, label })) },
          { name: "amountMinor", label: "Importe en pesos", type: "pesos", optional: true, help: collection.mode === "partes" ? `Pendiente: ${formatARS(collection.pendingMinor)}` : `Total de la venta: ${formatARS(sale.totalMinor)}` },
          { name: "currency", label: "Moneda", type: "select", required: true, options: [{ value: "ARS", label: "Pesos" }, { value: "USD", label: "Dólares" }] },
          { name: "amountUsdMinor", label: "Importe en dólares (si cobraste en USD)", type: "usd", optional: true },
          { name: "rateMinor", label: "Cotización usada (pesos por dólar)", type: "pesos", optional: true, help: "Se guarda con el cobro y no cambia después." },
          { name: "accountId", label: "Cuenta", type: "select", optional: true, help: "Vacío = la cuenta habitual de ese medio y moneda.", options: b.accounts.filter((a) => a.active).map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` })) },
          { name: "paidAt", label: "Fecha del cobro", type: "date", required: true },
          { name: "note", label: "Nota (opcional)", type: "textarea", optional: true, maxLength: 300 },
        ]} /></div>
      </details>}
    </section>

    <section id="comprobante" className={box} aria-labelledby="h-comprobante" data-testid="comprobante-venta">
      <h2 id="h-comprobante" className="scroll-mt-24 text-lg font-semibold">Comprobante</h2>
      <p className="mt-1 text-xs text-ink/75">No hay integración fiscal: acá se registra el comprobante emitido por otro medio (tipo y número tal como figuran) o se arma un documento interno imprimible sin validez fiscal. Registrar o cambiar un comprobante no cambia lo cobrado ni los ingresos.</p>
      <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[560px] text-sm">
        <thead><tr className="text-left text-xs text-ink/70"><th className="py-1">Producto</th><th className="text-right">Cant.</th><th className="text-right">Precio acordado</th><th className="text-right">Descuento</th><th className="text-right">Importe</th></tr></thead>
        <tbody className="divide-y divide-ink/10">{lines.map((l) => <tr key={l.id}><td className="py-2">{l.title}<span className="block text-xs text-ink/60">SKU {l.sku}</span></td><td className="text-right tabular-nums">{l.quantity}</td><td className="text-right tabular-nums">{formatARS(l.unitPriceMinor)}</td><td className="text-right tabular-nums">{l.discountMinor ? `−${formatARS(l.discountMinor)}` : "—"}</td><td className="text-right tabular-nums">{formatARS(l.lineTotalMinor)}</td></tr>)}</tbody>
        <tfoot className="border-t border-ink/25 text-sm">
          <tr><td colSpan={4} className="py-1 text-right">Subtotal</td><td className="text-right tabular-nums">{formatARS(gross)}</td></tr>
          {discount > 0 && <tr><td colSpan={4} className="py-1 text-right">Descuentos</td><td className="text-right tabular-nums">−{formatARS(discount)}</td></tr>}
          <tr><td colSpan={4} className="py-1 text-right">Envío</td><td className="text-right text-xs">No forma parte de esta venta</td></tr>
          <tr className="font-semibold"><td colSpan={4} className="py-1 text-right">Total histórico de la venta</td><td className="text-right tabular-nums">{formatARS(sale.totalMinor)}</td></tr>
        </tfoot>
      </table></div>
      <div className="mt-4 rounded-lg bg-paper-2 p-3 text-sm" data-testid="comprobante-vigente">
        {active ? <>
          <p><b>{active.docType} {active.number}</b>{active.origin === "interno" && <span className="ml-2 rounded bg-vermilion/15 px-2 py-0.5 text-xs font-semibold text-vermilion">Interno · sin validez fiscal</span>}</p>
          <p className="text-xs text-ink/70">Emitido el {day.format(active.issuedAt)}{active.issuer && ` por ${active.issuer}`} · {formatARS(active.amountMinor)} · registrado por {active.createdByEmail}</p>
          {active.origin === "interno" && <Link href={`/admin/ventas/${sale.id}/documento/${active.id}`} className="mt-1 inline-block font-semibold underline" target="_blank">Ver e imprimir el documento interno</Link>}
        </> : <p>Sin comprobante registrado.</p>}
      </div>
      {documents.length > 1 || documents.some((d) => d.status === "anulado") ? <details className="mt-2 text-sm"><summary className="cursor-pointer underline">Historial de comprobantes ({documents.length})</summary>
        <ul className="mt-2 space-y-1">{documents.map((d) => <li key={d.id} className={d.status === "anulado" ? "text-ink/60" : ""}>{day.format(d.createdAt)} · {d.docType} {d.number} · {d.status === "anulado" ? `anulado: ${d.voidReason}` : "vigente"}{d.replacesId && ` · reemplaza a ${d.replacesId}`}</li>)}</ul>
      </details> : null}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <details className="rounded-lg border border-ink/15 p-3"><summary className="cursor-pointer font-semibold">{active ? "Reemplazar por un comprobante emitido por otro medio" : "Registrar comprobante emitido por otro medio"}</summary>
          <div className="mt-3"><AdminForm endpoint="/api/admin/facturacion" fixed={{ action: "document", origin: "externo", saleId: sale.id }} submit="Registrar comprobante" ok="Comprobante registrado." testId="form-comprobante-externo" fields={[
            { name: "docType", label: "Tipo", type: "select", required: true, options: DOC_TYPES.map((t) => ({ value: t, label: t })) },
            { name: "number", label: "Número (tal como figura)", required: true, maxLength: 40, placeholder: "0001-00001234" },
            { name: "issuer", label: "Emitido por / sistema", optional: true, maxLength: 120 },
            { name: "issuedAt", label: "Fecha de emisión", type: "date", required: true },
            ...(active ? [{ name: "replaceReason", label: "Motivo del reemplazo", required: true, maxLength: 300 }] : []),
            { name: "note", label: "Nota (opcional)", type: "textarea" as const, optional: true, maxLength: 300 },
          ]} /></div>
        </details>
        {sale.status !== "anulada" && <details className="rounded-lg border border-ink/15 p-3"><summary className="cursor-pointer font-semibold">{active ? "Reemplazar por un documento interno" : "Armar documento interno imprimible"}</summary>
          <p className="mt-2 text-xs text-vermilion">Documento interno: no es una factura ni tiene validez fiscal. Se numera DI-… y lo dice en el encabezado.</p>
          <div className="mt-3"><AdminForm endpoint="/api/admin/facturacion" fixed={{ action: "document", origin: "interno", saleId: sale.id }} submit="Armar documento interno" ok="Documento interno listo: abrilo desde «Ver e imprimir»." testId="form-documento-interno" fields={[
            { name: "issuedAt", label: "Fecha", type: "date", required: true },
            ...(active ? [{ name: "replaceReason", label: "Motivo del reemplazo", required: true, maxLength: 300 }] : []),
            { name: "note", label: "Nota para el documento (opcional)", type: "textarea" as const, optional: true, maxLength: 300 },
          ]} /></div>
        </details>}
      </div>
      {active && <details className="mt-3 text-sm"><summary className="cursor-pointer underline">Anular el comprobante vigente</summary>
        <div className="mt-2"><AdminForm endpoint="/api/admin/facturacion" fixed={{ action: "void_document", documentId: active.id }} idempotent={false} compact submit="Anular comprobante" ok="Comprobante anulado." confirmText="¿Anular el comprobante? Queda en el historial con el motivo."
          fields={[{ name: "reason", label: "Motivo", required: true, maxLength: 300 }]} /></div>
      </details>}
    </section>
  </>;
}
