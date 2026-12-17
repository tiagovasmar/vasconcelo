import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** El SDK de Anthropic se reemplaza: las pruebas nunca salen a internet ni necesitan clave. */
const parseMock = vi.fn();
vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {}
  class Anthropic {
    static APIError = APIError;
    static APIConnectionTimeoutError = class extends APIError {};
    static AuthenticationError = class extends APIError {};
    static PermissionDeniedError = class extends APIError {};
    static RateLimitError = class extends APIError {};
    messages = { parse: (...a: unknown[]) => parseMock(...a) };
  }
  return { default: Anthropic };
});

import { aiUsage, singlePhotos } from "@/db/schema";
import { anthropicCropDetector, detectCrop, localCropDetector, readingToCrop, setCropDetectorForTests, CropError, type CropDetector, type CropReading } from "@/features/ia/recorte";
import { prepareAiImage } from "@/features/ia/imagenes";
import { autoCropPhoto, createFromPhoto, updatePhoto } from "@/features/singles/servicio";
import { openTestDb, type TestDb } from "./helpers/pg";

/** Recorte inteligente (IA) de fotos de singles e historias: solo marca el recuadro; el recorte lo hace el servidor o el navegador. */
const actor = { id: "admin", email: "admin@example.test" };
let db: TestDb;
let dir: string;

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "recorte-"));
  process.env.RECEIPTS_DIR = path.join(dir, "privado");
  process.env.UPLOADS_DIR = path.join(dir, "publico");
});
afterAll(() => { rmSync(dir, { recursive: true, force: true }); delete process.env.RECEIPTS_DIR; delete process.env.UPLOADS_DIR; });
beforeEach(async () => { db = await openTestDb({ max: 4 }); setCropDetectorForTests(null); parseMock.mockReset(); delete process.env.ANTHROPIC_API_KEY; delete process.env.LECTOR_IA_SIMULADO; });

/** Cápsula ficticia (rectángulo claro) sobre un fondo gris parejo. */
async function slab(w = 1000, h = 1400) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#8a8f93"/><rect x="${w * 0.2}" y="${h * 0.1}" width="${w * 0.6}" height="${h * 0.78}" fill="#e9e3d2" stroke="#222" stroke-width="6"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg().toBuffer();
}
const reading = (o: Partial<CropReading> = {}): CropReading => ({ found: true, subject: "capsula_gradeada", x0: 100, y0: 50, x1: 300, y1: 350, rotation_degrees: 2, note: null, ...o });

describe("recuadro de la IA", () => {
  it("pasa de píxeles a fracciones con 2,5 % de margen, ordena bordes invertidos y descarta recuadros absurdos", () => {
    // 100–300 × 50–350 sobre 400 × 400, más 2,5 % del recuadro hacia cada lado.
    expect(readingToCrop(reading(), 400, 400)).toEqual({ x: 0.2375, y: 0.1063, w: 0.525, h: 0.7875 });
    expect(readingToCrop(reading({ x0: 300, x1: 100 }), 400, 400)).toEqual({ x: 0.2375, y: 0.1063, w: 0.525, h: 0.7875 });
    expect(readingToCrop(reading({ x0: -50, x1: 900 }), 400, 400)).toMatchObject({ x: 0, w: 1 });
    expect(readingToCrop(reading({ found: false }), 400, 400)).toBeNull();
    expect(readingToCrop(reading({ x0: 100, x1: 105 }), 400, 400)).toBeNull();
  });

  it("detector real: manda la foto reducida con su tamaño y valida la respuesta (sin clave no se llama)", async () => {
    const image = await prepareAiImage(await slab());
    parseMock.mockResolvedValueOnce({ stop_reason: "end_turn", model: "claude-haiku-5-5", parsed_output: reading(), usage: { input_tokens: 900, output_tokens: 60 } });
    const Anthropic = (await import("@anthropic-ai/sdk")).default;
    const r = await anthropicCropDetector(new Anthropic(), "claude-haiku-5-5")(image);
    expect(r.output.found).toBe(true);
    const [body] = parseMock.mock.calls[0] as [{ messages: Array<{ content: Array<{ type: string; text?: string }> }>; system: string }];
    expect(body.messages[0].content.find((c) => c.type === "text")!.text).toContain(`${image.width} × ${image.height}`);
    expect(body.system).toMatch(/DATO/);
    parseMock.mockResolvedValueOnce({ stop_reason: "end_turn", parsed_output: { cualquier: "cosa" } });
    await expect(anthropicCropDetector(new Anthropic(), "claude-haiku-5-5")(image)).rejects.toBeInstanceOf(CropError);
    await expect(detectCrop(db, await slab(), { refId: null, actorEmail: actor.email })).rejects.toMatchObject({ status: 503 });
  });

  it("detector local (sin IA): encuentra la cápsula sobre fondo parejo", async () => {
    const image = await prepareAiImage(await slab());
    const r = await localCropDetector(image);
    const crop = readingToCrop(r.output, image.width, image.height)!;
    expect(crop.x).toBeCloseTo(0.2, 1);
    expect(crop.w).toBeCloseTo(0.6, 1);
    expect(crop.y).toBeCloseTo(0.1, 1);
  });

  it("guarda la lectura: recortar de nuevo la misma foto no vuelve a consultar ni a cobrar", async () => {
    const detector = vi.fn<CropDetector>(async (img) => ({ model: "claude-haiku-5-5", output: reading({ x0: img.width * 0.2, x1: img.width * 0.8, y0: img.height * 0.1, y1: img.height * 0.88 }), usage: { inputTokens: 800, outputTokens: 50 } }));
    setCropDetectorForTests(detector);
    const data = await slab();
    const a = await detectCrop(db, data, { refId: "x", actorEmail: actor.email });
    const b = await detectCrop(db, data, { refId: "x", actorEmail: actor.email });
    expect(detector).toHaveBeenCalledTimes(1);
    expect(b).toMatchObject({ cached: true, crop: a.crop, rotation: 2 });
    const usage = await db.select().from(aiUsage);
    expect(usage.map((u) => u.cached)).toEqual([0, 1]);
    expect(usage[1].costMicroUsd).toBe(0);
  });
});

describe("singles: «Recortar con IA»", () => {
  it("guarda recuadro y giro en la foto principal; la vista previa no guarda; si no encuentra nada, no toca la foto", async () => {
    setCropDetectorForTests(async (img) => ({ model: "claude-haiku-5-5", output: reading({ x0: img.width * 0.2, x1: img.width * 0.8, y0: img.height * 0.1, y1: img.height * 0.88, rotation_degrees: -3 }), usage: { inputTokens: 1, outputTokens: 1 } }));
    const { id } = await createFromPhoto(db, { data: await slab(), ownPhoto: false, text: "Mew PCG 9" }, actor);
    const preview = await autoCropPhoto(db, { singleId: id }, actor, { preview: true });
    expect(preview.applied).toBe(false);
    let [ph] = await db.select().from(singlePhotos).where(eq(singlePhotos.singleId, id));
    expect(ph.crop).toBeNull();
    expect(ph.authorized).toBe(true); // foto del proveedor: autorizada por el dueño (17/12/2026)

    const r = await autoCropPhoto(db, { singleId: id }, actor);
    expect(r.applied).toBe(true);
    [ph] = await db.select().from(singlePhotos).where(eq(singlePhotos.singleId, id));
    expect(ph.rotation).toBe(-3);
    expect((ph.crop as { x: number }).x).toBeCloseTo(0.185, 2); // 0,2 menos el margen de 2,5 % del ancho

    // Giros de 90° desde la ficha: se guardan normalizados entre -180 y 180.
    await updatePhoto(db, ph.id, { rotation: ph.rotation + 270 }, actor);
    [ph] = await db.select().from(singlePhotos).where(eq(singlePhotos.singleId, id));
    expect(ph.rotation).toBe(-93);

    setCropDetectorForTests(async () => ({ model: "claude-haiku-5-5", output: reading({ found: false }), usage: { inputTokens: 1, outputTokens: 1 } }));
    const { id: other } = await createFromPhoto(db, { data: await slab(800, 1000), ownPhoto: true }, actor);
    const none = await autoCropPhoto(db, { singleId: other }, actor);
    expect(none).toMatchObject({ applied: false, crop: null });
    expect(none.note).toMatch(/a mano/);
    const [ph2] = await db.select().from(singlePhotos).where(eq(singlePhotos.singleId, other));
    expect(ph2.crop).toBeNull();
  });
});
