/** Una sola dirección: www y http pasan a https://vasconcelo.shop (antes lo hacía Netlify). */
export function direccionUnica(req: Request): Response | null {
  const url = new URL(req.url);
  if (url.hostname !== "www.vasconcelo.shop" && !(url.hostname === "vasconcelo.shop" && url.protocol === "http:")) return null;
  url.hostname = "vasconcelo.shop"; url.protocol = "https:"; url.port = "";
  return Response.redirect(url.href, req.method === "GET" || req.method === "HEAD" ? 301 : 308);
}
