import { expect, it } from "vitest";
import { marcarBorde, sinRastreo } from "../cloudflare/borde";

const O = "https://vasconcelo.shop", CDN = "Cloudflare-CDN-Cache-Control";
const pasar = (u: string, h: Record<string, string> = { "x-opennext-cache": "HIT" }, status = 200, method = "GET", sePuedeBorrar = true) => {
  const res = new Response(null, { status, headers: { "Cache-Control": "s-maxage=85471, stale-while-revalidate=2592000", ...h } });
  marcarBorde(new Request(u, { method }), res, sePuedeBorrar);
  return res.headers;
};
it("guarda las páginas públicas ya armadas y el navegador siempre vuelve a preguntar", () => {
  for (const p of ["/", "/sellados", "/singles", "/productos/aura-seeker-caja", "/mayorista-directo"]) {
    expect(pasar(O + p).get(CDN)).toMatch(/^public, max-age=300/);
    expect(pasar(O + p).get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
  }
});
it("http y www no reciben la copia de https, y se conserva lo que ya separaba Next", () => {
  expect(pasar(O + "/", { "x-opennext-cache": "HIT", Vary: "RSC" }).get("Vary")).toBe("RSC, Host, X-Forwarded-Proto");
});
it("nunca guarda lo privado, lo que da una cookie ni lo que se arma en el momento", () => {
  for (const p of ["/admin", "/admin/pedidos", "/api/account", "/cuenta", "/cuenta/ingresar", "/carrito"]) expect(pasar(O + p).get(CDN)).toBe("no-store");
  expect(pasar(O + "/", { "x-opennext-cache": "HIT", "Set-Cookie": "a=1" }).get(CDN)).toBe("no-store");
  expect(pasar(O + "/sellados?disp=stock", {}).get(CDN)).toBe("no-store");
  expect(pasar(O + "/", { "x-opennext-cache": "STALE" }).get(CDN)).toBe("no-store");
  expect(pasar(O + "/no-existe", undefined, 404).get(CDN)).toBe("no-store");
  expect(pasar(O + "/", undefined, 200, "POST").get(CDN)).toBe("no-store");
  expect(pasar("https://vasconcelo.x.workers.dev/").get(CDN)).toBe("no-store");
});
it("si las copias no se pueden borrar, no se guarda ninguna", () => {
  expect(pasar(O + "/", undefined, 200, "GET", false).get(CDN)).toBe("no-store");
});
it("las fotos subidas conservan su indicación y las que faltan no se guardan", () => {
  expect(pasar(O + "/images/uploads/a.webp", { "Cache-Control": "public, max-age=31536000, immutable" }).get(CDN)).toBeNull();
  expect(pasar(O + "/images/uploads/a.webp", { "Cache-Control": "public, max-age=30" }, 404).get(CDN)).toBe("no-store");
});
it("los enlaces de Instagram usan la misma copia, sin tocar filtros, páginas privadas ni navegación interna", () => {
  const limpia = (u: string, i?: RequestInit) => sinRastreo(new Request(O + u, i));
  expect(limpia("/mayorista-directo?utm_source=instagram&utm_medium=reel&fbclid=abc")).toBe(O + "/mayorista-directo");
  expect(limpia("/?igsh=x")).toBe(O + "/");
  for (const u of ["/mayorista-directo", "/sellados?disp=stock", "/sellados?q=caja&fbclid=a", "/carrito?fbclid=a", "/pedido/TT-1?utm_source=a", "/admin?fbclid=a", "/api/x?fbclid=a"]) expect(limpia(u)).toBeNull();
  expect(limpia("/?fbclid=a", { method: "POST" })).toBeNull();
  expect(limpia("/?fbclid=a", { headers: { RSC: "1" } })).toBeNull();
});
