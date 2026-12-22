import { applyInquiryAction } from "@/features/consultas/service";
import { createInquiry, hashToken } from "@/features/inquiries/service";
import { openTracking } from "@/features/pedidos/service";
import { beforeEach, describe, expect, it } from "vitest";
import { adminSearch, exactRef } from "@/features/admin/buscar";
import { operationalAlerts, PENDING_RULES } from "@/features/admin/pendientes";
import { allMovements, filterMovements, totalsByCurrency } from "@/features/contabilidad/ledger";
import { deleteTemplate, listTemplates, loadTemplate, saveTemplate } from "@/features/contabilidad/plantillas";
import { registerSalePayment } from "@/features/facturacion/service";
import { registerSale } from "@/features/sales/service";
import { salesListing } from "@/features/ventas/listado";
import { openTestDb, type TestDb } from "./helpers/pg";

/** Tanda del 05/12/2026: «Todas las ventas», cobro rápido, avisos del inicio, gastos que se repiten y buscador. Datos ficticios. */
const actor = { id: "admin", email: "admin@example.test" };
const email = actor.email;
let db: TestDb;
let n = 0;
const key = () => `prueba-panel-dic-${String(++n).padStart(8, "0")}`;
const at = (d: string) => Date.parse(`${d}T12:00:00-03:00`);

beforeEach(async () => {
  db = await openTestDb({ max: 5 });
  n = 0;
});

/**
 * Venta de $100.000. Con `pending` se registra una seña de $10.000 el mismo día: la venta queda con plan de cobros y le faltan $90.000
 * (una venta sin plan se toma como cobrada al registrarse, igual que antes).
 */
async function pesosSale(soldOn: string, pending = true, name = "Cliente de prueba") {
  const { sale } = await registerSale(db, { items: [{ productId: "storm-sobre", quantity: 1, unitPriceMinor: 10_000_000 }], paymentMethod: "transferencia", soldOn, customer: { name }, idempotencyKey: key() }, actor);
  if (pending) await registerSalePayment(db, { saleId: sale.id, idempotencyKey: key(), kind: "sena", method: "transferencia", amountMinor: 1_000_000, paidAt: at(soldOn) }, email);
  return sale;
}
// USD 150 a 1.400 por dólar, con seña de $21.000 (USD 15)
async function usdSale(soldOn: string) {
  const { sale } = await registerSale(db, { items: [{ productId: "storm-sobre", quantity: 1, unitPriceMinor: 15_000 }], paymentMethod: "transferencia", usdRate10k: 14_000_000, soldOn, idempotencyKey: key() }, actor);
  await registerSalePayment(db, { saleId: sale.id, idempotencyKey: key(), kind: "sena", method: "transferencia", amountMinor: 2_100_000, paidAt: at(soldOn) }, email);
  return sale;
}

describe("Todas las ventas", () => {
  it("arriba van las ventas a cobrar (de cualquier mes, la más vieja primero); una venta cobrada no aparece ahí", async () => {
    const vieja = await pesosSale("2026-10-02");
    const nueva = await pesosSale("2026-12-01");
    const cobrada = await pesosSale("2026-12-02", false);
    const r = await salesListing(db, { from: "2026-12-01", to: "2026-12-31" });
    expect(r.toCollect.map((x) => x.ref)).toEqual([vieja.id, nueva.id]);
    expect(r.toCollect.every((x) => x.state === "parcial" && x.collectedArs === 1_000_000 && x.outstandingArs === 9_000_000)).toBe(true);
    // la tabla respeta el mes elegido; «a cobrar» no
    expect(r.rows.map((x) => x.ref).sort()).toEqual([nueva.id, cobrada.id].sort());
    expect(r.rows.find((x) => x.ref === cobrada.id)!.state).toBe("cobrada");
    expect(r.totals).toMatchObject({ count: 2, minoristas: 2, mayoristas: 0, ars: 20_000_000, usd: 0, toCollectArs: 18_000_000 });
  });

  it("un cobro parcial deja la venta como «parcial» con lo que falta; al completar sale de «a cobrar»", async () => {
    const s = await pesosSale("2026-12-03");
    let row = (await salesListing(db, {})).toCollect.find((x) => x.ref === s.id)!;
    expect(row).toMatchObject({ state: "parcial", collectedArs: 1_000_000, outstandingArs: 9_000_000, outstanding: 9_000_000, quickCollect: true, customer: "Cliente de prueba" });
    await registerSalePayment(db, { saleId: s.id, idempotencyKey: key(), kind: "saldo", method: "efectivo", amountMinor: 9_000_000, paidAt: at("2026-12-04") }, email);
    const r = await salesListing(db, {});
    expect(r.toCollect.some((x) => x.ref === s.id)).toBe(false);
    row = r.rows.find((x) => x.ref === s.id)!;
    expect(row.state).toBe("cobrada");
  });

  it("una venta en dólares se muestra en USD (subtotal y lo que falta), sin mezclarla con el total en pesos", async () => {
    const s = await usdSale("2026-12-04");
    const r = await salesListing(db, {});
    const row = r.rows.find((x) => x.ref === s.id)!;
    expect(row).toMatchObject({ currency: "USD", subtotal: 15_000, outstanding: 13_500, subtotalArs: 21_000_000, outstandingArs: 18_900_000 });
    expect(r.totals.usd).toBe(15_000);
    expect(r.totals.ars).toBe(0);
    expect(r.totals.toCollectUsd).toBe(13_500);
    expect(r.totals.toCollectArs).toBe(0);
  });

  it("filtros por cobro y búsqueda por cliente", async () => {
    const pendiente = await pesosSale("2026-12-01", true, "Ana Prueba");
    await pesosSale("2026-12-02", false, "Beto Prueba");
    expect((await salesListing(db, {}, { cobro: "pendientes" })).rows.map((x) => x.ref)).toEqual([pendiente.id]);
    expect((await salesListing(db, {}, { cobro: "cobradas" })).rows.map((x) => x.customer)).toEqual(["Beto Prueba"]);
    expect((await salesListing(db, {}, { q: "ana" })).rows.map((x) => x.ref)).toEqual([pendiente.id]);
    expect((await salesListing(db, {}, { canal: "mayorista" })).rows).toEqual([]);
  });
});

describe("gastos que se repiten", () => {
  it("se cargan con un clic por mes, sin duplicar, y borrar la plantilla no borra el gasto", async () => {
    const { templateId } = await saveTemplate(db, { description: "Hosting de la tienda", category: "general", accountId: "banco-ars", amountMinor: 1_500_000, day: 5 }, email);
    const variable = await saveTemplate(db, { description: "Publicidad", category: "publicidad", accountId: "banco-ars", amountMinor: null }, email);
    let list = await listTemplates(db, "2026-12");
    expect(list.map((t) => [t.description, t.loaded])).toEqual([["Hosting de la tienda", null], ["Publicidad", null]]);

    const before = totalsByCurrency(filterMovements(await allMovements(db), {}));
    const body = { templateId, month: "2026-12", spentAt: at("2026-12-05") };
    expect((await loadTemplate(db, body, email)).replayed).toBe(false);
    expect((await loadTemplate(db, body, email)).replayed).toBe(true); // segundo clic: no duplica
    expect((await loadTemplate(db, { ...body, spentAt: at("2026-12-20"), amountMinor: 9_999 }, email)).replayed).toBe(true);
    const after = totalsByCurrency(filterMovements(await allMovements(db), {}));
    expect(JSON.stringify(after)).not.toBe(JSON.stringify(before));
    list = await listTemplates(db, "2026-12");
    expect(list.find((t) => t.id === templateId)!.loaded).toMatchObject({ amountMinor: 1_500_000 });
    // otro mes es otro gasto
    expect((await listTemplates(db, "2027-01")).find((t) => t.id === templateId)!.loaded).toBeNull();

    // importe variable: hay que escribirlo, nunca se completa solo
    await expect(loadTemplate(db, { templateId: variable.templateId, month: "2026-12", spentAt: at("2026-12-06") }, email)).rejects.toMatchObject({ status: 400 });
    // la fecha tiene que ser del mes que se carga
    await expect(loadTemplate(db, { templateId: variable.templateId, month: "2026-12", spentAt: at("2026-11-30"), amountMinor: 100_000 }, email)).rejects.toMatchObject({ status: 400 });

    await deleteTemplate(db, { templateId }, email);
    expect((await listTemplates(db, "2026-12")).map((t) => t.id)).toEqual([variable.templateId]);
    expect(JSON.stringify(totalsByCurrency(filterMovements(await allMovements(db), {})))).toBe(JSON.stringify(after));
  });

  it("solo acepta cuentas activas en pesos", async () => {
    await expect(saveTemplate(db, { description: "X", category: "general", accountId: "no-existe" }, email)).rejects.toMatchObject({ status: 400 });
  });
});

describe("avisos del inicio del panel", () => {
  it("avisa saldos de más de 7 días y gastos del mes sin cargar; sin nada pendiente no hay avisos de saldo", async () => {
    const now = at("2026-12-20");
    expect((await operationalAlerts(db, now)).some((a) => a.id === "saldos-viejos")).toBe(false);
    await pesosSale("2026-12-18"); // reciente: todavía no es aviso
    expect((await operationalAlerts(db, now)).some((a) => a.id === "saldos-viejos")).toBe(false);
    await pesosSale("2026-12-01");
    const alert = (await operationalAlerts(db, now)).find((a) => a.id === "saldos-viejos")!;
    expect(PENDING_RULES.saleDays).toBe(7);
    expect(alert).toMatchObject({ n: 1, href: "/admin/ventas/todas#h-a-cobrar" });
    expect(alert.detail).toContain("01/12/2026");

    const { templateId } = await saveTemplate(db, { description: "Hosting", category: "general", accountId: "banco-ars", amountMinor: 100_000, day: 3 }, email);
    const month = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).format(Date.now()).slice(0, 7);
    const due = await operationalAlerts(db, Date.parse(`${month}-25T12:00:00-03:00`));
    expect(due.find((a) => a.id === "gastos-del-mes")?.detail).toContain("Hosting");
    await loadTemplate(db, { templateId, month, spentAt: Date.parse(`${month}-03T12:00:00-03:00`) }, email);
    expect((await operationalAlerts(db, Date.parse(`${month}-25T12:00:00-03:00`))).some((a) => a.id === "gastos-del-mes")).toBe(false);
  });
});

describe("buscador del panel", () => {
  it("una referencia exacta va directo a la ficha; el texto busca ventas por cliente y productos del catálogo", async () => {
    const s = await pesosSale("2026-12-01", true, "Carla Buscable");
    expect(await exactRef(db, s.id.toLowerCase())).toBe(`/admin/ventas/${s.id}`);
    expect(await exactRef(db, "VT-NOEXISTE1")).toBeNull();
    expect(await exactRef(db, "carla")).toBeNull();
    const hits = await adminSearch(db, "buscable");
    expect(hits.filter((h) => h.kind === "Venta").map((h) => h.href)).toEqual([`/admin/ventas/${s.id}`]);
    expect((await adminSearch(db, "storm")).some((h) => h.kind === "Producto")).toBe(true);
    expect(await adminSearch(db, "a")).toEqual([]); // menos de 2 letras
    expect(await adminSearch(db, "100%_")).toEqual([]); // comodines escapados
  });
});

describe("Saldo por cliente", () => {
  it("agrupa lo que falta cobrar por cliente, separa pesos y dólares y deja aparte lo que no tiene cliente", async () => {
    const { customerDebts, customerDebt } = await import("@/features/customers/deuda");
    const a1 = await pesosSale("2026-10-05", true, "Ana Deuda");
    // mismas personas: las ventas siguientes van al mismo perfil de cliente
    const same = async (soldOn: string, pending: boolean) => {
      const { sale } = await registerSale(db, { items: [{ productId: "storm-sobre", quantity: 1, unitPriceMinor: 10_000_000 }], paymentMethod: "transferencia", soldOn, customerId: a1.customerId!, idempotencyKey: key() }, actor);
      if (pending) await registerSalePayment(db, { saleId: sale.id, idempotencyKey: key(), kind: "sena", method: "transferencia", amountMinor: 1_000_000, paidAt: at(soldOn) }, email);
      return sale;
    };
    const a2 = await same("2026-12-01", true);
    await same("2026-12-02", false); // cobrada: no suma
    const b = await pesosSale("2026-11-10", true, "Beto Deuda");
    await usdSale("2026-12-04"); // sin cliente
    const r = await customerDebts(db);
    expect(r.debts.map((d) => d.name)).toEqual(["Ana Deuda", "Beto Deuda"]);
    const ana = r.debts[0];
    expect(ana.rows.map((x) => x.ref)).toEqual([a1.id, a2.id]);
    expect(ana).toMatchObject({ ars: 18_000_000, usd: 0, arsEquivalent: 18_000_000, oldestDay: "2026-10-05" });
    expect(r.debts[1].rows.map((x) => x.ref)).toEqual([b.id]);
    expect(r.totals).toEqual({ customers: 2, ars: 27_000_000, usd: 0 });
    expect(r.unassigned).toEqual({ count: 1, ars: 0, usd: 13_500 });
    const one = await customerDebt(db, ana.customerId);
    expect(one).toMatchObject({ ars: 18_000_000, usd: 0 });
    // al cobrar el saldo, esa venta deja de sumar
    await registerSalePayment(db, { saleId: a1.id, idempotencyKey: key(), kind: "saldo", method: "efectivo", amountMinor: 9_000_000, paidAt: at("2026-12-05") }, email);
    expect((await customerDebt(db, ana.customerId)).rows.map((x) => x.ref)).toEqual([a2.id]);
  });
});

it("una consulta web sin pago no es una venta ni una deuda y puede quitarse", async () => {
  const { inquiry } = await createInquiry(db, { items: [{ productId: "storm-sobre", quantity: 1 }], delivery: { method: "retiro" }, payment: "transferencia", contactName: "Prueba Web", contactPhone: "+54 9 11 5555-0000", idempotencyKey: key() }, { sessionTokenHash: hashToken("test") });
  await openTracking(db, inquiry.reference);
  const result = await salesListing(db, {});
  expect(result.webInquiries.map(r => r.ref)).toEqual([inquiry.reference]);
  expect(result.totals).toMatchObject({ count: 0, ars: 0, toCollectArsEquivalent: 0 });
  await applyInquiryAction(db, inquiry.reference, { action: "set_status", status: "no_concretada", reason: "Sin compra" }, actor);
  expect((await salesListing(db, {})).webInquiries).toHaveLength(0);
});

it("descuenta señas de las agendadas y concilia el total con el detalle de todos los meses", async () => {
  const { sale } = await registerSale(db, { items: [{ productId: "storm-sobre", quantity: 1, unitPriceMinor: 10_000_000 }], paymentMethod: "pendiente", scheduledFor: "2026-11-16", idempotencyKey: key() }, actor);
  await registerSalePayment(db, { saleId: sale.id, idempotencyKey: key(), kind: "sena", method: "transferencia", amountMinor: 1_000_000, paidAt: at("2026-11-16") }, email);
  await usdSale("2026-12-04");
  const r = await salesListing(db, { from: "2026-12-01" });
  expect(r.toCollect.find(x => x.ref === sale.id)?.outstanding).toBe(9_000_000);
  expect(r.totals.toCollectArsEquivalent).toBe(27_900_000);
});
