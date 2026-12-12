import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { type Db } from "@/db/client";
import { inquiries } from "@/db/schema";
import { publishTiers, saveRules, saveTier } from "@/features/mayorista/precios";
import { quoteDirect } from "@/features/mayorista/directo";
import { setManualRate, setMode } from "@/features/fx/service";
import { saveWholesaleWhatsapp } from "@/features/mayorista/whatsapp";
import { hashToken } from "@/features/inquiries/service";
import { openTestDb } from "./helpers/pg";

/**
 * Urgencia del dueño (12/12/2026): una pestaña abierta antes del 06/12 manda el formulario viejo SIN «¿Ya compraste?» y el servidor lo rechazaba
 * («Elegí si es tu primer pedido…»), así que esos mayoristas no podían pedir. Ahora se acepta. PostgreSQL descartable y datos ficticios.
 */
const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => state.db }));
vi.mock("@/server/guest-session", () => ({ guestSession: async () => ({ sessionTokenHash: hashToken("sesion-de-prueba-0123456789"), attach: (r: Response) => r }) }));
vi.mock("@/features/meta/server", () => ({ captureMetaAttribution: async () => undefined }));
import { POST } from "@/app/api/mayorista-directo/pedido/route";

const actor = { id: "admin-1", email: "dueno@example.com" };
let db: Db;
let n = 0;
const key = () => `formulario-viejo-${String(++n).padStart(10, "0")}`;
const lines = [{ productId: "storm-caja", quantity: 3 }];

beforeEach(async () => {
  db = await openTestDb({ max: 4 });
  state.db = db;
  await setManualRate(db, 1500, actor, "prueba");
  await setMode(db, "manual", actor);
  await saveTier(db, { productId: "storm-caja", minQty: 1, unitPriceUsdMinor: 10000 }, actor);
  await publishTiers(db, "storm-caja", actor);
  await saveRules(db, { minBoxes: 3, minUnits: null, minAmountMinor: null, combine: "pedido", delayText: "Dato de prueba", delayFrom: "la confirmación", refundPeriod: "Ficticio", cancellationPolicy: "Ficticia", open: true }, actor);
  await saveWholesaleWhatsapp(db, "+54 9 11 0000-0000", actor.email);
});

async function send(extra: Record<string, unknown>) {
  const q = await quoteDirect(db, { lines });
  const body = { lines, expectedTotalMinor: q.totalArsMinor, expectedTotalUsdMinor: q.totalUsdMinor, contactName: "Persona de Prueba", contactPhone: "11 2345 6789", delivery: { method: "encuentro", area: "Caballito" }, note: null, utm: {}, idempotencyKey: key(), ...extra };
  const res = await POST(new Request("http://localhost/api/mayorista-directo/pedido", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `10.0.0.${n}` }, body: JSON.stringify(body) }));
  return { status: res.status, data: await res.json() as { reference?: string; whatsappUrl?: string; error?: { message: string } } };
}

describe("pedido mayorista directo desde el formulario viejo", () => {
  it("sin «¿Ya compraste?» el pedido se guarda y devuelve el enlace de WhatsApp", async () => {
    const r = await send({});
    expect(r.status).toBe(201);
    expect(r.data.reference).toBeTruthy();
    expect(r.data.whatsappUrl).toContain("wa.me/5491100000000");
    expect(await db.select().from(inquiries).where(eq(inquiries.id, r.data.reference!))).toHaveLength(1);
  });
  it("vacío también se acepta; el formulario nuevo sigue igual; un valor inventado se rechaza", async () => {
    expect((await send({ customerType: "" })).status).toBe(201);
    expect((await send({ customerType: "primero" })).status).toBe(201);
    const bad = await send({ customerType: "cualquiera" });
    expect(bad.status).toBe(400);
  });
});
