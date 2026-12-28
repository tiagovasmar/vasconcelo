import { afterEach, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";

const clave = Symbol.for("__cloudflare-context__");
const g = globalThis as Record<symbol, unknown>;
const previa = process.env.DATABASE_URL;
afterEach(() => { delete g[clave]; if (previa === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = previa; });

describe("base por Hyperdrive en Cloudflare", () => {
  const opciones = () => (getDb().$client as unknown as { options: { host: string[]; ssl: unknown } }).options;
  it("usa la dirección de Hyperdrive, sin cifrado propio, y no la de Supabase", () => {
    process.env.DATABASE_URL = "postgres://u:c@aws-0-x.pooler.supabase.com:6543/postgres";
    g[clave] = { env: { HYPERDRIVE: { connectionString: "postgres://u:c@nombre-cualquiera.interno:5432/postgres" } }, ctx: {} };
    expect(opciones().host).toEqual(["nombre-cualquiera.interno"]); expect(opciones().ssl).toBe(false);
  });
  it("sin Hyperdrive sigue con DATABASE_URL cifrada", () => {
    process.env.DATABASE_URL = "postgres://u:c@aws-0-x.pooler.supabase.com:6543/postgres";
    g[clave] = { env: {}, ctx: {} };
    expect(opciones().host).toEqual(["aws-0-x.pooler.supabase.com"]); expect(opciones().ssl).toBe("require");
  });
});
