/** Controles de texto del asistente: datos personales que no deben salir ni guardarse, e importes que la IA no puede inventar. */

/** Quita correos y números largos (teléfonos, DNI, tarjetas, CBU). Un presupuesto en pesos (hasta 7 cifras) se conserva. */
export function redact(text: string): string {
  return text
    .replace(/[^\s@<>]+@[^\s@<>]+\.[\w-]+(?:\.[\w-]+)*/g, "[correo]")
    .replace(/\+?\d(?:[\s().-]{0,2}\d){7,}/g, "[número]");
}

const norm = (raw: string): number => {
  const t = raw.replace(/[.,]+$/, "");
  const decimal = /[.,]\d{1,2}$/.exec(t);
  const whole = Number((decimal ? t.slice(0, decimal.index) : t).replace(/[.,]/g, ""));
  return decimal ? whole + Number(`0.${decimal[0].slice(1)}`) : whole;
};
const NUM = String.raw`\d[\d.,]*`;

/** Importes y porcentajes que aparecen en un texto, normalizados («$ 45.000», «45 mil», «USD 30,50», «10 %»). */
export function figures(text: string): Set<string> {
  const out = new Set<string>();
  const add = (kind: "$" | "%", raw: string, mult = 1) => { const n = norm(raw) * mult; if (Number.isFinite(n)) out.add(`${kind}${n}`); };
  const t = text.replace(/[\u00a0\u202f]/g, " ");
  for (const m of t.matchAll(new RegExp(`(${NUM})\\s?(?:mil|k|lucas)\\b`, "gi"))) add("$", m[1], 1000);
  const rest = t.replace(new RegExp(`(${NUM})\\s?(?:mil|k|lucas)\\b`, "gi"), " ");
  for (const m of rest.matchAll(new RegExp(`(?:\\$|USD|U\\$S|US\\$|ARS)\\s?(${NUM})`, "gi"))) add("$", m[1]);
  for (const m of rest.matchAll(new RegExp(`(${NUM})\\s?(?:pesos|d[oó]lares|usd|ars)(?![\\p{L}])`, "giu"))) add("$", m[1]);
  for (const m of rest.matchAll(new RegExp(`(${NUM})\\s?(?:%|por ciento)`, "gi"))) add("%", m[1]);
  return out;
}

/** ¿Todos los importes y porcentajes de la respuesta salen de los datos de la tienda o de lo que escribió la persona? */
export function figuresKnown(reply: string, known: Set<string>, userTexts: string[]): boolean {
  const said = new Set(userTexts.flatMap((u) => [...figures(u)]));
  // «Tengo 100000»: la persona puede escribir su presupuesto sin signo.
  for (const u of userTexts) for (const m of u.matchAll(new RegExp(NUM, "g"))) said.add(`$${norm(m[0])}`);
  return [...figures(reply)].every((f) => known.has(f) || said.has(f));
}
