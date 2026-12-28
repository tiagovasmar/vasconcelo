import { verifyText } from "./secret";

/** Pedido de una tarea programada: fecha y hora firmadas con el secreto del servidor (vence a los 5 minutos). */
export function tareaFirmada(req: Request, nombre: string): boolean {
  const at = req.headers.get("x-renovar-at") ?? "";
  return /^\d{13}$/.test(at) && Math.abs(Date.now() - Number(at)) <= 5 * 60_000 && verifyText(`${nombre}:${at}`, req.headers.get("x-renovar-firma") ?? "");
}
