import { expect, test } from "@playwright/test";

// Lo que reciben WhatsApp, Instagram y Facebook al compartir un enlace.
test("cada página comparte una imagen propia, con dirección pública y del tamaño correcto", async ({ request, baseURL }) => {
  const esperadas: Record<string, RegExp> = {
    "/": /\/vistas\/inicio\.jpg$/, "/como-comprar": /\/vistas\/inicio\.jpg$/, "/mayorista-directo": /\/vistas\/mayorista\.jpg$/,
    "/sellados": /\/vistas\/sellados\.jpg$/, "/singles": /\/vistas\/singles\.jpg$/, "/expansiones/black-bolt": /\/vistas\/products\/.+\.jpg$/,
  };
  const ficha = (await (await request.get("/sellados")).text()).match(/href="(\/productos\/[^"?]+)"/)![1];
  esperadas[ficha] = /\/vistas\/products\/.+\.jpg$/;
  for (const [ruta, imagen] of Object.entries(esperadas)) {
    const html = await (await request.get(ruta, { headers: { "User-Agent": "WhatsApp/2.23.20.0" } })).text();
    const meta = (p: string) => html.match(new RegExp(`<meta (?:property|name)="${p}" content="([^"]*)"`))?.[1] ?? "";
    expect(meta("og:image"), ruta).toMatch(/^https:\/\/vasconcelo\.shop\//);
    expect(meta("og:image"), ruta).toMatch(imagen);
    expect([meta("og:image:width"), meta("og:image:height"), meta("twitter:card")], ruta).toEqual(["1200", "630", "summary_large_image"]);
    expect(meta("og:title").length, ruta).toBeGreaterThan(3);
    expect(meta("og:description").length, ruta).toBeGreaterThan(10);
    const foto = await request.get(meta("og:image").replace("https://vasconcelo.shop", baseURL!));
    expect([foto.status(), foto.headers()["content-type"]], ruta).toEqual([200, "image/jpeg"]);
  }
  expect((await request.get(`/images/uploads/vista/${"0".repeat(24)}.jpg`)).status()).toBe(404);
});
