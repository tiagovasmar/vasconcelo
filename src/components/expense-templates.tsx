import { AdminButton, AdminForm } from "@/components/admin-form";
import type { Db } from "@/db/client";
import { CATEGORY_LABEL } from "@/features/contabilidad/ledger";
import { listTemplates } from "@/features/contabilidad/plantillas";
import { formatARS } from "@/lib/format";
import { formatUSD } from "@/features/fx/convert";

const CATS = [["general", "Gastos generales"], ["publicidad", "Publicidad"], ["mercaderia", "Mercadería"], ["envio", "Envíos"], ["impuestos", "Impuestos"]] as const;
const pesos = (minor: number) => (minor / 100).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Gastos que se repiten: un clic por mes. Cargar el mismo mes dos veces no duplica (la clave del gasto es plantilla + mes). */
export async function ExpenseTemplates({ db, accounts }: { db: Db; accounts: Array<{ id: string; name: string; currency: string; active: boolean }> }) {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
  const month = today.slice(0, 7);
  const list = await listTemplates(db, month);
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));
  const monthName = new Intl.DateTimeFormat("es-AR", { month: "long", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
  const dateFor = (day: number | null) => (day ? `${month}-${String(Math.min(day, Number(today.slice(8, 10)) || day)).padStart(2, "0")}` : today);
  const pendingCount = list.filter((t) => !t.loaded).length;

  return <section id="recurrentes" className="mt-6 scroll-mt-24 rounded-xl border border-ink/15 bg-white p-4" aria-labelledby="h-recurrentes" data-testid="gastos-recurrentes">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 id="h-recurrentes" className="text-lg font-semibold">Gastos de todos los meses</h2>
      {list.length > 0 && <p className="text-sm">{pendingCount === 0 ? <span className="font-semibold text-emerald">Todo cargado en {monthName}</span> : <span className="font-semibold text-vermilion">{pendingCount} sin cargar en {monthName}</span>}</p>}
    </div>
    <p className="mt-1 text-xs text-ink/75">Guardá una vez los gastos que se repiten y cargalos con un clic cada mes. Cargar dos veces el mismo mes no lo duplica. Borrar una plantilla no borra los gastos ya cargados.</p>
    {list.length > 0 && <ul className="mt-3 divide-y divide-ink/10">{list.map((t) => <li key={t.id} className="grid gap-2 py-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-start" data-testid={`plantilla-${t.id}`}>
      <div className="min-w-0">
        <p className="font-semibold">{t.description}</p>
        <p className="text-xs text-ink/70">{CATEGORY_LABEL[t.category] ?? t.category} · {accountName.get(t.accountId) ?? t.accountId} · {t.amountMinor ? (t.currency === "USD" ? formatUSD(t.amountMinor) : formatARS(t.amountMinor)) : "importe variable"}{t.day ? ` · suele pagarse el día ${t.day}` : ""}</p>
        <details className="mt-1 text-xs"><summary className="cursor-pointer text-ink/60 underline">Borrar plantilla</summary><div className="mt-1"><AdminButton endpoint="/api/admin/contabilidad/movimientos" body={{ action: "template_delete", templateId: t.id }} label="Borrar" ok="Plantilla borrada." danger confirmText={`¿Borrar la plantilla «${t.description}»? Los gastos ya cargados quedan.`} /></div></details>
      </div>
      <div className="md:w-[26rem]">
        {t.loaded ? <p className="rounded-lg bg-emerald/10 p-2 text-sm font-semibold text-emerald" data-testid={`plantilla-cargada-${t.id}`}>Cargado en {monthName}: {formatARS(t.loaded.amountMinor)}{t.loaded.method === "pendiente" ? " (por pagar)" : ""}</p>
          : <AdminForm endpoint="/api/admin/contabilidad/movimientos" fixed={{ action: "template_load", templateId: t.id, month }} compact submit={`Cargar ${monthName}`} ok="Gasto cargado." testId={`form-plantilla-${t.id}`} fields={[
            { name: "spentAt", label: "Fecha", type: "date", required: true, defaultValue: dateFor(t.day) },
            t.amountMinor ? { name: "amountMinor", label: `Importe (${t.currency})`, type: "pesos", currency: t.currency, optional: true, defaultValue: pesos(t.amountMinor) } : { name: "amountMinor", label: `Importe (${t.currency})`, type: "pesos", currency: t.currency, required: true },
            ...(t.currency === "USD" ? [{ name: "rateText", label: "Cotización (pesos por dólar)", currency: "ARS", optional: true, maxLength: 30, help: "Vacía = cotización vigente de la tienda." }] : []),
            { name: "pending", label: "Por pagar", type: "checkbox" },
          ]} />}
      </div>
    </li>)}</ul>}
    <details className="mt-3 rounded-lg border border-ink/15 p-3" open={list.length === 0}>
      <summary className="cursor-pointer font-semibold">Nueva plantilla</summary>
      <div className="mt-3"><AdminForm endpoint="/api/admin/contabilidad/movimientos" fixed={{ action: "template_save" }} idempotent={false} submit="Guardar plantilla" ok="Plantilla guardada." testId="form-plantilla-nueva" fields={[
        { name: "description", label: "Concepto", required: true, maxLength: 200, placeholder: "Ej.: Hosting de la tienda" },
        { name: "category", label: "Categoría", type: "select", required: true, options: CATS.map(([value, label]) => ({ value, label })) },
        { name: "accountId", label: "Cuenta", type: "select", required: true, options: accounts.filter((a) => a.active).map((a) => ({ value: a.id, label: a.name.includes(a.currency) ? a.name : `${a.name} (${a.currency})` })) },
        { name: "currency", label: "Moneda del gasto", type: "select", required: true, defaultValue: "ARS", options: [{ value: "ARS", label: "Pesos (ARS)" }, { value: "USD", label: "Dólares (USD)" }] },
        { name: "amountMinor", label: "Importe habitual en esa moneda (vacío si varía)", type: "pesos", currencyFrom: "currency", optional: true },
        { name: "day", label: "Día del mes en que suele pagarse (1 a 28)", type: "int", optional: true },
        { name: "note", label: "Observación (opcional)", type: "textarea", optional: true, maxLength: 300 },
      ]} /></div>
    </details>
  </section>;
}
