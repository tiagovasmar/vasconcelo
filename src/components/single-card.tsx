import Link from "next/link";
import { SINGLE_LANGUAGE_LABEL, type SingleLanguage } from "@/features/singles/modelo";
import type { PublicSingleItem } from "@/features/singles/publico";
import { Price } from "./price";
import { ProductImage, tileBg } from "./product-image";
import { SingleBuy } from "./single-buy";
import { hasAsset } from "./slot";

/** Tarjeta de una carta individual: la misma en /singles y en el inicio. */
export function SingleCard({ item: { product: p, card: c } }: { item: PublicSingleItem }) {
  const available = c.display === "publicado" && p.active && (p.stockQuantity ?? 0) > 0;
  const language = c.language ? SINGLE_LANGUAGE_LABEL[c.language as SingleLanguage] ?? c.language : "";
  return (
    <article className="flex h-full flex-col border border-ink/15 bg-white" data-testid="single-tarjeta">
      <Link href={`/singles/${p.slug}`} className={`relative flex aspect-[3/4] items-center justify-center overflow-hidden ${tileBg(p)}`}>
        <ProductImage product={p} className="h-[94%] w-[94%] object-contain" sizes="(min-width:1280px) 330px, (min-width:768px) 30vw, 48vw" />
        {c.gradeText && <span className="absolute left-2 top-2 bg-ink px-2 py-1 text-xs font-bold text-paper">{c.gradeText}</span>}
        {c.display === "proximamente" && <span className="absolute bottom-2 left-2 bg-gold px-2 py-1 text-xs font-bold text-ink">Próximamente</span>}
      </Link>
      <div className="flex flex-1 flex-col p-3">
        <Link href={`/singles/${p.slug}`} className="font-semibold leading-tight hover:underline">{c.cardName}{c.cardNumber ? <span className="font-normal text-ink/70"> · {c.cardNumber}</span> : null}</Link>
        <p className="mt-1 text-xs text-ink/70">{[c.graded ? c.gradeText : "Sin gradear", language, c.setCode].filter(Boolean).join(" · ")}</p>
        <Price product={p} className="mt-auto pt-2" />
        <p className={`mt-1 text-xs font-semibold ${available ? "text-emerald" : "text-ink/70"}`}>{available ? "Disponible · 1 unidad" : c.display === "proximamente" ? "Próximamente: todavía no llegó" : "No disponible"}</p>
        <SingleBuy productId={p.id} title={p.title} imageSrc={p.images[0] && hasAsset(p.images[0].src) ? p.images[0].src : null} priceMinor={p.priceMinor} available={available} />
      </div>
    </article>
  );
}
