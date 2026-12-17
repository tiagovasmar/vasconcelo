"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { mergeBatches, type BatchReview, type LineMatch, type PhotoReview } from "@/features/importaciones/fotos";
import { batchesOf, prepareCapture, sha256Hex } from "@/lib/image-compress";

export type AiCapture = { blob: Blob; url: string; name: string; sha: string };

const MAX_CAPTURES = 24;

/**
 * «Cargar compra con IA»: el dueño suelta, pega (Ctrl+V) o elige capturas (también desde el celular), ve las miniaturas, quita o agrega, y recién al tocar
 * «Analizar compra» se envían al proveedor de IA, en tandas chicas con progreso. Las capturas idénticas se descartan antes de enviar. El resultado completa la
 * tabla de revisión del formulario: nada se guarda hasta «Guardar compra».
 */
export function PurchasePhotos({ disabled, occupied, onApply, onReading }: {
  disabled: boolean; occupied: boolean; onApply: (review: PhotoReview, captures: AiCapture[]) => void; onReading: (status: string | null) => void;
}) {
  const [captures, setCaptures] = useState<AiCapture[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [analyzed, setAnalyzed] = useState(false);
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const capturesRef = useRef(captures);
  useEffect(() => { capturesRef.current = captures; }, [captures]);
  useEffect(() => () => capturesRef.current.forEach((c) => URL.revokeObjectURL(c.url)), []);
  const busy = disabled || preparing || progress !== null;

  const add = useCallback(async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (!images.length || busy) return;
    setPreparing(true); setError(""); setNotice("");
    const next = [...capturesRef.current];
    let repeated = 0;
    const problems: string[] = [];
    for (const file of images) {
      try {
        for (const part of await prepareCapture(file)) {
          const sha = await sha256Hex(part.blob);
          if (next.some((c) => c.sha === sha)) { repeated++; continue; }
          if (next.length >= MAX_CAPTURES) { problems.push(`Máximo ${MAX_CAPTURES} capturas por compra.`); break; }
          next.push({ blob: part.blob, url: URL.createObjectURL(part.blob), sha, name: part.parts > 1 ? `${part.name} (${part.part}/${part.parts})` : part.name });
        }
      } catch (e) { problems.push(e instanceof Error ? e.message : "No se pudo abrir una imagen."); }
    }
    setCaptures(next); setAnalyzed(false);
    setNotice(repeated ? `Omitimos ${repeated === 1 ? "una captura repetida" : `${repeated} capturas repetidas`}.` : "");
    setError([...new Set(problems)].join(" "));
    setPreparing(false);
  }, [busy]);

  // Ctrl+V en cualquier parte del formulario de compra (si el portapapeles tiene imágenes).
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
      if (!files.length) return;
      e.preventDefault();
      void add(files);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [add]);

  function remove(i: number) {
    URL.revokeObjectURL(captures[i].url);
    setCaptures(captures.filter((_, k) => k !== i)); setAnalyzed(false);
  }

  async function analyze(reanalyze = false) {
    if (!captures.length || busy) return;
    if (occupied && !analyzed && !window.confirm("La lectura va a reemplazar los productos y gastos que ya cargaste en el formulario. ¿Seguir?")) return;
    setError(""); setNotice("");
    const indexed = captures.map((c, i) => ({ ...c, index: i }));
    const batches = batchesOf(indexed);
    const parts: Array<{ batch: BatchReview; matches: LineMatch[] }> = [];
    let context: string | null = null;
    let cached = 0;
    setProgress({ done: 0, total: batches.length });
    try {
      for (const [k, batch] of batches.entries()) {
        const status = batches.length > 1 ? `Analizando ${k + 1} de ${batches.length}…` : "Analizando la compra…";
        onReading(status);
        const form = new FormData();
        batch.forEach((c) => form.append("photos", c.blob, c.name.replace(/[^\w.() -]/g, "") || "captura.jpg"));
        form.append("captures", JSON.stringify(batch.map((c) => c.index)));
        form.append("batch", String(k));
        if (context) form.append("context", context);
        if (reanalyze) form.append("reanalyze", "1");
        const res = await fetch("/api/admin/compras/fotos", { method: "POST", body: form });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error?.message ?? "No se pudieron analizar las capturas.");
        parts.push({ batch: data.batch, matches: data.matches });
        if (data.cached) cached++;
        const refs = (data.batch as BatchReview).lines.map((l) => l.reference).filter(Boolean);
        context = refs.at(-1) ?? context;
        setProgress({ done: k + 1, total: batches.length });
      }
      const review = mergeBatches(parts, captures.length);
      if (!review.lines.length) throw new Error("No encontramos productos en las capturas. Probá con capturas más nítidas o cargá la compra a mano.");
      if (cached) review.warnings.unshift(cached === batches.length ? "Estas capturas ya se habían analizado: se reutilizó la lectura (sin costo). Tocá «Reanalizar» para leerlas de nuevo." : "Parte de las capturas ya se había analizado: se reutilizó esa lectura.");
      onApply(review, captures);
      setAnalyzed(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falló el análisis. Reintentá.");
    } finally {
      setProgress(null); onReading(null);
    }
  }

  return <section id="cargar-con-ia" data-testid="cargar-con-ia" className="space-y-3 rounded-xl border-2 border-emerald bg-emerald/5 p-3 sm:p-4"
    onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
    onDrop={(e) => { e.preventDefault(); setOver(false); void add(Array.from(e.dataTransfer.files)); }}>
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="text-lg font-bold">Cargar compra con IA</h3>
      <span className="text-xs font-semibold text-emerald">La forma más rápida</span>
    </div>
    <button type="button" disabled={busy} onClick={() => inputRef.current?.click()}
      className={`flex min-h-24 w-full flex-col items-center justify-center rounded-lg border-2 border-dashed px-3 text-center text-sm ${over ? "border-emerald bg-emerald/15" : "border-emerald/50 bg-white"} disabled:opacity-60`}>
      <b>Soltá, pegá (Ctrl+V) o elegí capturas</b>
      <span className="text-xs text-ink/70">Pedidos de Taobao, Tmall, Alibaba, Samurai, tiendas japonesas, listas de WhatsApp, facturas o comprobantes. Podés elegir varias a la vez.</span>
    </button>
    <input ref={inputRef} type="file" accept="image/*" multiple hidden aria-label="Elegir capturas de la compra" onChange={(e) => { void add(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
    {captures.length > 0 && <ul className="flex flex-wrap gap-2" aria-label="Capturas elegidas">
      {captures.map((c, i) => <li key={c.sha} className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={c.url} alt={`Captura ${i + 1}`} className="h-20 w-16 rounded-md border border-ink/20 object-cover object-top" />
        <span className="absolute left-1 top-1 rounded bg-ink/80 px-1 text-[.65rem] font-bold text-paper">{i + 1}</span>
        <button type="button" disabled={busy} onClick={() => remove(i)} aria-label={`Quitar captura ${i + 1}`}
          className="absolute -right-2 -top-2 grid size-7 place-items-center rounded-full bg-vermilion text-sm font-bold text-paper disabled:opacity-50">×</button>
      </li>)}
      <li><button type="button" disabled={busy} onClick={() => inputRef.current?.click()} className="grid h-20 w-16 place-items-center rounded-md border-2 border-dashed border-ink/30 text-2xl text-ink/60" aria-label="Agregar más capturas">+</button></li>
    </ul>}
    {preparing && <p role="status" className="text-sm">Preparando capturas…</p>}
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" disabled={busy || !captures.length} onClick={() => void analyze(false)} data-testid="analizar-compra"
        className="min-h-11 rounded-lg bg-emerald px-5 text-sm font-bold text-paper disabled:opacity-50">{progress ? "Analizando…" : "Analizar compra"}</button>
      {analyzed && <button type="button" disabled={busy} onClick={() => void analyze(true)} className="min-h-11 text-sm font-semibold underline">Reanalizar</button>}
      {captures.length > 0 && <span className="text-xs text-ink/70">{captures.length} {captures.length === 1 ? "captura" : "capturas"}</span>}
    </div>
    <div aria-live="polite" className="text-sm">
      {progress && <div className="space-y-1">
        <p className="font-semibold">{progress.total > 1 ? `Analizando ${Math.min(progress.done + 1, progress.total)} de ${progress.total}…` : "Analizando la compra…"}</p>
        <div className="h-2 overflow-hidden rounded bg-ink/10"><div className="h-full bg-emerald transition-all" style={{ width: `${Math.max(8, (progress.done / progress.total) * 100)}%` }} /></div>
      </div>}
      {analyzed && !progress && <p className="font-semibold text-emerald">Listo: revisá la tabla de abajo y tocá «Guardar compra».</p>}
      {notice && <p>{notice}</p>}
    </div>
    {error && <p role="alert" className="text-sm font-semibold text-vermilion">{error}</p>}
    <p className="text-xs text-ink/65">Al tocar «Analizar compra» las capturas se envían al proveedor de IA (Anthropic) para leerlas. Tapá datos personales o de tarjeta si aparecen.</p>
  </section>;
}
