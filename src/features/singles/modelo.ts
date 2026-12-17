/**
 * Modelo de los singles SIN dependencias de base ni de servidor: etiquetas, campos, confianza y la ficha DETERMINÍSTICA
 * (título, slug, SKU, SEO, descripciones, etiquetas y textos alternativos). La IA solo propone datos; el texto público se arma acá
 * con los datos confirmados, así nunca depende de que el modelo «redacte» bien ni puede colar promesas o exageraciones.
 */

export const SINGLE_STATUSES = ["borrador", "publicado", "reservado", "excluido"] as const;
export type StoredStatus = (typeof SINGLE_STATUSES)[number];
/** Estado que se muestra: los dos últimos se derivan (llegada y venta vigente). */
export type DisplayStatus = StoredStatus | "proximamente" | "vendido";
export const DISPLAY_LABEL: Record<DisplayStatus, string> = {
  borrador: "Por publicar", publicado: "Publicado", proximamente: "Próximamente", reservado: "Reservado", vendido: "Vendido", excluido: "Excluido",
};

export const GRADERS = ["PSA", "BGS", "CGC", "PCG", "TAG", "otra", "sin_gradear"] as const;
export type Grader = (typeof GRADERS)[number];
export const GRADER_LABEL: Record<Grader, string> = { PSA: "PSA", BGS: "Beckett (BGS)", CGC: "CGC", PCG: "PCG", TAG: "TAG", otra: "Otra", sin_gradear: "Sin gradear" };

export const SINGLE_LANGUAGES = ["ja", "en", "es", "zh", "zh-TW", "ko", "otro"] as const;
export type SingleLanguage = (typeof SINGLE_LANGUAGES)[number];
export const SINGLE_LANGUAGE_LABEL: Record<SingleLanguage, string> = { ja: "Japonés", en: "Inglés", es: "Español", zh: "Chino simplificado", "zh-TW": "Chino tradicional", ko: "Coreano", otro: "Otro idioma" };

export const CONFIDENCES = ["alta", "media", "baja"] as const;
export type Confidence = (typeof CONFIDENCES)[number];
export type FieldMeta = { confidence: Confidence; source: "ia" | "dueno" | "proveedor"; confirmed: boolean };

/** Campos de la carta que la IA puede proponer y el dueño confirma. */
export const CARD_FIELDS = [
  "franchise", "characterName", "cardName", "setName", "setCode", "cardNumber", "rarity", "year", "language", "variant",
  "illustrationType", "grader", "grade", "gradeLabel", "labelType", "certNumber", "conditionNote",
] as const;
export type CardField = (typeof CARD_FIELDS)[number];
export const FIELD_LABEL: Record<CardField, string> = {
  franchise: "Franquicia", characterName: "Personaje", cardName: "Nombre de la carta", setName: "Colección", setCode: "Código de colección",
  cardNumber: "Número", rarity: "Rareza", year: "Año", language: "Idioma", variant: "Variante", illustrationType: "Tipo de ilustración",
  grader: "Certificadora", grade: "Calificación", gradeLabel: "Etiqueta especial", labelType: "Tipo de etiqueta", certNumber: "N.º de certificación",
  conditionNote: "Estado de conservación",
};
/** Campos que, si están dudosos, impiden publicar (cambian lo que se vende). */
export const CRITICAL_FIELDS: readonly CardField[] = ["cardName", "grader", "grade", "gradeLabel", "language", "certNumber"];

export type CardData = {
  franchise: string | null; characterName: string | null; cardName: string | null; setName: string | null; setCode: string | null;
  cardNumber: string | null; rarity: string | null; year: number | null; language: string | null; variant: string | null;
  illustrationType: string | null; grader: string | null; graderOther?: string | null; grade: string | null; gradeLabel: string | null;
  labelType: string | null; certNumber: string | null; conditionNote: string | null;
};

const clean = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim();

/** ¿El dato está en duda? (lo leyó la IA con confianza baja o media y el dueño no lo confirmó). */
export function isDoubtful(meta: Record<string, FieldMeta | undefined>, field: CardField): boolean {
  const m = meta[field];
  return Boolean(m && !m.confirmed && m.source === "ia" && m.confidence !== "alta");
}

/** Valor usable para la ficha: el dudoso NO se usa como confirmado (queda fuera del título y de la descripción). */
export function confirmedValue<K extends CardField>(card: CardData, meta: Record<string, FieldMeta | undefined>, field: K): CardData[K] | null {
  return isDoubtful(meta, field) ? null : card[field];
}

/** Calificación con la etiqueta especial cuando cambia lo que se vende: «PCG Black 10», «BGS Black Label 10», «PSA 10», «PCG 10». */
export function gradeLabelText(card: Pick<CardData, "grader" | "grade" | "gradeLabel"> & { graderOther?: string | null }): string | null {
  const grader = clean(card.grader);
  if (!grader || grader === "sin_gradear") return null;
  const grade = clean(card.grade);
  if (!grade) return null;
  const name = grader === "otra" ? clean(card.graderOther) || "Gradeada" : grader;
  const label = clean(card.gradeLabel);
  const black = /black/i.test(label);
  if (black) return grader === "BGS" ? `${name} Black Label ${grade}` : `${name} Black ${grade}`;
  return `${name} ${grade}`;
}

/** Nombre visible: «N's Reshiram», «Mewtwo ex». Usa el nombre de la carta y, si no hay, el personaje. */
export const displayName = (c: Pick<CardData, "cardName" | "characterName">) => clean(c.cardName) || clean(c.characterName) || "Carta sin identificar";

const RARITY_SHORT = /^(AR|SAR|SR|UR|HR|CHR|CSR|RRR|RR|R|U|C|SSR|S|ACE|IR|SIR|FUR|MUR|BWR|MA)$/i;

/**
 * Título comercial determinístico con los datos confirmados:
 * «Dragonair AR 182/165 · PCG 10 · Japonés», «Zekrom 003/012 · PCG Black 10 · Chino simplificado», «Riolu · PCG 9 · Japonés».
 */
export function buildTitle(card: CardData, meta: Record<string, FieldMeta | undefined> = {}): string {
  const v = <K extends CardField>(f: K) => confirmedValue(card, meta, f);
  const name = displayName({ cardName: v("cardName") as string | null, characterName: v("characterName") as string | null });
  const rarity = clean(v("rarity") as string | null);
  const number = clean(v("cardNumber") as string | null);
  const head = [name, rarity && RARITY_SHORT.test(rarity) && !name.toUpperCase().endsWith(` ${rarity.toUpperCase()}`) ? rarity.toUpperCase() : "", number].filter(Boolean).join(" ");
  const grade = gradeLabelText({ grader: v("grader") as string | null, grade: v("grade") as string | null, gradeLabel: v("gradeLabel") as string | null, graderOther: card.graderOther });
  const lang = v("language") as string | null;
  const language = lang && lang in SINGLE_LANGUAGE_LABEL ? SINGLE_LANGUAGE_LABEL[lang as SingleLanguage] : null;
  return [head, grade ?? (v("grader") === "sin_gradear" ? "Sin gradear" : ""), language ?? ""].filter(Boolean).join(" · ").slice(0, 150);
}

export function slugify(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70).replace(/-+$/g, "");
}

/** Slug estable y único: texto del título + id del ejemplar (dos cartas idénticas nunca chocan). */
export const buildSlug = (title: string, id: string) => `${slugify(title) || "carta"}-${id}`;

/** SKU interno: SG-<certificadora><grado>-<código>-<número>-<id>. Sin datos de costo ni proveedor. */
export function buildSku(card: CardData, id: string, meta: Record<string, FieldMeta | undefined> = {}): string {
  const v = <K extends CardField>(f: K) => clean(String(confirmedValue(card, meta, f) ?? ""));
  const part = (s: string, n: number) => s.normalize("NFD").replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, n);
  const grader = v("grader");
  const g = grader && grader !== "sin_gradear" ? part(grader === "otra" ? "OT" : grader, 3) + part(v("grade"), 3) + (/black/i.test(v("gradeLabel")) ? "B" : "") : "RAW";
  return ["SG", g, part(v("setCode"), 6), part(v("cardNumber").split("/")[0], 5), id.toUpperCase()].filter(Boolean).join("-");
}

const LANGUAGE_ADJ: Record<string, string> = { ja: "japonesa", en: "en inglés", es: "en español", zh: "en chino simplificado", "zh-TW": "en chino tradicional", ko: "coreana" };

/** Descripción breve y completa, naturales y sin promesas (nada de «inversión», «revalorización», «única», «imperdible»). */
export function buildDescriptions(card: CardData, meta: Record<string, FieldMeta | undefined>, opts: { photoIsReference: boolean }): { short: string; long: string; features: Array<[string, string]> } {
  const v = <K extends CardField>(f: K) => confirmedValue(card, meta, f);
  const name = displayName({ cardName: v("cardName") as string | null, characterName: v("characterName") as string | null });
  const set = clean(v("setName") as string | null);
  const code = clean(v("setCode") as string | null);
  const number = clean(v("cardNumber") as string | null);
  const rarity = clean(v("rarity") as string | null);
  const lang = v("language") as string | null;
  const year = v("year") as number | null;
  const grade = gradeLabelText({ grader: v("grader") as string | null, grade: v("grade") as string | null, gradeLabel: v("gradeLabel") as string | null, graderOther: card.graderOther });
  const cert = clean(v("certNumber") as string | null);
  const edition = [lang && LANGUAGE_ADJ[lang] ? `edición ${LANGUAGE_ADJ[lang]}` : "", year ? `de ${year}` : ""].filter(Boolean).join(" ");
  const from = set ? ` de ${set}${code ? ` [${code}]` : ""}` : code ? ` [${code}]` : "";
  const first = `${name}${rarity ? ` ${rarity}` : ""}${number ? ` (${number})` : ""}${from}${edition ? `, ${edition}` : ""}.`;
  const graded = grade ? `Gradeada por ${grade.split(" ")[0]} con calificación ${grade.replace(/^\S+\s/, "")}${clean(v("gradeLabel") as string | null) && !/black/i.test(String(v("gradeLabel"))) ? ` (${clean(v("gradeLabel") as string | null)})` : ""}${cert ? `, certificado ${cert}` : ""}.`
    : v("grader") === "sin_gradear" ? "Carta sin gradear." : "";
  const short = [first, graded].filter(Boolean).join(" ");
  const variant = clean(v("variant") as string | null);
  const illus = clean(v("illustrationType") as string | null);
  const condition = clean(v("conditionNote") as string | null);
  const long = [
    short,
    variant || illus ? `${[variant, illus].filter(Boolean).join(" · ")}.` : "",
    condition ? `Estado informado: ${condition}.` : "",
    "Es un ejemplar individual: se vende exactamente esta carta.",
    opts.photoIsReference ? "Las fotos son de referencia del proveedor; si necesitás ver el ejemplar, consultanos." : "Las fotos corresponden al ejemplar.",
    grade && cert ? "Podés verificar la certificación en el sitio de la empresa de grading." : "",
  ].filter(Boolean).join(" ");
  const features: Array<[string, string]> = [
    ["Carta", name], ["Franquicia", clean(v("franchise") as string | null)], ["Personaje", clean(v("characterName") as string | null)],
    ["Colección", [set, code ? `[${code}]` : ""].filter(Boolean).join(" ")], ["Número", number], ["Rareza", rarity], ["Año", year ? String(year) : ""],
    ["Idioma", lang && lang in SINGLE_LANGUAGE_LABEL ? SINGLE_LANGUAGE_LABEL[lang as SingleLanguage] : ""], ["Variante", variant], ["Ilustración", illus],
    ["Certificadora", v("grader") ? GRADER_LABEL[v("grader") as Grader] ?? String(v("grader")) : ""], ["Calificación", grade ?? ""],
    ["Etiqueta", clean(v("gradeLabel") as string | null)], ["Certificado", cert], ["Estado", condition],
  ].filter(([, value]) => Boolean(value)) as Array<[string, string]>;
  return { short, long, features };
}

export function buildTags(card: CardData, meta: Record<string, FieldMeta | undefined> = {}): string[] {
  const v = <K extends CardField>(f: K) => clean(String(confirmedValue(card, meta, f) ?? ""));
  const grader = v("grader");
  return [...new Set([v("franchise"), v("characterName"), v("setCode"), v("rarity"), grader && grader !== "sin_gradear" ? grader : grader ? "sin gradear" : "",
    gradeLabelText({ grader, grade: v("grade"), gradeLabel: v("gradeLabel") }) ?? "", v("language") && v("language") in SINGLE_LANGUAGE_LABEL ? SINGLE_LANGUAGE_LABEL[v("language") as SingleLanguage] : "",
  ].filter(Boolean).map((s) => s.toLowerCase()))];
}

export function buildSeo(title: string, short: string, storeName: string): { title: string; description: string } {
  return { title: `${title} | ${storeName}`.slice(0, 70), description: short.length > 155 ? `${short.slice(0, 152).replace(/\s+\S*$/, "")}…` : short };
}

export const altText = (title: string, view: string, reference: boolean) =>
  `${title} — ${view === "reverso" ? "reverso" : view === "detalle" ? "detalle" : "frente"}${reference ? " (foto de referencia)" : ""}`;

/**
 * Enlace de verificación oficial, solo cuando el sitio de la empresa permite consultar por número. Nunca afirma autenticidad: es un enlace para verificar.
 * PSA y CGC tienen una URL por certificado; Beckett, una página de consulta. PCG y TAG: sin enlace documentado (no se inventa).
 */
export function verificationLink(grader: string | null, cert: string | null): { url: string; label: string } | null {
  const n = clean(cert).replace(/\s+/g, "");
  if (!n || !/^[A-Za-z0-9-]{4,30}$/.test(n)) return null;
  if (grader === "PSA") return { url: `https://www.psacard.com/cert/${encodeURIComponent(n)}`, label: "Verificar en PSA" };
  if (grader === "CGC") return { url: `https://www.cgccards.com/certlookup/${encodeURIComponent(n)}/`, label: "Verificar en CGC" };
  if (grader === "BGS") return { url: "https://www.beckett.com/grading/card-lookup", label: "Consultar en Beckett (ingresá el número)" };
  return null;
}

/** Normaliza el número de certificación para comparar duplicados. */
export const certKey = (cert: string | null | undefined) => clean(cert).replace(/[\s-]/g, "").toUpperCase();

/** Margen = ganancia / precio × 100 (null sin precio o sin costo). */
/**
 * Margen objetivo del precio sugerido (pedido del dueño, 17/12/2026): 57 % SOBRE EL PRECIO DE VENTA, la misma cuenta que la columna «Margen»
 * ((precio − costo) / precio). Precio = costo / (1 − 0,57) ≈ costo × 2,33. Se redondea hacia ARRIBA al dólar entero, así el margen nunca
 * queda por debajo del 57 %. Sin costo conocido no hay sugerido (no se inventa un costo).
 */
export const SUGGESTED_MARGIN = 0.57;
export function suggestedPrice(costUsdMinor: number | null, target = SUGGESTED_MARGIN): number | null {
  if (costUsdMinor === null || !Number.isFinite(costUsdMinor) || costUsdMinor <= 0 || target <= 0 || target >= 1) return null;
  return Math.ceil(costUsdMinor / (1 - target) / 100 - 1e-9) * 100;
}

export function margin(priceUsdMinor: number | null, costUsdMinor: number | null): { profitUsdMinor: number | null; marginPct: number | null } {
  if (priceUsdMinor === null || costUsdMinor === null || priceUsdMinor <= 0) return { profitUsdMinor: null, marginPct: null };
  const profit = priceUsdMinor - costUsdMinor;
  return { profitUsdMinor: profit, marginPct: Math.round((profit / priceUsdMinor) * 1000) / 10 };
}
