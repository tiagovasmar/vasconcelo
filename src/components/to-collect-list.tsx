import Link from "next/link";
import { QuickCollect } from "@/components/quick-collect";
import { formatUSD } from "@/features/fx/convert";
import type { SaleListRow, SaleState } from "@/features/ventas/listado";
import { formatARS } from "@/lib/format";

export const money = (minor: number, cur: "ARS" | "USD") => (cur === "USD" ? formatUSD(minor) : formatARS(minor));
export const ddmm = (day: string) => day.split("-").reverse().join("/");
const todayAr = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
export const daysSince = (day: string) => Math.max(0, Math.round((Date.parse(`${todayAr()}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / 86_400_000));
export const ago = (day: string) => { const d = daysSince(day); return d === 0 ? "hoy" : d === 1 ? "ayer" : `hace ${d} días`; };

export const STATE: Record<SaleState, { label: string; cls: string }> = {
  cobrada: { label: "Cobrada", cls: "bg-emerald/10 text-emerald" },
  parcial: { label: "Cobro parcial", cls: "bg-gold/30 text-ink" },
  a_cobrar: { label: "A cobrar", cls: "bg-vermilion/10 text-vermilion" },
  agendada: { label: "Agendada", cls: "bg-ink/10 text-ink" },
  esperando_pago: { label: "Esperando transferencia", cls: "bg-vermilion/10 text-vermilion" },
};

/** Etiqueta de canal: por mayor en dorado (fila con borde dorado) y por menor en verde. */
export function Channel({ c }: { c: SaleListRow["channel"] }) {
  return c === "mayorista"
    ? <span className="inline-flex items-center rounded-full bg-gold px-2 py-0.5 text-[.7rem] font-bold uppercase tracking-wide text-ink">Por mayor</span>
    : <span className="inline-flex items-center rounded-full bg-emerald/10 px-2 py-0.5 text-[.7rem] font-bold uppercase tracking-wide text-emerald">Por menor</span>;
}
export const rowTone = (c: SaleListRow["channel"]) => (c === "mayorista" ? "border-l-4 border-l-gold bg-gold/10" : "border-l-4 border-l-emerald/40");

export function CollectAction({ r }: { r: SaleListRow }) {
  if (r.state === "cobrada") return null;
  if (r.quickCollect && r.currency === "ARS") return <QuickCollect saleId={r.ref} pendingMinor={r.outstandingArs} partial={r.state === "parcial"} />;
  const label = r.state === "agendada" ? "Ver entrega" : r.state === "esperando_pago" ? "Ver pedido" : "Registrar cobro";
  return <Link href={r.payHref} prefetch={false} className="inline-flex min-h-9 items-center rounded-md border border-emerald/40 bg-emerald/5 px-3 text-xs font-semibold text-emerald hover:bg-emerald/10">{label} →</Link>;
}

/** Filas de «A cobrar» (las mismas en Todas las ventas y en la ficha del cliente). Con `byRef` el título es la referencia en vez del cliente. */
export function ToCollectList({ rows, byRef = false }: { rows: SaleListRow[]; byRef?: boolean }) {
  return <ul className="mt-3 divide-y divide-ink/10">{rows.map((r) => <li key={`c-${r.ref}`} className={`grid gap-2 py-3 pl-3 pr-1 sm:grid-cols-[7.5rem_minmax(0,1fr)_auto_auto] sm:items-center sm:gap-4 ${rowTone(r.channel)}`} data-testid={`a-cobrar-${r.ref}`} data-canal={r.channel}>
    <div className="flex items-baseline gap-2 sm:block"><p className="text-sm font-semibold">{ddmm(r.day)}</p><p className="text-xs text-ink/60">{ago(r.day)}</p></div>
    <div className="min-w-0"><p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm"><Channel c={r.channel} /><Link href={r.href} prefetch={false} className="font-semibold underline">{byRef ? r.ref : r.customer || r.ref}</Link><span className={`rounded px-1.5 py-0.5 text-[.7rem] font-semibold ${STATE[r.state].cls}`}>{STATE[r.state].label}</span></p><p className="mt-0.5 truncate text-xs text-ink/70">{r.items}</p></div>
    <div className="flex items-baseline justify-between gap-3 sm:block sm:text-right"><p className="text-xs text-ink/60">Subtotal {money(r.subtotal, r.currency)}</p><p className="font-bold tabular-nums text-vermilion">Falta {r.currency === "USD" ? "≈ " : ""}{money(r.outstanding, r.currency)}</p></div>
    <div><CollectAction r={r} /></div>
  </li>)}</ul>;
}
