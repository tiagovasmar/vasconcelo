import { createHmac } from "node:crypto";
import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { tareaFirmada } from "@/server/tarea-firmada";
import { authSecret } from "@/server/secret";
import { POST } from "@/app/api/tareas/[tarea]/route";

const pedido = (nombre: string, at = Date.now(), clave = authSecret()) => new Request("https://tienda.test/api/tareas/" + nombre, { method: "POST",
  headers: { "x-renovar-at": String(at), "x-renovar-firma": createHmac("sha256", clave).update(`${nombre}:${at}`).digest("base64url") } });
const llamar = (req: Request, tarea: string) => POST(req, { params: Promise.resolve({ tarea }) });

describe("tareas programadas en Cloudflare", () => {
  it("la firma vale para su tarea, con la clave del servidor y por cinco minutos", () => {
    expect(tareaFirmada(pedido("precios-cartas"), "precios-cartas")).toBe(true);
    expect(tareaFirmada(pedido("precios-cartas"), "precios-mercado")).toBe(false);
    expect(tareaFirmada(pedido("precios-cartas", Date.now() - 6 * 60_000), "precios-cartas")).toBe(false);
    expect(tareaFirmada(pedido("precios-cartas", Date.now(), "otra-clave"), "precios-cartas")).toBe(false);
    expect(tareaFirmada(new Request("https://tienda.test/"), "precios-cartas")).toBe(false);
  });
  it("sin firma, o con una tarea que no existe, no hace nada", async () => {
    const red = vi.spyOn(globalThis, "fetch");
    expect((await llamar(new Request("https://tienda.test/", { method: "POST" }), "precios-mercado")).status).toBe(401);
    expect((await llamar(pedido("toString"), "toString")).status).toBe(401);
    expect(red).not.toHaveBeenCalled(); red.mockRestore();
  });
  it("los horarios son los de Netlify y cada uno tiene su tarea", () => {
    const crons = [...fs.readFileSync("wrangler.jsonc", "utf8").match(/"crons": \[(.*)\]/)![1].matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort();
    const netlify = fs.readdirSync("netlify/functions").map((f) => fs.readFileSync("netlify/functions/" + f, "utf8").match(/schedule: "([^"]+)"/)![1]).sort();
    const worker = [...fs.readFileSync("cloudflare/worker.ts", "utf8").matchAll(/"([^"]+)": "\/api\//g)].map((m) => m[1]).sort();
    expect(crons).toEqual(netlify); expect(worker).toEqual(netlify);
  });
});
