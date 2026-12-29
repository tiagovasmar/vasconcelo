import { expect, test, type Page } from "@playwright/test";
import { go } from "./helpers";

// Servidor con el catálogo REAL. Carrusel de banners por colección (inicio) y banner en el detalle de cada expansión.
import { ordenPortada } from "./orden-portada";
const MS = 6000;
const cartas: Record<string, string[]> = {
  "aura-seeker": ["jp-m7-108", "jp-m7-110", "jp-m7-111"],
  cn30: ["134", "mew-r-rgb", "142", "137"],
  gem8: ["gem-020", "gem-067", "gem-039"],
  cm1c: ["cn-cm1c-228", "cn-cm1c-238", "cn-cm1c-237"],
  fb12: ["FB12-121_p2", "FB12-122_p2", "FB12-123_p2"],
  fb11: ["FB11-123_p2", "FB11-121_p2", "FB11-122_p2"],
  eb05: ["EB05-010_p2", "EB05-055_p3", "EB05-014_p2"],
  op18: ["OP18-031_p2", "OP18-119_p2", "OP18-118_p1", "OP18-060_p2"],
};
const activo = (page: Page) => page.locator("[data-testid^=diapositiva-][data-active=true]").getAttribute("data-testid");
const imgs = (page: Page, id: string) => page.getByTestId(`diapositiva-${id}`).locator("img");

test("ocho colecciones, una portada por hora, galería y dorso", async ({ page }) => {
  await go(page, "/");
  const ids = await ordenPortada(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  expect(await activo(page)).toBe("diapositiva-" + ids[0]);
  await expect(page.getByTestId("carrusel")).toHaveAttribute("data-autoplay", "off");
  for (const id of ids.slice(1)) await expect(page.getByTestId("diapositiva-" + id)).toHaveAttribute("inert", "");
  await page.getByTestId("indicador-gem8").click();
  const s = page.getByTestId("banner-gem8");
  await s.getByRole("button", { name: /Girar Flaaffy/ }).click();
  await expect(s.locator("img.ch-back")).toHaveAttribute("src", /cn.webp$/);
  await s.getByRole("button", { name: /Ver cartas/ }).click();
  await page.keyboard.press("ArrowRight");
  await expect(s.getByRole("dialog")).toContainText("Flaaffy");
  await page.keyboard.press("Escape");
  expect(await activo(page)).toBe("diapositiva-gem8");
});

test("sólo se descargan las cartas visibles al abrir", async ({ page }) => {
  await go(page, "/");
  const ids = await ordenPortada(page);
  await expect(imgs(page, ids[0])).toHaveCount(cartas[ids[0]].length);
  for (const id of ids.slice(1)) await expect(imgs(page, id)).toHaveCount(0);
  const requests = await page.evaluate(() => performance.getEntriesByType("resource").map(r => r.name));
  for (const id of ids.slice(1)) for (const card of cartas[id]) expect(requests.some(url => url.endsWith("/" + card + ".webp"))).toBe(false);
  await page.getByTestId("carrusel-siguiente").click();
  await expect(imgs(page, ids[1])).toHaveCount(cartas[ids[1]].length);
});

test("flechas, indicadores y teclado; los banners ocultos quedan fuera de la tabulación", async ({ page }) => {
  await go(page, "/");
    const ORDEN = await ordenPortada(page);
  const prev = page.getByTestId("carrusel-anterior");
  const next = page.getByTestId("carrusel-siguiente");
  await expect(prev).not.toHaveAttribute("aria-disabled", "true"); // continuo: siempre hay anterior y siguiente
  await next.click();
  await expect.poll(() => activo(page)).toBe("diapositiva-" + ORDEN[1]);
  await expect(page.getByTestId("carrusel-anuncio")).toHaveText(/Banner 2 de 8:/);
  await expect(page.getByTestId("indicador-" + ORDEN[1])).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("indicador-" + ORDEN[0])).not.toHaveAttribute("aria-current", "true");
  await prev.click();
  await expect.poll(() => activo(page)).toBe("diapositiva-" + ORDEN[0]);
  await page.getByTestId("indicador-" + ORDEN[4]).click();
  await expect.poll(() => activo(page)).toBe("diapositiva-" + ORDEN[4]);
  await expect(next).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: /Ir al banner 5:/ })).toHaveAttribute("aria-current", "true");
  // teclado, con el foco dentro del carrusel
  await page.getByTestId("banner-" + ORDEN[4]).locator(".ch-actions > :first-child").focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => activo(page)).toBe("diapositiva-" + ORDEN[3]);
  await page.keyboard.press("Home");
  await expect.poll(() => activo(page)).toBe("diapositiva-" + ORDEN[0]);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => activo(page)).toBe("diapositiva-" + ORDEN[1]);
  await page.keyboard.press("End");
  await expect.poll(() => activo(page)).toBe("diapositiva-" + ORDEN[ORDEN.length - 1]);
  await page.getByTestId("indicador-" + ORDEN[0]).click();
  await expect.poll(() => activo(page)).toBe("diapositiva-" + ORDEN[0]);
  const fuera = await page.locator("[data-testid^=diapositiva-]:not([data-active=true]) a, [data-testid^=diapositiva-]:not([data-active=true]) button").evaluateAll((l) => l.every((x) => !!x.closest("[inert]")));
  expect(fuera).toBe(true);
});

test("el deslizado táctil cambia de banner (a izquierda siguiente, a derecha anterior, con vuelta) y el indicador lo sigue, sin desborde horizontal", async ({ page }) => {
  await go(page, "/");
    const ORDEN = await ordenPortada(page);
  // Gesto táctil simulado con eventos de puntero (Playwright no desliza con el dedo en escritorio).
  const deslizar = async (fraccion: number) => {
    await expect(page.getByTestId("carrusel-pista")).toHaveAttribute("data-moviendo", "false"); // un gesto nuevo recién cuando el anterior terminó
    await page.getByTestId("carrusel-pista").evaluate(async (el, fraccion) => {
    const host = el.parentElement!;
    const r = host.getBoundingClientRect();
    const d = fraccion * r.width;
    const y = r.top + 80;
    const x0 = r.left + r.width / 2;
    const ev = (type: string, x: number) => host.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch", clientX: x, clientY: y, isPrimary: true }));
    ev("pointerdown", x0);
    for (let i = 1; i <= 6; i++) { ev("pointermove", x0 + (d * i) / 6); await new Promise((r2) => requestAnimationFrame(r2)); }
    ev("pointerup", x0 + d);
  }, fraccion);
  };
  await deslizar(-0.4);
  await expect.poll(() => activo(page)).toBe("diapositiva-" + ORDEN[1]);
  await expect(page.getByTestId("indicador-" + ORDEN[1])).toHaveAttribute("aria-current", "true");
  await deslizar(0.4);
  await expect.poll(() => activo(page)).toBe("diapositiva-" + ORDEN[0]);
  await deslizar(0.4); // desde el primero, hacia atrás: el último
  await expect.poll(() => activo(page)).toBe("diapositiva-" + ORDEN[ORDEN.length - 1]);
  await deslizar(-0.4); // desde el último, hacia adelante: el primero
  await expect.poll(() => activo(page)).toBe("diapositiva-" + ORDEN[0]);
  await deslizar(-0.04); // un roce corto no cambia de banner
  await expect(page.getByTestId("carrusel-pista")).toHaveAttribute("data-moviendo", "false");
  expect(await activo(page)).toBe("diapositiva-" + ORDEN[0]);
  await expect.poll(() => imgs(page, ORDEN[1]).count()).toBe(cartas[ORDEN[1]].length);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test.describe("carrusel continuo con transición horizontal (movimiento normal)", () => {
  const pista = (page: Page) => page.getByTestId("carrusel-pista");
  const quieta = (page: Page) => expect(pista(page)).toHaveAttribute("data-moviendo", "false", { timeout: 10_000 });
  test.beforeEach(async ({ page }) => { await page.emulateMedia({ reducedMotion: "no-preference" }); });

  test("el último sigue hacia adelante con el primero y el anterior desde el primero lleva al último, sin pasar por los demás ni duplicar banners", async ({ page }) => {
    await go(page, "/");
    const ORDEN = await ordenPortada(page);
    // Sin duplicados: exactamente los banners del carrusel, un solo h1 y solo uno accesible (el resto inert).
    expect(await page.locator("[data-testid^=diapositiva-]").count()).toBe(ORDEN.length);
    expect(await page.locator("[data-testid^=diapositiva-]:not([inert])").count()).toBe(1);
    await page.getByTestId("carrusel-pausa").click(); // sin avance automático mientras se prueba
    const visitados = async (accion: () => Promise<void>) => {
      await page.evaluate(() => {
        const w = window as unknown as { __v: string[] };
        w.__v = [];
        new MutationObserver(() => { const a = document.querySelector("[data-testid^=diapositiva-][data-active=true]")?.getAttribute("data-testid"); if (a && w.__v[w.__v.length - 1] !== a) w.__v.push(a); }).observe(document.querySelector("[data-testid=carrusel-pista]")!, { attributes: true, subtree: true, attributeFilter: ["data-active"] });
      });
      await accion();
      await quieta(page);
      return page.evaluate(() => (window as unknown as { __v: string[] }).__v);
    };
    // Hacia atrás desde el primero: directo al último.
    expect(await visitados(() => page.getByTestId("carrusel-anterior").click())).toEqual(["diapositiva-" + ORDEN[ORDEN.length - 1]]);
    // Hacia adelante desde el último: directo al primero (una sola transición hacia la derecha, sin retroceder por los demás).
    expect(await visitados(() => page.getByTestId("carrusel-siguiente").click())).toEqual(["diapositiva-" + ORDEN[0]]);
    // Recorrido completo hacia adelante hasta volver al primero.
    for (const id of ORDEN.slice(1)) { await page.getByTestId("carrusel-siguiente").click(); await quieta(page); expect(await activo(page)).toBe("diapositiva-" + id); }
    await page.getByTestId("carrusel-siguiente").click();
    await quieta(page);
    expect(await activo(page)).toBe("diapositiva-" + ORDEN[0]);
  });

  test("la transición es un desplazamiento horizontal real (sin salto): el banner entrante se mueve en x mientras dura", async ({ page }) => {
    await go(page, "/");
    const ORDEN = await ordenPortada(page);
    await page.getByTestId("carrusel-pausa").click();
    const x = (id: string) => page.getByTestId("diapositiva-" + id).evaluate((e) => Math.round(e.getBoundingClientRect().left));
    const ancho = await page.getByTestId("carrusel").evaluate((e) => Math.round(e.getBoundingClientRect().width));
    await page.getByTestId("carrusel-anterior").click(); // primero → último (entra desde la izquierda)
    const muestras: number[] = [];
    for (let i = 0; i < 12; i++) { muestras.push(await x(ORDEN[ORDEN.length - 1])); await page.waitForTimeout(40); }
    await quieta(page);
    expect(muestras.some((m) => m < 0 && m > -ancho)).toBe(true); // en algún momento estuvo a medio camino
    expect(await x(ORDEN[ORDEN.length - 1])).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

  test("el avance automático y las flechas usan la misma transición y el último pasa al primero en el recorrido automático", async ({ page }) => {
    await page.clock.install();
    await go(page, "/");
    const ORDEN = await ordenPortada(page);
    await expect(page.getByTestId("carrusel")).toHaveAttribute("data-autoplay", "on");
    await page.getByTestId("indicador-" + ORDEN[ORDEN.length - 1]).click();
    await quieta(page);
    await page.getByRole("link", { name: "Cómo comprar" }).first().focus();
    await page.mouse.move(5, 5);
    await expect(page.getByTestId("carrusel")).toHaveAttribute("data-autoplay", "on");
    await page.clock.runFor(MS + 200);
    await expect(pista(page)).toHaveAttribute("data-moviendo", "true"); // arrancó la transición horizontal
    await quieta(page);
    expect(await activo(page)).toBe("diapositiva-" + ORDEN[0]);
  });
});

test("cada banner usa su propio arte, sus fotos de la colección y su paleta, sin deformar las fotos", async ({ page }) => {
  await go(page, "/");
  await page.getByTestId("carrusel").scrollIntoViewIfNeeded();
  const ORDEN = await ordenPortada(page);
  const fondos = new Set<string>();
  for (const id of ORDEN) {
    await page.getByTestId(`indicador-${id}`).click();
    await expect.poll(() => activo(page)).toBe(`diapositiva-${id}`);
    const d = page.getByTestId(`diapositiva-${id}`);
    await expect.poll(() => imgs(page, id).count()).toBe(cartas[id].length);
    const arte = d.getByTestId("banner-arte").locator("img").first();
    await expect(arte).toHaveJSProperty("complete", true);
    // espera a que carguen también el sobre y la caja (condición observable, no un tiempo)
    await expect.poll(() => d.getByTestId("banner-arte").locator("img").evaluateAll((l) => l.every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0))).toBe(true);
    const fotos = await d.getByTestId("banner-arte").locator("img").evaluateAll((l) => l.map((i) => decodeURIComponent((i as HTMLImageElement).currentSrc)));
    cartas[id].forEach((file, i) => expect(fotos[i]).toContain(file));
    const medidas = await d.getByTestId("banner-arte").locator("img").evaluateAll((l) => l.map((i) => { const im = i as HTMLImageElement; return { cargada: im.naturalWidth > 0, visible: im.offsetWidth > 0, razonFoto: im.naturalWidth / im.naturalHeight, razonCaja: im.offsetWidth / im.offsetHeight }; }));
    expect(medidas.every((m) => m.cargada && m.visible)).toBe(true);
    for (const m of medidas.slice(1)) expect(Math.abs(m.razonFoto - m.razonCaja) / m.razonFoto, id).toBeLessThan(0.03);
    fondos.add(await d.getByTestId(`banner-${id}`).evaluate((s) => (s as HTMLElement).style.getPropertyValue("--b2").trim() || (s as HTMLElement).style.getPropertyValue("--tone")));
    await expect(d.getByRole("heading", { level: 2 })).toHaveText(/.+/);
  }
  expect(fondos.size).toBe(ORDEN.length);
});

test("detalle de expansión: banner de su colección con h1; los botones llevan a sus secciones", async ({ page }) => {
  await go(page, "/expansiones/heat-wave-arena");
  const b = page.getByTestId("banner-heat-wave-arena");
  await expect(b.getByRole("heading", { level: 1 })).toHaveText(/Heat\s*Wave\s*Arena/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(b.getByRole("img", { name: /Ho-Oh ex/ })).toBeVisible();
  await expect(b.getByRole("link", { name: "Ver productos" })).toHaveAttribute("href", "#exp-prods");
  await expect(b.getByRole("link", { name: "Galería de cartas" })).toHaveAttribute("href", "#exp-cartas");
  await expect(b).toContainText("92 cartas");
  await b.getByRole("link", { name: "Galería de cartas" }).click();
  await expect(page).toHaveURL(/#exp-cartas$/);
  for (const slug of ["black-bolt", "white-flare", "inferno-x", "mega-dream-ex", "30th-celebration", "storm-emeralda", "abyss-eye"]) {
    await go(page, `/expansiones/${slug}`);
    await expect(page.getByTestId(`banner-${slug}`).getByRole("heading", { level: 1 })).toBeVisible();
  }
});
