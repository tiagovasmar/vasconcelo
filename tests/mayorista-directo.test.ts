import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { type Db } from "@/db/client";
import { openTestDb } from "./helpers/pg";
import { inquiries, inquiryAttributions, inquiryLines, notificationOutbox, orderTracks, paymentReceipts } from "@/db/schema";
import { publishTiers, saveRules, saveTier } from "@/features/mayorista/precios";
import { collectionFromTitle, createDirectOrder, createDirectQuestion, directCatalog, directEstimate, directEstimateWithUsd, isSlim, directLinkToken, directMetrics, directOrderWhatsappText, describeDirectDelivery, groupFor, quoteDirect, sectionFor, setDirectShippingCost } from "@/features/mayorista/directo";
import { setManualRate, setMode } from "@/features/fx/service";
import { SaleError } from "@/features/sales/errors";
import { canView, cancelOrder, confirmWholesaleWhatsapp, countWholesaleRequests, customerOrderView, listOrders, setAgreedAmount, setStage } from "@/features/pedidos/service";
import { listCustomers, saveCustomer } from "@/features/customers/service";
import { confirmPayment } from "@/features/pedidos/pagos";
import { hashToken } from "@/features/inquiries/service";
import { senaFor, transferDue } from "@/features/pedidos/etapas";
import { uploadReceipt } from "@/features/pedidos/pagos";
import { LocalReceiptStore } from "@/server/receipt-store";
import { profitReport, summarizeProfitRows } from "@/features/costos/service";
import { readWholesaleWhatsapp, saveWholesaleWhatsapp } from "@/features/mayorista/whatsapp";

/**
 * Landing mayorista DIRECTA (invitados) con DATOS FICTICIOS de prueba. Dólar fijado en 1.500 → USD 10,00 = $15.000.
 * Cajas: storm-caja (ja) USD 100 desde 1 / USD 70 desde 6 · ejemplo-caja (en) USD 50 desde 1. Mínimo de prueba: 3 cajas Y, además, USD 300 en total
 * (`mayorista.minOrderUsdMinor`, definido por el dueño el 10/12/2026: los dos mínimos se exigen juntos).
 */
let db: Db;
const actor = { id: "admin-1", email: "dueno@example.com" };
const SES = hashToken("sesion-del-invitado-0123456789");
const OTRA = hashToken("otra-sesion-ajena-0123456789ab");
let n = 0;
const key = () => `clave-directa-${String(++n).padStart(10, "0")}`;
const err = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof SaleError) return e; throw e; } throw new Error("se esperaba un error"); };
const REGLAS = { minBoxes: 3, minUnits: null, minAmountMinor: null, combine: "pedido" as const, delayText: "10 a 14 días (dato de prueba)", delayFrom: "la confirmación", refundPeriod: "Plazo FICTICIO de prueba", cancellationPolicy: "Condición FICTICIA de prueba", open: true };
const contacto = { contactName: "Lucía Fernández", contactPhone: "11 2345 6789", delivery: { method: "envio", area: "Ramos Mejía" }, utm: { source: "instagram", medium: "reel", campaign: "reposicion" } };

beforeEach(async () => {
  db = await openTestDb({ max: 4 });
  n = 0;
  await setManualRate(db, 1500, actor, "prueba");
  await setMode(db, "manual", actor);
});

async function abrir() {
  await saveTier(db, { productId: "storm-caja", minQty: 1, unitPriceUsdMinor: 10000 }, actor);
  await saveTier(db, { productId: "storm-caja", minQty: 6, unitPriceUsdMinor: 7000 }, actor);
  await saveTier(db, { productId: "ejemplo-caja", minQty: 1, unitPriceUsdMinor: 5000 }, actor);
  await publishTiers(db, "storm-caja", actor);
  await publishTiers(db, "ejemplo-caja", actor);
  await saveRules(db, REGLAS, actor);
}
const surtido = (storm: number, slim: number) => [{ productId: "storm-caja", quantity: storm }, ...(slim ? [{ productId: "ejemplo-caja", quantity: slim }] : [])];

it("guarda el número mayorista en formato internacional y rechaza enlaces", async () => {
  await expect(saveWholesaleWhatsapp(db, "https://chat.whatsapp.com/group", actor.email)).rejects.toMatchObject({ code: "invalid_input" });
  await saveWholesaleWhatsapp(db, "+54 9 (11) 0000-0000", actor.email);
  expect(await readWholesaleWhatsapp(db)).toBe("5491100000000");
});

describe("landing mayorista directa: catálogo y cotización", () => {
  it("con el catálogo cerrado no muestra precios ni cotiza", async () => {
    expect(await directCatalog(db)).toEqual({ open: false });
    expect((await err(quoteDirect(db, { lines: surtido(3, 0) }))).code).toBe("forbidden");
  });

  it("solo publica productos con tramos publicados, con grupo, Slim e idioma", async () => {
    await abrir();
    await saveTier(db, { productId: "storm-pack5", minQty: 1, unitPriceUsdMinor: 9000 }, actor); // borrador: no aparece
    const c = await directCatalog(db);
    if (!c.open) throw new Error("debería estar abierto");
    expect(c.rows.map((r) => r.productId).sort()).toEqual(["ejemplo-caja", "storm-caja"]);
    expect(c.rows.every((r) => r.priceState === "publicado")).toBe(true); expect(c.fx.rate10k).toBe(c.rate10k); // la cotización que lleva el catálogo en PDF
    // La vista previa del administrador suma el borrador, marcado como tal (no se puede comprar ni cotizar desde la API pública).
    const p = await directCatalog(db, { preview: true });
    if (!p.open) throw new Error("la vista previa siempre muestra el catálogo");
    expect(p.rows.find((r) => r.productId === "storm-pack5")).toMatchObject({ priceState: "borrador" });
    expect(p.rows.find((r) => r.productId === "storm-caja")).toMatchObject({ priceState: "publicado" });
    expect((await quoteDirect(db, { lines: [{ productId: "storm-pack5", quantity: 1 }] })).ok).toBe(false);
    expect(c.rows.find((r) => r.productId === "ejemplo-caja")).toMatchObject({ group: null, countsForMinimum: true }); // inglés: solo en «Todo»
    expect(c.rows.find((r) => r.productId === "storm-caja")).toMatchObject({ group: "pokemon-ja", slim: false, languageName: "Japonés", kindName: "Caja" });
    expect(groupFor({ game: "one-piece", language: "ja" })).toBe("one-piece");
    expect(groupFor({ game: "pokemon", language: "zh" })).toBe("pokemon-zh");
    expect(isSlim({ title: "151 Verde · Caja Slim de 15 sobres", variant: "Slim · 15 sobres de 5 cartas" })).toBe(true);
    expect(isSlim({ title: "Caja Jumbo", aliases: ["jumbo"] })).toBe(false);
  });

  it("divide el catálogo por juego e idioma, colección y categoría (también Bandai, sin expansión cargada)", async () => {
    await abrir();
    const c = await directCatalog(db);
    if (!c.open) throw new Error("debería estar abierto");
    expect(c.rows.find((r) => r.productId === "storm-caja")).toMatchObject({ collection: "Storm Emeralda", category: "caja" });
    expect(c.rows.find((r) => r.productId === "storm-caja")?.series).toBe("Pokémon · Japonés");
    expect(collectionFromTitle("Paramount War (OP-02) · Caja de 24 sobres")).toEqual({ name: "Paramount War", code: "OP-02" });
    expect(collectionFromTitle("Story Booster 01 (ST01) · Caja de 20 sobres")).toEqual({ name: "Story Booster 01", code: "ST01" });
    expect(collectionFromTitle("151 Gathering · Caja Slim de 15 sobres")).toEqual({ name: "151 Gathering", code: null });
    expect(sectionFor("one-piece", "zh", "Chino simplificado").label).toBe("One Piece · Chino simplificado");
    expect(sectionFor("dragon-ball", "ja", "Japonés").label).toBe("Dragon Ball · Japonés");
    // Orden de secciones: Pokémon japonés, Pokémon chino, One Piece japonés, One Piece chino, Dragon Ball.
    const orden = [sectionFor(undefined, "ja", ""), sectionFor("pokemon", "zh", ""), sectionFor("one-piece", "ja", ""), sectionFor("one-piece", "zh", ""), sectionFor("dragon-ball", "ja", "")].map((s) => s.order);
    expect([...orden].sort((a, b) => a - b)).toEqual(orden);
  });

  it("la cotización trae total, seña y saldo también en USD (moneda de los precios)", async () => {
    await abrir();
    const q = await quoteDirect(db, { lines: surtido(4, 2) });
    expect(q.totalUsdMinor).toBe(4 * 7000 + 2 * 5000);
    expect(q.depositUsdMinor).toBe(3800);
    expect(q.depositUsdMinor! + q.balanceUsdMinor!).toBe(q.totalUsdMinor);
  });

  it("combina juegos, aplica el tramo por cantidad total y calcula seña del 10% y saldo", async () => {
    await abrir();
    const dos = await quoteDirect(db, { lines: surtido(2, 0) });
    expect(dos).toMatchObject({ boxes: 2, missingBoxes: 1, minUsdMinor: 30_000, missingUsdMinor: 10_000, ok: false });
    expect(dos.problems.join(" ")).toMatch(/3 cajas.*USD 300/);
    // Tres cajas baratas cumplen el mínimo de cajas pero no el de USD 300: no alcanza (el caso que el mínimo en dólares evita).
    const baratas = await quoteDirect(db, { lines: [{ productId: "ejemplo-caja", quantity: 3 }] });
    expect(baratas).toMatchObject({ boxes: 3, missingBoxes: 0, totalUsdMinor: 15_000, missingUsdMinor: 15_000, ok: false });
    // Con los dos mínimos cumplidos, sí: 3 cajas por justo USD 300, o 5 cajas por USD 300.
    expect(await quoteDirect(db, { lines: surtido(3, 0) })).toMatchObject({ totalUsdMinor: 30_000, missingBoxes: 0, missingUsdMinor: 0, ok: true });
    expect(await quoteDirect(db, { lines: surtido(1, 4) })).toMatchObject({ boxes: 5, missingUsdMinor: 0, ok: true });
    const seis = await quoteDirect(db, { lines: surtido(4, 2) });
    // 6 cajas en total (combinan): storm pasa al tramo de 6 → USD 70 = $105.000; slim USD 50 = $75.000.
    expect(seis.lines.find((l) => l.productId === "storm-caja")).toMatchObject({ unitArsMinor: 10_500_000, tierMinQty: 6 });
    expect(seis.totalArsMinor).toBe(4 * 10_500_000 + 2 * 7_500_000);
    expect(seis.depositArsMinor).toBe(senaFor(seis.totalArsMinor, "mayorista", seis.totalUsdMinor));
    expect(seis.depositArsMinor! + seis.balanceArsMinor!).toBe(seis.totalArsMinor);
    expect(seis).toMatchObject({ ok: true, missingBoxes: 0, missingUsdMinor: 0, boxes: 6 });
  });
});

describe("pedido invitado", () => {
  it("rechaza dos cajas (mínimo 3) y tres cajas de USD 150 (mínimo USD 300), y no guarda nada", async () => {
    await abrir();
    const q = await quoteDirect(db, { lines: surtido(2, 0) });
    const e = await err(createDirectOrder(db, { lines: surtido(2, 0), expectedTotalMinor: q.totalArsMinor, ...contacto, idempotencyKey: key() }, { sessionTokenHash: SES }));
    expect(e.code).toBe("order_rule");
    expect(e.message).toMatch(/3 cajas/);
    const baratas = [{ productId: "ejemplo-caja", quantity: 3 }];
    const qb = await quoteDirect(db, { lines: baratas });
    const eb = await err(createDirectOrder(db, { lines: baratas, expectedTotalMinor: qb.totalArsMinor, ...contacto, idempotencyKey: key() }, { sessionTokenHash: SES }));
    expect(eb.code).toBe("order_rule");
    expect(eb.message).toMatch(/USD 300/);
    expect(await db.select().from(inquiries)).toHaveLength(0);
  });

  it("si cambió el precio devuelve la cotización nueva (stale) y no guarda", async () => {
    await abrir();
    const q = await quoteDirect(db, { lines: surtido(6, 0) });
    await saveTier(db, { productId: "storm-caja", minQty: 6, unitPriceUsdMinor: 7200 }, actor);
    await publishTiers(db, "storm-caja", actor);
    const e = await err(createDirectOrder(db, { lines: surtido(6, 0), expectedTotalMinor: q.totalArsMinor, ...contacto, idempotencyKey: key() }, { sessionTokenHash: SES }));
    expect(e.code).toBe("stale");
    const nuevo = (e.details as { quote: { totalArsMinor: number } }).quote.totalArsMinor;
    expect(nuevo).toBe(6 * 10_800_000);
    expect(await db.select().from(inquiries)).toHaveLength(0);
    const ok = await createDirectOrder(db, { lines: surtido(6, 0), expectedTotalMinor: nuevo, ...contacto, idempotencyKey: key() }, { sessionTokenHash: SES });
    expect(ok.replayed).toBe(false);
  });

  it("con el total en USD, un cambio del dólar no es un cambio de precio; un cambio de precio en USD sí", async () => {
    await abrir();
    const q = await quoteDirect(db, { lines: surtido(6, 0) });
    await setManualRate(db, 1600, actor, "prueba: subió el dólar");
    const ok = await createDirectOrder(db, { lines: surtido(6, 0), expectedTotalMinor: q.totalArsMinor, expectedTotalUsdMinor: q.totalUsdMinor, ...contacto, idempotencyKey: key() }, { sessionTokenHash: SES });
    const [inq] = await db.select().from(inquiries).where(eq(inquiries.id, ok.reference));
    expect((await directEstimateWithUsd(db, inq)).totalUsdMinor).toBe(6 * 7000);
    await saveTier(db, { productId: "storm-caja", minQty: 6, unitPriceUsdMinor: 7200 }, actor);
    await publishTiers(db, "storm-caja", actor);
    const e = await err(createDirectOrder(db, { lines: surtido(6, 0), expectedTotalMinor: 0, expectedTotalUsdMinor: q.totalUsdMinor, ...contacto, idempotencyKey: key() }, { sessionTokenHash: SES }));
    expect(e.code).toBe("stale");
  });

  it("guarda surtido, cotización verificada, entrega, UTM y seguimiento; el doble toque abre el mismo pedido", async () => {
    await abrir();
    const lines = surtido(7, 3);
    const q = await quoteDirect(db, { lines });
    const body = { lines, expectedTotalMinor: q.totalArsMinor, ...contacto, idempotencyKey: key() };
    const [a, b] = await Promise.all([createDirectOrder(db, body, { sessionTokenHash: SES }), createDirectOrder(db, body, { sessionTokenHash: SES })]);
    expect(a.reference).toBe(b.reference);
    expect(a.trackingPath).toBe(b.trackingPath);
    expect(a.trackingPath).toBe(`/seguimiento/${a.reference}?k=${directLinkToken(a.reference)}`);
    expect(await db.select().from(inquiries)).toHaveLength(1);
    const [inq] = await db.select().from(inquiries).where(eq(inquiries.id, a.reference));
    expect(inq).toMatchObject({ userId: null, orderKind: "mayorista", source: "web", sessionTokenHash: SES, contactName: "Lucía Fernández", deliveryMethod: "envio" });
    expect(JSON.parse(inq.deliveryJson)).toMatchObject({ method: "envio", area: "Ramos Mejía", shippingCost: "a_confirmar" });
    expect(directEstimate(inq).totalMinor).toBe(q.totalArsMinor);
    const saved = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, a.reference));
    expect(saved.map((l) => [l.productId, l.quantity, l.unitPriceMinor]).sort()).toEqual([["ejemplo-caja", 3, 7_500_000], ["storm-caja", 7, 10_500_000]]);
    const [attr] = await db.select().from(inquiryAttributions).where(eq(inquiryAttributions.inquiryId, a.reference));
    expect(attr).toMatchObject({ channel: "mayorista-directo", intent: "pedido", utmSource: "instagram", utmMedium: "reel", utmCampaign: "reposicion" });
    const view = await customerOrderView(db, a.reference);
    expect(view).toMatchObject({ kind: "mayorista", stage: "solicitud_recibida", agreedMinor: null });
    // Otra sesión con la misma clave no recupera nada.
    expect((await err(createDirectOrder(db, body, { sessionTokenHash: OTRA }))).code).toBe("idempotency_conflict");
  });

  it("el seguimiento privado se abre con la sesión que pidió o con el enlace firmado; la referencia sola no alcanza", async () => {
    await abrir();
    const lines = surtido(3, 0);
    const q = await quoteDirect(db, { lines });
    const r = await createDirectOrder(db, { lines, expectedTotalMinor: q.totalArsMinor, ...contacto, idempotencyKey: key() }, { sessionTokenHash: SES });
    const [inq] = await db.select().from(inquiries).where(eq(inquiries.id, r.reference));
    const [track] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, r.reference));
    expect(canView(inq, track, { sessionTokenHash: SES })).toBe(true);
    expect(canView(inq, track, { accessToken: directLinkToken(r.reference) })).toBe(true);
    expect(canView(inq, track, { sessionTokenHash: OTRA })).toBe(false);
    expect(canView(inq, track, {})).toBe(false);
    expect(canView(inq, track, { accessToken: directLinkToken("TT-OTRAREF1") })).toBe(false);
    // Un mayorista cargado a mano conserva el enlace de solo etapas: el enlace completo no lo abre.
    expect(canView({ ...inq, source: "manual" }, track, { accessToken: directLinkToken(r.reference) })).toBe(false);
  });

  it("recorrido de pago: estimado → importe confirmado → seña pendiente → comprobante → seña confirmada; métricas separan pedido y seña", async () => {
    await abrir();
    const lines = surtido(10, 0);
    const q = await quoteDirect(db, { lines });
    const r = await createDirectOrder(db, { lines, expectedTotalMinor: q.totalArsMinor, ...contacto, idempotencyKey: key() }, { sessionTokenHash: SES });
    let view = (await customerOrderView(db, r.reference))!;
    expect(transferDue({ ...view, confirmedMinor: 0 })).toBeNull(); // sin confirmar no se pide transferir
    expect((await directMetrics(db)).totals).toEqual({ questions: 0, orders: 1, deposits: 0 });

    await setAgreedAmount(db, r.reference, { agreedMinor: q.totalArsMinor }, actor);
    await setStage(db, r.reference, { stage: "confirmado_tienda", occurredAt: Date.now(), idempotencyKey: key() }, actor);
    view = (await customerOrderView(db, r.reference))!;
    const sena = senaFor(view.agreedMinor, "mayorista", view.agreedUsdMinor)!;
    expect(transferDue({ ...view, confirmedMinor: 0 })).toEqual({ kind: "sena", amountMinor: sena });

    await confirmPayment(db, r.reference, { kind: "sena", amountMinor: sena, method: "transferencia", paidAt: Date.now(), idempotencyKey: key() }, actor);
    view = (await customerOrderView(db, r.reference))!;
    expect(view.payments).toHaveLength(1);
    expect(transferDue({ ...view, confirmedMinor: sena })).toBeNull();
    const m = await directMetrics(db);
    expect(m.totals).toEqual({ questions: 0, orders: 1, deposits: 1 });
    expect(m.campaigns[0]).toMatchObject({ label: "instagram · reel · reposicion", orders: 1, deposits: 1, depositedMinor: sena });
  });

  it("tres modalidades de entrega solo por selección (sin dirección); la localidad o zona es opcional", async () => {
    await abrir();
    const lines = surtido(3, 0);
    const q = await quoteDirect(db, { lines });
    const base = { lines, expectedTotalMinor: q.totalArsMinor, contactName: "Lucía Fernández", contactPhone: "11 2345 6789" };
    expect((await err(createDirectOrder(db, { ...base, delivery: { method: "moto" }, idempotencyKey: key() }, { sessionTokenHash: SES }))).code).toBe("invalid_input");
    expect((await err(createDirectOrder(db, { ...base, idempotencyKey: key() }, { sessionTokenHash: SES }))).code).toBe("invalid_input");
    const refs: Record<string, string> = {};
    for (const delivery of [{ method: "envio" }, { method: "retiro" }, { method: "encuentro", area: "Caballito" }]) {
      const r = await createDirectOrder(db, { ...base, delivery, idempotencyKey: key() }, { sessionTokenHash: SES });
      refs[delivery.method] = r.reference;
      const [inq] = await db.select().from(inquiries).where(eq(inquiries.id, r.reference));
      expect(inq.deliveryMethod).toBe(delivery.method);
    }
    const text = async (ref: string) => { const [i] = await db.select().from(inquiries).where(eq(inquiries.id, ref)); const [t] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, ref)); return describeDirectDelivery(JSON.parse(i.deliveryJson), t.shippingCostMinor); };
    expect(await text(refs.envio)).toBe("Envío a domicilio: la dirección se coordina por WhatsApp. Costo de envío: pendiente de confirmación.");
    expect(await text(refs.retiro)).toMatch(/^Retiro en .*a coordinar por WhatsApp/);
    expect(await text(refs.encuentro)).toBe("Punto de encuentro en CABA (zona: Caballito). Lugar y horario exactos a coordinar por WhatsApp.");
    // El dueño cotiza el envío: el cliente lo ve; solo vale para pedidos con envío.
    await setDirectShippingCost(db, refs.envio, { shippingCostMinor: 1_250_000 }, actor);
    expect(await text(refs.envio)).toMatch(/Costo de envío: \$\s?12\.500\.$/);
    expect((await err(setDirectShippingCost(db, refs.retiro, { shippingCostMinor: 100 }, actor))).code).toBe("order_rule");
    const orderAmount = q.totalArsMinor;
    const shipping = 1_250_000;
    await setAgreedAmount(db, refs.envio, { agreedMinor: orderAmount }, actor);
    const billing = async () => summarizeProfitRows((await profitReport(db)).rows.filter(row => row.channel === "mayorista")).totals;
    expect(await billing()).toMatchObject({ billedMinor: orderAmount + shipping, collectedMinor: 0, outstandingMinor: orderAmount + shipping });
    await confirmPayment(db, refs.envio, { kind: "saldo", method: "transferencia", amountMinor: orderAmount, paidAt: Date.now(), idempotencyKey: key() }, actor);
    expect(await billing()).toMatchObject({ billedMinor: orderAmount + shipping, collectedMinor: orderAmount, outstandingMinor: shipping });
    const view = (await customerOrderView(db, refs.envio))!;
    expect(view.paymentStatus).toBe("parcial");
    expect(transferDue({ ...view, stage: "recibido_argentina", confirmedMinor: orderAmount })).toEqual({ kind: "resto", amountMinor: shipping });
    await setDirectShippingCost(db, refs.envio, { shippingCostMinor: null }, actor);
    expect((await customerOrderView(db, refs.envio))?.paymentStatus).toBe("parcial");
    await setDirectShippingCost(db, refs.envio, { shippingCostMinor: shipping }, actor);
    await confirmPayment(db, refs.envio, { kind: "saldo", method: "transferencia", amountMinor: shipping, paidAt: Date.now(), idempotencyKey: key() }, actor);
    expect(await billing()).toMatchObject({ billedMinor: orderAmount + shipping, collectedMinor: orderAmount + shipping, outstandingMinor: 0 });
    expect((await customerOrderView(db, refs.envio))?.paymentStatus).toBe("completo");
    // Pedidos anteriores (con dirección o zona) se siguen leyendo.
    expect(describeDirectDelivery({ method: "envio", zone: "interior", street: "Corrientes", number: "1", locality: "Rosario", province: "Santa Fe", postalCode: "2000" })).toMatch(/^Fuera de Buenos Aires\. Envío a Corrientes 1/);
  });

  it("la solicitud queda en revisión y al aprobar se habilita la seña del 10% y el comprobante", async () => {
    await abrir();
    const lines = surtido(6, 0);
    const q = await quoteDirect(db, { lines });
    const r = await createDirectOrder(db, { lines, expectedTotalMinor: q.totalArsMinor, expectedTotalUsdMinor: q.totalUsdMinor, ...contacto, idempotencyKey: key() }, { sessionTokenHash: SES });
    const [track] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, r.reference));
    expect(track).toMatchObject({ agreedMinor: null, stage: "solicitud_recibida" });
    let view = (await customerOrderView(db, r.reference))!;
    expect(transferDue({ ...view, confirmedMinor: 0 })).toBeNull(); // todavía no se pide transferir
    const filter = { kind: "mayorista", search: r.reference };
    expect(await listOrders(db, filter)).toEqual([]);
    expect(await listOrders(db, { ...filter, review: "pending" })).toMatchObject([{ reference: r.reference }]);
    // En la lista principal va como «Sin aprobar»: sin importe acordado, así que no suma en ningún total.
    expect(await listOrders(db, { ...filter, review: "unapproved" })).toMatchObject([{ reference: r.reference, awaitingWhatsapp: false, agreedMinor: null, agreedUsdMinor: null, confirmedMinor: 0, cancelled: false }]);
    expect(await listOrders(db, { ...filter, search: "nadie con este nombre", review: "unapproved" })).toEqual([]);
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
    const receipt = { inquiryId: r.reference, viewer: { kind: "invitado" as const }, file: pdf, originalName: "comprobante.pdf" };
    expect((await err(uploadReceipt(db, new LocalReceiptStore(), receipt))).code).toBe("order_rule");

    await setAgreedAmount(db, r.reference, { agreedMinor: q.totalArsMinor }, actor, Date.now(), true);
    expect(await listOrders(db, { ...filter, review: "pending" })).toEqual([]);
    expect(await listOrders(db, { ...filter, review: "unapproved" })).toEqual([]);
    expect(await listOrders(db, filter)).toMatchObject([{ reference: r.reference, stage: "confirmado_tienda", confirmedMinor: 0 }]);
    expect((await err(cancelOrder(db, r.reference, { reason: "Sin disponibilidad", idempotencyKey: key() }, actor, Date.now(), true))).code).toBe("order_rule");
    view = (await customerOrderView(db, r.reference))!;
    const sena = senaFor(q.totalArsMinor, "mayorista")!;
    expect(transferDue({ ...view, confirmedMinor: 0 })).toEqual({ kind: "sena", amountMinor: sena });
    const up = await uploadReceipt(db, new LocalReceiptStore(), receipt);
    view = (await customerOrderView(db, r.reference))!;
    expect(view.paymentStatus).toBe("comprobante_en_revision");
    await confirmPayment(db, r.reference, { kind: "sena", amountMinor: sena, method: "transferencia", paidAt: Date.now(), receiptId: up.id, idempotencyKey: key() }, actor);
    const [rc] = await db.select().from(paymentReceipts).where(eq(paymentReceipts.id, up.id));
    expect(rc.status).toBe("aceptado");
  });

  it("separa el borrador hasta recibir WhatsApp y vincula un cliente habitual por nombre y teléfono", async () => {
    await abrir();
    const profile = await saveCustomer(db, { customer: { name: "Lucía Fernández", phone: "+54 9 11 3456-7890" } }, actor.email);
    const lines = surtido(3, 0);
    const q = await quoteDirect(db, { lines });
    async function draft(contactName: string, contactPhone: string, customerType: "habitual" | "primero") {
      return createDirectOrder(db, { lines, expectedTotalMinor: q.totalArsMinor, ...contacto, contactName, contactPhone, customerType, idempotencyKey: key() }, { sessionTokenHash: SES });
    }
    async function order(reference: string) {
      const [row] = await db.select().from(inquiries).where(eq(inquiries.id, reference));
      return row;
    }

    const { reference } = await draft("Lucia Fernandez", "11 3456 7890", "habitual");
    const filter = { kind: "mayorista", search: reference };
    expect(await listOrders(db, filter)).toEqual([]);
    expect(await listOrders(db, { ...filter, review: "pending" })).toEqual([]);
    expect(await listOrders(db, { ...filter, review: "whatsapp" })).toMatchObject([{ reference }]);
    expect(await listOrders(db, { ...filter, review: "unapproved" })).toMatchObject([{ reference, awaitingWhatsapp: true }]);
    expect((await order(reference)).customerId).toBeNull();
    expect((await err(setAgreedAmount(db, reference, { agreedMinor: q.totalArsMinor }, actor, Date.now(), true))).code).toBe("order_rule");

    await confirmWholesaleWhatsapp(db, reference, actor);
    expect(await confirmWholesaleWhatsapp(db, reference, actor)).toEqual({ changed: false });
    expect(await listOrders(db, { ...filter, review: "pending" })).toMatchObject([{ reference }]);
    expect((await order(reference)).customerId).toBe(profile?.id);
    await setAgreedAmount(db, reference, { agreedMinor: q.totalArsMinor }, actor, Date.now(), true);
    expect(await listOrders(db, filter)).toMatchObject([{ reference }]);

    const wrong = await draft("Otra Persona", "11 3456 7890", "habitual");
    await confirmWholesaleWhatsapp(db, wrong.reference, actor);
    expect((await order(wrong.reference)).customerId).toBeNull();
    expect(await listCustomers(db)).toHaveLength(1);

    const first = await draft("Juan Perez", "11 4567 8901", "primero");
    const second = await draft("Juan Pérez", "+54 9 11 4567 8901", "primero");
    expect(await listCustomers(db)).toHaveLength(1);
    await Promise.all([confirmWholesaleWhatsapp(db, first.reference, actor), confirmWholesaleWhatsapp(db, second.reference, actor)]);
    expect((await order(first.reference)).customerId).toBe((await order(second.reference)).customerId);
    expect(await listCustomers(db)).toHaveLength(2);
  });

  it("una solicitud rechazada queda en su bandeja y no se puede aprobar", async () => {
    await abrir();
    const lines = surtido(3, 0);
    const q = await quoteDirect(db, { lines });
    const { reference } = await createDirectOrder(db, { lines, expectedTotalMinor: q.totalArsMinor, ...contacto, idempotencyKey: key() }, { sessionTokenHash: SES });
    const filter = { kind: "mayorista", search: reference };
    await cancelOrder(db, reference, { reason: "Sin disponibilidad", idempotencyKey: key() }, actor, Date.now(), true);
    expect(await listOrders(db, { ...filter, review: "pending" })).toEqual([]);
    expect(await listOrders(db, { ...filter, review: "rejected" })).toMatchObject([{ reference, cancelled: true }]);
    expect(await listOrders(db, { ...filter, review: "unapproved" })).toEqual([]);
    expect(await listOrders(db, filter)).toEqual([]);
    expect((await err(setAgreedAmount(db, reference, { agreedMinor: q.totalArsMinor }, actor, Date.now(), true))).code).toBe("order_rule");
    const view = (await customerOrderView(db, reference))!;
    expect(transferDue({ ...view, confirmedMinor: 0 })).toBeNull();
  });

  it("avisa al dueño por correo (una sola vez) y arma el resumen para WhatsApp con los importes guardados", async () => {
    const prev = process.env.ADMIN_EMAIL;
    process.env.ADMIN_EMAIL = "dueno@example.com";
    try {
      await abrir();
      const lines = surtido(6, 0);
      const q = await quoteDirect(db, { lines });
      const body = { lines, expectedTotalMinor: q.totalArsMinor, ...contacto, idempotencyKey: key() };
      const r = await createDirectOrder(db, body, { sessionTokenHash: SES });
      await createDirectOrder(db, body, { sessionTokenHash: SES }); // reintento: mismo pedido, sin segundo aviso
      const avisos = await db.select().from(notificationOutbox).where(eq(notificationOutbox.inquiryId, r.reference));
      expect(avisos).toHaveLength(1);
      expect(avisos[0]).toMatchObject({ toEmail: "dueno@example.com", event: "pedido_mayorista_directo", status: "pendiente" });
      expect(avisos[0].subject).toContain(r.reference);
      expect(avisos[0].link).toMatch(new RegExp(`/admin/pedidos/${r.reference}$`));
      const text = await directOrderWhatsappText(db, r.reference);
      expect(text).toContain(`*${r.reference}*`);
      expect(text).toContain("6 × ");
      expect(text).toContain("*Total estimado: USD 420,00*");
      expect(text).toContain("Seña del 10%");
      expect(text).toContain("Entrega: Envío a domicilio (Ramos Mejía)");
    } finally {
      if (prev === undefined) delete process.env.ADMIN_EMAIL; else process.env.ADMIN_EMAIL = prev;
    }
  });

  it("sin ADMIN_EMAIL el pedido se guarda igual y no encola avisos", async () => {
    const prev = process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_EMAIL;
    try {
      await abrir();
      const lines = surtido(3, 0);
      const q = await quoteDirect(db, { lines });
      const r = await createDirectOrder(db, { lines, expectedTotalMinor: q.totalArsMinor, ...contacto, idempotencyKey: key() }, { sessionTokenHash: SES });
      expect(r.reference).toBeTruthy();
      expect(await db.select().from(notificationOutbox)).toHaveLength(0);
    } finally {
      if (prev !== undefined) process.env.ADMIN_EMAIL = prev;
    }
  });
});

describe("consulta invitada", () => {
  it("se envía sin mínimo, adjunta el surtido y queda atribuida", async () => {
    await abrir();
    const r = await createDirectQuestion(db, { lines: surtido(1, 0), contactName: "Lucía", contactPhone: "+54 9 11 2345 6789", question: "¿Tienen stock para fin de mes?", utm: { source: "instagram", medium: "story" }, idempotencyKey: key() }, { sessionTokenHash: SES });
    const [inq] = await db.select().from(inquiries).where(eq(inquiries.id, r.reference));
    expect(inq).toMatchObject({ orderKind: "mayorista", status: "consulta_mayorista", userId: null });
    expect(inq.message).toMatch(/fin de mes/);
    expect(await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, r.reference))).toHaveLength(1);
    expect(await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, r.reference))).toHaveLength(0); // una consulta no abre seguimiento
    expect((await directMetrics(db)).totals).toEqual({ questions: 1, orders: 0, deposits: 0 });
  });

  it("con el catálogo cerrado igual acepta la pregunta, sin surtido; los UTM con datos personales se descartan", async () => {
    const r = await createDirectQuestion(db, { lines: surtido(2, 0), contactName: "Lucía", contactPhone: "1123456789", question: "Hola, ¿cuándo abren?", utm: { source: "ana@example.com", campaign: "1123456789" }, idempotencyKey: key() }, { sessionTokenHash: SES });
    expect(await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, r.reference))).toHaveLength(0);
    const [attr] = await db.select().from(inquiryAttributions).where(eq(inquiryAttributions.inquiryId, r.reference));
    expect(attr).toMatchObject({ utmSource: null, utmCampaign: null });
  });

  it("exige WhatsApp válido", async () => {
    expect((await err(createDirectQuestion(db, { contactName: "Lucía", contactPhone: "123", question: "Hola", idempotencyKey: key() }, { sessionTokenHash: SES }))).code).toBe("invalid_input");
  });
});

describe("Contador del menú «Mayorista»", () => {
  it("cuenta las mismas solicitudes que «Solicitud de pedido» (por aprobar y esperando WhatsApp)", async () => {
    await abrir();
    expect((await countWholesaleRequests(db)).total).toBe(0);
    const q = await quoteDirect(db, { lines: surtido(6, 0) });
    await createDirectOrder(db, { lines: surtido(6, 0), expectedTotalMinor: q.totalArsMinor, expectedTotalUsdMinor: q.totalUsdMinor, ...contacto, idempotencyKey: key() }, { sessionTokenHash: SES });
    const count = await countWholesaleRequests(db);
    const pending = await listOrders(db, { kind: "mayorista", review: "pending" });
    const whatsapp = await listOrders(db, { kind: "mayorista", review: "whatsapp" });
    expect(count.total).toBe(1);
    expect([count.pending, count.whatsapp]).toEqual([pending.length, whatsapp.length]);
    expect(await listOrders(db, { kind: "mayorista", review: "unapproved" })).toHaveLength(count.total); // el contador coincide con las filas «Sin aprobar»
  });
});
