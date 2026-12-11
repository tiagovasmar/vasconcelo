import Link from "next/link";
import { AdminForm } from "@/components/admin-form";
import { getDb } from "@/db/client";
import { readerStatus } from "@/features/contabilidad/lector-ia";
import { listCards } from "@/features/contabilidad/tarjetas";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
const ymd = (s: string) => s.split("-").reverse().join("/");

/** Tarjetas y ciclos para conciliar. Conciliar no crea gastos ni mueve caja. */
export default async function Tarjetas() {
  await requireAdmin("/admin/contabilidad/tarjetas");
  const cards = await listCards(getDb());
  const ia = readerStatus();
  return (
    <div className="mx-auto max-w-[1100px] px-4 py-8 sm:px-8">
      <p className="eyebrow text-emerald">Contabilidad</p>
      <h1 className="mt-2 text-2xl font-semibold sm:text-3xl">Conciliación de tarjeta por ciclo</h1>
      <p className="mt-2 max-w-3xl text-sm text-ink/75">Compará tus gastos registrados con los cargos del resumen de cada ciclo. Importar, confirmar o vincular solo cambia la conciliación: no crea gastos, no mueve caja ni cambia costos, márgenes o saldos. Para crear un gasto faltante usás «Registrar este gasto» o confirmás una propuesta de la IA tildada «Figura en los costos»: siempre con tu decisión.</p>
      <p className="mt-2 max-w-3xl rounded-lg border border-emerald/40 bg-white p-3 text-sm" data-testid="aviso-ia">{ia.simulated ? "Lectura con IA: lector SIMULADO de la vista local (no se envía nada a ningún proveedor)." : ia.configured ? "Lectura con IA activada (Claude Haiku 5.5, de Anthropic, elegido por vos el 10/12/2026). Dentro de cada ciclo, «Leer con IA» envía ese archivo a Anthropic y deja propuestas de asientos; nada se registra hasta que tildes si es gasto del negocio y si figura en los costos." : "Lectura con IA (Claude Haiku 5.5, de Anthropic): elegida por vos el 10/12/2026, pero todavía falta cargar la clave ANTHROPIC_API_KEY en Netlify. Mientras tanto las capturas se guardan como respaldo privado y las filas se cargan pegando la tabla o con el CSV."}</p>
      <nav className="mt-3 flex flex-wrap gap-x-5 text-sm font-semibold"><Link href="/admin/contabilidad" className="underline">Resumen de contabilidad</Link><Link href="/admin/contabilidad/movimientos" className="underline">Movimientos</Link></nav>

      <section className="mt-6 grid gap-4" aria-label="Tarjetas">
        {cards.length === 0 && <p className="text-sm text-ink/75">Todavía no cargaste tarjetas.</p>}
        {cards.map((c) => <article key={c.id} className="rounded-xl border border-ink/15 bg-white p-4">
          <h2 className="font-semibold">{c.alias}{c.last4 && <span className="ml-2 text-sm font-normal text-ink/70">terminada en {c.last4}</span>}</h2>
          {c.cycles.length ? <ul className="mt-2 divide-y divide-ink/10 text-sm">{c.cycles.map((cy) => <li key={cy.id} className="flex flex-wrap justify-between gap-2 py-2">
            <Link href={`/admin/contabilidad/tarjetas/${cy.id}`} className="font-semibold underline">Ciclo {ymd(cy.startsOn)} al {ymd(cy.endsOn)}</Link><span className="text-ink/70">{cy.id}</span>
          </li>)}</ul> : <p className="mt-2 text-sm text-ink/70">Sin ciclos.</p>}
        </article>)}
      </section>

      <section className="mt-8 grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-ink/15 bg-white p-4">
          <h2 className="text-lg font-semibold">Agregar tarjeta</h2>
          <p className="mt-1 text-xs text-ink/75">Solo un alias y, si querés, los últimos 4 dígitos. Nunca el número completo ni el código de seguridad.</p>
          <div className="mt-3"><AdminForm endpoint="/api/admin/contabilidad/tarjetas" fixed={{ action: "card" }} idempotent={false} submit="Agregar tarjeta" ok="Tarjeta agregada." fields={[
            { name: "alias", label: "Alias", required: true, maxLength: 40, placeholder: "Visa negocio" },
            { name: "last4", label: "Últimos 4 dígitos (opcional)", optional: true, maxLength: 4 },
          ]} /></div>
        </div>
        {cards.length > 0 && <div className="rounded-xl border border-ink/15 bg-white p-4">
          <h2 className="text-lg font-semibold">Nuevo ciclo</h2>
          <div className="mt-3"><AdminForm endpoint="/api/admin/contabilidad/tarjetas" fixed={{ action: "cycle" }} submit="Crear ciclo" ok="Ciclo creado." testId="form-ciclo" fields={[
            { name: "cardId", label: "Tarjeta", type: "select", required: true, options: cards.map((c) => ({ value: c.id, label: `${c.alias}${c.last4 ? ` ·${c.last4}` : ""}` })) },
            { name: "startsOn", label: "Inicio del ciclo", type: "date", required: true },
            { name: "endsOn", label: "Cierre del ciclo", type: "date", required: true },
            { name: "reportedArsMinor", label: "Total informado en pesos (opcional)", type: "pesos", optional: true },
            { name: "reportedUsdMinor", label: "Total informado en dólares (opcional)", type: "usd", optional: true },
          ]} /></div>
        </div>}
      </section>
    </div>
  );
}
