import { expect, test } from "@playwright/test";
import { go } from "./helpers";

test("la tienda reserva el mayorista para el enlace directo", async ({ page, request }) => {
  await go(page, "/");
  await expect(page.getByTestId("llamada-mayoristas")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Mayoristas", exact: true })).toHaveCount(0);
  for (const path of ["/mayoristas", "/mayoristas/catalogo", "/mayoristas/solicitar"]) {
    await go(page, path);
    await expect(page).toHaveURL(/\/mayorista-directo$/);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  }
  for (const path of ["solicitud", "cotizar", "pedido"]) {
    const response = await request.post("/api/mayoristas/" + path, { data: {} });
    expect(response.status()).toBe(410);
  }
});
