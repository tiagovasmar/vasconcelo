import Link from "next/link";
import { catalogGames, catalogHref, gameLabel, type CatalogGame } from "@/content/games";

/**
 * Accesos por juego. `params` conserva la búsqueda y los filtros al cambiar de juego (la expansión no, porque es propia de cada juego).
 * `compact` los deja en una sola línea deslizable (celular) dentro de las filas de accesos rápidos del catálogo.
 */
export function GameNavigation({ current, emphasizePokemon = false, params, includeAll = false, compact = false }: { current?: CatalogGame | "todos"; emphasizePokemon?: boolean; params?: URLSearchParams; includeAll?: boolean; compact?: boolean }) {
  const games = includeAll ? ["todos", ...catalogGames] as const : catalogGames;
  return (
    <nav aria-label="Juegos de cartas" className={compact ? "flex gap-2 sm:flex-wrap" : "flex flex-wrap gap-2"}>
      {games.map((game) => (
        <Link key={game} href={catalogHref(game, params)} aria-current={current === game ? "page" : undefined} data-testid={`juego-${game}`}
          className={`inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border text-sm font-semibold transition hover:border-emerald ${compact ? "px-3.5" : "px-4 py-2"} ${current === game || (emphasizePokemon && game === "pokemon") ? "border-emerald bg-emerald text-white" : "border-ink/25 bg-white text-ink"}`}>
          {game === "todos" ? (compact ? "Todos" : "Todos los juegos") : gameLabel[game]}
        </Link>
      ))}
    </nav>
  );
}
