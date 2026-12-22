import sharp from "sharp";
import { describeTarget, isLocalTarget, scriptDb, scriptUrl } from "./lib/env";
import { registerManualExpense } from "../src/features/contabilidad/ledger";
import { simulatedReader } from "../src/features/contabilidad/lector-ia";
import { readFileWithAi } from "../src/features/contabilidad/lectura-ia";
import { createCard, createCycle, uploadCycleFile } from "../src/features/contabilidad/tarjetas";

/**
 * Escenario FICTICIO de la lectura con IA para la vista local descartable: una tarjeta, un ciclo, un gasto ya cargado,
 * una captura de proveedores leída con el lector simulado. Con IA real solo prepara el ciclo vacío.
 * No llama a ningún proveedor. Se niega a correr fuera de una base local descartable.
 */
async function main() {
  const url = scriptUrl();
  if (!isLocalTarget(url) || new URL(url).port === "54400" || process.env.ENTORNO_LOCAL !== "1" || process.env.ENTORNO_DESCARTABLE !== "1") { console.error(`Rechazado: ${describeTarget(url)} no es una base local descartable.`); process.exit(1); }
  const db = scriptDb();
  const email = process.env.ADMIN_EMAIL || "dueno.preview@example.com";
  const { cardId } = await createCard(db, { alias: "Visa negocio (ficticia)", last4: "0000" });
  const { cycleId } = await createCycle(db, { idempotencyKey: "escenario-ia-ciclo-diciembre", cardId, startsOn: "2026-11-26", endsOn: "2026-12-25" }, email);
  // El lector real debe iniciar sin comprobantes ni cargos ficticios.
  if (process.env.PREVIEW_IA_REAL === "1") {
    console.log(`Ciclo de prueba vacío: /admin/contabilidad/tarjetas/${cycleId}`);
    await db.$client.end({ timeout: 5 });
    return;
  }
  await registerManualExpense(db, { idempotencyKey: "escenario-ia-gasto-meta", spentAt: Date.parse("2026-11-26T12:00:00-03:00"), amountMinor: 5_200_000, description: "Publicidad Meta (cargado a mano)", category: "publicidad", accountId: "tarjeta-credito-ars" }, email).catch(() => undefined);

  const lines = ["RESUMEN FICTICIO — VISA ·0000", "26/11 TAOBAO *DEMO ............ 98.500,00", "26/11 ALIBABA *DEMO ........... 24.200,00", "26/11 PAYPAL *DEMO ............ 7.800,00"];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="360"><rect width="100%" height="100%" fill="#fff"/>${lines.map((l, i) => `<text x="30" y="${50 + i * 50}" font-family="monospace" font-size="${i ? 24 : 28}" fill="#111">${l}</text>`).join("")}</svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  const { fileId } = await uploadCycleFile(db, cycleId, new File([new Uint8Array(png)], "demo-proveedores.png", { type: "image/png" }));
  await readFileWithAi(db, { cycleId, fileId }, email, simulatedReader());
  console.log(`Escenario de lectura con IA listo: /admin/contabilidad/tarjetas/${cycleId}`);
  await db.$client.end({ timeout: 5 });
}
main().catch((e) => { console.error(e); process.exit(1); });
