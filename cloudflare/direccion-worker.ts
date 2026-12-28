import { direccionUnica } from "./direccion";

/** Programa aparte y mínimo para www y http: las páginas guardadas no distinguen dominio, así que esas direcciones no pueden llegar a la tienda. */
const worker = { fetch: (req: Request): Response => direccionUnica(req) ?? new Response("No encontrado", { status: 404 }) };
export default worker;
