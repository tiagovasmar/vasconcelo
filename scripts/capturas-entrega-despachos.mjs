import fs from "node:fs";
import { chromium } from "@playwright/test";

/**
 * Capturas de entrega, checklist de compra, despachos vinculados, vista previa de compras, numeración y artículo interno (09/12/2026).
 * Solo contra la vista previa local con datos ficticios. La contraseña de prueba se lee del archivo local que indica ADMIN_PASSWORD_FILE.
 */
const BASE = process.env.BASE || "http://localhost:3164";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) throw new Error("Solo vista previa local");
const OUT = process.env.OUT || "docs/capturas/entrega-despachos";
const EMAIL = process.env.ADMIN_EMAIL || "dueno.preview@example.com";
const PASSWORD = fs.readFileSync(process.env.ADMIN_PASSWORD_FILE || ".local/preview-pedidos-3164/admin.txt", "utf8").trim();
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
try {
  for (const [name, viewport, mobile] of [["escritorio", { width: 1440, height: 900 }, false], ["movil", { width: 390, height: 844 }, true]]) {
    const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(180_000);
    const go = async (u) => { await page.goto(u, { waitUntil: "domcontentloaded" }); await page.locator("html[data-hydrated=true]").waitFor({ state: "attached" }).catch(() => {}); };
    await go(`${BASE}/cuenta/ingresar?next=/admin`);
    await page.getByLabel("Correo electrónico").fill(EMAIL);
    await page.getByLabel("Contraseña").fill(PASSWORD);
    const [login] = await Promise.all([page.waitForResponse((r) => r.url().includes("/api/auth/sign-in")), page.getByRole("button", { name: "Ingresar" }).click()]);
    if (!login.ok()) throw new Error(`Ingreso rechazado (${login.status()})`);
    const shot = async (file, locator) => { await page.waitForTimeout(1500); await (locator ?? page).screenshot({ path: `${OUT}/${file}-${name}.png`, ...(locator ? {} : { fullPage: true }) }); };

    // 1 y 3. Lista mayorista: Activos / Finalizados, FINALIZADO + entrega, despachos con seguimiento.
    await go(`${BASE}/admin/pedidos?tipo=mayorista`);
    await shot("01-lista-mayorista");
    // Pedido con dos tramos (Japón → Miami y Miami → Argentina) y compra parcial.
    await go(`${BASE}/admin/pedidos?tipo=mayorista&q=Carla`);
    const carla = await page.evaluate(() => document.querySelector("main a[href^='/admin/pedidos/TT-']")?.getAttribute("href")?.split("#")[0]);
    await go(`${BASE}${carla}`);
    await shot("02-pedido-resumen-entrega", page.locator("section, div").filter({ has: page.getByText("Pedido entregado al cliente") }).last());
    await shot("03-pedido-despachos", page.locator("#despachos"));
    await shot("04-pedido-checklist", page.locator("#productos"));
    // 4 y 5. Compras: vista compacta y número.
    await go(`${BASE}/admin/compras`);
    await shot("05-compras-lista");
    await go(`${BASE}/admin/compras?q=%233`);
    await shot("06-compras-busqueda-numero");
    // 6. Formulario: renglón sin producto marcado en rojo y creación de artículo interno.
    await go(`${BASE}/admin/compras?nueva=1`);
    await page.locator("#c-prov").fill("Samurai (prueba)");
    if (await page.locator("#c-cot").isVisible()) await page.locator("#c-cot").fill("1300");
    await page.getByLabel("Producto 1").fill("Magikarp AR 080/073 carta suelta");
    await page.getByLabel("Cantidad 1").fill("1");
    await page.getByLabel("Precio unitario 1").fill("1200");
    await page.getByRole("button", { name: /Guardar compra/ }).click();
    await page.getByTestId("renglon-con-error").first().waitFor();
    await shot("07-factura-renglon-con-error", page.getByTestId("renglon-con-error").first());
    await page.getByTestId("crear-articulo-interno").first().click();
    await shot("08-crear-articulo-interno", page.getByTestId("form-articulo-interno").first());
    await ctx.close();
  }
} finally { await browser.close(); }
console.log(`Capturas en ${OUT}`);
