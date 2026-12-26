import { expect, type Page } from "@playwright/test";
import { CART_KEY, test } from "./account-helpers";
import { go } from "./helpers";

// Servidor «demo» (catálogo de prueba con precio y stock). Cada prueba usa su propia IP de origen.
const caja = { productId: "storm-caja", quantity: 1, priceMinor: 18500000 };
const sobres = { productId: "storm-sobre", quantity: 2, priceMinor: 950000 };
const encargoBundle = { productId: "parcial-bundle", quantity: 1, priceMinor: 0, mode: "encargo" };

const seed = async (page: Page, items: Array<Record<string, unknown>>, payment = "efectivo") => {
  await go(page, "/");
  await page.evaluate(([k, v]) => localStorage.setItem(k as string, JSON.stringify(v)), [CART_KEY, { items, delivery: {}, payment, contactName: "Ana Pérez", idem: null }]);
  await go(page, "/carrito");
};
const pago = (page: Page, name: RegExp) => page.getByRole("radio", { name });

test.describe("transferencia sin descuento", () => {
  test("inicio, catálogo y ficha dejaron de anunciar el descuento", async ({ page }) => {
    for (const url of ["/", "/sellados", "/productos/storm-emeralda-caja"]) {
      await go(page, url);
      await expect(page.locator("main")).not.toContainText(/10% OFF por transferencia/i);
    }
  });

  test("el total se mantiene y el medio de pago sigue elegido al quitar la última caja", async ({ page }) => {
    await seed(page, [caja, sobres]);
    await expect(page.getByTestId("resumen-subtotal")).toContainText("204.000");
    await pago(page, /Transferencia/).check();
    await expect(page.getByTestId("resumen-subtotal")).toContainText("204.000");
    await expect(page.getByTestId("resumen-total-descuento")).toHaveCount(0);
    await page.getByRole("button", { name: /Quitar Storm Emeralda · Caja/ }).click();
    await expect(pago(page, /Transferencia/)).toBeChecked();
    await expect(page.getByTestId("resumen-subtotal")).toContainText("19.000");
    await expect(page.locator("main")).not.toContainText("Descuento por transferencia");
    await expect(page.getByRole("button", { name: "Finalizar compra" }).first()).toBeVisible(); // con transferencia se compra en la web
  });

  test("el servidor acepta sobres solos y devuelve los mismos importes", async ({ request }) => {
    const items = [{ productId: "storm-sobre", quantity: 1 }];
    const validation = await request.post("/api/cart/validate", { data: { items } });
    expect(validation.ok()).toBe(true);
    const { pricing } = await validation.json();
    expect(pricing.transferencia).toEqual(pricing.base);
    expect(pricing.base.totalMinor).toBe(950000);

    const res = await request.post("/api/inquiries", { data: {
      delivery: { method: "retiro" }, contactName: "Ana Pérez", idempotencyKey: `promo-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      items, payment: "transferencia",
    } });
    expect(res.status()).toBe(201);
  });
});

/** Los encargos minoristas están en pausa (`ENCARGOS_ACTIVOS = false`): no se ofrecen, un carrito viejo no los arrastra y el servidor los rechaza. */
test.describe("encargos en pausa", () => {
  const sinEncargos = async (page: Page) => {
    await expect(page.getByTestId("consultar-encargo")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /encargo/i })).toHaveCount(0);
  };

  test("ficha y catálogo de un producto agotado: se avisa que no está disponible y no se ofrece encargarlo ni se habla de seña", async ({ page }) => {
    await go(page, "/productos/set-parcial-de-ejemplo-bundle");
    await expect(page.getByText("No disponible para comprar por ahora.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Agregar al carrito" })).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText(/seña/i);
    await sinEncargos(page);
    await go(page, "/sellados?q=bundle");
    await expect(page.getByTestId("disponibilidad")).toHaveText("Sin stock");
    await sinEncargos(page);
  });

  test("un carrito viejo que solo tenía un encargo queda vacío", async ({ page }) => {
    await seed(page, [encargoBundle]);
    await expect(page.getByText("Tu carrito está vacío.")).toBeVisible();
    await expect(page.getByTestId("seccion-encargo")).toHaveCount(0);
  });

  test("un carrito viejo mixto conserva lo que se puede comprar, con su importe, y se puede terminar", async ({ page }) => {
    await seed(page, [sobres, encargoBundle]);
    await expect(page.getByTestId("lineas-compra").locator("li")).toHaveCount(1);
    await expect(page.getByTestId("lineas-encargo")).toHaveCount(0);
    await expect(page.getByTestId("resumen-encargo")).toHaveCount(0);
    await expect(page.getByTestId("resumen-subtotal")).toContainText("19.000");
    await page.getByRole("radio", { name: /Retiro/ }).check();
    await page.getByLabel(/Nombre y apellido/).fill("Ana Pérez");
    await pago(page, /Efectivo/).check();
    await page.getByRole("button", { name: "Continuar por WhatsApp" }).click();
    await expect(page).toHaveURL(/\/carrito\/consulta\/TT-/);
    await expect(page.getByTestId("mensaje")).toContainText("19.000");
    await expect(page.getByTestId("mensaje")).not.toContainText(/encargo/i);
  });

  test("un producto que quedó sin stock en el carrito bloquea el pedido hasta quitarlo, sin ofrecer pasarlo a encargo", async ({ page }) => {
    await seed(page, [sobres, { productId: "parcial-bundle", quantity: 1, priceMinor: 6800000 }]);
    const seguir = page.getByRole("button", { name: "Continuar por WhatsApp" });
    await expect(page.getByRole("alert").filter({ hasText: "Sin stock por ahora." })).toBeVisible();
    await expect(seguir).toBeDisabled();
    await sinEncargos(page);
    await page.getByRole("button", { name: /Quitar Booster bundle de ejemplo/ }).click();
    await page.getByRole("radio", { name: /Retiro/ }).check();
    await page.getByLabel(/Nombre y apellido/).fill("Ana Pérez");
    await expect(seguir).toBeEnabled();
  });

  test("servidor: rechaza un encargo nuevo aunque se manipule la petición", async ({ request }) => {
    for (const items of [[{ productId: "parcial-bundle", quantity: 2, mode: "encargo", expectedPriceMinor: 1 }], [{ productId: "storm-sobre", quantity: 1 }, { productId: "parcial-bundle", quantity: 1, mode: "encargo" }]]) {
      const res = await request.post("/api/inquiries", { data: { items, delivery: { method: "retiro" }, payment: "efectivo", contactName: "Ana Pérez", idempotencyKey: `enc-${Date.now()}-${Math.random().toString(36).slice(2)}` } });
      expect(res.status()).toBe(400);
      expect((await res.json()).error.message).toContain("Los encargos están pausados");
    }
  });
});
