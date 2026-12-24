/**
 * Tipos del generador de historias de Instagram. El motor de composición trabaja con `StoryItem`, independiente de dónde salga el producto
 * (singles, cajas y sobres del catálogo, una demo ficticia o, más adelante, One Piece, Dragon Ball, Lorcana, preventas, mayoristas…).
 * Todo lo que llega al navegador pasa por `toStoryItem…` (privacidad.ts): nunca costos, márgenes, proveedor, comisiones, impuestos ni clientes.
 */

/** Contrato con el Agente 3 (singles): lo que expone `listSinglesForStories(db, ids?)` en `src/features/singles/para-historias.ts`. */
export type SingleStatus = "borrador" | "publicado" | "proximamente" | "reservado" | "vendido" | "excluido";
export type StorySingle = {
  id: string;
  productId: string;
  slug: string;
  title: string;
  characterName: string | null;
  cardName: string | null;
  cardNumber: string | null;
  setName: string | null;
  setCode: string | null;
  rarity: string | null;
  language: string | null;
  franchise: string | null;
  grader: string | null;
  grade: string | null;
  gradeLabel: string | null;
  status: SingleStatus;
  priceUsdMinor: number | null;
  imageSrc: string | null;
  imageIsSupplierReference: boolean;
  imageAuthorized: boolean;
  createdAt: number | string | null;
};

export type StorySourceKind = "single" | "producto" | "demo";

/** Estado comercial que se puede mostrar en una historia. */
export type StoryStatus = "disponible" | "proximamente" | "reservado" | "vendido" | "agotado" | "sin-confirmar" | "borrador";

/** Un producto listo para componer historias. SOLO datos públicos (ver privacidad.ts). */
export type StoryItem = {
  /** Clave única dentro del generador: `${source}:${id}`. */
  key: string;
  source: StorySourceKind;
  id: string;
  /** Nombre principal (de la carta o del producto). */
  title: string;
  /** Personaje para los títulos grandes y la paleta («Gengar»). */
  characterName: string | null;
  cardNumber: string | null;
  setName: string | null;
  setCode: string | null;
  rarity: string | null;
  /** Idioma legible («Japonés», «Chino simplificado»). */
  language: string | null;
  franchise: string | null;
  /** «PCG 10» o similar; null si no es gradeada. */
  gradeLabel: string | null;
  grader: string | null;
  grade: string | null;
  /** «Single», «Caja», «Sobre»… */
  kindLabel: string;
  status: StoryStatus;
  /** Precio de catálogo en centavos de USD (null = sin precio). */
  priceUsdMinor: number | null;
  /** Precio de catálogo en centavos de ARS con la cotización del admin al generar (múltiplo de $100), o el fijo en pesos. */
  priceArsMinor: number | null;
  /** Foto pública preparada (ruta del sitio o data URI de la demo). */
  imageSrc: string | null;
  /** La foto es una referencia de proveedor. */
  imageIsSupplierReference: boolean;
  /** Hay foto usable (desde el 17/12/2026 todas las fotos están autorizadas por el dueño). */
  imageAuthorized: boolean;
  /** Milisegundos (para «más recientes»). */
  createdAt: number | null;
  /** Ficha pública, si existe. */
  href: string | null;
  /** Solo en «Cambios de precio»: precio anterior (USD y pesos) para mostrarlo tachado si bajó. */
  previousPriceUsdMinor?: number | null;
  previousPriceArsMinor?: number | null;
  /** Oferta de la campaña aplicada (ofertas.ts): descuento en %, redondeado hacia abajo. Solo en el navegador. */
  offerPct?: number;
};

/** Oferta que se está cobrando en la tienda, para la lista del panel. */
export type ActiveStoreOffer = { productId: string; title: string; currency: "usd" | "ars"; beforeMinor: number | null; priceMinor: number; until: string; applies: boolean };

/** Oferta de un producto: porcentaje, o precio final en centavos de dólar o de peso. */
export type StoryOffer = { mode: "pct" | "usd" | "ars"; value: number };
export type SignShape = "estrella" | "cinta" | "circulo";
export type SignColor = "rojo" | "lima" | "dorado";

/** Historias rápidas: qué novedad se anuncia. */
export type NewsKind = "proximos" | "stock" | "nuevos" | "precios";

export type TemplateId =
  | "premium" | "personaje" | "catalogo" | "nuevos" | "accesible" | "estado"
  | "encuesta" | "adivina" | "revela" | "traigamos" | "elegi" | "cierre" | "precio" | "oferta" | "grilla" | "grupos";

/** Formato del PNG: historia 9:16 (1080 × 1920), publicación 4:5 (1080 × 1350) o cuadrado 1:1 (1080 × 1080). */
export type StoryFormat = "historia" | "publicacion" | "cuadrado";

export type PriceMode = "usd" | "ars" | "ambas" | "ninguno";
export type OrderMode = "precio-asc" | "precio-desc" | "recientes" | "personalizado" | "destacados";
export type BgMode = "auto" | "marca" | "manual";
export type StampKind = "vendido" | "reservado" | "agotado";

/** Ajustes visuales de una historia. Nada de esto cambia la ficha ni el precio real. */
export type StoryOverrides = {
  title?: string;
  subtitle?: string;
  eyebrow?: string;
  cta?: string;
  /** Precio escrito a mano: modificación VISUAL (se marca y se confirma antes de exportar). */
  priceText?: string;
  priceScale?: number;
  bgMode?: BgMode;
  bgColor?: string;
  cardScale?: number;
  cardX?: number;
  cardY?: number;
  cardTilt?: number;
  shadow?: number;
  stamp?: StampKind | null;
  variant?: "proximamente" | null;
  showLogo?: boolean;
  showWeb?: boolean;
  showGrade?: boolean;
  showSet?: boolean;
  showLanguage?: boolean;
  showPrice?: boolean;
  showInstagram?: boolean;
  followLine?: boolean;
  /** Ocultar textos (sin tener que escribir un punto en el título). */
  showTitle?: boolean;
  showSubtitle?: boolean;
  showEyebrow?: boolean;
  showCta?: boolean;
  /** Nombre debajo de cada carta (catálogo, grillas, encuestas). */
  showName?: boolean;
  /** Tamaño del título y del nombre de las cartas (1 = automático). */
  titleScale?: number;
  nameScale?: number;
  /** Cartel sobre la imagen. Sin dato = automático (el % si hay oferta); vacío = sin cartel. */
  sign?: string;
  signShape?: SignShape;
  signColor?: SignColor;
  signScale?: number;
  signX?: number;
  signY?: number;
};

export type StoryDesign = {
  uid: string;
  template: TemplateId;
  itemKeys: string[];
  overrides: StoryOverrides;
};

export type CampaignSettings = {
  priceMode: PriceMode;
  order: OrderMode;
  noRepeat: boolean;
  featuredKeys: string[];
  instagram: string;
  web: string;
  /** Historias rápidas: textos según la novedad (próximos ingresos, en stock, nuevos, precios). */
  theme?: NewsKind | null;
  /** Formato de toda la campaña (sin dato = historia 9:16). */
  format?: StoryFormat;
  /** Ofertas por producto (solo en la imagen) y hasta cuándo valen (AAAA-MM-DD). */
  offers?: Record<string, StoryOffer>;
  offerUntil?: string | null;
};

export type FxSnapshot = { rate10k: number | null; asOf: number | null; source: string; mode: "auto" | "manual" };
export type PriceSnapshot = Record<string, { usdMinor: number | null; arsMinor: number | null }>;
