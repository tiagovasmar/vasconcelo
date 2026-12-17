"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Msg = { ok: boolean; text: string } | null;
const btn = "min-h-11 rounded-lg px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50";

async function analyzeAll(ids: string[], onProgress: (done: number) => void): Promise<string[]> {
  const failed: string[] = [];
  for (const [k, id] of ids.entries()) {
    const res = await fetch("/api/admin/singles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "analizar", id }) });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      if (res.status === 503) throw new Error(data?.error?.message ?? "Falta configurar ANTHROPIC_API_KEY.");
      failed.push(id);
    }
    onProgress(k + 1);
  }
  return failed;
}

/**
 * «Crear publicaciones con IA» desde una compra: recupera las fotos y los datos de cada unidad (sin volver a subir ni tipear) y crea un borrador por unidad.
 * Repetirlo no duplica: las unidades que ya tienen carta se informan y se saltean. Después, si el dueño lo pide, se analizan de a una con progreso.
 */
export function AdminSinglesFromPurchase({ purchaseId, items, aiConfigured, compact = false }: {
  purchaseId: string; items: Array<{ itemId: number; title: string; quantity: number; isCard: boolean; singles: number }>; aiConfigured: boolean; compact?: boolean;
}) {
  const router = useRouter();
  const [chosen, setChosen] = useState<Set<number>>(new Set(items.filter((i) => i.isCard).map((i) => i.itemId)));
  const [analyze, setAnalyze] = useState(aiConfigured);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [progress, setProgress] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/singles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "crear_compra", purchaseId, itemIds: [...chosen] }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message ?? "No se pudieron crear las cartas.");
      const created: string[] = data.created;
      let text = `Se crearon ${created.length} borrador(es).${data.existing ? ` ${data.existing} unidad(es) ya tenían carta y no se duplicaron.` : ""}`;
      if (data.warnings?.length) text += ` ${data.warnings.join(" ")}`;
      if (analyze && created.length) {
        setProgress(`Analizando 0 de ${created.length}…`);
        const failed = await analyzeAll(created, (n) => setProgress(`Analizando ${n} de ${created.length}…`));
        text += failed.length ? ` La IA no pudo con ${failed.length}: reintentalas desde la planilla.` : " La IA las analizó: revisá los datos marcados y cargá los precios.";
      }
      setMsg({ ok: true, text });
      router.push(`/admin/singles?vista=por_publicar&compra=${encodeURIComponent(purchaseId)}`);
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "No se pudo completar." });
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <div className={compact ? "" : "rounded-xl border border-ink/15 bg-white p-4"} data-testid="singles-desde-compra">
      <fieldset>
        <legend className="text-sm font-semibold">Renglones que son cartas individuales (una publicación por unidad)</legend>
        <ul className="mt-2 grid gap-1">
          {items.map((i) => (
            <li key={i.itemId}>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" className="size-5" checked={chosen.has(i.itemId)} onChange={() => setChosen((s) => { const n = new Set(s); if (n.has(i.itemId)) n.delete(i.itemId); else n.add(i.itemId); return n; })} />
                <span className="min-w-0 flex-1 truncate">{i.title}</span>
                <span className="shrink-0 text-xs text-ink/60">{i.quantity} u.{i.singles ? ` · ${i.singles} ya creadas` : ""}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <label className="mt-2 flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" className="size-5" checked={analyze} disabled={!aiConfigured} onChange={(e) => setAnalyze(e.target.checked)} />
        Analizar cada carta con IA al crearla {aiConfigured ? "(una llamada por carta)" : "— falta configurar ANTHROPIC_API_KEY"}
      </label>
      <button type="button" disabled={busy || !chosen.size} onClick={create} className={`${btn} mt-2 bg-emerald text-paper hover:bg-ink`}>Crear publicaciones con IA</button>
      {progress && <p role="status" className="mt-2 text-sm font-semibold">{progress}</p>}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 rounded-md px-3 py-2 text-sm ${msg.ok ? "bg-emerald/10" : "bg-red-50 text-red-800"}`}>{msg.text}</p>}
    </div>
  );
}

/** «Crear desde fotografías»: una carta por foto (cartas sin compra registrada; el costo se carga a mano en cada ficha). */
export function AdminSinglesFromPhotos({ aiConfigured }: { aiConfigured: boolean }) {
  const router = useRouter();
  const [files, setFiles] = useState<File[]>([]);
  const [own, setOwn] = useState(false);
  const [text, setText] = useState("");
  const [analyze, setAnalyze] = useState(aiConfigured);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [progress, setProgress] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setMsg(null);
    const created: string[] = [];
    const errors: string[] = [];
    try {
      for (const [k, f] of files.entries()) {
        setProgress(`Subiendo ${k + 1} de ${files.length}…`);
        const form = new FormData();
        form.set("file", f);
        form.set("crear", "1");
        form.set("propia", own ? "1" : "0");
        if (text.trim()) form.set("texto", text.trim());
        const res = await fetch("/api/admin/singles/fotos", { method: "POST", body: form });
        const data = await res.json().catch(() => ({}));
        if (res.ok) created.push(data.id);
        else errors.push(`${f.name}: ${data?.error?.message ?? "no se pudo subir"}`);
      }
      let out = `Se crearon ${created.length} carta(s).${errors.length ? ` Fallaron: ${errors.join("; ")}.` : ""}`;
      if (analyze && created.length) {
        const failed = await analyzeAll(created, (n) => setProgress(`Analizando ${n} de ${created.length}…`));
        out += failed.length ? ` La IA no pudo con ${failed.length}: reintentalas desde la planilla.` : " La IA las analizó: revisá los datos marcados.";
      }
      setMsg({ ok: errors.length === 0, text: out });
      setFiles([]);
      router.push("/admin/singles?vista=por_publicar");
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "No se pudo completar." });
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <div className="rounded-xl border border-ink/15 bg-white p-4" data-testid="singles-desde-fotos">
      <label className="block text-sm font-semibold" htmlFor="singles-fotos">Fotos (una carta por foto; JPG, PNG o WebP, hasta 5 MB)</label>
      <input id="singles-fotos" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => setFiles([...(e.target.files ?? [])].slice(0, 40))} className="mt-2 block min-h-11 w-full text-sm" />
      {files.length > 0 && <p className="mt-1 text-xs text-ink/60">{files.length} foto(s) elegidas.</p>}
      <label className="mt-3 block text-sm font-semibold" htmlFor="singles-texto">Descripción del proveedor (opcional, se usa como pista para la IA)</label>
      <input id="singles-texto" value={text} onChange={(e) => setText(e.target.value)} maxLength={600} className="mt-1 block min-h-11 w-full rounded-md border border-ink/40 bg-white px-3 text-base" placeholder="Ej.: Dragonair AR PCG 10 japonesa" />
      <label className="mt-3 flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" className="size-5" checked={own} onChange={(e) => setOwn(e.target.checked)} />
        Son fotos mías de cada ejemplar (si no, quedan como referencia del proveedor y no se publican sin tu confirmación)
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" className="size-5" checked={analyze} disabled={!aiConfigured} onChange={(e) => setAnalyze(e.target.checked)} />
        Analizar cada carta con IA {aiConfigured ? "(una llamada por carta)" : "— falta configurar ANTHROPIC_API_KEY"}
      </label>
      <button type="button" disabled={busy || !files.length} onClick={create} className={`${btn} mt-2 bg-emerald text-paper hover:bg-ink`}>Crear cartas</button>
      {progress && <p role="status" className="mt-2 text-sm font-semibold">{progress}</p>}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 rounded-md px-3 py-2 text-sm ${msg.ok ? "bg-emerald/10" : "bg-red-50 text-red-800"}`}>{msg.text}</p>}
    </div>
  );
}
