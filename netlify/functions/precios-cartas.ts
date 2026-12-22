import { getDb } from "../../src/db/client";
import { latestBuild } from "../../src/features/card-market/japan";
import { refreshBatch } from "../../src/features/card-market/store";

// 19:00–19:48 de Argentina. Cada expansión se consulta como máximo una vez por nueva publicación.
export const config = { schedule: "0,8,16,24,32,40,48 22 * * *" };

export default async function run() {
  const batch = Math.min(6, Math.floor(new Date().getUTCMinutes() / 8));
  const result = await refreshBatch(getDb(), await latestBuild(), batch);
  console.log("Precios Pokémon Japón", batch, result);
  if (result.failed.length) throw new Error("Revisar colecciones: " + result.failed.join(", "));
}
