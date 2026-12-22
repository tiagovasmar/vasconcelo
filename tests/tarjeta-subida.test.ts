import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cardCycleFiles } from "@/db/schema";
import { readFileWithAi } from "@/features/contabilidad/lectura-ia";
import type { StatementReader } from "@/features/contabilidad/lector-ia";
import { deleteCardFile, readCycleFile, createCard, createCycle, sniffCardFileType, uploadCycleFile } from "@/features/contabilidad/tarjetas";
import { SupabasePrivateReceiptStore } from "@/server/receipt-store";
import { openTestDb, type TestDb } from "./helpers/pg";

/**
 * Subida de capturas a la conciliación de tarjeta.
 * Reproduce el error real del 21/12/2026: la misma captura subida a un segundo ciclo «no se pudo subir» nunca más.
 */
const email = "admin@example.test";
let db: TestDb;
let n = 0;
const key = () => `prueba-sub-${String(++n).padStart(10, "0")}`;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);
const file = (head: Buffer, name: string, type: string, body = "contenido") => new File([Buffer.concat([head, Buffer.from(body)])], name, { type });

beforeEach(async () => {
  db = await openTestDb({ max: 5 });
  n = 0;
  process.env.RECEIPTS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tarjeta-subida-"));
});

async function cycle() {
  const { cardId } = await createCard(db, { alias: "Visa negocio", last4: "4242" });
  const { cycleId } = await createCycle(db, { idempotencyKey: key(), cardId, startsOn: "2026-11-26", endsOn: "2026-12-25" }, email);
  return cycleId;
}

describe("subida de capturas del resumen", () => {
  it("borra solo el adjunto elegido y protege una nueva carga de una eliminación vieja", async () => {
    const cycleId=await cycle(),other=await cycle();
    const image=file(JPEG,"foto.jpeg","image/jpeg");
    const {fileId}=await uploadCycleFile(db,cycleId,image);
    const second=await uploadCycleFile(db,other,image);
    const createdAt=(await readCycleFile(db,fileId))!.file.createdAt;
    const input={cycleId,fileId,createdAt};
    await deleteCardFile(db,input);
    expect(await readCycleFile(db,fileId)).toBeFalsy();
    expect((await readCycleFile(db,second.fileId))?.data).toBeTruthy();
    await uploadCycleFile(db,cycleId,image);
    await expect(deleteCardFile(db,input)).rejects.toMatchObject({status:409});
  });
  it("la misma captura se puede subir a dos ciclos distintos (causa del «no se pudo subir»)", async () => {
    const a = await cycle();
    const { cardId } = await createCard(db, { alias: "Visa negocio", last4: "4242" });
    const { cycleId: b } = await createCycle(db, { idempotencyKey: key(), cardId, startsOn: "2026-12-26", endsOn: "2027-01-25" }, email);
    const shot = () => file(JPEG, "WhatsApp Image 2026-12-20.jpeg", "image/jpeg", "misma-captura");
    const first = await uploadCycleFile(db, a, shot());
    const second = await uploadCycleFile(db, b, shot());
    expect(second.duplicate).toBe(false);
    expect(second.fileId).not.toBe(first.fileId);
    expect((await db.select().from(cardCycleFiles).where(eq(cardCycleFiles.cycleId, b))).length).toBe(1);
  });

  it("reintentar no duplica el archivo ni la fila, y devuelve el mismo id", async () => {
    const c = await cycle();
    const one = await uploadCycleFile(db, c, file(PNG, "captura.png", "image/png"));
    const again = await uploadCycleFile(db, c, file(PNG, "captura (1).png", "image/png"));
    expect(again).toMatchObject({ fileId: one.fileId, duplicate: true });
    const parallel = await Promise.all([1, 2, 3].map(() => uploadCycleFile(db, c, file(PNG, "otra.png", "image/png", "paralela"))));
    expect(new Set(parallel.map((p) => p.fileId)).size).toBe(1);
    expect((await db.select().from(cardCycleFiles).where(eq(cardCycleFiles.cycleId, c))).length).toBe(2);
  });

  it("si el almacén ya tenía el objeto (carga cortada antes de registrarse), lo reutiliza en vez de fallar", async () => {
    // Respuesta real de Supabase cuando el objeto ya existe y x-upsert es false.
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ statusCode: "409", error: "Duplicate", message: "The resource already exists" }), { status: 400 }));
    const store = new SupabasePrivateReceiptStore({ url: "https://x.supabase.co", key: "sb_secret_x", bucket: "payment-receipts" }, fetchFn as unknown as typeof fetch);
    await expect(store.put("k", Buffer.from("a"), "image/png", { ifExists: "keep" })).resolves.toBeUndefined();
    await expect(store.put("k", Buffer.from("a"), "image/png")).rejects.toMatchObject({ code: "already_exists", status: 409 });
    const denied = new SupabasePrivateReceiptStore({ url: "https://x.supabase.co", key: "sb_secret_x", bucket: "payment-receipts" }, (async () => new Response(JSON.stringify({ statusCode: "403", message: "invalid signature" }), { status: 400 })) as unknown as typeof fetch);
    await expect(denied.put("k", Buffer.from("a"), "image/png")).rejects.toMatchObject({ code: "storage_auth" });
  });

  it("acepta JPG, JPEG, PNG, WEBP y PDF por su contenido, aunque WhatsApp mande otro tipo o ninguno", async () => {
    const c = await cycle();
    const cases: Array<[File, string]> = [
      [file(JPEG, "WhatsApp Image.jpeg", "image/jpeg", "1"), "image/jpeg"],
      [file(JPEG, "foto.jpg", "image/jpg", "2"), "image/jpeg"],
      [file(JPEG, "IMG-20261220-WA0001", "", "3"), "image/jpeg"],
      [file(JPEG, "descarga.bin", "application/octet-stream", "4"), "image/jpeg"],
      [file(PNG, "captura.PNG", "image/png", "5"), "image/png"],
      [file(WEBP, "sticker.webp", "image/webp", "6"), "image/webp"],
      [file(Buffer.from("%PDF-1.7\n"), "resumen.pdf", "application/pdf", "7"), "application/pdf"],
    ];
    for (const [f, type] of cases) expect((await uploadCycleFile(db, c, f)).contentType).toBe(type);
  });

  it("explica la causa real cuando rechaza un archivo", async () => {
    const c = await cycle();
    const heic = new File([Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypheic"), Buffer.from("xxxx")])], "IMG_0001.HEIC", { type: "image/heic" });
    await expect(uploadCycleFile(db, c, heic)).rejects.toMatchObject({ status: 415, message: expect.stringMatching(/HEIC/) });
    await expect(uploadCycleFile(db, c, file(Buffer.from("hola"), "nota.jpg", "image/jpeg"))).rejects.toMatchObject({ status: 415, message: expect.stringMatching(/no es un JPG/) });
    await expect(uploadCycleFile(db, c, new File([], "vacio.png", { type: "image/png" }))).rejects.toMatchObject({ message: expect.stringMatching(/vacío/) });
    const big = new File([Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)])], "grande.png", { type: "image/png" });
    await expect(uploadCycleFile(db, c, big)).rejects.toMatchObject({ status: 413, message: expect.stringMatching(/máximo para imágenes es 5 MB/) });
    await expect(uploadCycleFile(db, "CI-NOEXISTE", file(PNG, "a.png", "image/png"))).rejects.toMatchObject({ status: 404 });
  });

  it("lo subido llega al lector de IA con el tipo real y los mismos bytes", async () => {
    const c = await cycle();
    const sent = file(JPEG, "WhatsApp Image.jpeg", "", "bytes-de-la-captura");
    const { fileId } = await uploadCycleFile(db, c, sent);
    const reader = vi.fn<StatementReader>(async () => ({ model: "claude-haiku-5-5", usage: { inputTokens: 1, outputTokens: 1 },
      output: { is_financial_document: true, statement_total_ars: null, statement_total_usd: null, notes: null, rows: [{ kind: "consumo", occurred_on: "2026-12-02", posted_on: null, description: "META ADS", merchant: null, installment_no: null, installment_total: null, amount: "1000.00", currency: "ARS", confidence: "alta", doubt: null, suggested_category: "publicidad" }] } }));
    const r = await readFileWithAi(db, { cycleId: c, fileId }, email, reader);
    expect(r).toMatchObject({ replayed: false, proposals: 1 });
    const arg = reader.mock.calls[0][0];
    expect(arg.contentType).toBe("image/jpeg");
    expect(arg.data.equals(Buffer.from(await sent.arrayBuffer()))).toBe(true);
  });

  it("reconoce formatos por los primeros bytes", () => {
    expect(sniffCardFileType(JPEG, "", "x")).toMatchObject({ type: "image/jpeg" });
    expect(sniffCardFileType(Buffer.from("fecha;concepto;importe\n"), "text/csv", "r.csv")).toMatchObject({ type: "text/csv" });
    expect(sniffCardFileType(Buffer.from("GIF89a...."), "image/gif", "a.gif")).toHaveProperty("error");
  });
});
