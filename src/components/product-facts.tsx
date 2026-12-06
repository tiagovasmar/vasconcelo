import { languageLabel, type Expansion, type Product } from "@/content/schema";
import { englishReference } from "@/features/catalog/codes";

const A_CONFIRMAR = "A confirmar";
/** Formatos en los que la cantidad de sobres y de cartas siempre corresponde (si falta, se muestra «A confirmar»). */
const withPacks: Product["kind"][] = ["box", "booster", "bundle"];

/** Datos clave para decidir la compra, sacados solo de lo que ya está cargado en la ficha (contenido físico, idioma, sellado y referencia inglesa). */
export function productFacts(product: Product, expansions: Pick<Expansion, "code">[]) {
  const packLine = product.contents.find((c) => /^sobres?\b/i.test(c.label) && !/^sobre de bonificación/i.test(c.label));
  const cardsLine = product.contents.find((c) => /^cartas por sobre/i.test(c.label));
  const cardsFromLabel = packLine?.label.match(/\((\d+) cartas/i)?.[1];
  const packs = product.kind === "booster" ? 1 : packLine?.quantity ?? null;
  const cards = cardsLine?.quantity ?? (cardsFromLabel ? Number(cardsFromLabel) : null);
  const showPacks = withPacks.includes(product.kind) || packs !== null || cards !== null;
  const pokemon = (product.game ?? "pokemon") === "pokemon";
  const asian = product.language === "ja" || product.language === "zh";
  return {
    language: languageLabel[product.language],
    packs: showPacks ? (packs === null ? A_CONFIRMAR : `${packs} ${packs === 1 ? "sobre" : "sobres"}`) : null,
    cards: showPacks ? (cards === null ? A_CONFIRMAR : `${cards} ${cards === 1 ? "carta" : "cartas"}`) : null,
    seal: product.ownerSealCondition ?? A_CONFIRMAR,
    english: pokemon && asian ? englishReference(product, expansions) ?? A_CONFIRMAR : null,
    editionNote: asian,
  };
}

/** Ficha técnica breve junto al precio. No inventa datos: lo que no está cargado figura «A confirmar». */
export function ProductFacts({ product, expansions, className = "" }: { product: Product; expansions: Pick<Expansion, "code">[]; className?: string }) {
  if (product.kind === "accessory") return null;
  const f = productFacts(product, expansions);
  const rows: Array<[string, string, string]> = [
    ["Idioma", f.language, "dato-idioma"],
    ...(f.packs ? [["Sobres", f.packs, "dato-sobres"] as [string, string, string]] : []),
    ...(f.cards ? [["Cartas por sobre", f.cards, "dato-cartas"] as [string, string, string]] : []),
    ["Estado del sellado", f.seal, "dato-sellado"],
    ...(f.english ? [["Referencia en inglés", f.english, "dato-ingles"] as [string, string, string]] : []),
  ];
  const edition = product.language === "zh" ? "china" : "japonesa";
  return (
    <section aria-label="Datos del producto" className={`rounded-lg border border-ink/15 bg-white p-3 text-sm ${className}`} data-testid="datos-producto">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
        {rows.map(([label, value, testId]) => (
          <div key={label} className={`min-w-0 ${label === "Referencia en inglés" ? "col-span-2" : ""}`}>
            <dt className="text-[.68rem] font-bold uppercase tracking-[.1em] text-ink/65">{label}</dt>
            <dd className={`font-semibold leading-snug ${value === A_CONFIRMAR ? "text-ink/60" : "text-ink"}`} data-testid={testId}>{value}</dd>
          </div>
        ))}
      </dl>
      {f.editionNote && <p className="mt-2 border-t border-ink/10 pt-2 text-xs text-ink/70" data-testid="nota-edicion">Edición {edition}: {f.english && f.english !== A_CONFIRMAR ? "la referencia en inglés es orientativa. " : ""}La selección de cartas, la numeración y el contenido pueden variar entre ediciones.</p>}
    </section>
  );
}
