import Link from "next/link";
import { miamiDispatches } from "@/components/admin-miami-legs";
import { argentinaDispatches } from "@/components/admin-purchase-dispatches";
import { OpenOnHash } from "@/components/open-on-hash";

const LEGS = { todos: "Todos", miami: "A Miami", argentina: "A Argentina" } as const;
export type DispatchLeg = keyof typeof LEGS;
const BASE = "/admin/compras?vista=despachos";

/** Todos los despachos en una pantalla, divididos por destino: a Miami (primer tramo) y a Argentina (desde Miami o directo). */
export async function AdminDispatches({ leg, selectedPurchase, showCustomerDispatches, creating }: { leg: DispatchLeg; selectedPurchase?: string; showCustomerDispatches: boolean; creating: boolean }) {
  // Una parte después de la otra: en producción hay una sola conexión por instancia.
  const miami = leg === "argentina" ? null : await miamiDispatches({ selectedPurchase });
  const argentina = leg === "miami" ? null : await argentinaDispatches({ selectedPurchase, showCustomerDispatches, creating });
  const summary = miami && argentina && ([["En viaje a Miami", miami.travelling, "despachos"], ["Esperando en Miami", miami.waitingUnits, "unidades"], ["En viaje a Argentina", argentina.travelling, "despachos"], ["Llegaron, falta revisar", argentina.toReview, "despachos"]] as const);
  return <div className="mx-auto max-w-[1680px] px-4 py-6 sm:px-6">
    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Despachos</h1>
    <OpenOnHash />
    <nav aria-label="Dividir despachos por destino" className="mt-4 flex flex-wrap gap-2">{(Object.keys(LEGS) as DispatchLeg[]).map((k) => <Link key={k} href={k === "todos" ? BASE : `${BASE}&tramo=${k}`} prefetch={false} aria-current={k === leg ? "page" : undefined}
      className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${k === leg ? "border-emerald bg-emerald text-paper" : "border-ink/25 bg-white"}`}>{LEGS[k]}</Link>)}</nav>
    {summary && <dl className="mt-4 grid grid-cols-2 overflow-hidden rounded-xl border border-ink/15 bg-ink/15 gap-px lg:grid-cols-4" data-testid="despachos-resumen">{summary.map(([label, n, unit]) => <div key={label} className="bg-white px-4 py-3">
      <dt className="text-xs text-ink/70">{label}</dt><dd className="text-xl font-semibold tabular-nums">{n} <span className="text-xs font-normal text-ink/70">{n === 1 ? unit.replace(/(es|s)$/, "") : unit}</span></dd></div>)}</dl>}
    {miami && <section className="mt-6" aria-labelledby="despachos-miami"><h2 id="despachos-miami" className="border-b-2 border-emerald pb-1 text-xl font-semibold">A Miami</h2>{miami.node}</section>}
    {argentina && <section className="mt-8" aria-labelledby="despachos-argentina"><h2 id="despachos-argentina" className="border-b-2 border-emerald pb-1 text-xl font-semibold">A Argentina</h2>{argentina.node}</section>}
  </div>;
}
