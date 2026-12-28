import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";

const calls: string[] = [];
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => { calls.push(p); } }));
vi.mock("next/server", async (original) => ({ ...await original<typeof import("next/server")>(), after: (fn: () => void) => fn() }));
const refresh = vi.fn(async () => ({ ok: true, changed: true, rate10k: 1 }));
let row = { autoFetchedAt: null as number | null, autoProviderUpdatedAt: null as number | null };
vi.mock("@/db/client", () => ({ getDb: () => ({}) }));
vi.mock("@/features/fx/service", () => ({ getFxRow: async () => row, refreshRate: refresh }));
process.env.BETTER_AUTH_SECRET = "secreto-de-prueba-0123456789abcdef0123456789";

const { renewAfterAdmin } = await import("@/server/paginas");
const { POST } = await import("@/app/api/paginas/renovar/route");
const req = (path: string, method = "POST") => new Request(`https://tienda.test${path}`, { method });
const signed = (at = String(Date.now()), secret = process.env.BETTER_AUTH_SECRET!) =>
  new Request("https://tienda.test/api/paginas/renovar", { method: "POST", headers: { "x-renovar-at": at, "x-renovar-firma": createHmac("sha256", secret).update(`renovar-paginas:${at}`).digest("base64url") } });

beforeEach(() => { calls.length = 0; refresh.mockClear(); row = { autoFetchedAt: null, autoProviderUpdatedAt: null }; });

describe("qué renueva las páginas guardadas", () => {
  it("un cambio de precio, stock, venta o textos del panel las renueva", () => {
    for (const p of ["products/x", "stock", "ventas", "ventas/1/anular", "tienda/contenido", "singles", "fx", "marketing/ofertas-tienda", "compras", "envios"]) renewAfterAdmin(req(`/api/admin/${p}`));
    expect(calls).toHaveLength(10);
  });
  it("leer el panel o tocar algo privado no las renueva", () => {
    renewAfterAdmin(req("/api/admin/products/x", "GET"));
    for (const p of ["contabilidad/gastos", "compras/fotos", "marketing/recorte", "mercado"]) renewAfterAdmin(req(`/api/admin/${p}`));
    expect(calls).toHaveLength(0);
  });
});

describe("renovación diaria", () => {
  it("rechaza sin firma, con firma ajena o vencida", async () => {
    expect((await POST(req("/api/paginas/renovar"))).status).toBe(401);
    expect((await POST(signed(undefined, "otro"))).status).toBe(401);
    expect((await POST(signed(String(Date.now() - 6 * 60_000)))).status).toBe(401);
    expect(calls).toHaveLength(0);
  });
  it("trae el dólar si falta el del día y renueva", async () => {
    expect(await (await POST(signed())).json()).toEqual({ ok: true, dolar: "actualizado" });
    expect(refresh).toHaveBeenCalledOnce();
    expect(calls).toEqual(["/"]);
  });
  it("con el dólar del día ya cargado solo renueva", async () => {
    row = { autoFetchedAt: Date.now(), autoProviderUpdatedAt: Date.now() };
    expect(await (await POST(signed())).json()).toEqual({ ok: true, dolar: "al día" });
    expect(refresh).not.toHaveBeenCalled();
    expect(calls).toEqual(["/"]);
  });
});
