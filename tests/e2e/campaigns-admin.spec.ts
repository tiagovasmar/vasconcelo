import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { go, setProduct } from "./helpers";

const ORIGIN = "http://localhost:3103";
const OWNER = "dueno-e2e@example.com";
const PASSWORD = "contraseña-segura-123";

test("crea un cupón en el panel, valida el carrito, conserva el pedido y muestra el uso consumido", async ({ page, request }) => {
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
  await setProduct(page, ORIGIN, "admin", "storm-sobre", { usdMinor: 1000, rate: "950", stock: 20 }); // $ 9.500
  await go(page, `${ORIGIN}/admin/promociones`);
  await expect(page.getByRole("navigation", { name: "Panel del dueño" }).getByRole("link", { name: "Promociones", exact: true })).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("navigation", { name: "Opciones de promociones" }).getByRole("link")).toHaveCount(3);
  await expect(page.getByRole("heading", { name: "Condiciones de aplicación", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Nueva promoción", exact: true }).click();
  const editor = page.locator("form").filter({ has: page.getByRole("heading", { name: "Nueva promoción o cupón" }) });
  await editor.getByLabel("Nombre", { exact: true }).fill("Cupón de prueba local");
  await editor.getByLabel("Código de cupón (opcional)").fill("LOCAL10");
  await editor.getByLabel("Porcentaje de descuento").fill("10");
  await editor.getByLabel("Aplicar a", { exact: false }).selectOption("ambos");
  await editor.getByLabel("Cantidad mínima de unidades participantes").fill("2");
  await expect(editor.getByLabel("Moneda del importe fijo y del mínimo")).toBeVisible();
  await expect(editor.getByLabel("Desde (hora argentina)")).toBeVisible();
  await expect(editor.getByLabel("Hasta (hora argentina)")).toBeVisible();
  await expect(editor.getByLabel("Exigir todos los productos seleccionados en el mismo pedido")).toBeVisible();
  await expect(editor.getByLabel("Permitir acumular", { exact: false })).toBeVisible();
  await editor.getByLabel("Límite total de pedidos con beneficio").fill("1");
  await editor.getByLabel("Activar promoción", { exact: false }).check();
  await editor.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Cupón de prueba local · LOCAL10" })).toBeVisible();
  await expect(page.locator("li").filter({ has: page.getByRole("heading", { name: "Cupón de prueba local · LOCAL10" }) })).toContainText("Desde 2 unidades");
  await page.evaluate(() => localStorage.setItem("tienda-carrito-v1", JSON.stringify({ items: [{ productId: "storm-sobre", quantity: 2, priceMinor: 950000, mode: "buy" }], delivery: { method: "retiro" }, payment: "efectivo", contactName: "Ana Pérez" })));
  await go(page, `${ORIGIN}/carrito`);
  // El aviso de privacidad queda fijo abajo y tapa los botones hasta que se responde.
  await page.getByTestId("meta-consent").getByRole("button", { name: "Rechazar", exact: true }).click();
  await page.locator("summary", { hasText: "Cupón de descuento" }).click(); // el cupón va plegado
  await page.getByLabel("Cupón de descuento", { exact: true }).fill("ERRORCODE");
  await page.getByRole("button", { name: "Aplicar", exact: true }).click();
  await expect(page.getByText("El cupón no existe", { exact: false })).toBeVisible();
  await page.getByLabel("Cupón de descuento", { exact: true }).fill("local10");
  await page.getByRole("button", { name: "Aplicar", exact: true }).click();
  await expect(page.getByTestId("resumen-total-descuento")).toContainText("17.100");
  await expect(page.getByTestId("vista-previa")).toContainText("LOCAL10");
  await page.getByRole("button", { name: "Continuar por WhatsApp", exact: true }).click();
  await expect(page).toHaveURL(/\/carrito\/consulta\/TT-/);
  await expect(page.getByText("Productos con descuento", { exact: true }).locator("..")).toContainText("17.100");
  await go(page, `${ORIGIN}/admin/promociones`);
  const campaign = page.locator("li").filter({ has: page.getByRole("heading", { name: "Cupón de prueba local · LOCAL10" }) });
  await expect(campaign).toContainText("Usos: 1 / 1");
  await expect(campaign).toContainText("Agotada");
  page.once("dialog", (d) => void d.accept());
  await campaign.getByRole("button", { name: "Archivar" }).click();
  await expect(campaign).toHaveCount(0);
});
