import { signText } from "../../src/server/secret";

// Argentina: 00:05 (terminan las ofertas del día anterior), 11:05 (abre el mercado: dólar del día) y 12:05 (por si a las 11 no estaba publicado).
export const config = { schedule: "5 3,14,15 * * *" };

export default async function run() {
  const base = (process.env.BETTER_AUTH_URL || process.env.URL || "").replace(/\/+$/, "");
  if (!base) throw new Error("Falta BETTER_AUTH_URL o URL.");
  const at = String(Date.now());
  const res = await fetch(`${base}/api/paginas/renovar`, { method: "POST", headers: { "x-renovar-at": at, "x-renovar-firma": signText(`renovar-paginas:${at}`) } });
  if (!res.ok) throw new Error(`No se pudieron renovar las páginas (HTTP ${res.status}).`);
  console.log("Páginas renovadas", await res.json());
}
