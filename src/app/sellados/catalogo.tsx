import { MoneyField } from "@/components/money-field";
import type { Metadata } from "next";
import { paraCompartir } from "@/content/vistas";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FilterShell } from "@/components/filter-shell";
import { ProductCard } from "@/components/product-card";
import { FxNote } from "@/components/fx-note";
import { ArrowIcon } from "@/components/icons";
import { listExpansions, listProducts } from "@/features/catalog/data";
import { publicUpcoming } from "@/features/importaciones/public-upcoming";
import { availabilityFilters, filterProducts, hasActiveFilters, isAvailable, paginate, parseQuery, toSearchParams, type CatalogQuery, type RawParams } from "@/features/catalog/query";
import { kindSlug, languageLabel } from "@/content/schema";
import { catalogGames, catalogHref, gameLabel, gameSearchParams, parseGame } from "@/content/games";
import { GameNavigation } from "@/components/game-navigation";

export const metadata: Metadata = {
  title: "Todos los sellados",
  ...paraCompartir("sellados"),
  description: "Sobres, cajas y mazos de Pokémon, One Piece y Dragon Ball. Buscá por nombre o código y filtrá por formato, idioma, disponibilidad y precio.",
};

const formatOrder: Array<[Exclude<CatalogQuery["kind"], "">, string]> = [["box", "Cajas"], ["booster", "Sobres"], ["special-box", "Cajas especiales"], ["kit", "Kits de mazo"], ["bundle", "Bundles"], ["pack", "Packs"], ["illustration-set", "Sets de ilustraciones"], ["accessory", "Accesorios"]];

/** Fila de accesos rápidos: en el celular se desliza de costado (una sola línea, sin mover la página); en pantallas grandes se acomoda en varias líneas. */
function ChipRow({ label: text, short, children }: { label: string; short?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <p className="w-[4.6rem] shrink-0 text-[.68rem] font-bold uppercase tracking-[.1em] text-ink/70 sm:w-28">{short ? <><span className="sm:hidden" aria-hidden="true">{short}</span><span className="max-sm:sr-only">{text}</span></> : text}</p>
      <div className="-mr-4 flex min-w-0 flex-1 gap-2 overflow-x-auto pb-1 pr-4 [scrollbar-width:none] sm:mr-0 sm:flex-wrap sm:overflow-visible sm:pr-0">{children}</div>
    </div>
  );
}

function Chip({ href, active, children, testId }: { href: string; active: boolean; children: React.ReactNode; testId?: string }) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} data-testid={testId}
      className={`inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border px-3.5 text-sm font-semibold transition hover:border-emerald ${active ? "border-emerald bg-emerald text-white" : "border-ink/25 bg-white text-ink"}`}>
      {children}
    </Link>
  );
}

const field = "h-12 w-full border border-ink/40 bg-white px-3 text-base sm:text-sm";
const label = "mb-1 block text-[.68rem] font-bold uppercase tracking-[.14em] text-ink/70";

/** Catálogo de sellados. Lo usan la página guardada (/sellados, sin filtros) y la que se arma en el momento (/sellados con filtros, ver `rewrites` en next.config.ts). */
export async function Catalogo({ raw }: { raw: RawParams }) {
  const game = raw.juego === "todos" ? "todos" : parseGame(raw.juego);
  const pageHref = (query: CatalogQuery, page: number) => catalogHref(game, toSearchParams({ ...query, page }));
  const q = parseQuery(raw);
  // URL canónica: sin parámetros vacíos ni inválidos, para compartir y volver atrás con una dirección limpia.
  const canonical = gameSearchParams(game, toSearchParams(q));
  const current = new URLSearchParams(Object.entries(raw).flatMap(([k, v]) => (Array.isArray(v) ? v : [v ?? ""]).map((x) => [k, x] as [string, string])));
  const sortKey = (u: URLSearchParams) => [...u.entries()].map(([k, v]) => `${k}=${v}`).sort().join("&");
  if (sortKey(canonical) !== sortKey(current)) redirect(pageHref(q, q.page));
  const hasExpansions = game === "pokemon" || game === "todos";
  const [expansions, products, upcoming] = await Promise.all([hasExpansions ? listExpansions() : [], listProducts(), publicUpcoming()]);
  // Solo se ofrecen idiomas y expansiones que tienen productos activos en el catálogo actual.
  const activos = products.filter((product) => game === "todos" || (product.game ?? "pokemon") === game);
  const idiomas = Object.entries(languageLabel).filter(([k]) => k !== "na" && activos.some((p) => p.language === k)); // «No aplica» (accesorios) no es un idioma que se filtre
  const conProductos = expansions.filter((e) => activos.some((p) => p.expansionIds.includes(e.id)));
  const result = paginate(filterProducts(activos, expansions, q, upcoming), q.page);
  const active = hasActiveFilters(q);
  const soloStock = q.availability === "stock";
  const stockTotal = activos.filter(isAvailable).length;
  const soloFiltroStock = soloStock && !q.q && !q.kind && !q.language && !q.expansion && q.minPrice === null && q.maxPrice === null;
  const activeCount = [game !== "pokemon", q.availability !== "todos", q.kind, q.language, q.expansion, q.minPrice !== null, q.maxPrice !== null, q.sort !== "nuevos"].filter(Boolean).length;
  const formatos = formatOrder.filter(([kind]) => activos.some((p) => p.kind === kind));
  // Una búsqueda dentro de un juego que no encuentra nada avisa si hay resultados en los demás juegos (la búsqueda global no queda limitada a Pokémon).
  const otherGames = q.q && game !== "todos" && result.total === 0 ? filterProducts(products, expansions.length ? expansions : await listExpansions(), { ...q, page: 1 }, upcoming).length : 0;

  return (
    <>
      <section className="relative isolate overflow-hidden bg-ink text-paper">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_80%_20%,#1f8a63_0%,#0b4032_40%,#121715_85%)]" aria-hidden="true" />
        <div className="grid-lines absolute inset-0 -z-10 opacity-60" aria-hidden="true" />
        <div className="mx-auto max-w-[1440px] px-4 py-3 sm:px-8 sm:py-14">
          <p className="eyebrow text-vermilion-bright max-sm:sr-only">Sellados · {game === "todos" ? "Todos los juegos" : `${gameLabel[game]} TCG`}</p>
          <h1 className="display mt-1.5 text-[clamp(2rem,9vw,6rem)] sm:mt-3">
            <span className="sm:hidden">Sellados · <span className="text-gold">{game === "todos" ? "Todos" : gameLabel[game]}</span></span><span className="hidden sm:inline">Explorá <span className="text-gold">tu próxima apertura</span></span>
          </h1>
          <p className="hidden sm:block mt-2 max-w-xl text-sm text-paper/80 sm:mt-4 sm:text-base">Sobres, packs y cajas selladas. Cada ficha te muestra qué contiene el producto y qué datos están verificados.</p>
        </div>
      </section>

      <section className="paper-texture" aria-labelledby="archivo-title">
        <div className="mx-auto max-w-[1440px] px-4 py-4 sm:px-8 sm:py-10">
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 sm:gap-y-4">
            <h2 id="archivo-title" className="max-lg:sr-only display text-[clamp(1.7rem,6vw,4rem)] normal-case leading-[.95]">
              El archivo de aperturas.
            </h2>
            <nav aria-label="Vista" className="flex gap-5 text-sm font-semibold sm:gap-6">
              <span aria-current="page" className="border-b-2 border-ink pb-1">Productos</span>
              {hasExpansions && <Link href="/expansiones" className="border-b-2 border-transparent pb-1 text-ink/70 hover:border-ink hover:text-ink">Por expansión</Link>}
            </nav>
          </div>

          <form method="get" action="/sellados" role="search" aria-label="Buscar productos" className="mt-3 sm:mt-5">
            <label htmlFor="f-q" className="sr-only">Buscar por nombre, código, SKU o referencia en inglés</label>
            <div className="flex max-w-2xl gap-2">
              {game !== "pokemon" && <input type="hidden" name="juego" value={game} />}
              {[...toSearchParams({ ...q, q: "", page: 1 }).entries()].map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
              <input id="f-q" name="q" type="search" defaultValue={q.q} placeholder="Nombre, código o SKU" maxLength={80} enterKeyHint="search" className={field + " min-w-0 rounded-lg"} data-testid="buscador-catalogo" />
              <button type="submit" className="min-h-12 shrink-0 rounded-lg bg-emerald px-4 text-sm font-bold text-white hover:bg-ink">Buscar</button>
            </div>
          </form>

          <div className="hidden lg:block mt-3 space-y-2 sm:mt-4" data-testid="accesos-filtros">
            <ChipRow label="Juego">
              <GameNavigation current={game} includeAll compact params={toSearchParams({ q: q.q, availability: q.availability, kind: q.kind, language: q.language, sort: q.sort })} />
            </ChipRow>
            <ChipRow label="Disponibilidad" short="Stock">
              {availabilityFilters.map(({ id, label: text }) => <Chip key={id} href={pageHref({ ...q, availability: id }, 1)} active={q.availability === id} testId={`disp-${id}`}>{text}</Chip>)}
            </ChipRow>
            <ChipRow label="Formato">
              <Chip href={pageHref({ ...q, kind: "" }, 1)} active={!q.kind}>Todos</Chip>
              {formatos.map(([kind, text]) => <Chip key={kind} href={pageHref({ ...q, kind }, 1)} active={q.kind === kind}>{text}</Chip>)}
            </ChipRow>
            {idiomas.length > 1 && <ChipRow label="Idioma">
              <Chip href={pageHref({ ...q, language: "" }, 1)} active={!q.language}>Todos</Chip>
              {idiomas.map(([k, v]) => <Chip key={k} href={pageHref({ ...q, language: k as CatalogQuery["language"] }, 1)} active={q.language === k}>{v}</Chip>)}
            </ChipRow>}
          </div>

          <div className="mt-3 grid grid-cols-[auto_1fr] gap-2 sm:mt-6 lg:block">
            <Link href={pageHref({ ...q, availability: q.availability === "stock" ? "todos" : "stock" }, 1)}
              aria-current={q.availability === "stock" ? "page" : undefined}
              className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-emerald/30 bg-white px-3 text-sm font-bold text-emerald aria-[current=page]:bg-emerald aria-[current=page]:text-white lg:hidden">
              <span aria-hidden="true">{q.availability === "stock" ? "×" : "✓"}</span> En stock
            </Link>
            <FilterShell key={pageHref(q, q.page)} activeCount={activeCount}>
              <form id="catalog-filters" method="get" action="/sellados" aria-label="Filtros del catálogo" className="px-4 pb-4 pt-4 lg:p-0">
                {q.q && <input type="hidden" name="q" value={q.q} />}
                <div className="mb-3 grid gap-3 lg:hidden">
                  <label className={label}>Juego<select name="juego" defaultValue={game} className={field}>
                    <option value="todos">Todos</option>{catalogGames.map(g => <option key={g} value={g}>{gameLabel[g]}</option>)}
                  </select></label>
                  <label className={label}>Stock<select name="disp" defaultValue={q.availability} className={field}>
                    {availabilityFilters.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
                  </select></label>
                  <label className={label}>Formato<select name="formato" defaultValue={q.kind ? kindSlug[q.kind] : ""} className={field}>
                    <option value="">Todos</option>{formatOrder.map(([k,t]) => <option key={k} value={kindSlug[k]}>{t}</option>)}
                  </select></label>
                  <label className={label}>Idioma<select name="idioma" defaultValue={q.language} className={field}>
                    <option value="">Todos</option>{Object.entries(languageLabel).filter(([k])=>k!=="na").map(([k,t]) => <option key={k} value={k}>{t}</option>)}
                  </select></label>
                </div>
                <div className="grid gap-3">
                  {hasExpansions && <div>
                    <label htmlFor="f-expansion" className={label}>Expansión</label>
                    <select id="f-expansion" name="expansion" defaultValue={q.expansion} className={field}>
                      <option value="">Todas</option>
                      {conProductos.map((e) => (
                        <option key={e.id} value={e.id}>{e.name}</option>
                      ))}
                    </select>
                  </div>}
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto]">
                  <div>
                    <label htmlFor="f-pmin" className={label}>Precio mínimo ($)</label>
                    <MoneyField currency="ARS"><input id="f-pmin" name="pmin" type="number" min={0} step={1} inputMode="numeric" defaultValue={q.minPrice ?? ""} className={field} /></MoneyField>
                  </div>
                  <div>
                    <label htmlFor="f-pmax" className={label}>Precio máximo ($)</label>
                    <MoneyField currency="ARS"><input id="f-pmax" name="pmax" type="number" min={0} step={1} inputMode="numeric" defaultValue={q.maxPrice ?? ""} className={field} /></MoneyField>
                  </div>
                  <div>
                    <label htmlFor="f-orden" className={label}>Ordenar por</label>
                    <select id="f-orden" name="orden" defaultValue={q.sort} className={field}>
                      <option value="nuevos">En stock primero</option>
                      <option value="precio-asc">Precio: menor a mayor</option>
                      <option value="precio-desc">Precio: mayor a menor</option>
                    </select>
                  </div>
                  <div className="sticky bottom-0 z-10 flex gap-2 self-end bg-paper py-2 lg:static lg:bg-transparent lg:py-0">
                    <button type="submit" className="h-12 flex-1 bg-ink px-6 text-sm font-bold text-paper hover:bg-emerald lg:flex-none">Aplicar</button>
                    {active && (
                      <Link href={catalogHref(game)} className="flex h-12 items-center border border-ink px-4 text-sm font-semibold hover:bg-gold">Limpiar</Link>
                    )}
                  </div>
                </div>
              </form>
            </FilterShell>
          </div>

          <FxNote className="mt-2 sm:mt-8" />
          <p className="mt-1.5 text-sm text-ink/70 sm:mt-3" role="status" aria-live="polite">
            {result.total === 0 ? "Sin resultados" : `Mostrando ${result.from}–${result.to} de ${result.total} producto${result.total === 1 ? "" : "s"}`}
          </p>

          {soloStock && (
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-l-4 border-emerald bg-white/70 px-3 py-2 text-sm" data-testid="filtro-stock-activo">
              <span><b>Filtro activo: en stock.</b> Solo productos con unidades confirmadas por la tienda ({stockTotal} en total).</span>
              <Link href={pageHref({ ...q, availability: "todos" }, 1)} className="font-semibold underline hover:text-emerald">Ver también los que no tienen stock</Link>
            </p>
          )}

          {result.total === 0 && soloFiltroStock ? (
            <div className="mt-4 border border-dashed border-ink/40 bg-white/50 p-8 text-center sm:p-14" data-testid="sin-stock">
              <p className="display text-4xl normal-case sm:text-5xl">Todavía no hay productos con stock confirmado.</p>
              <p className="mx-auto mt-3 max-w-md text-sm text-ink/70">Cuando la tienda cargue unidades disponibles van a aparecer acá. Mientras tanto podés recorrer el catálogo completo.</p>
              <Link href={catalogHref(game)} className="mt-6 inline-flex items-center gap-3 bg-gold px-6 py-3.5 font-bold hover:bg-ink hover:text-paper">
                Ver todo el catálogo <ArrowIcon />
              </Link>
            </div>
          ) : result.total === 0 ? (
            <div className="mt-4 border border-dashed border-ink/40 bg-white/50 p-8 text-center sm:p-14">
              <p className="display text-4xl normal-case sm:text-5xl">No encontramos productos con esos filtros.</p>
              <p className="mx-auto mt-3 max-w-md text-sm text-ink/70">Probá con otra palabra, ampliá el rango de precio o quitá algún filtro.</p>
              {otherGames > 0 ? (
                <Link href={catalogHref("todos", toSearchParams({ ...q, page: 1 }))} className="mt-6 inline-flex items-center gap-3 bg-gold px-6 py-3.5 font-bold hover:bg-ink hover:text-paper" data-testid="buscar-todos-los-juegos">
                  Ver {otherGames} {otherGames === 1 ? "resultado" : "resultados"} en todos los juegos <ArrowIcon />
                </Link>
              ) : (
                <Link href={catalogHref(game)} className="mt-6 inline-flex items-center gap-3 bg-gold px-6 py-3.5 font-bold hover:bg-ink hover:text-paper">
                  Limpiar filtros <ArrowIcon />
                </Link>
              )}
            </div>
          ) : (
            <ul className="mt-3 grid grid-cols-2 gap-x-2.5 gap-y-4 max-[359px]:grid-cols-1 sm:mt-4 sm:gap-5 lg:grid-cols-4">
              {result.items.map((p) => (
                <li key={p.id}>
                  <ProductCard product={p} upcoming={upcoming.has(p.id)} />
                </li>
              ))}
            </ul>
          )}

          {result.pages > 1 && (
            <nav aria-label="Paginación" className="mt-10 flex flex-wrap items-center justify-center gap-2">
              {result.page > 1 && (
                <Link href={pageHref(q, result.page - 1)} rel="prev" className="flex h-11 items-center border border-ink px-4 text-sm font-semibold hover:bg-gold">← Anterior</Link>
              )}
              {Array.from({ length: result.pages }, (_, i) => i + 1).map((n) => (
                <Link key={n} href={pageHref(q, n)} aria-current={n === result.page ? "page" : undefined} className={`flex h-11 w-11 items-center justify-center border text-sm font-semibold ${n === result.page ? "border-ink bg-ink text-paper" : "border-ink/40 hover:bg-gold"}`}>
                  {n}
                </Link>
              ))}
              {result.page < result.pages && (
                <Link href={pageHref(q, result.page + 1)} rel="next" className="flex h-11 items-center border border-ink px-4 text-sm font-semibold hover:bg-gold">Siguiente →</Link>
              )}
            </nav>
          )}
        </div>
      </section>
    </>
  );
}
