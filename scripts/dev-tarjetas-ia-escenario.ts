import sharp from "sharp";
import { describeTarget, isLocalTarget, scriptDb, scriptUrl } from "./lib/env";
import { registerManualExpense } from "../src/features/contabilidad/ledger";
import { simulatedReader } from "../src/features/contabilidad/lector-ia";
import { readFileWithAi } from "../src/features/contabilidad/lectura-ia";
import { createCard, createCycle, uploadCycleFile } from "../src/features/contabilidad/tarjetas";

/**
 * Escenario FICTICIO de la lectura con IA para la vista local descartable: una tarjeta, un ciclo, un gasto ya cargado,
 * una captura inventada del resumen (dibujada acá) ya leída con el lector SIMULADO y un PDF sin leer.
 * No llama a ningún proveedor. Se niega a correr fuera de una base local descartable.
 */
async function main() {
  const url = scriptUrl();
  if (!isLocalTarget(url) || new URL(url).port === "54400" || process.env.ENTORNO_LOCAL !== "1" || process.env.ENTORNO_DESCARTABLE !== "1") { console.error(`Rechazado: ${describeTarget(url)} no es una base local descartable.`); process.exit(1); }
  const db = scriptDb();
  const email = process.env.ADMIN_EMAIL || "dueno.preview@example.com";
  const { cardId } = await createCard(db, { alias: "Visa negocio (ficticia)", last4: "0000" });
  const { cycleId } = await createCycle(db, { idempotencyKey: "escenario-ia-ciclo-diciembre", cardId, startsOn: "2026-11-26", endsOn: "2026-12-25" }, email);
  await registerManualExpense(db, { idempotencyKey: "escenario-ia-gasto-meta", spentAt: Date.parse("2026-11-26T12:00:00-03:00"), amountMinor: 5_200_000, description: "Publicidad Meta (cargado a mano)", category: "publicidad", accountId: "tarjeta-credito-ars" }, email).catch(() => undefined);

  const lines = ["RESUMEN FICTICIO — VISA ·0000", "26/11 FACEBK *ADS 4KJ8 ............ 52.000,00", "26/11 MERPAGO*IMPRENTA C.02/03 ..... 18.500,00", "25/12 SUPERMERCADO DEL BARRIO ...... 31.270,40", "25/12 SHOPIFY* APP ............ USD 29,00", "25/12 PERCEPCION IVA RG 4240 ........ ████"];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="360"><rect width="100%" height="100%" fill="#fff"/>${lines.map((l, i) => `<text x="30" y="${50 + i * 50}" font-family="monospace" font-size="${i ? 24 : 28}" fill="#111">${l}</text>`).join("")}</svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  const { fileId } = await uploadCycleFile(db, cycleId, new File([new Uint8Array(png)], "resumen-diciembre-ficticio.png", { type: "image/png" }));
  await uploadCycleFile(db, cycleId, new File([Buffer.from("%PDF-1.4\n% comprobante ficticio\n")], "comprobante-correo-ficticio.pdf", { type: "application/pdf" }));
  await readFileWithAi(db, { cycleId, fileId }, email, simulatedReader());
  console.log(`Escenario de lectura con IA listo: /admin/contabilidad/tarjetas/${cycleId}`);
  await db.$client.end({ timeout: 5 });
}
main().catch((e) => { console.error(e); process.exit(1); });
