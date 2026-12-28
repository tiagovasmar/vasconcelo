// Publica lo compilado. Cloudflare rechaza la publicación si el programa tarda más de 1 s en arrancar en la máquina que lo valida (error 10021); el mismo programa
// dio 0,45 s, 0,59 s y más de 1 s el 28/12/2026. Solo ese error se reintenta: si se rechaza, sigue en línea la versión anterior.
import { spawnSync } from "node:child_process";
// Primero www y http (wrangler.direccion.jsonc): si no se pudiera, la tienda no se publica y sigue la versión anterior.
const seco = process.argv.includes("--dry-run") ? ["--dry-run"] : [];
const dir = spawnSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "deploy", "-c", "wrangler.direccion.jsonc", ...seco], { stdio: "inherit" });
if (dir.status !== 0) process.exit(dir.status || 1);
const INTENTOS = 6;
for (let i = 1; i <= INTENTOS; i++) {
  const r = spawnSync(process.execPath, ["node_modules/@opennextjs/cloudflare/dist/cli/index.js", "deploy", ...process.argv.slice(2)], { encoding: "utf8", maxBuffer: 1 << 28 });
  const texto = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  process.stdout.write(texto);
  if (r.status === 0) process.exit(0);
  if (!/10021|startup limits|startup exceeded/i.test(texto) || i === INTENTOS) process.exit(r.status || 1);
  console.log(`\nArranque lento en la validación: reintento ${i + 1} de ${INTENTOS}.`);
}
