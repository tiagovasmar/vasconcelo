import type { CatalogGame } from "@/content/games";

/**
 * Íconos simples dibujados para la tienda (no son logos oficiales ni arte de los juegos): una pelota roja y blanca para Pokémon, un sombrero
 * de paja con cinta roja para One Piece, una esfera naranja con estrellas para Dragon Ball y una gema hexagonal con destello para Disney Lorcana.
 */
export function GameIcon({ game, className = "h-10 w-10" }: { game: CatalogGame; className?: string }) {
  const common = { viewBox: "0 0 48 48", className, "aria-hidden": true, focusable: false } as const;
  if (game === "pokemon") return (
    <svg {...common}>
      <circle cx="24" cy="24" r="20" fill="#fff" stroke="#121715" strokeWidth="3" />
      <path d="M4 24a20 20 0 0 1 40 0Z" fill="#d6372e" stroke="#121715" strokeWidth="3" strokeLinejoin="round" />
      <path d="M4 24h40" stroke="#121715" strokeWidth="3" />
      <circle cx="24" cy="24" r="6.5" fill="#fff" stroke="#121715" strokeWidth="3" />
      <circle cx="24" cy="24" r="2.5" fill="#fff" stroke="#121715" strokeWidth="1.5" />
    </svg>
  );
  if (game === "one-piece") return (
    <svg {...common}>
      <ellipse cx="24" cy="31" rx="21" ry="7" fill="#e9c46a" stroke="#121715" strokeWidth="2.5" />
      <path d="M12 30c0-10 5-17 12-17s12 7 12 17c-4 2-20 2-24 0Z" fill="#f2d27a" stroke="#121715" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M12.6 25.5c4.5 1.8 18.3 1.8 22.8 0l.5 4.5c-4 2-20 2-23.8 0Z" fill="#d6372e" stroke="#121715" strokeWidth="2" strokeLinejoin="round" />
      <path d="M17 17.5c1.5-.8 3-.9 4.5-.4M27 16.8c1.6 0 3 .5 4 1.4" stroke="#b8922f" strokeWidth="1.4" strokeLinecap="round" fill="none" />
    </svg>
  );
  if (game === "dragon-ball") return (
    <svg {...common}>
      <circle cx="24" cy="24" r="19" fill="#f39a26" stroke="#121715" strokeWidth="2.5" />
      <ellipse cx="17" cy="15.5" rx="6" ry="3.5" fill="#fff" opacity=".55" transform="rotate(-30 17 15.5)" />
      {[[24, 20], [18, 28], [30, 28], [24, 33]].map(([x, y]) => (
        <path key={`${x}-${y}`} transform={`translate(${x} ${y})`} d="M0-4.2 1.2-1.3 4.2-1.3 1.8.6 2.7 3.6 0 1.8-2.7 3.6-1.8.6-4.2-1.3-1.2-1.3Z" fill="#d6372e" />
      ))}
    </svg>
  );
  return (
    <svg {...common}>
      <path d="M24 5 40 14v20L24 43 8 34V14Z" fill="#2b4a8f" stroke="#121715" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M24 5v38M8 14l32 20M40 14 8 34" stroke="#8fb3ff" strokeWidth="1" opacity=".5" />
      <path d="M24 15c.8 5 3 7.2 8 8-5 .8-7.2 3-8 8-.8-5-3-7.2-8-8 5-.8 7.2-3 8-8Z" fill="#f4e7b5" stroke="#121715" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}
