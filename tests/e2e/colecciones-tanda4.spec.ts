import { expect, test, type Page } from "@playwright/test";
import { go } from "./helpers";
import { NO_DISPONIBLE, enColeccion, publicados } from "./catalogo-real";

// Catálogo REAL, sin stock. Escritorio y móvil.
const imagenCargada = (page: Page, name: RegExp) => expect.poll(() => page.getByRole("img", { name }).first().evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 100)).toBe(true);

test("inicio: «Las cartas que querés encontrar» más arriba, una sola vez", async ({ page }) => {
  await go(page, "/");
  const top = (sel: string) => page.locator(sel).evaluate((el) => el.getBoundingClientRect().top + scrollY);
  const formatos = await top("section[aria-labelledby=cat-title]");
  const cartas = await top("section[aria-labelledby=cards-title]");
  const colecciones = await top("section[aria-labelledby=collections-title]");
  expect(formatos).toBeLessThan(cartas);
  expect(cartas).toBeLessThan(colecciones); // antes de las listas largas de colecciones y productos
  await expect(page.locator("#cards-title")).toHaveCount(1);
  await expect(page.getByTestId("cartas-destacadas").locator("li")).toHaveCount(3);
  for (const a of await page.getByTestId("cartas-destacadas").locator("a").all()) await expect(a).toHaveAttribute("href", /\/expansiones\//);

});

test("nombre principal de las colecciones chinas en inglés (resto del sitio en español), con el nombre original como dato secundario", async ({ page }) => {
  await go(page, "/sellados?idioma=zh");
  const titulos = await page.locator("article h3").allTextContents();
  expect(titulos.length).toBeGreaterThan(5);
  for (const t of titulos) expect(t, t).not.toMatch(/^[㐀-鿿]/);
  await expect(page.locator("article").first().getByTestId("nombre-original")).toBeVisible();
  await go(page, "/productos/zh-taijing-shengju-caja");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Terastal Gathering · Caja (CSV9.5C)");
  await expect(page.getByTestId("nombre-original").first()).toContainText("太晶盛聚");
  await expect(page.locator("#descripcion")).toContainText("Nombre principal en inglés «Terastal Gathering»");
  await expect(page.locator("#descripcion")).toContainText("NO un nombre oficial del fabricante");
  await expect(page.locator("#descripcion")).toContainText("Nombre anterior en español: «Gran Reunión Teracristal»");
  // la búsqueda encuentra por nombre en español y por el original
  await go(page, "/sellados?q=teracristal"); // nombre español anterior: sigue funcionando
  await expect(page.locator("article h3")).toHaveCount(publicados((p) => [p.title, ...(p.aliases ?? [])].some((t) => /teracristal/i.test(t))).length); // Fearless Terastal (sobre), Terastal Gathering (sobre y caja)
  await go(page, "/sellados?q=terastal+gathering");
  await expect(page.locator("article h3")).toHaveCount(2);
  await go(page, "/sellados?q=" + encodeURIComponent("太晶盛聚"));
  await expect(page.locator("article h3")).toHaveCount(2);
  await go(page, "/expansiones/zh-taijing-shengju");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Terastal Gathering");
  await expect(page.getByTestId("nombre-original").first()).toContainText("太晶盛聚");
});

test("太晶盛聚 y 宝石包 VOL.6: foto principal de la caja y sin avisos obsoletos", async ({ page }) => {
  await go(page, "/productos/zh-taijing-shengju-caja");
  await imagenCargada(page, /Caja cerrada de Terastal Gathering/);
  await go(page, "/productos/zh-baoshibao-vol6-caja");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gem Pack Vol. 6 · Caja de 18 sobres (CBB6C)");
  const main = page.locator("main");
  await expect(main).toContainText("18 sobres de 4 cartas");
  await expect(main).not.toContainText(/盲盒|si la unidad de venta final es la caja o un sobre/);
  await imagenCargada(page, /Gem Pack Vol\. 6 · Caja de 18 sobres/);
  await go(page, "/productos/zh-30-zhounian-ilustraciones-vol3");
  await imagenCargada(page, /Set de ilustraciones Vol\.3/);
});

test("sin stock y con los encargos en pausa: ni la tarjeta ni la ficha ofrecen encargarlo, y un carrito viejo con encargos queda vacío", async ({ page }) => {
  await go(page, "/sellados?q=" + encodeURIComponent("太晶盛聚"));
  await expect(page.locator("article")).toHaveCount(enColeccion("zh-taijing-shengju").length);
  await expect(page.locator("main").getByRole("button", { name: /encargo|al carrito/i })).toHaveCount(0);
  await go(page, "/productos/zh-taijing-shengju-caja");
  await expect(page.getByText(NO_DISPONIBLE)).toBeVisible();
  await expect(page.locator("main").getByRole("button", { name: /encargo|al carrito/i })).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem("tienda-carrito-v1", JSON.stringify({ items: [{ productId: "zh-taijing-shengju-caja", quantity: 2, priceMinor: 0, mode: "encargo" }], delivery: {}, payment: "efectivo", contactName: "Ana Pérez", idem: null })));
  await go(page, "/carrito");
  await expect(page.getByText("Tu carrito está vacío.")).toBeVisible();
});

test("mayoristas: sin desborde horizontal y sin errores de consola", async ({ page }) => {
  const errores: string[] = [];
  page.on("console", (m) => m.type() === "error" && errores.push(m.text()));
  for (const ruta of ["/mayoristas", "/mayoristas/solicitar"]) {
    await go(page, ruta);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), ruta).toBeLessThanOrEqual(0);
  }
  expect(errores).toEqual([]);
});
