import { getDb } from "../../src/db/client";
import { refreshDue } from "../../src/features/mercado/service";

// Madrugada de Argentina (04:00–05:55), una página por corrida: cada tienda se lee como máximo una vez por día.
export const config = { schedule: "*/5 7,8 * * *" };

export default async function run() {
  const result = await refreshDue(getDb());
  if (result.length) console.log("Precios de otras tiendas", result);
}
