import { cycleSpend } from "@/features/contabilidad/card-summary";
import { getEffectiveRate } from "@/features/fx/service";
import { ManualExpenseForm } from "@/components/manual-expense-form";
import { accountingAccounts } from "@/db/schema";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin-form";
import { CardComparison, type CmpCharge, type CmpExpense } from "@/components/card-comparison";
import { CardAiInbox, type AiFile, type AiProposal, type AiReadingTotal } from "@/components/card-ai-inbox";
import { CardImport } from "@/components/card-import";
import { CardCycleDelete } from "@/components/card-cycle-delete";
import { getDb } from "@/db/client";
import { readerStatus } from "@/features/contabilidad/lector-ia";
import { cycleAiInbox } from "@/features/contabilidad/lectura-ia";
import { cycleComparison } from "@/features/contabilidad/tarjetas";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
const fmt = (m: number | null, cur: string) => (m === null ? "—" : `${cur === "USD" ? "US$" : "$"} ${(m / 100).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const d = (s: string) => s.split("-").reverse().join("/");

export default async function CicloTarjeta({ params }: { params: Promise<{ ciclo: string }> }) {
  const { ciclo } = await params;
  await requireAdmin(`/admin/contabilidad/tarjetas/${encodeURIComponent(ciclo)}`);
  const db = getDb();
  const cmp = await cycleComparison(db, ciclo);
  if (!cmp) notFound();
  const [fx, inbox, accounts] = await Promise.all([getEffectiveRate(db), cycleAiInbox(db, ciclo), db.select().from(accountingAccounts).orderBy(accountingAccounts.sort)]);
  const status = readerStatus();
    const readable = new Set(["image/png", "image/jpeg", "image/webp", "application/pdf", "text/csv", "text/plain"]);
  const fileName = new Map(cmp.files.map((f) => [f.id, f.filename]));
  const oldSamples = new Set(inbox.readings.filter(r => r.model === "simulado" && !["demo-proveedores.pdf","demo-proveedores.png"].includes(fileName.get(r.fileId) ?? "")).map(r=>r.id));
  const readingFile = new Map(inbox.readings.map((r) => [r.id, r.fileId]));
  const aiFiles: AiFile[] = cmp.files.filter((f) => readable.has(f.contentType)).map((f) => {
    const mine = inbox.readings.filter((r) => r.fileId === f.id);
    const ok = mine.filter((r) => r.status === "ok" && r.supersededAt === null).at(-1);
    return { id: f.id, filename: f.filename, createdAt: f.createdAt, contentType: f.contentType, lastError: mine.at(-1)?.status === "error" ? mine.at(-1)!.error : null,
      reading: ok ? { id: ok.id, createdAt: ok.createdAt, model: ok.model, notes: ok.notes, proposals: inbox.proposals.filter((p) => p.readingId === ok.id).length } : null };
  });
  // Gasto ya registrado con el mismo importe y fecha cercana (±3 días): avisa para no cargarlo dos veces en los costos.
  const loose = cmp.expenses.filter((e) => cmp.expenseState(e) === "solo_registros");
  const similar = (p: (typeof inbox.proposals)[number]) => {
    if (p.status !== "pendiente" || p.amountMinor === null || !p.occurredOn) return null;
    const hit = loose.find((e) => e.currency === p.currency && (e.currency === "USD" ? e.amountUsdMinor : e.amountMinor) === Math.abs(p.amountMinor!) && Math.abs(Date.parse(`${e.day}T12:00:00Z`) - Date.parse(`${p.occurredOn}T12:00:00Z`)) <= 3 * 86_400_000);
    return hit ? `${hit.description} (${d(hit.day)})` : null;
  };
  const aiProposals: AiProposal[] = inbox.proposals.filter(p=> p.status !== "pendiente" || !oldSamples.has(p.readingId)).map((p) => ({ similarExpense: similar(p), id: p.id, readingId: p.readingId, filename: fileName.get(readingFile.get(p.readingId) ?? "") ?? "archivo", kind: p.kind as AiProposal["kind"], occurredOn: p.occurredOn,
    description: p.description, merchant: p.merchant, installmentNo: p.installmentNo, installmentTotal: p.installmentTotal, amountMinor: p.amountMinor, currency: p.currency as "ARS" | "USD",
    confidence: p.confidence as AiProposal["confidence"], doubt: p.doubt, suggestedCategory: p.suggestedCategory, possibleDuplicate: p.possibleDuplicate, status: p.status as AiProposal["status"],
    business: p.business, inCosts: p.inCosts, category: p.category, expenseId: p.expenseId, discardReason: p.discardReason }));
  const aiTotals: AiReadingTotal[] = inbox.readings.filter((r) => r.status === "ok" && r.supersededAt === null).flatMap((r) => (["ARS", "USD"] as const).flatMap((cur) => {
    const printed = cur === "ARS" ? r.statementTotalArsMinor : r.statementTotalUsdMinor;
    if (printed === null) return [];
    const proposed = inbox.proposals.filter((p) => p.readingId === r.id && p.currency === cur && p.status !== "descartada").reduce((n, p) => n + (p.amountMinor ?? 0), 0);
    return [{ readingId: r.id, filename: fileName.get(r.fileId) ?? "archivo", currency: cur, printed, proposed }];
  }));
  const { cycle, card, imports, totals } = cmp;
  const matchedBy = new Map(cmp.confirmed.map((m) => [m.chargeId, m.expenseId]));
  const charges: CmpCharge[] = cmp.charges.map((c) => ({ id: c.id, occurredOn: c.occurredOn, postedOn: c.postedOn, description: c.description, merchant: c.merchant, installmentNo: c.installmentNo, installmentTotal: c.installmentTotal,
    amountMinor: c.amountMinor, currency: c.currency as "ARS" | "USD", kind: c.kind, personal: c.personal, note: c.note, discardReason: c.discardReason, createdExpenseId: c.createdExpenseId, state: cmp.chargeState(c), expenseId: matchedBy.get(c.id) ?? null }));
  const expenses: CmpExpense[] = cmp.expenses.map((e) => ({ id: e.id, day: e.day, description: e.description, category: e.category, amountMinor: e.currency === "USD" ? e.amountUsdMinor ?? 0 : e.amountMinor, currency: e.currency, state: cmp.expenseState(e) }));

  return (
    <div className="mx-auto max-w-[1240px] px-4 py-4 sm:px-8">
      <p className="eyebrow text-emerald">Conciliación de tarjeta</p>
      <h1 className="mt-1 text-lg font-semibold sm:text-2xl">{card.alias}{card.last4 ? ` ·${card.last4}` : ""} · ciclo {d(cycle.startsOn)} al {d(cycle.endsOn)}</h1>
      <CardAiInbox charges={charges} rate10k={fx.rate10k} cycleId={cycle.id} status={status} files={aiFiles} proposals={aiProposals} totals={aiTotals} spend={cycleSpend(charges, cmp.expenses, fx.rate10k)}>
      <nav className="mt-3 flex flex-wrap gap-x-5 text-sm font-semibold"><Link href="/admin/contabilidad/tarjetas" className="underline">Todas las tarjetas</Link><a href="#h-ia" className="underline">Revisar gastos</a><Link href="/admin/contabilidad/movimientos" className="underline">Movimientos</Link></nav>

      <CardImport cycleId={cycle.id} simulated={status.simulated}>
        <p className="my-3 text-sm">Se registra en Contabilidad. Si también aparece en el resumen, vinculalo en la comparación para evitar duplicarlo.</p>
        <ManualExpenseForm cycleId={cycle.id} autoRate accounts={accounts} />
      </CardImport>
      </CardAiInbox>
      <details open className="mt-5 rounded-lg border border-ink/15 bg-white p-4"><summary className="cursor-pointer font-semibold">Totales del resumen e historial</summary>
      <section className="mt-5 grid gap-4 lg:grid-cols-2" aria-label="Totales del ciclo" data-testid="totales-ciclo">
        {totals.map((t) => <article key={t.currency} className="rounded-xl border border-ink/15 bg-white p-4 text-sm">
          <h2 className="font-semibold">{t.currency === "ARS" ? "Pesos (ARS)" : "Dólares (USD)"}</h2>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">
            <dt>Consumos del ciclo (incl. cuotas, impuestos, comisiones y devoluciones)</dt><dd className="text-right tabular-nums font-semibold">{fmt(t.cycleConsumption, t.currency)}</dd>
            <dt>Saldo anterior</dt><dd className="text-right tabular-nums">{fmt(t.previousBalance, t.currency)}</dd>
            <dt>Pagos a la tarjeta</dt><dd className="text-right tabular-nums">{fmt(t.payments, t.currency)}</dd>
            <dt>Personales / no del negocio</dt><dd className="text-right tabular-nums">{fmt(t.personal, t.currency)}</dd>
            <dt className="border-t border-ink/10 pt-1">Vinculado</dt><dd className="border-t border-ink/10 pt-1 text-right tabular-nums text-emerald" data-testid={`vinculado-${t.currency}`}>{fmt(t.linked, t.currency)}</dd>
            <dt>Diferencias de monto ({t.differenceCount})</dt><dd className="text-right tabular-nums" data-testid={`diferencias-${t.currency}`}>{fmt(t.differences, t.currency)}</dd>
            <dt>Solo en tarjeta ({t.onlyCardCount})</dt><dd className="text-right tabular-nums text-vermilion" data-testid={`solo-tarjeta-${t.currency}`}>{fmt(t.onlyCard, t.currency)}</dd>
            <dt>Solo en mis registros ({t.onlyMineCount})</dt><dd className="text-right tabular-nums text-vermilion" data-testid={`solo-mios-${t.currency}`}>{fmt(t.onlyMine, t.currency)}</dd>
            <dt className="border-t border-ink/10 pt-1">Suma de filas importadas</dt><dd className="border-t border-ink/10 pt-1 text-right tabular-nums">{fmt(t.rowsTotal, t.currency)}</dd>
            <dt>Total informado por el resumen</dt><dd className="text-right tabular-nums">{fmt(t.reported, t.currency)}</dd>
          </dl>
          {t.reported !== null && t.reported !== t.rowsTotal && <p className="mt-2 rounded bg-gold/20 p-2 text-xs font-semibold">La suma de filas difiere del total informado en {fmt(t.rowsTotal - t.reported, t.currency)}: puede faltar una captura o haber una fila mal cargada.</p>}
        </article>)}
      </section>
      <details className="mt-2 text-sm"><summary className="cursor-pointer underline">Cargar o corregir los totales informados por el resumen</summary>
        <div className="mt-2 max-w-xl"><AdminForm endpoint="/api/admin/contabilidad/tarjetas" fixed={{ action: "totals", cycleId: cycle.id }} idempotent={false} compact submit="Guardar totales" ok="Totales guardados." fields={[{ name: "reportedArsMinor", label: "Total en pesos", type: "pesos", optional: true }, { name: "reportedUsdMinor", label: "Total en dólares", type: "usd", optional: true }]} /></div>
      </details>

      {imports.length > 0 && <div className="mt-3 grid gap-3 text-sm md:grid-cols-2">

        {imports.length > 0 && <div className="rounded-lg border border-ink/15 bg-white p-3"><p className="font-semibold">Cargas de filas</p><ul className="mt-1 list-disc pl-5">{imports.map((i) => <li key={i.id}>{new Date(i.createdAt).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })} · {i.rows} filas</li>)}</ul></div>}
      </div>}

      </details>
      <details open id="comparacion" className="mt-8 scroll-mt-24" aria-labelledby="h-comparacion">
        <summary id="h-comparacion" className="cursor-pointer font-semibold">Comparar con gastos registrados</summary>
        <p className="mt-1 text-xs text-ink/75">Las sugerencias usan moneda, importe, cercanía de fecha y concepto, y muestran el motivo. Lo ambiguo queda pendiente hasta que elijas. Una línea de la tarjeta se vincula a un solo gasto; un gasto puede reunir varias líneas (por ejemplo cuotas) y se ve la suma.</p>
        <CardComparison cycleId={cycle.id} charges={charges} expenses={expenses} suggestions={cmp.suggestions} />
      </details>
      <details className="mt-8 rounded-lg border border-vermilion/30 bg-white p-4"><summary className="cursor-pointer font-semibold">Eliminar este ciclo</summary>
        <p className="mt-1 text-sm text-ink/75">Para un ciclo creado con fechas equivocadas o repetido. Antes de borrar se muestra qué se elimina y qué queda en Contabilidad.</p>
        <CardCycleDelete cycleId={cycle.id} afterDelete="list" label={`ciclo ${d(cycle.startsOn)} al ${d(cycle.endsOn)}`} />
      </details>
    </div>
  );
}
