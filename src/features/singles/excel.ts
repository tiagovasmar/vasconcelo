import ExcelJS from "exceljs";
import JSZip from "jszip";
import path from "node:path";
import { Readable } from "node:stream";
import { GRADERS, SINGLE_LANGUAGES, certKey, type Grader, type SingleLanguage } from "./modelo";

/**
 * Planilla de singles que arma ChatGPT desde los pedidos de Taobao (o el dueño a mano). Este módulo NO toca la base: define las columnas, arma la
 * plantilla, lee el archivo (xlsx o csv) y valida cada fila (verde / amarillo / rojo). La importación está en `excel-import.ts`.
 * Reglas: el precio pagado es el COSTO (entra a una compra registrada); el precio sugerido solo orienta y nunca se vuelve precio de venta solo.
 */

export const EXCEL_CURRENCIES = ["RMB", "JPY", "USD"] as const;
export type ExcelCurrency = (typeof EXCEL_CURRENCIES)[number];

/** Columnas en el orden de la plantilla. `aliases`: otros encabezados aceptados (se comparan sin acentos, mayúsculas ni espacios). */
export const EXCEL_COLUMNS = [
  { key: "pedido", header: "pedido", aliases: ["numero_de_pedido", "n_pedido", "orden", "order", "order_id"], help: "Número de pedido de Taobao, completo (como texto)." },
  { key: "tienda", header: "tienda", aliases: ["vendedor", "proveedor", "store", "shop"], help: "Nombre de la tienda o vendedor." },
  { key: "fecha", header: "fecha", aliases: ["fecha_compra", "date"], help: "Fecha de la compra, AAAA-MM-DD." },
  { key: "carta", header: "carta", aliases: ["nombre", "nombre_carta", "card", "card_name"], help: "OBLIGATORIO. Nombre de la carta en inglés: «Jirachi ex», «N's Reshiram»." },
  { key: "personaje", header: "personaje", aliases: ["pokemon", "character"], help: "Personaje principal en inglés." },
  { key: "coleccion", header: "coleccion", aliases: ["set", "expansion", "set_name"], help: "Colección o expansión." },
  { key: "codigo_coleccion", header: "codigo_coleccion", aliases: ["codigo", "set_code", "codigo_set"], help: "Código impreso: SV2a, M6a, CSMC…" },
  { key: "numero", header: "numero", aliases: ["numero_carta", "number", "card_number"], help: "Número impreso: 182/165." },
  { key: "rareza", header: "rareza", aliases: ["rarity"], help: "AR, SAR, SR, UR, FUR…" },
  { key: "idioma", header: "idioma", aliases: ["language", "lengua"], help: "japonés, chino simplificado, chino tradicional, inglés, español o coreano." },
  { key: "gradeadora", header: "gradeadora", aliases: ["certificadora", "empresa", "grader", "grading"], help: "PSA, BGS, CGC, PCG, TAG, otra o «sin gradear»." },
  { key: "nota", header: "nota", aliases: ["grado", "calificacion", "grade"], help: "Calificación exacta: 10, 9.5, 10+." },
  { key: "etiqueta", header: "etiqueta", aliases: ["etiqueta_especial", "label", "grade_label"], help: "GEM-MT, PRISTINE, Black Label… (si figura)." },
  { key: "certificacion", header: "certificacion", aliases: ["n_certificacion", "cert", "certificado", "cert_number"], help: "Número de certificación completo (si figura)." },
  { key: "cantidad", header: "cantidad", aliases: ["qty", "quantity", "unidades"], help: "Unidades compradas de esa carta (1 si no se indica)." },
  { key: "precio_pagado", header: "precio_pagado", aliases: ["precio", "costo", "precio_unitario", "precio_pagado_unitario", "unit_price"], help: "OBLIGATORIO. Precio UNITARIO efectivamente pagado (no el tachado), en la moneda indicada." },
  { key: "moneda", header: "moneda", aliases: ["currency", "divisa"], help: "RMB (yuan, Taobao), JPY o USD. Si se deja vacío: RMB." },
  { key: "precio_sugerido_usd", header: "precio_sugerido_usd", aliases: ["precio_sugerido", "sugerido", "suggested_price", "precio_venta_sugerido"], help: "Precio de venta sugerido en dólares (solo orienta)." },
  { key: "foto_url", header: "foto_url", aliases: ["foto", "imagen", "url_foto", "image_url", "photo"], help: "Enlace https a la foto del anuncio (img.alicdn.com…)." },
  { key: "link_producto", header: "link_producto", aliases: ["link", "url", "enlace", "product_url"], help: "Enlace al anuncio (queda privado en el panel)." },
  { key: "notas", header: "notas", aliases: ["nota_interna", "observaciones", "notes"], help: "Cualquier aclaración (queda privada)." },
] as const;
export type ExcelColumnKey = (typeof EXCEL_COLUMNS)[number]["key"];

export type ExcelRowState = "verde" | "amarillo" | "rojo";
export type ExcelRow = {
  /** Fila de la hoja (1 = encabezados), para que el dueño la encuentre en su archivo. */
  line: number;
  order: string | null; store: string | null; date: string | null;
  cardName: string | null; characterName: string | null; setName: string | null; setCode: string | null; cardNumber: string | null; rarity: string | null;
  language: SingleLanguage | null; grader: Grader | null; graderOther: string | null; grade: string | null; gradeLabel: string | null; certNumber: string | null;
  quantity: number; unitPriceMinor: number | null; currency: ExcelCurrency; suggestedUsdMinor: number | null;
  photoUrl: string | null; productUrl: string | null; notes: string | null;
  state: ExcelRowState; errors: string[]; warnings: string[];
};
export type ExcelParse = { rows: ExcelRow[]; missingColumns: string[]; unknownColumns: string[]; sheet: string | null };

export const MAX_EXCEL_ROWS = 300;
export const MAX_EXCEL_BYTES = 4 * 1024 * 1024;

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[º°.#]/g, "").trim().replace(/[\s\-/]+/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "");

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as unknown as Record<string, unknown>;
    if (Array.isArray(o.richText)) return (o.richText as Array<{ text: string }>).map((t) => t.text).join("");
    if ("hyperlink" in o) return String(o.hyperlink ?? o.text ?? "");
    if ("result" in o) return cellText(o.result as ExcelJS.CellValue);
    if ("text" in o) return String(o.text ?? "");
    if ("error" in o) return "";
    return "";
  }
  return String(v);
}

/**
 * Importe en centavos: acepta 65 · 65,5 · 65.50 · 1.234,50 · 1,234.50 · «¥175» · «US$ 65». Nulo si no es un número positivo válido.
 * Con un solo separador seguido de exactamente 3 dígitos (1.234 / 1,234) se toma como separador de miles.
 */
export function parseAmountMinor(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) : null;
  let s = raw.replace(/[^\d.,-]/g, "");
  if (!s || s.startsWith("-")) return null;
  const lastDot = s.lastIndexOf("."), lastComma = s.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? "." : ",";
    s = s.split(dec === "." ? "," : ".").join("").replace(dec, ".");
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? "." : ",";
    const parts = s.split(sep);
    s = parts.length > 2 || (parts.length === 2 && parts[1].length === 3) ? parts.join("") : parts.join(".");
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) return null;
  return Math.round(n * 100);
}

export function parseLanguage(raw: string): SingleLanguage | null {
  const s = norm(raw);
  if (!s) return null;
  if ((SINGLE_LANGUAGES as readonly string[]).includes(raw.trim())) return raw.trim() as SingleLanguage;
  if (/^(ja|jp|jpn|japones|japonesa|japanese|日本語|日版)$/.test(s)) return "ja";
  if (/tradicional|traditional|zh_tw|tw|繁/.test(s)) return "zh-TW";
  if (/^(zh|cn|chn|chs|chino|china|chinese|simplificado|simplified|chino_simplificado|简中|简体中文)$/.test(s) || s.includes("simplif")) return "zh";
  if (/^(en|eng|ingles|english)$/.test(s)) return "en";
  if (/^(es|esp|espanol|spanish)$/.test(s)) return "es";
  if (/^(ko|kr|kor|coreano|korean)$/.test(s)) return "ko";
  return "otro";
}

export function parseGrader(raw: string): { grader: Grader | null; other: string | null } {
  const t = raw.trim();
  if (!t) return { grader: null, other: null };
  const s = norm(t);
  if (/^(sin_gradear|sin_grado|raw|ungraded|no|ninguna|suelta)$/.test(s)) return { grader: "sin_gradear", other: null };
  if (s === "beckett" || s.startsWith("bgs")) return { grader: "BGS", other: null };
  const known = GRADERS.find((g) => g !== "otra" && g !== "sin_gradear" && s.toUpperCase().startsWith(g));
  if (known) return { grader: known, other: null };
  return { grader: "otra", other: t.slice(0, 40) };
}

/** Hosts de fotos de Taobao/Tmall/Alibaba admitidos. Cualquier otro enlace se ignora (no se descarga nada de sitios arbitrarios). */
const PHOTO_HOSTS = ["alicdn.com", "taobaocdn.com", "tbcdn.cn"];
export function allowedPhotoUrl(raw: string | null | undefined): URL | null {
  if (!raw) return null;
  let url: URL;
  try { url = new URL(raw.trim().startsWith("//") ? `https:${raw.trim()}` : raw.trim()); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return null;
  const host = url.hostname.toLowerCase();
  return PHOTO_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) ? url : null;
}

const clip = (s: string, n: number) => (s.trim() ? s.trim().slice(0, n) : null);

function validate(row: Omit<ExcelRow, "state" | "errors" | "warnings">, raw: Record<string, string>): ExcelRow {
  const errors: string[] = [], warnings: string[] = [];
  if (!row.cardName) errors.push("Falta el nombre de la carta.");
  if (row.unitPriceMinor === null) errors.push(raw.precio_pagado ? `El precio pagado «${raw.precio_pagado}» no es un número válido.` : "Falta el precio pagado.");
  if (!Number.isInteger(row.quantity) || row.quantity < 1 || row.quantity > 50) errors.push(`La cantidad «${raw.cantidad}» no es válida (de 1 a 50).`);
  if (raw.moneda && !(EXCEL_CURRENCIES as readonly string[]).includes(row.currency)) errors.push(`La moneda «${raw.moneda}» no es válida: usá RMB, JPY o USD.`);
  if (raw.fecha && !row.date) errors.push(`La fecha «${raw.fecha}» no es válida: usá AAAA-MM-DD.`);
  if (row.certNumber && row.quantity > 1) errors.push("Una certificación corresponde a UNA carta: separá cada ejemplar en su fila.");
  if (!row.grader) warnings.push("Falta la gradeadora (PSA, PCG…) o «sin gradear».");
  else if (row.grader !== "sin_gradear" && !row.grade) warnings.push("Falta la nota de la gradeadora.");
  if (!row.language) warnings.push("Falta el idioma.");
  if (row.suggestedUsdMinor === null) warnings.push(raw.precio_sugerido_usd ? `El precio sugerido «${raw.precio_sugerido_usd}» no es un número válido.` : "Sin precio sugerido.");
  if (raw.foto_url && !row.photoUrl) warnings.push("El enlace de la foto no es de Taobao/Alibaba (img.alicdn.com): se ignora.");
  if (!raw.foto_url) warnings.push("Sin foto: subila después desde la ficha.");
  const state: ExcelRowState = errors.length ? "rojo" : warnings.length ? "amarillo" : "verde";
  return { ...row, state, errors, warnings };
}

function parseDate(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  const m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/) ?? null;
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d && y >= 2000 && y <= 2100) return `${m[1]}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    return null;
  }
  const e = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (e) return parseDate(`${e[3]}-${e[2]}-${e[1]}`);
  return null;
}

const SHEET_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
/**
 * Algunos generadores (OpenXML SDK, el que usan ChatGPT y otras herramientas) escriben el XML con prefijo (`<x:worksheet xmlns:x="…">`) y rutas
 * absolutas en las relaciones (`/xl/worksheets/sheet1.xml`). Es un xlsx válido que Excel abre, pero ExcelJS solo entiende el XML sin prefijo:
 * se pasa al formato habitual sin tocar los datos. Si el archivo no tiene prefijos ni rutas absolutas, se devuelve igual.
 */
export async function normalizeOpenXml(data: Buffer): Promise<Buffer> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(data); } catch { return data; }
  let changed = false;
  for (const name of Object.keys(zip.files)) {
    const entry = zip.files[name];
    if (entry.dir || !/\.(xml|rels)$/i.test(name)) continue;
    const xml = (await entry.async("string")).replace(/^\uFEFF/, "");
    let out = xml;
    const prefix = out.match(new RegExp(`xmlns:([A-Za-z_][\\w.-]*)="${SHEET_NS.replace(/[.]/g, "\\.")}"`))?.[1];
    if (prefix) {
      out = out.replace(new RegExp(`<(/?)${prefix}:`, "g"), "<$1").replace(`xmlns:${prefix}="${SHEET_NS}"`, `xmlns="${SHEET_NS}"`);
    }
    if (name.endsWith(".rels")) {
      const base = name.replace(/_rels\/[^/]+\.rels$/, "");
      out = out.replace(/Target="\/([^"]+)"/g, (_m, target: string) => `Target="${base ? path.posix.relative(base, target) : target}"`);
    }
    if (out !== xml) { zip.file(name, out); changed = true; }
  }
  return changed ? Buffer.from(await zip.generateAsync({ type: "nodebuffer" })) : data;
}

/** Lee la planilla (xlsx o csv). Toma la hoja «Cartas» o la primera con una columna «carta». Ignora filas vacías. */
export async function parseSinglesWorkbook(data: Buffer, filename = ""): Promise<ExcelParse> {
  const wb = new ExcelJS.Workbook();
  const isCsv = /\.csv$/i.test(filename) || (!data.subarray(0, 2).equals(Buffer.from("PK")) && /[,;\t]/.test(data.subarray(0, 400).toString("utf8")));
  if (isCsv) {
    const text = data.toString("utf8").replace(/^﻿/, "");
    const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
    const delimiter = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : firstLine.includes("\t") ? "\t" : ",";
    await wb.csv.read(Readable.from([text]), { parserOptions: { delimiter }, map: (v: string) => v });
  } else {
    await wb.xlsx.load((await normalizeOpenXml(data)) as unknown as ArrayBuffer);
  }
  const headerOf = (ws: ExcelJS.Worksheet) => {
    const r = ws.getRow(1);
    const cols: Array<{ index: number; key: ExcelColumnKey | null; raw: string }> = [];
    r.eachCell({ includeEmpty: false }, (cell, index) => {
      const raw = cellText(cell.value).trim();
      const n = norm(raw);
      const col = EXCEL_COLUMNS.find((c) => c.header === n || (c.aliases as readonly string[]).includes(n));
      cols.push({ index, key: col?.key ?? null, raw });
    });
    return cols;
  };
  const sheets = wb.worksheets;
  const ws = sheets.find((s) => norm(s.name) === "cartas" && headerOf(s).some((c) => c.key === "carta")) ?? sheets.find((s) => headerOf(s).some((c) => c.key === "carta")) ?? null;
  if (!ws) return { rows: [], missingColumns: ["carta", "precio_pagado"], unknownColumns: [], sheet: null };
  const header = headerOf(ws);
  const present = new Set(header.flatMap((c) => (c.key ? [c.key] : [])));
  const missingColumns = (["carta", "precio_pagado"] as const).filter((k) => !present.has(k));
  const unknownColumns = header.filter((c) => !c.key && c.raw).map((c) => c.raw);
  const rows: ExcelRow[] = [];
  ws.eachRow({ includeEmpty: false }, (r, line) => {
    if (line === 1 || rows.length >= MAX_EXCEL_ROWS) return;
    const raw = Object.fromEntries(EXCEL_COLUMNS.map((c) => [c.key, ""])) as Record<ExcelColumnKey, string>;
    const numeric: Partial<Record<ExcelColumnKey, number>> = {};
    for (const c of header) {
      if (!c.key) continue;
      const v = r.getCell(c.index).value;
      raw[c.key] = cellText(v).trim();
      if (typeof v === "number") numeric[c.key] = v;
    }
    if (!Object.values(raw).some(Boolean)) return;
    const g = parseGrader(raw.gradeadora);
    const qty = raw.cantidad ? Number(raw.cantidad.replace(",", ".")) : 1;
    const currency = (raw.moneda ? raw.moneda.toUpperCase().replace(/^(CNY|YUAN|元|¥)$/, "RMB").replace(/^(YEN|円)$/, "JPY").replace(/^(US\$|U\$S|DOLAR|DOLARES)$/, "USD") : "RMB") as ExcelCurrency;
    const grade = raw.nota.replace(/^(PSA|PCG|BGS|CGC|TAG)\s*/i, "").replace(/分$/, "").trim();
    rows.push(validate({
      line, order: clip(raw.pedido.replace(/\.0$/, ""), 60), store: clip(raw.tienda, 80), date: parseDate(raw.fecha),
      cardName: clip(raw.carta, 120), characterName: clip(raw.personaje, 80), setName: clip(raw.coleccion, 120), setCode: clip(raw.codigo_coleccion, 20),
      cardNumber: clip(raw.numero, 20), rarity: clip(raw.rareza, 20), language: parseLanguage(raw.idioma), grader: g.grader, graderOther: g.other,
      grade: grade ? grade.slice(0, 10) : null, gradeLabel: clip(raw.etiqueta, 40), certNumber: clip(raw.certificacion.replace(/\.0$/, ""), 30),
      quantity: qty, unitPriceMinor: parseAmountMinor(numeric.precio_pagado ?? raw.precio_pagado), currency,
      suggestedUsdMinor: parseAmountMinor(numeric.precio_sugerido_usd ?? raw.precio_sugerido_usd),
      photoUrl: allowedPhotoUrl(raw.foto_url)?.toString() ?? null, productUrl: clip(raw.link_producto, 500), notes: clip(raw.notas, 500),
    }, raw));
  });
  // Certificaciones repetidas DENTRO del archivo: la segunda es un error (sería la misma carta dos veces).
  const seen = new Map<string, number>();
  for (const row of rows) {
    const k = row.grader && certKey(row.certNumber) ? `${row.grader}:${certKey(row.certNumber)}` : null;
    if (!k) continue;
    if (seen.has(k)) markError(row, `La certificación ${row.certNumber} ya está en la fila ${seen.get(k)}.`);
    else seen.set(k, row.line);
  }
  return { rows, missingColumns, unknownColumns, sheet: ws.name };
}

export function markError(row: ExcelRow, message: string) { row.errors.push(message); row.state = "rojo"; }
export function markWarning(row: ExcelRow, message: string) { row.warnings.push(message); if (row.state === "verde") row.state = "amarillo"; }

/** Plantilla vacía con la hoja «Cartas» (solo encabezados) y una hoja «Instrucciones». */
export async function singlesTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Vasconcelo";
  const ws = wb.addWorksheet("Cartas", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = EXCEL_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: Math.max(12, c.header.length + 4) }));
  ws.getRow(1).font = { bold: true };
  for (const key of ["pedido", "certificacion", "fecha"]) ws.getColumn(key).numFmt = "@";
  EXCEL_COLUMNS.forEach((c, i) => { ws.getRow(1).getCell(i + 1).note = c.help; });
  const help = wb.addWorksheet("Instrucciones");
  help.columns = [{ header: "Columna", key: "c", width: 22 }, { header: "Qué va", key: "h", width: 90 }];
  help.getRow(1).font = { bold: true };
  for (const c of EXCEL_COLUMNS) help.addRow({ c: c.header, h: c.help });
  help.addRow({});
  help.addRow({ c: "Reglas", h: "Una fila por carta comprada. Si compraste 2 iguales sin certificación, cantidad 2; si tienen certificación, una fila por cada una." });
  help.addRow({ c: "", h: "No inventes datos: si algo no figura en el pedido, dejá la celda vacía." });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Texto para pegarle a ChatGPT (o cualquier asistente) para que arme la planilla con este formato exacto. */
export const CHATGPT_PROMPT = `Armá una planilla de Excel con mis compras de cartas individuales (gradeadas o sueltas) de Taobao.
Hoja «Cartas», una fila por carta comprada, con EXACTAMENTE estas columnas y en este orden:
${EXCEL_COLUMNS.map((c) => `- ${c.header}: ${c.help}`).join("\n")}

Reglas:
- Usá lo que compré realmente (la variante elegida, 商品规格), no el título genérico del anuncio.
- precio_pagado es el precio unitario que pagué (no el tachado), en yuanes (RMB) salvo que diga otra cosa.
- Si una carta tiene número de certificación, va en su propia fila (cantidad 1).
- precio_sugerido_usd: tu sugerencia de precio de venta en dólares para Argentina, como número (ej. 65).
- foto_url: el enlace directo a la foto del producto (img.alicdn.com…).
- No inventes nada: si un dato no figura, dejá la celda vacía.
- Pedidos y certificaciones como texto, con todos los dígitos.`;
