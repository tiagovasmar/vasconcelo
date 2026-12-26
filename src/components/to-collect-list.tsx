import { Sheet } from "@/components/admin-sheet";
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
  return <Sheet label="Falta cobrar" head={[byRef ? "Operación" : "Cliente", "Canal", "Fecha", "Estado", "Productos", "Subtotal", "Falta", "Cobro"]}><tbody>{rows.map((r) => <tr key={`c-${r.ref}`} data-testid={`a-cobrar-${r.ref}`} data-canal={r.channel}>
    <th scope="row" className={r.channel === "mayorista" ? "border-l-4 border-l-gold" : "border-l-4 border-l-emerald/40"}><Link href={r.href} prefetch={false} className="font-semibold underline">{byRef ? r.ref : r.customer || r.ref}</Link></th>
    <td data-label="Canal"><Channel c={r.channel} /></td>
    <td data-label="Fecha">{ddmm(r.day)}<small>{ago(r.day)}</small></td>
    <td data-label="Estado"><span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${STATE[r.state].cls}`}>{STATE[r.state].label}</span></td>
    <td data-label="Productos" data-text="wide">{r.items}</td>
    <td data-label="Subtotal">{money(r.subtotal, r.currency)}</td>
    <td data-label="Falta" data-tone="bad"><strong>{r.currency === "USD" ? "≈ " : ""}{money(r.outstanding, r.currency)}</strong></td>
    <td data-label="Cobro"><div><CollectAction r={r} /></div></td>
  </tr>)}</tbody></Sheet>;
}
