import util from "node:util";
// En Workers `util.debuglog` escribe siempre, aun sin NODE_DEBUG: el lector de Excel volcaba el contenido de la planilla (nombres, precios pagados) en los registros.
// Tiene que ser el primer import de worker.ts: las librerías piden su registrador al cargarse.
util.debuglog = (() => Object.assign(() => {}, { enabled: false })) as unknown as typeof util.debuglog;
