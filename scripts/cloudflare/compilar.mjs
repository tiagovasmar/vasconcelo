// Compila la tienda para Cloudflare Workers y prepara las fotos. Necesita DATABASE_URL (las páginas fijas se arman acá). No publica nada.
import { spawnSync } from "node:child_process";
// Solo al compilar: más margen para la base. El 28/12/2026 una consulta lenta (límite normal: 10 s) hizo fallar una publicación.
const windows = process.platform === "win32" ? ["--require", "./scripts/cloudflare/enlaces-windows.cjs"] : [];
const correr = (...a) => { const r = spawnSync(process.execPath, [...windows, ...a], { stdio: "inherit", env: { DATABASE_CONNECT_TIMEOUT_S: "20", DATABASE_QUERY_TIMEOUT_MS: "45000", ...process.env, DESTINO: "cloudflare" } }); if (r.status !== 0) process.exit(r.status ?? 1); };
correr("node_modules/@opennextjs/cloudflare/dist/cli/index.js", "build", ...process.argv.slice(2));
correr("scripts/cloudflare/fotos.mjs");
