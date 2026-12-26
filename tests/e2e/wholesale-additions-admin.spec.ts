import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { go } from "./helpers";

const ORIGIN = "http://localhost:3103";
const OWNER = "dueno-e2e@example.com";
const PASSWORD = "contraseña-segura-123";

test("amplía un mayorista y registra varios pagos con fechas y referencias", async ({ page, request }) => {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `10.55.${Math.floor(Math.random() * 250)}.24` });
  const unauth = await request.post(`${ORIGIN}/api/admin/promociones/campanas`, { headers: { Origin: ORIGIN }, data: {} });
  expect([401, 403]).toContain(unauth.status());
  const up = await page.request.post(`${ORIGIN}/api/auth/sign-up/email`, { headers: { Origin: ORIGIN }, data: { name: "Dueño Tienda", email: OWNER, password: PASSWORD, callbackURL: "/cuenta/verificado" } });
  if (up.ok()) {
    await page.request.post(`${ORIGIN}/api/auth/send-verification-email`, { headers: { Origin: ORIGIN }, data: { email: OWNER, callbackURL: "/cuenta/verificado" } });
    const dir = path.resolve(`.local/data/e2e-${process.env.E2E_STAMP}-admin-mail`);
    let link = "";
    await expect.poll(() => { const mails = fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as { to: string; kind: string; link: string }) : []; link = mails.find((m) => m.to === OWNER && m.kind === "verificacion")?.link ?? ""; return link; }).not.toBe("");
    await go(page, link);
  } else {
    const login = await page.request.post(`${ORIGIN}/api/auth/sign-in/email`, { headers: { Origin: ORIGIN }, data: { email: OWNER, password: PASSWORD } });
    expect(login.ok()).toBe(true);
  }

  await go(page, `${ORIGIN}/admin`);
  await expect(page.getByTestId("admin-centro-operaciones")).toBeVisible();
  const navigation = page.getByRole("navigation", { name: "Panel del dueño" });
  const sections = navigation.locator("ul").first().locator("> li > div > a");
  await expect(sections).toHaveText(["Inicio", "Ventas", "Mayorista", "Compras", "Productos", "Clientes", "Cobros", "Contabilidad", "Promociones", "Marketing", "Configuración"]);
  await page.setViewportSize({ width: 390, height: 844 });
  // En el celular las secciones se abren desde el botón «Menú».
  const menu = page.getByRole("dialog", { name: "Menú del panel" });
  const openSection = async (name: string) => {
    await page.getByRole("button", { name: /^Menú/ }).click();
    await menu.getByRole("link", { name, exact: true }).first().click();
    await expect(menu).toHaveCount(0);
  };
  const activeSection = (name: string) => expect(page.locator("dialog.panel-menu a[aria-current='true']")).toHaveText(name);
  await openSection("Productos");
  await expect(page.getByRole("heading", { name: "Precios y stock", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  for (const section of ["Contabilidad", "Clientes", "Configuración", "Cobros", "Promociones"]) {
    await openSection(section);
    await activeSection(section);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    if (section === "Contabilidad") {
      await expect(page.getByRole("heading", { name: "Contabilidad", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Gastos por pagar", exact: true })).toBeVisible();
      await page.getByRole("form", { name: "Filtrar contabilidad por mes" }).getByRole("combobox").selectOption("todo");
      await page.getByRole("form", { name: "Filtrar contabilidad por mes" }).getByRole("button", { name: "Ver mes" }).click();
      await expect(page.getByRole("heading", { name: "Resultado histórico", exact: true })).toBeVisible();
      await page.locator("section[aria-labelledby='h-resultado']").getByRole("link", { name: "Registrar venta", exact: true }).click();
      await expect(page.getByTestId("form-venta")).toBeVisible();
      await activeSection("Ventas");
    }
    if (section === "Cobros") {
      await expect(page.getByRole("heading", { name: "Facturación", exact: true })).toBeVisible();
      await expect(page.getByTestId("form-venta")).toHaveCount(0);
      await expect(page.locator("#gastos").getByRole("link", { name: "Registrar gasto en Contabilidad", exact: true })).toBeVisible();
    }
  }
  await openSection("Mayorista");
  await expect(page).toHaveURL(/tipo=mayorista/);
  await activeSection("Mayorista");
  await expect(page.getByRole("navigation", { name: "Principal", exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const created = await page.request.post(`${ORIGIN}/api/admin/pedidos/mayoristas`, { headers: { Origin: ORIGIN }, data: {
    contactName: "Mayorista ampliable", contactPhone: null, amountUsdMinor: 10000, rateMinor: 150000, note: null,
    lines: [{ productId: "storm-sobre", quantity: 1 }], idempotencyKey: crypto.randomUUID().replaceAll("-", ""),
  } });
  expect(created.ok(), await created.text()).toBe(true);
  const { reference } = await created.json();
  await go(page, `${ORIGIN}/admin/pedidos/${reference}`);
  const additions = page.getByTestId("ampliar-mayorista");
  await additions.getByRole("searchbox").fill("Storm");
  await additions.getByRole("button", { name: /Storm/ }).first().click();
  await additions.getByLabel("Cantidad", { exact: true }).fill("2");
  await additions.getByLabel("Precio unitario en USD", { exact: true }).fill("15");
  await additions.getByLabel("Motivo o referencia", { exact: true }).fill("Cliente sumó dos sobres");
  await expect(additions).toContainText("130");
  page.once("dialog", (dialog) => void dialog.accept());
  await additions.getByRole("button", { name: "Confirmar agregado", exact: true }).click();
  await expect(additions.getByRole("status")).toContainText("Productos agregados");
  await expect(page.getByTestId("admin-articulos")).toContainText("Agregado posterior");
  await expect(page.getByTestId("admin-historial")).toContainText("Cliente sumó dos sobres");
  await page.locator("section[aria-labelledby='admin-mayorista-costos']").getByText("Envío", { exact: true }).click();
  const shipping = page.getByTestId("costo-envio-usd");
  for (const [amount, note] of [["10", "Paquete uno"], ["20", "Paquete dos"]]) {
    await shipping.getByLabel("Importe de envío en USD").fill(amount);
    await shipping.getByLabel("Referencia, paquete o tramo (opcional)").fill(note);
    await shipping.getByRole("button").click();
    await expect(page.getByTestId("admin-historial")).toContainText(note);
  }
  await expect(page.getByTestId("resultado-mayorista")).toContainText("30");
  await page.reload();
  await expect(page.getByTestId("admin-articulo")).toHaveCount(2);
  await expect(page.getByTestId("admin-historial")).toContainText("Paquete uno");
  await expect(page.getByTestId("admin-historial")).toContainText("Paquete dos");
});
