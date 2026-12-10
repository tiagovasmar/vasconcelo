import fs from "node:fs";
import { chromium } from "@playwright/test";

/**
 * Capturas de «Mayoristas» en el menú y el pie, la landing mayorista directa «únicamente por encargo» y el pedido mínimo de USD 300 (10/12/2026).
 * Solo contra la vista previa local con datos ficticios; no inicia sesión.
 */
const BASE = process.env.BASE || "http://localhost:3164";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) throw new Error("Solo vista previa local");
const OUT = process.env.OUT || "docs/capturas/mayoristas-minimo";
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
try {
  for (const [name, viewport, mobile] of [["escritorio", { width: 1440, height: 900 }, false], ["movil", { width: 390, height: 844 }, true]]) {
    const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(180_000);
    const go = async (u) => { await page.goto(u, { waitUntil: "domcontentloaded" }); await page.locator("html[data-hydrated=true]").waitFor({ state: "attached" }).catch(() => {}); };
    const shot = async (file, locator) => { await page.waitForTimeout(1200); await (locator ?? page).screenshot({ path: `${OUT}/${file}-${name}.png` }); };

    // 1. Menú: «Mayoristas» (en celular, dentro del menú desplegable).
    await go(`${BASE}/`);
    if (mobile) await page.locator(`summary[aria-label="Menú"]`).click();
    await shot("01-menu-mayoristas");
    await (mobile ? page.getByRole("navigation", { name: "Móvil" }) : page.getByRole("navigation", { name: "Principal" })).getByRole("link", { name: "Mayoristas", exact: true }).click();
    await page.waitForURL(/\/mayorista-directo/);
    await page.locator("html[data-hydrated=true]").waitFor({ state: "attached" }).catch(() => {});
    // 2. Landing: aviso «únicamente por encargo» y pedido mínimo.
    await shot("02-landing-encargo-minimo");
    // 3. Una caja: el carrito muestra cuánto falta para USD 300.
    await page.locator("#catalogo").scrollIntoViewIfNeeded();
    await page.getByTestId("agregar-carrito").first().click();
    await page.waitForTimeout(2500);
    if (mobile) {
      if (await page.getByTestId("resumen-directo").getAttribute("data-open") === "true") await page.getByRole("button", { name: "Cerrar resumen" }).first().click();
      await shot("03-barra-falta-minimo", page.getByTestId("barra-resumen"));
      await page.getByTestId("barra-resumen").click();
      await page.waitForTimeout(1000);
    }
    await shot("04-resumen-falta-minimo", page.getByTestId("progreso-minimo").locator(".."));
    await ctx.close();
  }
} finally { await browser.close(); }
console.log(`Capturas en ${OUT}`);
