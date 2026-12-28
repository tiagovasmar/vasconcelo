/* eslint-disable @typescript-eslint/no-require-imports -- se carga con --require */
// Windows no deja crear enlaces simbólicos de carpetas sin permisos de administrador; las «junctions» sí, y sirven igual para compilar.
const fs = require("node:fs"), path = require("node:path"), { syncBuiltinESMExports } = require("node:module");
const original = fs.symlinkSync;
fs.symlinkSync = (destino, enlace, tipo) => {
  const real = path.resolve(path.dirname(enlace), destino);
  return fs.existsSync(real) && fs.statSync(real).isDirectory() ? original(real, enlace, "junction") : original(destino, enlace, tipo);
};
syncBuiltinESMExports();
