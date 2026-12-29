import "./silencio";
import { createHmac } from "node:crypto";
import { cache } from "cloudflare:workers";
import { marcarBorde, sinRastreo } from "./borde";
import { direccionUnica } from "./direccion";
// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- el archivo existe solo después de compilar
// @ts-ignore Lo genera `opennextjs-cloudflare build`.
import tienda from "../.open-next/worker.js";
// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- el archivo existe solo después de compilar
// @ts-ignore Clases que usa la caché de páginas.
import { DOQueueHandler as Cola } from "../.open-next/worker.js";
// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- el archivo existe solo después de compilar
// @ts-ignore Clases que usa la caché de páginas.
export { DOShardedTagCache } from "../.open-next/worker.js";

/** La renovación de una página se pide a la propia tienda: sin `no-store` contestaría la copia guardada y nunca se rehacía. */
export class DOQueueHandler extends Cola {
  constructor(ctx: unknown, env: { WORKER_SELF_REFERENCE: { fetch(r: string, i?: object): Promise<Response> } }) {
    super(ctx, env);
    (this as unknown as { service: object }).service = { fetch: (r: string, i?: object) => env.WORKER_SELF_REFERENCE.fetch(r, { ...i, cache: "no-store" }) };
  }
}

// Se mira en cada visita: al arrancar el programa todavía no está disponible.
const sePuedeBorrar = () => typeof (cache as { purge?: unknown } | undefined)?.purge === "function";
(globalThis as { __borrarBorde?: () => Promise<void> }).__borrarBorde = async () => {
  if (!sePuedeBorrar()) return;
  // Cloudflare admite 25 borrados seguidos y 5 por minuto: si se pasa, se reintenta una vez. Lo que quedara vence solo a los 5 minutos.
  for (let i = 0; i < 2; i++) {
    const r = await cache.purge({ purgeEverything: true }).catch((e: unknown) => ({ success: false, errors: [String(e)] }));
    if (r.success) return;
    console.error("No se pudieron borrar las páginas guardadas", JSON.stringify(r.errors));
    if (i === 0) await new Promise((ok) => setTimeout(ok, 13_000));
  }
};

type Env = { ASSETS: { fetch(r: Request | URL | string): Promise<Response> }; WORKER_SELF_REFERENCE: { fetch(r: Request): Promise<Response> }; BETTER_AUTH_SECRET: string; BETTER_AUTH_URL: string } & Record<string, unknown>;
type Ctx = { waitUntil(p: Promise<unknown>): void; passThroughOnException(): void };

/** Horario (UTC, igual que wrangler.jsonc) → tarea de src/app/api/tareas/[tarea]. */
const TAREAS: Record<string, string> = {
  "5 3,14,15 * * *": "/api/paginas/renovar",
  "0,8,16,24,32,40,48 22 * * *": "/api/tareas/precios-cartas",
  "*/5 7,8 * * *": "/api/tareas/precios-mercado",
};
const ANCHOS = [128, 256, 384, 640, 828, 1200];

/** Fotos de la tienda: versiones ya achicadas al compilar (scripts/cloudflare/fotos.mjs). No usan Cloudflare Images, que cobra por transformación. */
async function foto(url: URL, req: Request, env: Env, ctx: Ctx): Promise<Response | null> {
  const src = url.searchParams.get("url") ?? "", w = Number(url.searchParams.get("w"));
  if (!/^\/images\/[\w./-]+$/.test(src) || src.includes("..") || !(w >= 16 && w <= 3840)) return new Response("Foto no válida", { status: 400 });
  if (src.startsWith("/images/uploads/")) {
    const destino = new URL(w <= 384 ? src.replace(/(?<!-t)\.webp$/, "-t.webp") : src, url);
    return tienda.fetch(new Request(destino, { headers: req.headers }), env, ctx);
  }
  const ancho = ANCHOS.find((a) => a >= w);
  for (const ruta of [...(ancho ? [`/_fotos/${ancho}${src.replace(/\.\w+$/, "")}.webp`] : []), src]) {
    const r = await env.ASSETS.fetch(new URL(ruta, url));
    if (r.ok) return new Response(r.body, { headers: { "Content-Type": r.headers.get("Content-Type") ?? "image/webp", "Cache-Control": "public, max-age=2592000, stale-while-revalidate=86400", "X-Content-Type-Options": "nosniff" } });
  }
  return new Response("No existe", { status: 404 });
}

const worker = {
  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    const url = new URL(req.url);
    const otra = direccionUnica(req);
    if (otra) return new Response(null, { status: otra.status, headers: { Location: otra.headers.get("Location")!, "Cloudflare-CDN-Cache-Control": "no-store" } });
    const limpia = sinRastreo(req);
    if (limpia) {
      // Se pide a la propia tienda para recibir la copia guardada. Esta respuesta no se guarda: la dirección no se repite.
      const res = await env.WORKER_SELF_REFERENCE.fetch(new Request(limpia, { method: req.method, headers: req.headers, redirect: "manual" }));
      const out = new Response(res.body, res);
      out.headers.set("Cloudflare-CDN-Cache-Control", "no-store");
      return out;
    }
    if (url.pathname === "/_next/image") return (await foto(url, req, env, ctx))!;
    // La IP del visitante la informa Cloudflare. Se pisa el encabezado que ya lee la tienda: si llegara escrito desde afuera, permitiría saltear los límites de uso.
    const headers = new Headers(req.headers), ip = req.headers.get("cf-connecting-ip");
    if (ip) headers.set("x-nf-client-connection-ip", ip); else headers.delete("x-nf-client-connection-ip");
    const res: Response = await tienda.fetch(new Request(req, { headers }), env, ctx);
    const out = new Response(res.body, res);
    out.headers.set("X-Content-Type-Options", "nosniff");
    if (!out.headers.has("Referrer-Policy")) out.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    // La dirección provisoria (…workers.dev) es una copia de la tienda: no tiene que aparecer en buscadores.
    if (url.hostname.endsWith(".workers.dev")) out.headers.set("X-Robots-Tag", "noindex, nofollow");
    marcarBorde(req, out, sePuedeBorrar());
    return out;
  },
  async scheduled(ev: { cron: string; scheduledTime: number }, env: Env, ctx: Ctx): Promise<void> {
    // Un solo programador a la vez: quedan apagadas mientras Netlify siga haciendo estas mismas tareas sobre la misma base.
    if (env.TAREAS_ACTIVAS !== "1") return console.log("Tareas apagadas (TAREAS_ACTIVAS)");
    const ruta = TAREAS[ev.cron];
    if (!ruta) throw new Error(`Horario sin tarea: ${ev.cron}`);
    const at = String(Date.now()), nombre = ruta === "/api/paginas/renovar" ? "renovar-paginas" : ruta.split("/").pop()!;
    const firma = createHmac("sha256", env.BETTER_AUTH_SECRET).update(`${nombre}:${at}`).digest("base64url");
    const res: Response = await tienda.fetch(new Request(new URL(ruta, env.BETTER_AUTH_URL), { method: "POST", headers: { "x-renovar-at": at, "x-renovar-firma": firma, "x-tarea-hora": String(ev.scheduledTime) } }), env, ctx);
    const texto = (await res.text()).slice(0, 500);
    if (!res.ok) throw new Error(`${nombre}: HTTP ${res.status} ${texto}`);
    console.log(nombre, texto);
  },
};
export default worker;
