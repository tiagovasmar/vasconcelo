import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import * as z from "zod/v4";

/**
 * La API de salidas estructuradas rechaza esquemas con más de 16 parámetros «unión» (anyOf o null). Nuestras lecturas tienen muchos textos
 * opcionales (`z.string().nullable()`), así que hacia el proveedor se mandan como texto obligatorio («""» si no hay dato) y al volver se
 * convierten de nuevo a `null`. Los números, enums y objetos opcionales se dejan como están. El esquema original sigue siendo el contrato.
 */

type Def = { type: string; innerType?: z.ZodType; shape?: Record<string, z.ZodType>; element?: z.ZodType };
const def = (s: z.ZodType): Def => (s as unknown as { _zod: { def: Def } })._zod.def;
const isNullableString = (s: z.ZodType) => def(s).type === "nullable" && def(def(s).innerType!).type === "string";

export function toWireSchema(s: z.ZodType): z.ZodType {
  const d = def(s);
  const desc = s.description;
  if (isNullableString(s)) {
    const base = desc ?? d.innerType!.description;
    return z.string().describe(`${base ? `${base}. ` : ""}Si no hay dato, cadena vacía "".`);
  }
  let out: z.ZodType;
  if (d.type === "object") out = z.object(Object.fromEntries(Object.entries(d.shape!).map(([k, v]) => [k, toWireSchema(v)])));
  else if (d.type === "array") out = z.array(toWireSchema(d.element!));
  else if (d.type === "nullable") out = toWireSchema(d.innerType!).nullable();
  else return s;
  return desc ? out.describe(desc) : out;
}

export function fromWire(s: z.ZodType, v: unknown): unknown {
  const d = def(s);
  if (isNullableString(s)) return typeof v === "string" && v.trim() === "" ? null : v;
  if (d.type === "nullable") return v === null ? null : fromWire(d.innerType!, v);
  if (d.type === "object" && v && typeof v === "object" && !Array.isArray(v))
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, d.shape![k] ? fromWire(d.shape![k], x) : x]));
  if (d.type === "array" && Array.isArray(v)) return v.map((x) => fromWire(d.element!, x));
  return v;
}

/** Igual que `zodOutputFormat`, pero dentro del límite de uniones. `parsed_output` vuelve con `null` donde el original lo admite; validalo con el esquema original. */
export function compactOutputFormat<T extends z.ZodType>(schema: T) {
  const wire = zodOutputFormat(toWireSchema(schema) as z.ZodObject);
  return { ...wire, parse: (content: string) => fromWire(schema, wire.parse(content)) as z.infer<T> };
}

/** Cuenta los parámetros con uniones del esquema JSON que se manda (para la prueba del límite). */
export function countUnionParams(jsonSchema: unknown): number {
  if (!jsonSchema || typeof jsonSchema !== "object") return 0;
  const o = jsonSchema as Record<string, unknown>;
  let n = Array.isArray(o.type) || Array.isArray(o.anyOf) ? 1 : 0;
  for (const v of Object.values(o)) n += Array.isArray(v) ? v.reduce((a: number, x) => a + countUnionParams(x), 0) : countUnionParams(v);
  return n;
}
