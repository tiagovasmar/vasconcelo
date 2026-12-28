/**
 * Qué se guarda al lado del visitante (Workers Cache, `cache.enabled` en wrangler.jsonc). Regla: por defecto, NADA.
 * Solo las páginas públicas que la tienda ya tiene armadas, iguales para todos. Cloudflare guarda dos horas cualquier respuesta sin indicación
 * y no mira cookies ni dominio: por eso todo lo demás sale marcado `no-store`. Ver docs/CLOUDFLARE.md.
 */
const BORDE = "Cloudflare-CDN-Cache-Control";
/** 5 minutos fresca; después se entrega igual y se rehace por detrás. Un cambio del panel la borra en el acto (open-next.config.ts). */
const PAGINA = "public, max-age=300, stale-while-revalidate=86400";

export function esPaginaPublica(req: Request, res: Response): boolean {
  const { pathname, hostname } = new URL(req.url);
  return (req.method === "GET" || req.method === "HEAD") && res.status === 200 && res.headers.get("x-opennext-cache") === "HIT" && !res.headers.has("Set-Cookie")
    // Entrega la cookie de invitado que ata el pedido a quien lo hizo: guardada, dejaría de darla.
    && pathname !== "/mayorista-directo" && !/^\/(admin|api|cuenta|carrito|compra|pedido|seguimiento)(\/|$)/.test(pathname) && !hostname.endsWith(".workers.dev");
}

/** `sePuedeBorrar`: sin forma de borrar las copias al cambiar un precio, no se guarda ninguna (por ejemplo, en el motor local). */
export function marcarBorde(req: Request, res: Response, sePuedeBorrar: boolean): void {
  if (sePuedeBorrar && esPaginaPublica(req, res)) {
    res.headers.set(BORDE, PAGINA);
    // Las copias no distinguen dominio ni http/https: sin esto, http:// y www recibirían la página en vez de la redirección a https://vasconcelo.shop.
    res.headers.append("Vary", "Host, X-Forwarded-Proto");
    // El navegador siempre pregunta: a él no se le puede borrar la copia.
    res.headers.set("Cache-Control", "public, max-age=0, must-revalidate");
    return;
  }
  // Fotos subidas desde el panel: el nombre cambia con el contenido.
  const foto = res.status === 200 && new URL(req.url).pathname.startsWith("/images/uploads/") && /immutable/.test(res.headers.get("Cache-Control") ?? "");
  if (!foto) res.headers.set(BORDE, "no-store");
}
