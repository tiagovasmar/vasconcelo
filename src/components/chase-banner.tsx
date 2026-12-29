"use client";

/* eslint-disable @next/next/no-img-element -- WebP locales ya reducidos a 360/500 px, sin transformación en el servidor. */
import { useRef, useState, type CSSProperties } from "react";
import { catalogHref, gameLabel } from "@/content/games";
import type { Banner } from "@/content/banners";
import "./chase-banner.css";

const base = "/images/banners/chase/";
type ChaseCard = [id: string, name: string, role?: "leader"];
type SetArt = { tone: string; bg: string; back?: "op-blue" | "fusion-world"; cards: ChaseCard[] };
const sets: Record<string, SetArt> = {
  cn30: { tone: "#ffdb75", bg: "cn30", cards: [
    ["134", "Mewtwo ex"], ["mew-r-rgb", "Mew R/RGB"], ["142", "Lugia"], ["137", "Charizard"],
  ] },
  fb12: { tone: "#ffab75", bg: "fb12", back: "fusion-world", cards: [
    ["FB12-121_p2", "Vegeta"], ["FB12-122_p2", "Son Goku"], ["FB12-123_p2", "Beerus"],
  ] },
  fb11: { tone: "#ffda69", bg: "fb11", back: "fusion-world", cards: [
    ["FB11-123_p2", "Bardock"], ["FB11-121_p2", "Son Goku"], ["FB11-122_p2", "Shallet"],
  ] },
  eb05: { tone: "#ffabd1", bg: "eb05", back: "op-blue", cards: [
    ["EB05-010_p2", "Nico Robin", "leader"], ["EB05-055_p3", "Nami"], ["EB05-014_p2", "Shirahoshi"],
  ] },
  op18: { tone: "#a6d6ff", bg: "op18", back: "op-blue", cards: [
    ["OP18-031_p2", "Nico Robin"], ["OP18-119_p2", "Shamrock"], ["OP18-118_p1", "Luffy"], ["OP18-060_p2", "Gunko", "leader"],
  ] },
  m7a: { tone: "#b8fd7a", bg: "m7a", cards: [
    ["m7a-208", "Mega Greninja ex"], ["m7a-218", "Mega Rayquaza ex"],
    ["m7a-217", "Mega Darkrai ex"], ["m7a-214", "Mega Zygarde ex"],
  ] },
  gem8: { tone: "#ffbbde", bg: "gem8", cards: [
    ["gem-020", "Meowth"], ["gem-067", "Flaaffy"], ["gem-039", "Meloetta"],
  ] },
  cm1c: { tone: "#ffda87", bg: "cm1c", cards: [
    ["cn-cm1c-228", "Mega Venusaur ex"], ["cn-cm1c-238", "Mega Dragonite ex"], ["cn-cm1c-237", "Mega Mawile ex"],
  ] },
  "aura-seeker": { tone: "#8defff", bg: "aura", cards: [
    ["jp-m7-108", "Mega Absol Z ex"], ["jp-m7-110", "Mega Lucario Z ex"], ["jp-m7-111", "Mega Garchomp Z ex"],
  ] },
};
export const bannerTone = (banner: Banner) => sets[banner.expansionId]?.tone ?? "#efd38f";
export const hasChase = (banner: Banner) => !!sets[banner.expansionId];
const product = (b: Banner) => b.ctaHref || b.productHref || `/sellados?expansion=${b.expansionId}`;

function Card({ card: [id, name], back, priority }: { card: ChaseCard; back: string; priority: boolean }) {
  const [turned, turn] = useState(false);
  const [seen, load] = useState(false);
  return <button type="button" className="ch-card" aria-label={`Girar ${name}`} aria-pressed={turned}
    onClick={() => { load(true); turn(!turned); }}>
    {[-1, -.5, 0, .5, 1].map(layer => <span key={layer} className="ch-edge" style={{ "--layer": layer } as CSSProperties} />)}
    <img alt={name} draggable={false} fetchPriority={priority ? "high" : "low"} src={base + id + ".webp"} />
    {seen && <img className="ch-back" alt="" draggable={false} src={base + back + ".webp"} />}
    <span className="ch-foil" />
  </button>;
}

export function ChaseBanner({ banner: b, load, priority, controls }: { banner: Banner; load: boolean; priority: boolean; controls: boolean }) {
  const { tone, bg, cards, back } = sets[b.expansionId];
  const gallery = useRef<HTMLDialogElement>(null);
  const [selected, select] = useState<number | null>(null);
  const china = b.edition === "china";
  const background = b.art.src === "/images/banners/cm1c-arte.webp" || b.art.src === "/images/banners/aura-seeker-arte.webp" ? base + bg + ".webp" : b.art.src;
  const split = b.title.lastIndexOf(" ");
  const show = () => { select(0); gallery.current?.showModal(); };
  const change = (delta: number) => select(i => ((i ?? 0) + delta + cards.length) % cards.length);
  return <section className="ch-wrap" aria-labelledby={`banner-title-${b.expansionId}`} data-testid={`banner-${b.expansionId}`} style={{ "--tone": tone } as CSSProperties}>
    <div className="ch-scene" data-controls={controls}>
      <div className="ch-art" data-testid="banner-arte" style={{ backgroundImage: load ? `url(${background})` : undefined }}>
        <div className="ch-deck" data-count={cards.length}>
          {load && cards.map(card => <Card key={card[0]} card={card} back={card[2] === "leader" ? "op-red" : back ?? (china ? "cn" : "jp")} priority={priority} />)}
        </div>
        <span className="ch-tip">Tocá una carta para girarla</span>
      </div>
      <div className="ch-copy">
        <small><i data-cn={china}/> {b.gameLabel || "Pokémon TCG"} · {b.code} · {china ? "China" : "Japón"}</small>
        <h2 id={`banner-title-${b.expansionId}`} data-set={bg}>{b.title.slice(0, split + 1)}<span>{b.title.slice(split + 1)}</span></h2>
        <p>{b.tagline}</p>
        <div className="ch-actions">
          {b.preview && !b.ctaHref ? <button type="button" onClick={show}>Ver cartas →</button> :
            <a href={product(b)}>{b.ctaText || "Ver productos"} →</a>}
          {b.preview ? <a href={b.officialGallery} target="_blank" rel="noopener noreferrer">{b.productId ? "Ver colección" : "Ver adelanto"} ↗</a> :
            <a href={b.officialGallery ?? `/expansiones/${b.slug}#exp-cartas`}>{b.officialGallery ? "Ver cartas" : "Galería de cartas"} ↗</a>}
        </div>
      </div>
    </div>
    <dialog ref={gallery} aria-label={b.title} onClose={() => select(null)} onPointerDown={e => e.stopPropagation()}
      onKeyDown={e => { e.stopPropagation(); if (e.key === "ArrowLeft") change(-1); if (e.key === "ArrowRight") change(1); }}>
      {selected !== null && <>
        <img src={base + cards[selected][0] + ".webp"} alt={cards[selected][1]} />
        <p aria-live="polite">{cards[selected][1]} · {selected + 1}/{cards.length}</p>
        <button type="button" aria-label="Carta anterior" onClick={() => change(-1)}>←</button>
        <button type="button" onClick={() => gallery.current?.close()}>Cerrar</button>
        <button type="button" aria-label="Carta siguiente" onClick={() => change(1)}>→</button>
      </>}
    </dialog>
  </section>;
}

const gameArt = {
  pokemon: ["cm1c", "#051c32"],
  "one-piece": ["eb05", "#291037"],
  "dragon-ball": ["fb12", "#421806"],
};

type GameCount = { game: keyof typeof gameArt; total: number; stock: number };

export function GameTiles({ counts }: { counts: GameCount[] }) {
  return <section className="ch-links" aria-labelledby="inicio-juegos" data-testid="home-juegos">
    <h2 id="inicio-juegos">Elegí tu juego</h2>
    <div>{counts.map(({ game, total, stock }) => {
      const [art, ink] = gameArt[game];
      return <a key={game} data-testid={`home-juego-${game}`} href={catalogHref(game)} style={{ "--ink": ink } as CSSProperties}>
        <img loading="lazy" fetchPriority="low" src={base + "tile-" + art + ".webp"} alt="" />
        <strong>{gameLabel[game]}</strong>
        <span>{total} {total === 1 ? "producto" : "productos"}{stock > 0 && ` · ${stock} en stock`}</span>
      </a>;
    })}</div>
  </section>;
}
