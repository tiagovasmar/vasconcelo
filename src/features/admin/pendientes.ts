import { sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { cardCharges, cardCycles, cardImports, cardMatches } from "@/db/schema";
import { listTemplates } from "@/features/contabilidad/plantillas";
import { profitReport } from "@/features/costos/service";
import { dispatchablePurchases } from "@/features/importaciones/dispatch-lines";

/** Umbrales de los avisos del inicio del panel. Son criterios de trabajo, no reglas comerciales: se pueden cambiar acá. */
export const PENDING_RULES = { saleDays: 7, purchaseDays: 21, costDays: 12 } as const;

const DAY = 86_400_000;
const arDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });

/** Día límite (AR) para «costo pendiente viejo»: una venta del día de hoy − 12 todavía no avisa; la de hace 13 días sí («más de 12 días»). */
export function staleCostLimit(now = Date.now(), days: number = PENDING_RULES.costDays) {
  return arDay.format(now - days * DAY);
}

/** Ventas con «Costo pendiente» hace más de `days` días desde la fecha de la venta. Las usa el aviso del inicio y la lista filtrada de Costos. */
export function staleCostRows<T extends { costPending: boolean; day: string; kind: string }>(rows: T[], now = Date.now(), days: number = PENDING_RULES.costDays) {
  const limit = staleCostLimit(now, days);
  return rows.filter((r) => r.kind !== "perdida" && r.costPending && r.day < limit);
}

export type OperationalAlert = { id: string; tone: "alerta" | "aviso"; title: string; detail: string; href: string; action: string; n: number };

/**
 * Cosas que se quedan colgadas: saldos viejos sin cobrar, ventas sin costo, compras sin despachar y ciclos de tarjeta cerrados sin conciliar.
 * Solo lee: no cambia nada. Cobrado, pendiente y costo salen de `profitReport`, igual que en Facturación y Contabilidad.
 */
export async function operationalAlerts(db: Db, now = Date.now()): Promise<OperationalAlert[]> {
  const today = arDay.format(now);
  const saleLimit = arDay.format(now - PENDING_RULES.saleDays * DAY);
  const [report, purchases, templates, cycles] = await Promise.all([
    profitReport(db, {}),
    dispatchablePurchases(db),
    listTemplates(db, today.slice(0, 7)),
    db.select({
      id: cardCycles.id, endsOn: cardCycles.endsOn,
      imports: sql<number>`(select count(*) from ${cardImports} i where i.cycle_id = "card_cycles"."id")::int`,
      open: sql<number>`(select count(*) from ${cardCharges} c where c.cycle_id = "card_cycles"."id" and c.discarded_at is null and not c.personal
        and c.kind not in ('saldo_anterior', 'pago') and c.created_expense_id is null
        and not exists (select 1 from ${cardMatches} m where m.charge_id = c.id and m.decision = 'confirmado' and m.undone_at is null))::int`,
    }).from(cardCycles).where(sql`${cardCycles.endsOn} < ${today}`),
  ]);
  const rows = report.rows.filter((r) => r.kind !== "perdida");
  const oldDebt = rows.filter((r) => r.outstandingMinor > 0 && r.day <= saleLimit).sort((a, b) => a.day.localeCompare(b.day));
  const noCost = staleCostRows(rows, now).sort((a, b) => a.day.localeCompare(b.day));
  const purchaseLimit = now - PENDING_RULES.purchaseDays * DAY;
  const stale = purchases.filter((p) => p.date <= purchaseLimit).sort((a, b) => a.date - b.date);
  const unreconciled = cycles.filter((c) => c.imports === 0 || c.open > 0).sort((a, b) => a.endsOn.localeCompare(b.endsOn));
  const pesos = (minor: number) => `$ ${Math.round(minor / 100).toLocaleString("es-AR")}`;
  const alerts: OperationalAlert[] = [];
  if (oldDebt.length) alerts.push({ id: "saldos-viejos", tone: "alerta", n: oldDebt.length, title: `Ventas con saldo pendiente hace más de ${PENDING_RULES.saleDays} días`,
    detail: `Falta cobrar ${pesos(oldDebt.reduce((n, r) => n + r.outstandingMinor, 0))}. La más vieja es del ${oldDebt[0].day.split("-").reverse().join("/")}.`, href: "/admin/ventas/todas#h-a-cobrar", action: "Ver a cobrar" });
  if (noCost.length) alerts.push({ id: "costo-pendiente", tone: "aviso", n: noCost.length, title: `Ventas con costo pendiente hace más de ${PENDING_RULES.costDays} días`,
    detail: `Quedan fuera del margen hasta completar el costo. La más vieja es del ${noCost[0].day.split("-").reverse().join("/")}.`, href: `/admin/costos?todo=1&costo=pendiente&dias=${PENDING_RULES.costDays}`, action: "Completar costos" });
  if (stale.length) alerts.push({ id: "compras-sin-despacho", tone: "aviso", n: stale.length, title: `Compras con unidades sin despachar hace más de ${PENDING_RULES.purchaseDays} días`,
    detail: `${stale.reduce((n, p) => n + p.pending, 0)} unidades esperan despacho. La más vieja: ${stale[0].supplier}${stale[0].reference ? ` · ${stale[0].reference}` : ""}.`, href: `/admin/compras?vista=despachos&compra=${stale[0].id}`, action: "Armar despacho" });
  if (unreconciled.length) alerts.push({ id: "tarjeta-sin-conciliar", tone: "aviso", n: unreconciled.length, title: "Ciclos de tarjeta cerrados sin conciliar",
    detail: unreconciled[0].imports === 0 ? "Hay un ciclo cerrado sin resumen cargado." : `Quedan ${unreconciled[0].open} cargos sin resolver en el ciclo que cerró el ${unreconciled[0].endsOn.split("-").reverse().join("/")}.`,
    href: `/admin/contabilidad/tarjetas/${unreconciled[0].id}#comparacion`, action: "Conciliar" });
  const dueTemplates = templates.filter((t) => !t.loaded && (t.day ?? 1) <= Number(today.slice(8, 10)));
  if (dueTemplates.length) alerts.push({ id: "gastos-del-mes", tone: "aviso", n: dueTemplates.length, title: "Gastos de todos los meses sin cargar",
    detail: `Falta cargar: ${dueTemplates.slice(0, 3).map((t) => t.description).join(", ")}${dueTemplates.length > 3 ? "…" : ""}.`, href: "/admin/contabilidad/movimientos#recurrentes", action: "Cargar gastos" });
  return alerts;
}
