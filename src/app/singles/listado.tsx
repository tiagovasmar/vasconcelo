import { MoneyField } from "@/components/money-field";
import type { Metadata } from "next";
import { paraCompartir } from "@/content/vistas";
import Link from "next/link";
import { SingleCard } from "@/components/single-card";
import { FxNote } from "@/components/fx-note";
import { GRADER_LABEL, SINGLE_LANGUAGE_LABEL, type Grader, type SingleLanguage } from "@/features/singles/modelo";
import { filterOptions, filterSingles, publicSingles, type SingleFilters } from "@/features/singles/publico";
import { parseUsdInput } from "@/features/fx/convert";

export const metadata: Metadata = {
  title: "Singles · cartas individuales",
  ...paraCompartir("singles"),
  description: "Cartas individuales gradeadas y sin gradear: cada publicación es un ejemplar único, con su foto, certificadora y calificación.",
};

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.slice(0, 80) : "");
const langLabel = (l: string | null) => (l ? SINGLE_LANGUAGE_LABEL[l as SingleLanguage] ?? l : "");

export type SinglesParams = Record<string, string | string[] | undefined>;

/** Listado de singles. Lo usan la página guardada (/singles) y la filtrada, que se arma en el momento (ver `rewrites` en next.config.ts). */
export async function Listado({ sp }: { sp: SinglesParams }) {
  const f: SingleFilters = {
    franquicia: one(sp.franquicia) || undefined, q: one(sp.q) || undefined, idioma: one(sp.idioma) || undefined, coleccion: one(sp.coleccion) || undefined,
    certificadora: one(sp.certificadora) || undefined, grado: one(sp.grado) || undefined, rareza: one(sp.rareza) || undefined,
    gradeada: sp.gradeada === "si" || sp.gradeada === "no" ? sp.gradeada : undefined, disp: sp.disp === "disponible" || sp.disp === "proximamente" ? sp.disp : undefined,
    min: parseUsdInput(one(sp.min)) ?? undefined, max: parseUsdInput(one(sp.max)) ?? undefined,
    orden: sp.orden === "precio-asc" || sp.orden === "precio-desc" ? sp.orden : "nuevos",
  };
  const all = await publicSingles();
  const opts = filterOptions(all);
  const items = filterSingles(all, f);
  const sel = "mt-1 block min-h-11 w-full rounded-md border border-ink/40 bg-white px-3 text-base";
  const lab = "block text-[.68rem] font-bold uppercase tracking-[.1em] text-ink/70";
  const filtered = Object.entries(f).some(([k, v]) => k !== "orden" && v !== undefined) || f.orden !== "nuevos";

  return (
    <div className="paper-texture">
      <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-8 sm:py-10">
        <p className="eyebrow text-vermilion">Cartas individuales</p>
        <h1 className="display mt-2 text-[clamp(2.2rem,7vw,4.6rem)] leading-[.95]">Singles</h1>
        <p className="mt-3 max-w-2xl text-base text-ink/80">Cada publicación es un ejemplar único: consultá en la ficha si la foto es del ejemplar o de referencia, con su certificadora y su calificación. Si es una carta gradeada, podés verificar el número de certificación en el sitio de la empresa.</p>

        <form action="/singles" className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" role="search" aria-label="Filtrar singles">
          <div className="col-span-2 sm:col-span-3 lg:col-span-2">
            <label htmlFor="s-q" className={lab}>Pokémon, personaje o carta</label>
            <input id="s-q" name="q" type="search" defaultValue={f.q ?? ""} placeholder="Ej.: Mewtwo, Dragonair, 151…" className={sel} />
          </div>
          <input type="checkbox" id="singles-more" className="peer sr-only sm:hidden" defaultChecked={filtered} aria-controls="singles-options" />
          <label htmlFor="singles-more" className="flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-emerald text-sm font-bold text-emerald peer-checked:bg-emerald peer-checked:text-white peer-focus-visible:ring-2 sm:hidden">Filtros y orden</label>
          <div id="singles-options" className="col-span-2 hidden grid-cols-2 gap-3 peer-checked:grid sm:contents sm:peer-checked:contents">
          {opts.franquicias.length > 1 && <div><label htmlFor="s-fr" className={lab}>Franquicia</label><select id="s-fr" name="franquicia" defaultValue={f.franquicia ?? ""} className={sel}><option value="">Todas</option>{opts.franquicias.map((x) => <option key={x}>{x}</option>)}</select></div>}
          <div><label htmlFor="s-id" className={lab}>Idioma</label><select id="s-id" name="idioma" defaultValue={f.idioma ?? ""} className={sel}><option value="">Todos</option>{opts.idiomas.map((x) => <option key={x} value={x}>{langLabel(x)}</option>)}</select></div>
          <div><label htmlFor="s-col" className={lab}>Colección</label><select id="s-col" name="coleccion" defaultValue={f.coleccion ?? ""} className={sel}><option value="">Todas</option>{opts.colecciones.map((x) => <option key={x}>{x}</option>)}</select></div>
          <div><label htmlFor="s-ce" className={lab}>Certificadora</label><select id="s-ce" name="certificadora" defaultValue={f.certificadora ?? ""} className={sel}><option value="">Todas</option>{opts.certificadoras.map((x) => <option key={x} value={x}>{GRADER_LABEL[x as Grader] ?? x}</option>)}</select></div>
          <div><label htmlFor="s-gr" className={lab}>Calificación</label><select id="s-gr" name="grado" defaultValue={f.grado ?? ""} className={sel}><option value="">Todas</option>{opts.grados.map((x) => <option key={x}>{x}</option>)}</select></div>
          {opts.rarezas.length > 0 && <div><label htmlFor="s-ra" className={lab}>Rareza</label><select id="s-ra" name="rareza" defaultValue={f.rareza ?? ""} className={sel}><option value="">Todas</option>{opts.rarezas.map((x) => <option key={x}>{x}</option>)}</select></div>}
          <div><label htmlFor="s-ga" className={lab}>Tipo</label><select id="s-ga" name="gradeada" defaultValue={f.gradeada ?? ""} className={sel}><option value="">Todas</option><option value="si">Gradeadas</option><option value="no">Sin gradear</option></select></div>
          <div><label htmlFor="s-di" className={lab}>Disponibilidad</label><select id="s-di" name="disp" defaultValue={f.disp ?? ""} className={sel}><option value="">Todas</option><option value="disponible">Disponibles</option><option value="proximamente">Próximamente</option></select></div>
          <div><label htmlFor="s-min" className={lab}>Desde USD</label><MoneyField currency="USD"><input id="s-min" name="min" inputMode="decimal" defaultValue={one(sp.min)} className={sel} /></MoneyField></div>
          <div><label htmlFor="s-max" className={lab}>Hasta USD</label><MoneyField currency="USD"><input id="s-max" name="max" inputMode="decimal" defaultValue={one(sp.max)} className={sel} /></MoneyField></div>
          <div><label htmlFor="s-or" className={lab}>Ordenar</label><select id="s-or" name="orden" defaultValue={f.orden} className={sel}><option value="nuevos">Más nuevos</option><option value="precio-asc">Menor precio</option><option value="precio-desc">Mayor precio</option></select></div>
          </div>
          <div className="flex items-end gap-3 peer-checked:col-span-2 sm:col-span-1 sm:peer-checked:col-span-1">
            <button className="min-h-11 flex-1 rounded-lg bg-ink px-3 text-sm font-bold text-paper hover:bg-emerald">Buscar</button>
            {filtered && <Link href="/singles" className="min-h-11 py-3 text-sm underline underline-offset-4">Limpiar</Link>}
          </div>
        </form>

        <p className="mt-4 text-sm text-ink/70" role="status">{items.length === all.length ? `${items.length} cartas` : `${items.length} de ${all.length} cartas`}</p>
        <FxNote className="mt-1" />
        {items.length === 0 ? (
          <p className="mt-6 border border-dashed border-ink/40 bg-white/60 p-10 text-center text-ink/70">{all.length ? "Ninguna carta coincide con los filtros." : "Todavía no hay cartas individuales publicadas."}</p>
        ) : (
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 xl:grid-cols-4" data-testid="singles-lista">
            {items.map((item) => <li key={item.product.id} className="min-w-0"><SingleCard item={item} /></li>)}
          </ul>
        )}
      </div>
    </div>
  );
}
