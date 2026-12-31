import type { DispatchLink } from "@/features/importaciones/order-dispatches";
import { travelingToArgentina, type LogisticsFacts, type LogisticsLabel } from "./estado-mayorista";

export const activeGroups = [
  ["sin_pedir", "Sin pedir al proveedor", "Falta comprar todo o parte del pedido"],
  ["sin_despachar", "Sin despachar", "Falta enviar una o más unidades a Argentina"],
  ["a_miami", "En camino a Miami", "Pendientes de llegada al depósito"],
  ["en_camino", "En camino", "Salieron hacia Argentina y todavía no llegaron"],
  ["revision", "En Argentina · por revisar", "Falta confirmar la recepción"],
  ["preparar", "Por preparar", "Mercadería recibida o de stock propio"],
  ["entregar", "Por entregar", "Preparados o con entrega parcial"],
  ["cobrar", "Entregados · revisar cobro", "Falta completar el cobro o confirmar el total"],
] as const;
export type ActiveGroup = typeof activeGroups[number][0];
/** Color de la etiqueta: el mismo para todos los pedidos de un grupo. */
export const taskTone: Record<ActiveGroup, LogisticsLabel> = { sin_pedir: "sin_pedir", sin_despachar: "sin_despachar", a_miami: "en_camino", en_camino: "en_camino",
  revision: "en_camino", preparar: "proxima_entrega", entregar: "proxima_entrega", cobrar: "proxima_entrega" };
type Trip = Pick<DispatchLink,"leg"|"status"|"transitAt"|"lines">;
type Line = {id:number;quantity:number;bought:number;fromStock:boolean};

export function activeGroup(order:{deliveredAt:number|null;preparedAt:number|null;logistics:LogisticsFacts},
  lines:Line[], trips:Trip[], delivered:number):ActiveGroup {
  if (order.deliveredAt !== null) return "cobrar";
  if (order.preparedAt !== null) return "entregar";
  const pending = lines.filter(l=>!l.fromStock);
  if (lines.length && !pending.length) return delivered ? "entregar" : "preparar";
  const final = trips.filter(t=>t.leg==="argentina");
  const viaMiami = trips.filter(t=>t.leg==="miami");
  const miami = viaMiami.filter(t=>t.status==="enviado_proveedor");
  const coverage = (list:Trip[], id:number) => list.reduce((n,t)=>n+t.lines.reduce((s,l)=>s+(l.lineId===id?l.quantity:0),0),0);
  const f = order.logistics;
  // Los pedidos antiguos pueden tener gastos manuales sin asignaciones por línea.
  const legacy = !trips.length && !pending.some(l=>l.bought>0);
  if (legacy) {
    if (f.taxesPaid) return delivered ? "entregar" : "preparar";
    if (f.freightLoaded) return "en_camino";
    if (f.productPaid) return "sin_despachar";
  }
  // Una misma unidad puede figurar en los dos tramos. Nunca sumar ambos.
  if (pending.some(l=>Math.max(l.bought,coverage(final,l.id),coverage(viaMiami,l.id))<l.quantity)) return "sin_pedir";
  if (final.some(t=>!travelingToArgentina([t]) && !["recibido_argentina","pendiente_revision"].includes(t.status))) return "sin_despachar";
  const unshipped = pending.filter(l=>coverage(final,l.id)<l.quantity);
  if (unshipped.some(l=>coverage(miami,l.id)<l.quantity-coverage(final,l.id))) return "sin_despachar";
  if (unshipped.length || (!final.length && miami.length)) return "a_miami";
  if (travelingToArgentina(final)) return "en_camino";
  if (final.some(t=>t.status==="pendiente_revision")) return "revision";
  if (final.length) return delivered ? "entregar" : "preparar";
  return trips.length ? "sin_despachar" : "sin_pedir";
}

export function groupActiveOrders<T extends {createdAt:number;reference:string}>(rows:T[], classify:(row:T)=>ActiveGroup) {
  const grouped = Map.groupBy(rows,classify);
  return activeGroups.flatMap(([id,title,hint])=>{
    const list = grouped.get(id);
    return list ? [{id,title,hint,rows:list.sort((a,b)=>a.createdAt-b.createdAt||a.reference.localeCompare(b.reference))}] : [];
  });
}
