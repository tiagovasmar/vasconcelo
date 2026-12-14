import { eq } from "drizzle-orm";
import { createHash } from "node:crypto";
import type { Db } from "@/db/client";
import { adminSettings, shipments } from "@/db/schema";

const carriers: Record<string, string> = { fedex: "fedex", "fed ex": "fedex", ups: "ups", usps: "usps", dhl: "dhl_express", "dhl express": "dhl_express" };
const labels = new Map(Object.entries({
  PRE_TRANSIT: "Preimposición", TRANSIT: "En tránsito", DELIVERED: "Entregado por el transportista",
  RETURNED: "Devuelto", FAILURE: "Incidencia", UNKNOWN: "Sin novedades",
}));

export function parseCarrierStatus(data: { tracking_status?: { status?: string } | null; eta?: string | null }) {
  const status = data.tracking_status?.status ?? "";
  const eta = typeof data.eta === "string" && /^\d{4}-\d{2}-\d{2}/.test(data.eta) && Number.isFinite(Date.parse(data.eta)) &&
    ["PRE_TRANSIT", "TRANSIT"].includes(status) ? data.eta.slice(0, 10) : null;
  return { label: labels.get(status) ?? "Sin novedades", eta };
}

// Consultas solo para guías guardadas y con el proveedor habilitado explícitamente.
export async function carrierStatus(db: Db, id: string, email: string) {
  const token = process.env.SHIPPO_API_TOKEN;
  if (!token || process.env.SHIPPO_TRACKING_ENABLED !== "true") return { unavailable: "disabled" };
  const [s] = await db.select().from(shipments).where(eq(shipments.id, id));
  const carrier = carriers[s?.carrier?.trim().toLowerCase() ?? ""];
  const number = s?.trackingNumber;
  if (typeof carrier !== "string" || !number || !/^[A-Za-z0-9-]{4,60}$/.test(number)) return { unavailable: "unsupported" };
  const key = "carrier_status:" + createHash("sha256").update(carrier + ":" + number).digest("hex");
  const [cached] = await db.select().from(adminSettings).where(eq(adminSettings.key, key));
  if (cached && Date.now() - cached.updatedAt < 30 * 60_000) return JSON.parse(cached.value);
  try {
    const response = await fetch(`https://api.goshippo.com/tracks/${carrier}/${number}`, {
      headers: { Authorization: "ShippoToken " + token }, signal: AbortSignal.timeout(6000), cache: "no-store", redirect: "error",
    });
    if (!response.ok) return { unavailable: "error" };
    const result = parseCarrierStatus(await response.json());
    const values = { value: JSON.stringify(result), updatedAt: Date.now(), updatedByEmail: email };
    await db.insert(adminSettings).values({ key, ...values }).onConflictDoUpdate({ target: adminSettings.key, set: values });
    return result;
  } catch { return { unavailable: "error" }; }
}
