import fs from "node:fs";
import { chromium } from "@playwright/test";

/**
 * Capturas de «Pedido preparado» en la lista, corrección de productos dentro del pedido y stock editable en Productos (10/12/2026).
 * Solo contra la vista previa local con datos ficticios. La contraseña de prueba se lee del archivo local que indica ADMIN_PASSWORD_FILE.
 */
const BASE = process.env.BASE || "http://localhost:3164";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) throw new Error("Solo vista previa local");
const OUT = process.env.OUT || "docs/capturas/preparado-correcciones";
const EMAIL = process.env.ADMIN_EMAIL || "dueno.preview@example.com";
const PASSWORD = fs.readFileSync(process.env.ADMIN_PASSWORD_FILE || ".local/preview-pedidos-3164/admin.txt", "utf8").trim();
const STOCK_PRODUCT = process.env.STOCK_PRODUCT || "aura";
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
try {
  for (const [name, viewport, mobile] of [["escritorio", { width: 1440, height: 900 }, false], ["movil", { width: 390, height: 844 }, true]]) {
    const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(180_000);
    page.on("dialog", (d) => d.accept());
    const go = async (u) => { await page.goto(u, { waitUntil: "domcontentloaded" }); await page.locator("html[data-hydrated=true]").waitFor({ state: "attached" }).catch(() => {}); };
    await go(`${BASE}/cuenta/ingresar?next=/admin`);
    await page.getByLabel("Correo electrónico").fill(EMAIL);
    await page.getByLabel("Contraseña").fill(PASSWORD);
    const [login] = await Promise.all([page.waitForResponse((r) => r.url().includes("/api/auth/sign-in")), page.getByRole("button", { name: "Ingresar" }).click()]);
    if (!login.ok()) throw new Error(`Ingreso rechazado (${login.status()})`);
    const shot = async (file, locator) => { await page.waitForTimeout(1500); await (locator ?? page).screenshot({ path: `${OUT}/${file}-${name}.png`, ...(locator ? {} : { fullPage: true }) }); };

    // 1. Lista: casilla «Pedido preparado» en cada fila. Se marca la de Diego (pagado y sin entregar) en escritorio; en el celular ya figura marcada.
    await go(`${BASE}/admin/pedidos?tipo=mayorista`);
    if (!mobile) {
      const diego = page.getByTestId("pedido-fila").filter({ hasText: "Diego" }).first();
      const box = diego.getByTestId("casilla-preparado");
      if (!(await box.isChecked())) {
        await Promise.all([page.waitForResponse((r) => r.url().includes("/api/admin/pedidos/") && r.request().method() === "POST"), box.check()]);
        await page.waitForTimeout(2500);
      }
    }
    await shot("01-lista-preparado", page.getByTestId("pedido-fila").filter({ hasText: "Diego" }).first());
    await shot("02-lista-completa");

    // 2. Corrección dentro del pedido de Carla (con unidades asignadas desde compras: muestra el mínimo).
    await go(`${BASE}/admin/pedidos?tipo=mayorista&q=Carla`);
    const carla = await page.evaluate(() => document.querySelector("main a[href^='/admin/pedidos/TT-']")?.getAttribute("href")?.split("#")[0]);
    await go(`${BASE}${carla}`);
    await page.getByTestId("corregir-pedido").locator("summary").click();
    await shot("03-corregir-abierto", page.getByTestId("corregir-pedido"));
    if (!mobile) {
      const first = page.getByTestId("corregir-linea").first();
      const qty = first.getByTestId("corregir-cantidad");
      const current = Number(await qty.inputValue());
      await qty.fill(String(current + 1));
      await first.getByLabel(/Precio unitario/).fill("30");
      await page.getByTestId("corregir-buscar").fill("sobre");
      await page.getByTestId("corregir-resultados").getByRole("button").first().click();
      await page.getByTestId("corregir-agregado").first().getByLabel(/Precio unitario/).fill("5");
      await page.getByTestId("corregir-motivo").fill("Faltó sumar un sobre y una caja (prueba)");
      await page.getByLabel("Dejar el total como está").check(); // las otras líneas del pedido de prueba no tienen precio
      await shot("04-corregir-con-cambios", page.getByTestId("corregir-pedido"));
      await Promise.all([page.waitForResponse((r) => r.url().includes("/api/admin/pedidos/") && r.request().method() === "POST"), page.getByTestId("corregir-guardar").click()]);
      await page.getByText("Corrección guardada").waitFor();
      await page.waitForTimeout(3000);
      await shot("05-corregido-productos", page.locator("#productos"));
    }

    // 3. Productos: el stock se edita aunque el producto viniera marcado «solo por encargo».
    await go(`${BASE}/admin/productos?q=${encodeURIComponent(STOCK_PRODUCT)}`);
    await shot("06-productos-stock");
    await ctx.close();
  }
} finally { await browser.close(); }
console.log(`Capturas en ${OUT}`);
