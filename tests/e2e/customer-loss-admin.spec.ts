import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { go, setProduct } from "./helpers";

const ORIGIN = "http://localhost:3103";
const OWNER = "dueno-e2e@example.com";
const PASSWORD = "contraseña-segura-123";

test("registra pérdida total, conserva seña y la aplica a otro pedido del cliente sin cobrar dos veces", async ({ page, request }) => {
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
  const create = async () => {
    const response = await page.request.post(`${ORIGIN}/api/admin/pedidos/mayoristas`, { headers: { Origin: ORIGIN }, data: { contactName: "Cliente Paquete Perdido", contactPhone: "+541123456789", amountUsdMinor: 10000, rateMinor: 150000, note: null, lines: [{ productId: "storm-sobre", quantity: 2 }], idempotencyKey: crypto.randomUUID().replaceAll("-", "") } });
    expect(response.ok(), await response.text()).toBe(true); return (await response.json()).reference as string;
  };
  const source = await create();
  const action = async (id: string, data: object) => { const response = await page.request.post(`${ORIGIN}/api/admin/pedidos/${id}`, { headers: { Origin: ORIGIN }, data: { ...data, idempotencyKey: crypto.randomUUID().replaceAll("-", "") } }); expect(response.ok(), await response.text()).toBe(true); return response.json(); };
  for (const [category, amountMinor] of [["mercaderia", 6000], ["envio", 2000], ["aduana", 1000]]) await action(source, { action: "wholesale_cost", category, amountMinor, currency: "USD" });
  await action(source, { action: "payment", kind: "sena", currency: "USD", amountMinor: 1000, method: "transferencia", paidAt: Date.now() });
  const target = await create();
  await go(page, `${ORIGIN}/admin/pedidos/${source}`);
  const loss = page.getByTestId("registrar-perdida");
  await loss.locator("summary").click();
  await loss.getByLabel("Motivo o constancia de la pérdida").fill("Paquete completo perdido por el transportista");
  await expect(loss.getByLabel("Saldo a favor en USD")).toHaveValue("10");
  await expect(loss.getByLabel("Costo real irrecuperable")).toHaveValue("90");
  page.once("dialog", (dialog) => void dialog.accept());
  await loss.getByRole("button", { name: "Confirmar pérdida y saldo a favor", exact: true }).click();
  const panel = page.getByTestId("pedido-cliente-saldo");
  await expect(panel).toContainText("Pedido completo perdido");
  const profile = await panel.getByRole("link", { name: /Ver perfil e historial/ }).getAttribute("href");
  expect(profile).toMatch(/\/admin\/clientes\/CL-/);
  await go(page, `${ORIGIN}/admin/pedidos/${target}`);
  const credit = page.getByTestId("aplicar-saldo-cliente");
  await credit.getByLabel("Importe de saldo a aplicar").fill("10");
  await credit.getByLabel("Motivo o referencia del crédito").fill("Seña del paquete perdido aplicada al pedido nuevo");
  await credit.getByRole("button", { name: "Aplicar saldo a este pedido", exact: true }).click();
  await expect(page.getByTestId("admin-historial")).toContainText("No es un ingreso nuevo");
  await go(page, `${ORIGIN}${profile}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cliente Paquete Perdido");
  await expect(page.getByTestId("cliente-saldo")).toContainText("USD 0");
  await expect(page.getByRole("heading", { name: "Cuenta corriente e historial de saldo", exact: true })).toBeVisible();
  // El pedido con saldo también figura en «A cobrar»: acá se mira la lista de pedidos del perfil.
  const customerOrders = page.getByRole("region", { name: "Pedidos del cliente", exact: true });
  await expect(customerOrders.getByText(source, { exact: true })).toBeVisible();
  await expect(customerOrders.getByText(target, { exact: true })).toBeVisible();
  await go(page, `${ORIGIN}/admin/facturacion`);
  await expect(page.getByTestId("perdidas-periodo")).toContainText("135.000");
  await expect(page.getByTestId("mayorista-ingresos-periodo")).toContainText("15.000");
  await expect(page.getByTestId("form-venta")).toHaveCount(0);
  await go(page, `${ORIGIN}/admin/ventas`);
  const sale = page.getByTestId("form-venta");
  await sale.getByText("Cliente, reserva y nota", { exact: true }).click();
  await sale.getByText("Cliente (opcional)", { exact: true }).click();
  await sale.getByLabel("Buscar un cliente guardado").fill("Cliente Paquete Perdido");
  await sale.getByRole("button", { name: /Cliente Paquete Perdido/ }).click();
  await sale.getByLabel("Buscar producto", { exact: true }).fill("Storm");
  await sale.getByTestId("agregar-venta-storm-sobre").click();
  await sale.getByTestId("venta-pago").selectOption("efectivo");
  await sale.getByTestId("revisar-venta").click();
  await sale.getByTestId("confirmar-venta").click();
  await expect(page.getByTestId("venta-registrada")).toBeVisible();
  await go(page, `${ORIGIN}${profile}`);
  await expect(page.getByRole("heading", { name: "Ventas del cliente", exact: true }).locator("..")).toContainText("Storm");
  await page.getByText("Editar datos del cliente", { exact: true }).click();
  const editor = page.locator("details").filter({ has: page.getByText("Editar datos del cliente", { exact: true }) });
  await editor.getByLabel("Dirección o localidad").fill("Ramos Mejía");
  await editor.getByRole("button", { name: "Guardar perfil", exact: true }).click();
  await expect(page.locator("main")).toContainText("Ramos Mejía");

  await go(page, `${ORIGIN}/admin/pedidos/nuevo-mayorista`);
  const wholesale = page.getByRole("form", { name: "Cargar pedido mayorista" });
  await expect(wholesale.getByRole("button", { name: "Seleccionar perfil existente", exact: true })).toHaveAttribute("aria-pressed", "true");
  await wholesale.getByRole("button", { name: "Crear perfil nuevo", exact: true }).click();
  await wholesale.getByLabel("Nombre del cliente").fill("Mayorista Histórico E2E");
  await wholesale.getByLabel("Teléfono del cliente").fill("+541132323232");
  await wholesale.getByLabel("Total acordado en USD (opcional)").fill("50");
  await wholesale.getByLabel("Cotización (ARS por USD)").fill("1500");
  await wholesale.getByLabel("Buscar producto por nombre o SKU").fill("Storm");
  await wholesale.getByRole("button", { name: /Storm/ }).first().click();
  await wholesale.getByRole("button", { name: "Crear pedido", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/pedidos\/TT-/);
  const historicalId = page.url().split("/").pop()!;
  const historicalProfile = await page.getByTestId("pedido-cliente-saldo").getByRole("link", { name: /Ver perfil e historial/ }).getAttribute("href");
  // Solo la base descartable E2E: reproduce un pedido previo al registro de perfiles.
  const fixtureDb = postgres(`postgres://postgres:postgres@127.0.0.1:${Number(process.env.PG_TEST_PORT || 54398)}/e2e_admin`, { max: 1 });
  try { await fixtureDb`update inquiries set customer_id = null where id = ${historicalId}`; } finally { await fixtureDb.end(); }
  const forbiddenImport = await request.post(`${ORIGIN}/api/admin/clientes/mayoristas-anteriores`, { headers: { Origin: ORIGIN }, data: { inquiryIds: [historicalId] } });
  expect([401, 403]).toContain(forbiddenImport.status());
  await go(page, `${ORIGIN}/admin/clientes`);
  const previous = page.getByTestId("clientes-mayoristas-anteriores");
  await previous.getByLabel(`Incluir pedido ${historicalId}`).check();
  await previous.getByRole("button", { name: "Crear o asociar perfiles de 1 pedidos", exact: true }).click();
  await expect(previous).toContainText("1 pedidos asociados");
  await expect(previous).toContainText("Todos los pedidos mayoristas tienen un perfil asociado");
  await go(page, `${ORIGIN}/admin/pedidos/nuevo-mayorista`);
  await wholesale.getByLabel("Buscar un cliente guardado").fill("Mayorista Histórico E2E");
  await wholesale.getByRole("button", { name: /Mayorista Histórico E2E ·/ }).click();
  await wholesale.getByLabel("Total acordado en USD (opcional)").fill("60");
  await wholesale.getByLabel("Cotización (ARS por USD)").fill("1500");
  await wholesale.getByLabel("Buscar producto por nombre o SKU").fill("Storm");
  await wholesale.getByRole("button", { name: /Storm/ }).first().click();
  await wholesale.getByRole("button", { name: "Crear pedido", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/pedidos\/TT-/);
  await expect(page.getByTestId("pedido-cliente-saldo").getByRole("link", { name: /Ver perfil e historial/ })).toHaveAttribute("href", historicalProfile!);
  const nextId = page.url().split("/").pop()!;
  await go(page, `${ORIGIN}${historicalProfile}`);
  await expect(customerOrders.getByText(historicalId, { exact: true })).toBeVisible();
  await expect(customerOrders.getByText(nextId, { exact: true })).toBeVisible();

  const pesoSource = await create();
  await action(pesoSource, { action: "payment", kind: "sena", currency: "ARS", amountMinor: 1_500_000, method: "transferencia", paidAt: Date.now() });
  await go(page, `${ORIGIN}/admin/pedidos/${pesoSource}`);
  const pesoLoss = page.getByTestId("registrar-perdida");
  await pesoLoss.locator("summary").click();
  await expect(pesoLoss.getByLabel("Saldo a favor en USD")).toBeEnabled();
  await expect(pesoLoss.getByLabel("Saldo a favor en USD")).toHaveValue("0");
  await expect(pesoLoss.getByLabel("Saldo a favor en ARS")).toHaveValue("15000");
  await expect(pesoLoss.getByTestId("saldo-perdida-disponible")).toContainText("15.000");
  await pesoLoss.getByLabel("Saldo a favor en ARS").fill("18000");
  await expect(pesoLoss.getByTestId("advertencia-saldo-adicional")).toBeVisible();
  await pesoLoss.getByLabel("Motivo o constancia de la pérdida").fill("Paquete perdido con seña registrada en pesos");
  page.once("dialog", (dialog) => { expect(dialog.message()).toContain("ADVERTENCIA"); void dialog.accept(); });
  await pesoLoss.getByRole("button", { name: "Confirmar pérdida y saldo a favor", exact: true }).click();
  await expect(page.getByTestId("pedido-cliente-saldo")).toContainText("Pedido completo perdido");
  await go(page, `${ORIGIN}${profile}`);
  await expect(page.getByTestId("cliente-saldo")).toContainText("18.000");
});
