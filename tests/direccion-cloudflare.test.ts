import { expect, it } from "vitest";
import { direccionUnica } from "../cloudflare/direccion";

const ir = (u: string, method = "GET") => { const r = direccionUnica(new Request(u, { method })); return r && [r.status, r.headers.get("location")]; };
it("www y http pasan a https://vasconcelo.shop conservando la página", () => {
  expect(ir("https://www.vasconcelo.shop/sellados?disp=stock")).toEqual([301, "https://vasconcelo.shop/sellados?disp=stock"]);
  expect(ir("http://vasconcelo.shop/")).toEqual([301, "https://vasconcelo.shop/"]);
  expect(ir("https://www.vasconcelo.shop/api/pagos", "POST")).toEqual([308, "https://vasconcelo.shop/api/pagos"]);
});
it("la dirección buena y la copia provisoria no redirigen", () => {
  expect(ir("https://vasconcelo.shop/carrito")).toBeNull();
  expect(ir("https://vasconcelo.ejemplo.workers.dev/")).toBeNull();
});
