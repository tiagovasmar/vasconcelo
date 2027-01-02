import { afterAll, beforeAll, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { catalog } from "@/content/catalog";
import { paraCompartir, vistaDeFoto } from "@/content/vistas";
import { vistaDeSubida } from "@/server/vista-previa";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vistas-"));
beforeAll(() => { vi.stubEnv("STORAGE_DRIVER", "local"); vi.stubEnv("UPLOADS_DIR", dir); });
afterAll(() => { vi.unstubAllEnvs(); fs.rmSync(dir, { recursive: true, force: true }); });

it("cada producto del catálogo tiene su vista previa (si falla: node --import tsx scripts/vistas-previas.mjs)", () => {
  const sin = catalog.products.filter((p) => !p.retired && p.images[0] && fs.existsSync(`public${p.images[0].src}`) && !vistaDeFoto(p.images[0].src));
  expect(sin.map((p) => p.slug)).toEqual([]);
});

it("las imágenes de las secciones miden 1200×630 y pesan poco (WhatsApp descarta las pesadas)", async () => {
  for (const s of ["inicio", "mayorista", "singles", "sellados", "proximamente"] as const) {
    const url = (paraCompartir(s).openGraph!.images as Array<{ url: string }>)[0].url, f = `public${url}`;
    expect(await sharp(f).metadata()).toMatchObject({ format: "jpeg", width: 1200, height: 630 });
    expect(fs.statSync(f).size).toBeLessThan(300_000);
  }
});

it("sin foto utilizable usa la de la sección", () => {
  for (const src of [undefined, "/images/no-existe.webp", "https://otro.sitio/x.jpg"]) expect(JSON.stringify(paraCompartir("singles", src))).toContain("/vistas/singles.jpg");
});

it("una foto subida se arma una vez, queda guardada y no acepta nombres ajenos", async () => {
  const id = "a".repeat(24);
  fs.writeFileSync(path.join(dir, `${id}.webp`), await sharp({ create: { width: 900, height: 1200, channels: 3, background: "#c01414" } }).webp().toBuffer());
  for (const src of [`/images/uploads/${id}.webp`, `/images/uploads/${id}-t.webp`]) expect(vistaDeFoto(src)).toBe(`/images/uploads/vista/${id}.jpg`);
  const v = (await vistaDeSubida(`${id}.jpg`))!;
  expect(await sharp(v).metadata()).toMatchObject({ format: "jpeg", width: 1200, height: 630 });
  const centro = await sharp(v).extract({ left: 600, top: 300, width: 1, height: 1 }).raw().toBuffer();
  expect(centro[0]).toBeGreaterThan(150);
  fs.rmSync(path.join(dir, `${id}.webp`));
  expect((await vistaDeSubida(`${id}.jpg`))!.equals(v)).toBe(true);
  for (const mala of ["../secreto.jpg", `${id}.webp`, `${"b".repeat(24)}.jpg`]) expect(await vistaDeSubida(mala)).toBeNull();
});
