import type { CardGroup } from "./card-gallery";
import { SafeImage } from "./safe-image";
import { getDb } from "@/db/client";
import { marketFor } from "@/features/card-market/store";
import { japanGroups } from "@/features/card-market/japan";

const usd = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day:"numeric", month:"short", year:"numeric" });

function isRecent(stamp: string, now = Date.now()) {
  return now - Date.parse(stamp) < 7 * 86400000;
}

export async function CollectionPick({ groups, expansionIds }: { groups: CardGroup[]; expansionIds: string[] }) {
  const id = expansionIds.find(key => Object.hasOwn(japanGroups, key));
  if (!id) return null;
  const data = await marketFor(getDb(), id);
  if (!data) return null;
  const group = groups.find(g => !g.isDemo && g.expansionId === id);
  const recent = isRecent(data.updated);
  return <aside data-testid="collection-pick" className="mt-4 min-w-0 overflow-hidden rounded-xl bg-emerald p-3 text-paper sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-1">
      <h2 className="text-lg font-bold leading-tight">Cartas destacadas</h2>
      <span className="text-xs font-bold text-gold">TOP {data.cards.length} · JAPÓN</span>
    </div>
    <p className="mt-1 text-xs text-white/80">{recent ? "Mayor valor de mercado sin graduar" : "Última selección disponible"} · {date.format(Date.parse(data.updated))}</p>
    <ol className="mt-3 grid snap-x auto-cols-[31%] grid-flow-col gap-2 overflow-x-auto pb-2 sm:auto-cols-[22%] xl:auto-cols-[calc((100%-2rem)/5)]">
      {data.cards.map((pick, index) => {
        const local = group?.cards.find(c => c.number === pick.number && !c.isDemo && c.available);
        const special = /pattern|reverse|master ball|poke ball/i.test(pick.name + " " + pick.variant);
        const src = local && !special ? local.src : "https://tcgplayer-cdn.tcgplayer.com/product/" + pick.id + "_200w.jpg";
        const name = pick.name.replace(/ - \d+\/\d+/, "").replace(" (Master Ball Pattern)", " · Master Ball");
        const empty = <span className="grid h-full place-items-center px-1 text-center text-xs">Sin foto · ver carta ↗</span>;
        // TCGplayer no tiene foto de algunas variantes (p. ej. Master Ball): se muestra la misma carta en su versión común, rotulada.
        const noPhoto = local && special ? <span className="relative block h-full">
          <SafeImage src={local.src} alt={name + " (ilustración de la versión común)"} width={200} height={280} sizes="128px" loading="lazy" className="h-full w-full object-contain" fallback={empty} />
          <span className="absolute inset-x-0 bottom-0 bg-ink/85 px-1 py-0.5 text-center text-[10px] leading-tight text-white">Foto: versión común</span>
        </span> : empty;
        return <li key={pick.id} className="min-w-0 snap-start">
          <a className="group block rounded-md focus-visible:outline-gold" href={"https://www.tcgplayer.com/product/" + pick.id} target="_blank" rel="noreferrer" title={name}>
            <span className="mb-1 flex items-center justify-between text-[11px]"><b className="text-gold">#{index+1}</b> Nº {pick.number}</span>
            <span className="block aspect-[5/7] overflow-hidden rounded-md bg-black/20">
              <SafeImage src={src} alt={name} width={200} height={280} unoptimized={src.startsWith("https:")} sizes="128px" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-contain motion-safe:transition-transform group-hover:scale-105" fallback={noPhoto} />
            </span>
            <b className="mt-1.5 block whitespace-nowrap text-xs text-gold">{recent ? "USD " + usd.format(pick.usd) : "Ver precio ↗"}</b>
            <span className="mt-1 block text-xs leading-snug">{name}</span>
          </a>
        </li>;
      })}
    </ol>
    <p className="mt-1 text-xs text-white/80 xl:hidden">Deslizá para ver más →</p>
    <p className="mt-2 border-t border-white/20 pt-2 text-xs text-white/80">TCGplayer vía <a className="underline" href="https://tcgcsv.com/" target="_blank" rel="noreferrer">TCGCSV</a> · Una variante por número. Ninguna carta está garantizada.</p>
  </aside>;
}
