"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { COLLAGE_LIMIT, COLLAGE_SIZE, collageGrid, collageTile, type CollageMode } from "@/features/marketing/collage";
import type { PriceMode, StoryItem } from "@/features/marketing/tipos";
import { loadImageEl } from "../crop-editor";
import { downloadBlob } from "./export";
import { SaveImages, useTouchDevice } from "./save-images";
import type { PhotoInfo } from "./story-svg";

type Tile = NonNullable<ReturnType<typeof collageTile>>;
type Props = { items: StoryItem[]; photos: Record<string, PhotoInfo | undefined>; mode: PriceMode; close: () => void };

async function draw(tiles: Tile[]) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = COLLAGE_SIZE;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#e8e5db";
  ctx.fillRect(0, 0, COLLAGE_SIZE, COLLAGE_SIZE);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.imageSmoothingQuality = "high";
  const grid = collageGrid(tiles.length);
  for (const [i, { src, main, secondary }] of tiles.entries()) {
    const { x, y, w, h } = grid[i];
    const img = await loadImageEl(src);
    const size = Math.min(90, w * 0.125, h * 0.12);
    const bar = size * (secondary ? 2.25 : 1.55);
    const scale = Math.min((w - 40) / img.naturalWidth, (h - bar - 40) / img.naturalHeight);
    const iw = img.naturalWidth * scale, ih = img.naturalHeight * scale;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 24);
    ctx.clip();
    ctx.fillStyle = "#fff";
    ctx.fillRect(x, y, w, h);
    ctx.drawImage(img, x + (w - iw) / 2, y + (h - bar - ih) / 2, iw, ih);
    ctx.fillStyle = "#0b4032";
    ctx.fillRect(x, y + h - bar, w, bar);
    ctx.fillStyle = "#fff";
    ctx.font = "bold " + size + "px Arial, sans-serif";
    ctx.fillText(main, x + w / 2, y + h - bar + size * 0.8, w - 32);
    if (secondary) {
      ctx.fillStyle = "#f7d793";
      ctx.font = "bold " + size * 0.66 + "px Arial, sans-serif";
      ctx.fillText(secondary, x + w / 2, y + h - size * 0.52, w - 32);
    }
    ctx.restore();
  }
  return new Promise<File>((resolve, reject) => canvas.toBlob(blob => blob
    ? resolve(new File([blob], "Collage-precios.png", { type: "image/png" }))
    : reject(new Error("PNG")), "image/png"));
}

function Preview({ tiles }: { tiles: Tile[] }) {
  const [image, setImage] = useState<{ url: string; file: File } | null>(null);
  const [error, setError] = useState("");
  const phone = useTouchDevice();
  const [saving, setSaving] = useState<File[] | null>(null);
  useEffect(() => {
    let active = true, url = "";
    draw(tiles).then(file => {
      if (active) {
        url = URL.createObjectURL(file);
        setImage({ url, file });
      }
    }).catch(() => { if (active) setError("No se pudo armar el collage. Revisá las fotos."); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [tiles]);
  const share = async (file: File) => {
    try { await navigator.share({ files: [file] }); }
    catch (e) { if ((e as Error).name !== "AbortError") setError("Descargá el PNG y adjuntalo al chat."); }
  };
  return <div>
    {image ? <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="mx-auto aspect-square w-full max-w-[55dvh] rounded-lg" src={image.url} alt="Vista previa del collage" />
      {saving && <SaveImages files={saving} close={() => setSaving(null)} />}
      {phone && <button className="mt-3 min-h-12 w-full rounded-lg bg-emerald px-3 font-semibold text-white" onClick={() => setSaving([image.file])}>Guardar imagen</button>}
      <div className="mt-3 flex gap-2">
        <button className={`min-h-11 flex-1 rounded-lg px-3 font-semibold ${phone ? "border" : "bg-emerald text-white"}`} onClick={() => downloadBlob(image.file, image.file.name)}>Descargar PNG</button>
        {navigator.canShare?.({ files: [image.file] }) && <button className="min-h-11 rounded-lg border px-3 font-semibold" onClick={() => share(image.file)}>Compartir</button>}
      </div>
    </> : !error && <p role="status">Preparando collage…</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

export function GroupCollage({ items, photos, mode, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [currency, setCurrency] = useState<CollageMode>(mode === "ninguno" ? "usd" : mode);
  const [selected, setSelected] = useState(() => new Set(items.filter(i => collageTile(i, photos[i.key]?.src, currency)).slice(0, COLLAGE_LIMIT).map(i => i.key)));
  useEffect(() => { dialog.current?.showModal(); }, []);
  const rows = useMemo(() => items.map(item => ({ item, tile: collageTile(item, photos[item.key]?.src, currency) })), [items, photos, currency]);
  const tiles = useMemo(() => rows.flatMap(({ item, tile }) => selected.has(item.key) && tile ? [tile] : []), [rows, selected]);
  return <dialog ref={dialog} onClose={close} aria-labelledby="collage-title" className="fixed inset-0 m-auto max-h-[94dvh] w-[94vw] max-w-4xl overflow-auto rounded-2xl bg-paper p-4 text-ink backdrop:bg-black/60 sm:p-6">
    <div className="mb-3 flex items-center justify-between">
      <h2 id="collage-title" className="text-xl font-bold">Collage para grupos</h2>
      <button onClick={close} className="min-h-10 px-2 text-sm underline">Cerrar</button>
    </div>
    <div className="grid gap-4 md:grid-cols-[1fr_19rem]">
      <div>
        {selected.size === 0 ? <p>Elegí productos con foto y precio.</p> : tiles.length !== selected.size ?
          <p role="alert">Faltan precios en esa moneda. Cambiá la moneda o destildá los productos sin precio.</p> :
          <Preview key={JSON.stringify(tiles)} tiles={tiles} />}
      </div>
      <div>
        <label className="block text-sm font-semibold">Moneda
          <select className="mt-1 min-h-11 w-full rounded-lg border bg-white px-2" value={currency} onChange={e => setCurrency(e.target.value as CollageMode)}>
            <option value="usd">Dólares</option><option value="ars">Pesos</option><option value="ambas">Dólares y pesos</option>
          </select>
        </label>
        <div className="my-2 flex items-center justify-between text-sm"><strong>Productos ({selected.size}/{COLLAGE_LIMIT})</strong>
          <button className="min-h-10 underline" onClick={() => setSelected(new Set())}>Limpiar selección</button>
        </div>
        <div className="max-h-[34dvh] overflow-auto rounded-lg bg-white">
          {rows.map(({ item, tile }) => <label key={item.key} className="flex min-h-12 items-center gap-2 border-b border-ink/10 px-3 py-2 text-sm">
            <input type="checkbox" className="size-5 shrink-0 accent-emerald" checked={selected.has(item.key)}
              disabled={!selected.has(item.key) && (!tile || selected.size >= COLLAGE_LIMIT)}
              onChange={() => { const next = new Set(selected); if (next.has(item.key)) next.delete(item.key); else next.add(item.key); setSelected(next); }} />
            <span>{item.title}<span className="block text-xs text-ink/70">{tile ? [tile.main, tile.secondary].filter(Boolean).join(" · ") : photos[item.key] ? "Sin precio en esta moneda" : "Sin foto disponible"}</span></span>
          </label>)}
        </div>
        <p className="mt-3 text-xs text-ink/75">PNG cuadrado de 1440 × 1440. Solo fotos y precios de venta de la campaña. Los precios escritos a mano en las historias no se incluyen.</p>
      </div>
    </div>
  </dialog>;
}
