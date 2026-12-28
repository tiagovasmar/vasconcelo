import type { Page } from "@playwright/test";
import { createHmac } from "node:crypto";
import postgres from "postgres";

/**
 * Navega y espera a que la página esté lista de verdad: documento cargado y React hidratado (`data-hydrated`),
 * es decir, los botones ya responden. Es una condición observable de la aplicación, no una espera por tiempo.
 */
export async function go(page: Page, url: string) {
  const response = await page.goto(url);
  await page.locator("html[data-hydrated='true']").waitFor();
  // El servidor manda las páginas por partes en bloques ocultos que React acomoda enseguida: hasta entonces un dato puede figurar dos veces.
  await page.waitForFunction(() => !document.querySelector('div[hidden][id^="S:"]'));
  return response;
}

/** Responde el aviso de privacidad: queda fijo abajo y, en el celular, tapa la barra de compra hasta que se elige. */
export async function rejectTracking(page: Page) {
  const notice = page.getByTestId("meta-consent");
  await notice.getByRole("button", { name: "Rechazar", exact: true }).click();
  await notice.waitFor({ state: "detached" });
}

/** Base PROPIA y descartable de un servidor de pruebas (`admin`, `consultas`, `pedidos`…). Nunca apunta a otra parte: usuario, puerto y nombre son los de `pg-test-server`. */
export const testDb = (tag: string) => postgres(`postgres://postgres:postgres@127.0.0.1:${Number(process.env.PG_TEST_PORT || 54398)}/e2e_${tag}`, { max: 1, onnotice: () => undefined });

/**
 * Las páginas públicas quedan guardadas: después de escribir DIRECTO en la base hay que pedir la renovación (el panel lo hace solo).
 * Usa la misma llamada firmada que la tarea diaria.
 */
export async function renovarPaginas(tag: string, origin: string) {
  const at = String(Date.now());
  const firma = createHmac("sha256", `e2e-secret-${process.env.E2E_STAMP}-${tag}-0123456789abcdef0123456789abcdef`).update(`renovar-paginas:${at}`).digest("base64url");
  const res = await fetch(`${origin}/api/paginas/renovar`, { method: "POST", headers: { "x-renovar-at": at, "x-renovar-firma": firma } });
  if (!res.ok) throw new Error(`No se pudieron renovar las páginas: ${res.status}`);
}

/**
 * La tienda tiene los encargos en pausa (`ENCARGOS_ACTIVOS = false`): ya no se pueden crear, pero los que existen se siguen gestionando.
 * Convierte una línea de una consulta de prueba en un encargo histórico, con los mismos valores que guardaba la tienda: sin precio ni cotización.
 */
export async function toHistoricalOrder(tag: string, reference: string, productId: string) {
  const sql = testDb(tag);
  try {
    await sql.begin(async (tx) => {
      const [line] = await tx`select id, line_subtotal_minor from inquiry_lines where inquiry_id = ${reference} and product_id = ${productId}`;
      await tx`update inquiry_lines set fulfillment = 'encargo', unit_price_usd_minor = null, unit_price_minor = 0, line_subtotal_minor = 0, base_currency = null where id = ${line.id}`;
      await tx`update inquiries set subtotal_minor = subtotal_minor - ${line.line_subtotal_minor} where id = ${reference}`;
    });
  } finally { await sql.end(); }
}

/** Deja un producto con precio y stock conocidos ($ = USD × dólar manual), sin depender de lo que otra prueba del mismo servidor haya cambiado. Necesita la sesión del dueño. */
export async function setProduct(page: Page, origin: string, tag: string, id: string, v: { usdMinor: number; rate: string; stock: number }) {
  const sql = testDb(tag);
  const [row] = await sql`select updated_at from product_overrides where product_id = ${id}`.finally(() => sql.end());
  const headers = { Origin: origin };
  const fx = await page.request.post(`${origin}/api/admin/fx`, { data: { action: "manual", rate: v.rate }, headers });
  if (!fx.ok()) throw new Error(`No se pudo fijar la cotización: ${await fx.text()}`);
  const res = await page.request.patch(`${origin}/api/admin/products/${id}`, { data: { priceUsdMinor: v.usdMinor, stock: v.stock, maxPerOrder: null, visible: true, expectedVersion: Number(row?.updated_at ?? 0) }, headers });
  if (!res.ok()) throw new Error(`No se pudo preparar ${id}: ${await res.text()}`);
}
