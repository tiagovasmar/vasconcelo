// Compila la tienda para Cloudflare Workers y prepara las fotos. Necesita DATABASE_URL (las páginas fijas se arman acá). No publica nada.
import { spawnSync } from "node:child_process";
const windows = process.platform === "win32" ? ["--require", "./scripts/cloudflare/enlaces-windows.cjs"] : [];
const correr = (...a) => { const r = spawnSync(process.execPath, [...windows, ...a], { stdio: "inherit", env: { ...process.env, DESTINO: "cloudflare" } }); if (r.status !== 0) process.exit(r.status ?? 1); };
correr("node_modules/@opennextjs/cloudflare/dist/cli/index.js", "build", ...process.argv.slice(2));
correr("scripts/cloudflare/fotos.mjs");
