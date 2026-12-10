import { expect, test } from "@playwright/test";
import { go } from "./helpers";

test("«Mayoristas» del menú y del pie lleva a la landing mayorista directa (10/12/2026)", async ({ page, request }) => {
  await go(page, "/");
  await expect(page.getByTestId("llamada-mayoristas")).toHaveCount(0);
  const links = page.getByRole("link", { name: "Mayoristas", exact: true });
  await expect(links.first()).toHaveAttribute("href", "/mayorista-directo");
  await page.getByRole("contentinfo").getByRole("link", { name: "Mayoristas", exact: true }).click();
  await expect(page).toHaveURL(/\/mayorista-directo$/);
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
