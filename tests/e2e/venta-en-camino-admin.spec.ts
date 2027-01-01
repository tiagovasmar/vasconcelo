import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { go, setProduct, testDb } from "./helpers";

// Pedido del dueño (26/12/2026): anotar desde «Registrar venta» un sellado sin stock que viene en camino.
const ORIGIN = "http://localhost:3103";
const OWNER = "dueno-e2e@example.com";
const PASSWORD = "contraseña-segura-123";
const CAJA = "storm-caja";

test("anota la venta de una caja en camino desde el celular sin tocar el stock", async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `10.56.${Math.floor(Math.random() * 250)}.24` });
  const headers = { Origin: ORIGIN };
  const up = await page.request.post(`${ORIGIN}/api/auth/sign-up/email`, { headers, data: { name: "Dueño Tienda", email: OWNER, password: PASSWORD, callbackURL: "/cuenta/verificado" } });
  if (up.ok()) {
    await page.request.post(`${ORIGIN}/api/auth/send-verification-email`, { headers, data: { email: OWNER, callbackURL: "/cuenta/verificado" } });
    const dir = path.resolve(`.local/data/e2e-${process.env.E2E_STAMP}-admin-mail`);
    let link = "";
    await expect.poll(() => {
      const mails = fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as { to: string; link: string }) : [];
      link = mails.find((m) => m.to === OWNER)?.link ?? "";
      return link;
    }).not.toBe("");
    await go(page, link);
  } else {
    expect((await page.request.post(`${ORIGIN}/api/auth/sign-in/email`, { headers, data: { email: OWNER, password: PASSWORD } })).ok()).toBe(true);
  }
  await setProduct(page, ORIGIN, "admin", CAJA, { usdMinor: 10000, rate: "1500", stock: 0 });
  const post = async (data: object) => {
    const res = await page.request.post(`${ORIGIN}/api/admin/compras`, { headers, data });
    expect(res.ok(), await res.text()).toBe(true);
    return res.json();
  };
  const key = () => crypto.randomUUID().replace(/-/g, "");
  const { id } = await post({ action: "create", supplier: "Agente (prueba)", reference: "EN-CAMINO", purchasedAt: Date.now() - 86_400_000, currency: "RMB", rateToArs10k: 2_000_000, rmbPerUsd10k: 72_000, usdToArs10k: 14_400_000,
    items: [{ productId: CAJA, quantity: 2, unitPriceOriginalMinor: 50_000 }], expenses: [], idempotencyKey: key() });
  await page.setViewportSize({ width: 390, height: 844 });

  // Sin destino a stock propio todavía no se ofrece: podría ser para un mayorista.
  await go(page, `${ORIGIN}/admin/ventas`);
  await page.getByLabel("Buscar producto").fill(CAJA);
  await expect(page.getByTestId(`agregar-venta-${CAJA}`)).not.toContainText("en camino");

  const sql = testDb("admin");
  const ownItem = (await sql`select id from cost_purchase_items where purchase_id = ${id}`.finally(() => sql.end()))[0].id as number;
  await post({ action: "stock_source", itemId: ownItem, productId: CAJA, shipmentId: null, expected: 0, free: 2, target: 2 });

  await go(page, `${ORIGIN}/admin/ventas`);
  await page.getByLabel("Buscar producto").fill(CAJA);
  await expect(page.getByTestId(`agregar-venta-${CAJA}`)).toContainText("2 en camino");
  await page.getByTestId(`agregar-venta-${CAJA}`).click();
  await expect(page.getByTestId(`venta-origen-${CAJA}`)).toContainText("Viene en camino");
  await page.locator(`#precio-${CAJA}`).fill("150000");
  await page.getByTestId(`venta-cantidad-${CAJA}`).fill("3");
  await expect(page.getByText("Hay 2 en camino.")).toBeVisible();
  await page.getByTestId(`venta-cantidad-${CAJA}`).fill("1");
  await page.getByLabel("Cliente o contacto").fill("Cliente de prueba");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByTestId("form-venta").screenshot({ path: test.info().outputPath("venta-en-camino.png") });
  await page.getByTestId("revisar-venta").click();
  await expect(page.getByTestId("venta-registrada")).toContainText("Venta en camino anotada");
  await expect(page.locator("#entregas")).toContainText("Cliente de prueba");

  await page.getByTestId("nueva-venta").click();
  await page.getByLabel("Buscar producto").fill(CAJA);
  await expect(page.getByTestId(`agregar-venta-${CAJA}`)).toContainText("stock 0");
  await expect(page.getByTestId(`agregar-venta-${CAJA}`)).toContainText("1 en camino");

  // Pedido del dueño (31/12/2026): en la misma venta, uno que viene en camino y otro que ya está en stock.
  const SOBRE = "storm-sobre";
  await setProduct(page, ORIGIN, "admin", SOBRE, { usdMinor: 1000, rate: "1500", stock: 1 });
  await go(page, `${ORIGIN}/admin/ventas`);
  for (const id of [CAJA, SOBRE]) { await page.getByLabel("Buscar producto").fill(id); await page.getByTestId(`agregar-venta-${id}`).click(); await page.locator(`#precio-${id}`).fill("20000"); }
  await expect(page.getByTestId(`venta-origen-${CAJA}`)).toContainText("Viene en camino");
  await expect(page.getByTestId(`venta-origen-${SOBRE}`)).toContainText("Sale de tu stock");
  await expect(page.getByRole("button", { name: "De mi stock" })).toHaveCount(0);
  await page.getByLabel("Cliente o contacto").fill("Cliente mixto");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByTestId("form-venta").screenshot({ path: test.info().outputPath("venta-mixta.png") });
  await page.getByTestId("revisar-venta").click();
  await expect(page.getByTestId("venta-registrada")).toContainText("Lo de tu stock ya se descontó");
  await page.getByTestId("nueva-venta").click();
  await page.getByLabel("Buscar producto").fill(SOBRE);
  await expect(page.getByTestId(`agregar-venta-${SOBRE}`)).toContainText("stock 0");

  // 01/01/2027: sin elegir nada, primero sale del stock (venta común) y lo que falta viene en camino.
  const { id: otra } = await post({ action: "create", supplier: "Agente (prueba)", reference: "EN-CAMINO-2", purchasedAt: Date.now() - 86_400_000, currency: "RMB", rateToArs10k: 2_000_000, rmbPerUsd10k: 72_000, usdToArs10k: 14_400_000,
    items: [{ productId: CAJA, quantity: 2, unitPriceOriginalMinor: 50_000 }], expenses: [], idempotencyKey: key() });
  const db = testDb("admin");
  const item = (await db`select id from cost_purchase_items where purchase_id = ${otra}`.finally(() => db.end()))[0].id as number;
  await post({ action: "stock_source", itemId: item, productId: CAJA, shipmentId: null, expected: 0, free: 2, target: 2 });
  await setProduct(page, ORIGIN, "admin", CAJA, { usdMinor: 10000, rate: "1500", stock: 1 });
  await go(page, `${ORIGIN}/admin/ventas`);
  await page.getByLabel("Buscar producto").fill(CAJA);
  await page.getByTestId(`agregar-venta-${CAJA}`).click();
  const source = page.getByTestId(`venta-origen-${CAJA}`);
  await expect(source).toContainText("Sale de tu stock");
  await expect(page.getByRole("button", { name: "Total final" })).toBeVisible();
  await page.getByTestId(`venta-cantidad-${CAJA}`).fill("2");
  await expect(source).toContainText("1 de tu stock y 1 en camino");
  await page.getByTestId(`venta-cantidad-${CAJA}`).fill("1");
  await source.getByRole("button", { name: "Viene en camino" }).click();
  await expect(page.getByTestId("form-venta")).toContainText("no tocan tu stock");
  await source.getByRole("button", { name: "Ya la tengo" }).click();
  await page.getByTestId(`venta-cantidad-${CAJA}`).fill("2");
  await page.locator(`#precio-${CAJA}`).fill("20000");
  await page.getByLabel("Cliente o contacto").fill("Cliente dos lados");
  await page.getByTestId("form-venta").screenshot({ path: test.info().outputPath("venta-dos-lados.png") });
  await page.getByTestId("revisar-venta").click();
  await expect(page.getByTestId("venta-registrada")).toContainText("Lo de tu stock ya se descontó");
});
