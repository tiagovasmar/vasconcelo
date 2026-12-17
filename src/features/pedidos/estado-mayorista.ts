/**
 * Estado interno de un pedido mayorista en el panel, en dos ejes independientes:
 * - Saldo del cliente (pestañas «Pendientes» / «Finalizados»): solo cuentan los pagos CONFIRMADOS; un comprobante en revisión no es un pago.
 * - Logística (etiqueta): se deriva de los registros de costos del pedido y de los despachos que lo incluyen.
 * Nada se guarda aparte: se recalcula al leer, así cambia en cuanto se guarda un pago, el envío o el pago de impuestos.
 * Las etiquetas de logística son internas del panel; el cliente no las ve.
 */

export type BalanceTab = "pendientes" | "finalizados";

export const BALANCE_TAB_LABEL: Record<BalanceTab, string> = { pendientes: "Pendientes", finalizados: "Finalizados" };

/**
 * Total del pedido = importe acordado + costo de envío al cliente cuando el pedido lleva envío a domicilio.
 * null = falta definir algún importe del total (importe sin acordar o envío a domicilio sin cotizar).
 */
export function wholesaleOrderTotal(o: { agreedMinor: number | null; shippingRequired: boolean; shippingCostMinor: number | null }): number | null {
  if (o.agreedMinor === null) return null;
  if (o.shippingRequired && o.shippingCostMinor === null) return null;
  return o.agreedMinor + (o.shippingRequired ? o.shippingCostMinor ?? 0 : 0);
}

/** Finalizado solo si los pagos confirmados cubren un total definido (saldo en cero). Todo lo demás queda pendiente. */
export function balanceTab(o: { agreedMinor: number | null; shippingRequired: boolean; shippingCostMinor: number | null; confirmedMinor: number }): BalanceTab {
  const total = wholesaleOrderTotal(o);
  return total !== null && o.confirmedMinor >= total ? "finalizados" : "pendientes";
}

/**
 * Sección de la lista de pedidos mayoristas (08/12/2026). Pago y entrega son dos condiciones independientes:
 * - «Finalizados» únicamente con pago completo (saldo cero por pagos confirmados) Y entrega al cliente marcada;
 * - cualquier otra combinación queda en «Activos» (si se anula un pago, aparece saldo o se desmarca la entrega, vuelve sola);
 * - los cancelados (incluido el cierre por pérdida total) conservan su tratamiento: van aparte, nunca como «Finalizados».
 * Los eliminados ya se listan aparte (vista «Eliminados»).
 */
export type WholesaleSection = "activos" | "finalizados" | "cancelados";
export const SECTION_ORDER: readonly WholesaleSection[] = ["activos", "finalizados", "cancelados"];
export const SECTION_LABEL: Record<WholesaleSection, string> = { activos: "Activos", finalizados: "Finalizados", cancelados: "Cancelados y cerrados por pérdida" };
export const SECTION_HINT: Record<WholesaleSection, string> = {
  activos: "Con saldo pendiente, entrega pendiente o las dos cosas",
  finalizados: "Pagados por completo y entregados al cliente",
  cancelados: "Conservan sus pagos, reintegros y pérdidas registradas",
};

export function wholesaleSection(o: Parameters<typeof balanceTab>[0] & { cancelled: boolean; deliveredAt: number | null }): WholesaleSection {
  if (o.cancelled) return "cancelados";
  return balanceTab(o) === "finalizados" && o.deliveredAt !== null ? "finalizados" : "activos";
}

/** Pago completo (saldo cero por pagos confirmados sobre un total definido), sin mirar la entrega. */
export const isFullyPaid = (o: Parameters<typeof balanceTab>[0]) => balanceTab(o) === "finalizados";

export type LogisticsFacts = {
  /** Hay un pago de producto al proveedor registrado (costo «Producto» vigente o artículo asignado a una compra). */
  productPaid: boolean;
  /** Hay un precio de envío del proveedor cargado (costo «Envío» vigente o costo de envío en un despacho del pedido). */
  freightLoaded: boolean;
  /** Hay un pago de impuestos de importación registrado (costo «Aduana» vigente o fecha de pago de aduana en un despacho). El importe estimado no cuenta. */
  taxesPaid: boolean;
};

export type LogisticsLabel = "proxima_entrega" | "en_camino" | "sin_despachar" | "sin_pedir";

export const LOGISTICS_LABEL: Record<LogisticsLabel, string> = {
  proxima_entrega: "Próxima entrega",
  en_camino: "En camino",
  sin_despachar: "Sin despachar",
  sin_pedir: "Sin pedir al proveedor",
};

/** Reglas en orden: la primera que se cumple define la etiqueta. */
export function logisticsLabel(f: LogisticsFacts, trips: ReadonlyArray<{ byWeight: boolean; status: string; leg: string; transitAt: number | null }> = []): LogisticsLabel {
  const finalLegs = trips.filter((t) => t.leg === "argentina");
  if (finalLegs.length && finalLegs.every((t) => t.byWeight)) {
    if (finalLegs.every((t) => t.status === "recibido_argentina")) return "proxima_entrega";
    return finalLegs.some((t) => t.transitAt !== null || ["en_transito", "recibido_argentina", "pendiente_revision"].includes(t.status))
      ? "en_camino" : "sin_despachar";
  }
  if (f.taxesPaid) return "proxima_entrega";
  if (f.freightLoaded) return "en_camino";
  if (f.productPaid) return "sin_despachar";
  return "sin_pedir";
}

/**
 * «En camino» de la lista mayorista (17/12/2026): pedidos con al menos un despacho del tramo a Argentina que ya salió (fecha de salida o estado
 * «en tránsito») y todavía no llegó (ni «Recibido en Argentina» ni «En Argentina · por revisar»). Es la misma condición con la que la tarjeta del
 * despacho muestra «Salió hacia Argentina». Solo ordena la lista: no cambia etapas, pagos ni entregas.
 */
export function travelingToArgentina(trips: ReadonlyArray<{ leg: string; status: string; transitAt: number | null }>): boolean {
  return trips.some((t) => t.leg === "argentina" && t.status !== "recibido_argentina" && t.status !== "pendiente_revision"
    && (t.transitAt !== null || t.status === "en_transito"));
}
export const IN_TRANSIT_LABEL = "En camino";
export const IN_TRANSIT_HINT = "Salieron hacia Argentina y todavía no llegaron";

export const NO_LOGISTICS: LogisticsFacts = { productPaid: false, freightLoaded: false, taxesPaid: false };

/* ---------- «Preparado y pagado en N días» (11/12/2026) ---------- */

const DAY_MS = 86_400_000;
/** Argentina es UTC−3 todo el año (sin horario de verano): el día calendario local sale de correr 3 horas. */
const arDay = (ms: number) => Math.floor((ms - 3 * 3_600_000) / DAY_MS);

/** Días corridos (calendario de Buenos Aires) entre dos fechas; nunca negativo. */
export const calendarDaysBetween = (from: number, to: number) => Math.max(0, arDay(to) - arDay(from));

/**
 * Fecha en que los pagos CONFIRMADOS alcanzaron el total (por fecha real del ingreso). Los anulados no se pasan: si se anula un pago y reaparece saldo,
 * deja de haber fecha (o se mueve al pago que vuelve a completar el total). null = el total no está definido o todavía no se cubrió.
 */
export function fullyPaidAt(payments: ReadonlyArray<{ amountMinor: number; paidAt: number; createdAt?: number }>, total: number | null): number | null {
  if (total === null) return null;
  let sum = 0;
  for (const p of [...payments].sort((a, b) => a.paidAt - b.paidAt || (a.createdAt ?? 0) - (b.createdAt ?? 0))) {
    sum += p.amountMinor;
    if (sum >= total) return p.paidAt;
  }
  return null;
}

export type PreparedAndPaid = { kind: "dias"; days: number; completedAt: number } | { kind: "sin_fecha" } | null;

/**
 * Plazo del pedido: desde su creación hasta que se cumplieron las DOS condiciones (preparado y saldo completo confirmado); si ocurrieron en días distintos, la más tardía.
 * La seña o un pago parcial no completan el plazo. Sin pago completo o sin preparar → null (no se muestra nada).
 * «Sin fecha registrada»: pago completo y entregado pero sin marca de preparado (pedidos anteriores a la casilla del 10/12) o sin fecha de pago reconstruible.
 */
export function preparedAndPaid(o: { createdAt: number; preparedAt: number | null; paidAt: number | null; fullyPaid: boolean; deliveredAt: number | null }): PreparedAndPaid {
  if (!o.fullyPaid) return null;
  if (o.preparedAt !== null && o.paidAt !== null) {
    const completedAt = Math.max(o.preparedAt, o.paidAt);
    return { kind: "dias", days: calendarDaysBetween(o.createdAt, completedAt), completedAt };
  }
  if (o.preparedAt !== null || o.deliveredAt !== null) return { kind: "sin_fecha" };
  return null;
}

export function preparedAndPaidText(p: NonNullable<PreparedAndPaid>): string {
  if (p.kind === "sin_fecha") return "Preparado y pagado: sin fecha registrada";
  return p.days === 0 ? "Preparado y pagado en el día" : `Preparado y pagado en ${p.days} ${p.days === 1 ? "día" : "días"}`;
}
