import { describe, expect, it } from "vitest";
import * as z from "zod/v4";
import { compactOutputFormat, countUnionParams } from "@/features/ia/esquema";
import { SingleReading } from "@/features/singles/ia";
import { PhotoOutput } from "@/features/importaciones/fotos";

// La API rechaza (400) esquemas con más de 16 parámetros con uniones: los dos lectores deben quedar por debajo.
describe("esquemas de lectura con IA dentro del límite de uniones", () => {
  it("singles y compras mandan como máximo 16 uniones", () => {
    expect(countUnionParams(compactOutputFormat(SingleReading).schema)).toBeLessThanOrEqual(16);
    expect(countUnionParams(compactOutputFormat(PhotoOutput).schema)).toBeLessThanOrEqual(16);
  });

  it("los textos vacíos vuelven como null y el resto queda igual", () => {
    const s = z.object({ a: z.string().nullable(), b: z.number().int().nullable(), c: z.array(z.object({ d: z.string().nullable(), e: z.string() })), f: z.object({ g: z.string().nullable() }).nullable() });
    const out = compactOutputFormat(s).parse(JSON.stringify({ a: "", b: null, c: [{ d: "  ", e: "" }, { d: "x", e: "y" }], f: { g: "123456789012345678901" } }));
    expect(out).toEqual({ a: null, b: null, c: [{ d: null, e: "" }, { d: "x", e: "y" }], f: { g: "123456789012345678901" } });
    expect(s.safeParse(out).success).toBe(true);
  });
});

import { SingleReadingWire, fromWireReading } from "@/features/singles/ia";
describe("lectura de cartas: forma plana hacia el proveedor", () => {
  it("queda dentro del límite y vuelve al formato con confianza por campo", () => {
    const f = compactOutputFormat(SingleReadingWire);
    expect(countUnionParams(f.schema)).toBeLessThanOrEqual(16);
    const empty = (k: string) => ["franchise","character_name","card_name","set_name","set_code","card_number","rarity","variant","illustration_type","grader_other","grade","grade_label","label_type","cert_number","condition_note"].includes(k);
    const wire = { is_trading_card: true, items_in_photo: 1, target_found: true, bbox: null, rotation_degrees: 0, photo_kind: "foto_de_producto", looks_like_supplier_reference: false, image_quality: "buena",
      ...Object.fromEntries(["franchise","character_name","card_name","set_name","set_code","card_number","rarity","variant","illustration_type","grader_other","grade","grade_label","label_type","cert_number","condition_note"].map((k) => [k, ""])),
      card_name: "N's Reshiram", grade: "9", year: null, language: "ja", graded: true, grader: "PCG", notes: "",
      medium_confidence: ["language"], low_confidence: ["cert_number"] };
    const r = SingleReading.safeParse(fromWireReading(f.parse(JSON.stringify(wire)) as Record<string, unknown>));
    expect(r.success).toBe(true);
    const out = r.data!;
    expect(out.card_name).toEqual({ value: "N's Reshiram", confidence: "alta" });
    expect(out.cert_number).toEqual({ value: null, confidence: "baja" });
    expect(out.rarity).toEqual({ value: null, confidence: "baja" });
    expect(out.language).toEqual({ value: "ja", confidence: "media" });
    expect(out.year).toEqual({ value: null, confidence: "baja" });
    expect(out.notes).toBeNull();
    expect(empty("grade")).toBe(true);
  });
});
