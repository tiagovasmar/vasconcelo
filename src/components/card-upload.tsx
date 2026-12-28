"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Subida de capturas y PDF del resumen de tarjeta, con barra de progreso, vista previa y reintento individual.
 * El servidor es el que decide el formato real (por los primeros bytes) y evita duplicados: reintentar o volver a subir
 * la misma captura devuelve el mismo archivo y no crea otro.
 */
type Status = "esperando" | "preparando" | "subiendo" | "ok" | "duplicado" | "error";
type Item = { key: string; file: File; name: string; preview: string | null; isPdf: boolean; status: Status; loaded: number; total: number; message: string; fileId?: string };

const ENDPOINT = "/api/admin/contabilidad/tarjetas";
const ACCEPT = "image/png,image/jpeg,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf";
export const EXCEL_ACCEPT = ".xls,.xlsx,.xlsm,.xlsb,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const PDF_MAX = 5.5 * 1024 * 1024;
/** Por encima de esto se achica la imagen en el navegador (Claude lee hasta 5 MB por imagen y Netlify corta en 6 MB). */
const SHRINK_OVER = 4.5 * 1024 * 1024;
const PARALLEL = 3;
const mb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toLocaleString("es-AR", { maximumFractionDigits: 1 })} MB`);
const ext = (n: string) => /\.([a-z0-9]+)$/i.exec(n)?.[1]?.toLowerCase() ?? "";
const isPdfFile = (f: File) => f.type === "application/pdf" || ext(f.name) === "pdf";
const isImageFile = (f: File) => /^image\/(png|jpe?g|webp)$/i.test(f.type) || ["png", "jpg", "jpeg", "webp"].includes(ext(f.name));
/** Por extensión primero: Windows informa los .csv como «application/vnd.ms-excel». */
export const isExcelFile = (f: File) => ["xls", "xlsx", "xlsm", "xlsb"].includes(ext(f.name)) || (!ext(f.name) && /ms-excel|spreadsheetml/.test(f.type));
const isHeic = (f: File) => /heic|heif|avif/i.test(f.type) || ["heic", "heif", "avif"].includes(ext(f.name));

/** Achica una imagen grande a JPEG (lado mayor 2800 px). Si el navegador no puede, devuelve el original y el servidor explica el límite. */
async function shrink(file: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(file);
    for (const [edge, q] of [[2800, 0.88], [2200, 0.82], [1800, 0.78]] as const) {
      const scale = Math.min(1, edge / Math.max(bmp.width, bmp.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
      canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", q));
      if (blob && blob.size <= SHRINK_OVER) return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg", lastModified: file.lastModified });
    }
  } catch { /* se sube el original */ }
  return file;
}

/** Mensaje claro cuando el servidor no devolvió un error propio (por ejemplo, si lo cortó la plataforma). */
function httpProblem(status: number): string {
  if (status === 0) return "No hubo conexión con el servidor. Revisá internet y reintentá.";
  if (status === 401) return "Tu sesión se cerró. Volvé a ingresar al panel y reintentá.";
  if (status === 403) return "El servidor rechazó la carga por permisos (sesión de otro usuario u origen distinto). Recargá la página.";
  if (status === 413) return "El servidor rechazó el archivo por tamaño (máximo 5 MB por imagen, 5,5 MB por PDF).";
  if (status === 429) return "Demasiadas cargas seguidas. Esperá un minuto y reintentá.";
  if (status === 502 || status === 503) return `El servidor no respondió bien (HTTP ${status}). Reintentá en unos segundos.`;
  if (status === 504) return "El servidor tardó demasiado en responder. Reintentá: si el archivo ya se había guardado, no se duplica.";
  return `Respuesta inesperada del servidor (HTTP ${status}). Reintentá.`;
}

function send(cycleId: string, file: File, onProgress: (loaded: number, total: number) => void): Promise<{ status: number; data: { fileId?: string; duplicate?: boolean; error?: { message?: string } } | null }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    const form = new FormData();
    form.set("cycleId", cycleId); form.set("file", file, file.name);
    xhr.open("POST", ENDPOINT);
    xhr.timeout = 60_000;
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded, e.total); };
    const done = () => {
      let data = null;
      try { data = JSON.parse(xhr.responseText); } catch { /* respuesta sin JSON */ }
      resolve({ status: xhr.status, data });
    };
    xhr.onload = done;
    xhr.onerror = () => resolve({ status: 0, data: null });
    xhr.ontimeout = () => resolve({ status: 504, data: null });
    xhr.send(form);
  });
}

export function CardUpload({ cycleId, simulated, onExcel }: { cycleId: string; simulated?: boolean; onExcel?: (files: File[]) => void }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [drag, setDrag] = useState(false);
  const itemsRef = useRef<Item[]>([]);
  const running = useRef(0);
  const seq = useRef(0);
  const pendingRefresh = useRef(false);

  const patch = useCallback((key: string, p: Partial<Item>) => {
    itemsRef.current = itemsRef.current.map((it) => (it.key === key ? { ...it, ...p } : it));
    setItems(itemsRef.current);
  }, []);

  useEffect(() => () => { itemsRef.current.forEach((it) => it.preview && URL.revokeObjectURL(it.preview)); }, []);

  useEffect(() => {
    const clear = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (!id) return;
      for (const item of itemsRef.current) if (item.fileId === id && item.preview) URL.revokeObjectURL(item.preview);
      itemsRef.current = itemsRef.current.filter(item => item.fileId !== id);
      setItems(itemsRef.current);
    };
    window.addEventListener("card-file-removed", clear);
    return () => window.removeEventListener("card-file-removed", clear);
  }, []);

  const pump = useCallback(() => {
    while (running.current < PARALLEL) {
      const next = itemsRef.current.find((it) => it.status === "esperando");
      if (!next) break;
      running.current++;
      patch(next.key, { status: "preparando", message: "" });
      void (async () => {
        try {
          let file = next.file;
          if (!isPdfFile(file) && file.size > SHRINK_OVER) file = await shrink(file);
          patch(next.key, { status: "subiendo", loaded: 0, total: file.size });
          const { status, data } = await send(cycleId, file, (loaded, total) => patch(next.key, { loaded, total }));
          if (status >= 200 && status < 300 && data?.fileId) {
            patch(next.key, { status: data.duplicate ? "duplicado" : "ok", fileId: data.fileId, loaded: file.size, total: file.size, message: data.duplicate ? "Ya estaba subida: no se duplicó." : file !== next.file ? `Guardada (achicada de ${mb(next.file.size)} a ${mb(file.size)}).` : "Guardada en privado." });
            pendingRefresh.current = true;
          } else {
            patch(next.key, { status: "error", message: data?.error?.message ?? httpProblem(status) });
          }
        } catch (e) {
          patch(next.key, { status: "error", message: `No se pudo preparar el archivo en el navegador${e instanceof Error ? ` (${e.message})` : ""}.` });
        } finally {
          running.current--;
          if (!itemsRef.current.some((it) => ["esperando", "preparando", "subiendo"].includes(it.status)) && pendingRefresh.current) {
            pendingRefresh.current = false;
            router.refresh();
          }
          pump();
        }
      })();
    }
  }, [cycleId, patch, router]);

  const excelRef = useRef(onExcel);
  useEffect(() => { excelRef.current = onExcel; });

  const add = useCallback((list: FileList | File[] | null) => {
    if (!list?.length) return;
    // El Excel no se sube ni pasa por la IA: sus filas van directo al borrador.
    const excel = Array.from(list).filter(isExcelFile);
    if (excel.length) excelRef.current?.(excel);
    const fresh: Item[] = [];
    for (const file of Array.from(list)) {
      if (isExcelFile(file)) continue;
      const sig = `${file.name}|${file.size}|${file.lastModified}`;
      // El mismo archivo elegido dos veces en esta pantalla no se vuelve a mandar (el servidor igual lo evitaría).
      if (itemsRef.current.some((it) => `${it.file.name}|${it.file.size}|${it.file.lastModified}` === sig && it.status !== "error")) continue;
      const pdf = isPdfFile(file);
      const base = { key: `f${++seq.current}`, file, name: file.name || "captura", isPdf: pdf, loaded: 0, total: file.size, message: "" };
      let problem = "";
      if (file.size === 0) problem = "El archivo está vacío (0 bytes). Volvé a elegirlo.";
      else if (isHeic(file)) problem = "Es una foto HEIC (formato del iPhone) y no se puede leer. Mandala como captura de pantalla o exportala como JPG.";
      // Sin extensión o con un tipo genérico (WhatsApp manda «application/octet-stream»): lo decide el servidor por el contenido.
      else if (pdf && file.size > PDF_MAX) problem = `El PDF pesa ${mb(file.size)} y el máximo es ${mb(PDF_MAX)}. Dividilo o mandá capturas de las páginas.`;
      const preview = !pdf && !problem && (isImageFile(file) || !file.type || file.type === "application/octet-stream") ? URL.createObjectURL(file) : null;
      fresh.push({ ...base, preview, status: problem ? "error" : "esperando", message: problem });
    }
    itemsRef.current = [...itemsRef.current, ...fresh];
    setItems(itemsRef.current);
    pump();
  }, [pump]);

  function retry(key: string) { patch(key, { status: "esperando", loaded: 0, message: "" }); pump(); }
  function retryAll() { itemsRef.current.filter((it) => it.status === "error" && canRetry(it)).forEach((it) => patch(it.key, { status: "esperando", loaded: 0, message: "" })); pump(); }
  function remove(key: string) {
    const it = itemsRef.current.find((x) => x.key === key);
    if (it?.preview) URL.revokeObjectURL(it.preview);
    itemsRef.current = itemsRef.current.filter((x) => x.key !== key);
    setItems(itemsRef.current);
  }
  function clearDone() { itemsRef.current.filter((x) => x.status === "ok" || x.status === "duplicado").forEach((x) => remove(x.key)); }
  const canRetry = (it: Item) => !/HEIC|vacío|Formato no admitido|PDF pesa|máximo para/.test(it.message);

  // Pegar con Ctrl+V una captura copiada (por ejemplo, desde WhatsApp Web).
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => isImageFile(f) || isPdfFile(f) || isExcelFile(f));
      if (!files.length) return;
      e.preventDefault();
      add(files.map((f, i) => (f.name && f.name !== "image.png" ? f : new File([f], `captura-pegada-${Date.now()}-${i + 1}.${ext(f.name) || "png"}`, { type: f.type, lastModified: f.lastModified }))));
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [add]);

  const active = items.filter((it) => ["esperando", "preparando", "subiendo"].includes(it.status));
  const finished = items.filter((it) => it.status === "ok" || it.status === "duplicado");
  const failed = items.filter((it) => it.status === "error");
  const batch = items.filter((it) => it.status !== "error" || it.loaded > 0);
  const totalBytes = batch.reduce((n, it) => n + (it.total || it.file.size), 0);
  const sentBytes = batch.reduce((n, it) => n + (it.status === "ok" || it.status === "duplicado" ? it.total || it.file.size : it.loaded), 0);
  const pct = totalBytes ? Math.min(100, Math.round((sentBytes / totalBytes) * 100)) : 0;

  return <div className="space-y-2" data-testid="subida-tarjeta">
    <label
      className={`flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed p-4 text-center text-sm focus-within:ring-2 focus-within:ring-emerald ${drag ? "border-emerald bg-emerald/10" : "border-emerald/50 bg-emerald/5 hover:bg-emerald/10"}`}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files); }}>
      <span className="inline-flex min-h-11 items-center rounded-lg bg-emerald px-4 font-semibold text-white">Subir fotos, PDF o Excel</span>
      <span className="text-xs text-ink/70">Elegí varias a la vez, arrastralas acá o pegá una captura con Ctrl+V · JPG, JPEG, PNG, WEBP, PDF o Excel (.xls, .xlsx) · hasta 5 MB por imagen (las más grandes se achican solas)</span>
      <input type="file" multiple accept={`${ACCEPT},${EXCEL_ACCEPT}`} className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ""; }} aria-label="Subir capturas, PDF o Excel del resumen" />
    </label>
    <p className="text-xs text-ink/70">{simulated ? "Prueba local sin lectura real de imágenes. Los archivos quedan como respaldo. Para probar con tus datos, usá el formulario o CSV." : "Las fotos y los PDF quedan guardados en privado: después leelos con «Leer todos con IA». El Excel se lee al instante, sin IA, y te muestra un borrador para revisar."}</p>

    {items.length > 0 && <div className="rounded-lg border border-ink/15 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="font-semibold" role="status" aria-live="polite">
          {active.length ? `Subiendo… ${finished.length} de ${batch.length} listos · ${pct}%` : `Listo: ${finished.length} ${finished.length === 1 ? "archivo guardado" : "archivos guardados"}${failed.length ? ` · ${failed.length} con error` : ""}`}
        </p>
        <span className="flex flex-wrap gap-3 text-xs font-semibold">
          {failed.some(canRetry) && !active.length && <button type="button" className="underline" onClick={retryAll}>Reintentar las fallidas ({failed.filter(canRetry).length})</button>}
          {!active.length && finished.length > 0 && <a href="#h-ia" className="underline">Ir a leer con IA</a>}
          {!active.length && finished.length > 0 && <button type="button" className="underline" onClick={clearDone}>Limpiar la lista</button>}
        </span>
      </div>
      {batch.length > 0 && <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-label="Progreso total de la carga" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <div className={`h-full rounded-full transition-[width] ${failed.length && !active.length ? "bg-gold" : "bg-emerald"}`} style={{ width: `${pct}%` }} />
      </div>}
      <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" data-testid="subidas">
        {items.map((it) => {
          const p = it.total ? Math.round((it.loaded / it.total) * 100) : 0;
          const tone = it.status === "error" ? "border-vermilion" : it.status === "ok" || it.status === "duplicado" ? "border-emerald" : "border-ink/20";
          return <li key={it.key} className={`flex flex-col overflow-hidden rounded-lg border-2 bg-white text-xs ${tone}`} data-estado={it.status}>
            <div className="relative aspect-[3/4] bg-ink/5">
              {it.preview
                // eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:), no pasa por el optimizador
                ? <img src={it.preview} alt={`Vista previa de ${it.name}`} className="h-full w-full object-cover object-top" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                : <span className="flex h-full items-center justify-center text-2xl font-bold text-ink/40">{it.isPdf ? "PDF" : "?"}</span>}
              {(it.status === "subiendo" || it.status === "preparando" || it.status === "esperando") && <span className="absolute inset-x-0 bottom-0 bg-white/90 p-1">
                <span className="block text-center font-semibold">{it.status === "esperando" ? "En espera" : it.status === "preparando" ? "Preparando…" : `${p}%`}</span>
                <span className="mt-0.5 block h-1.5 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-label={`Progreso de ${it.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p}><span className="block h-full bg-emerald" style={{ width: `${p}%` }} /></span>
              </span>}
              {(it.status === "ok" || it.status === "duplicado") && <span className="absolute right-1 top-1 rounded-full bg-emerald px-2 py-0.5 font-bold text-white">{it.status === "ok" ? "✓ Subida" : "✓ Ya estaba"}</span>}
              {it.status === "error" && <span className="absolute right-1 top-1 rounded-full bg-vermilion px-2 py-0.5 font-bold text-white">Error</span>}
            </div>
            <div className="flex flex-1 flex-col gap-1 p-1.5">
              <span className="truncate font-semibold" title={it.name}>{it.name}</span>
              <span className="text-ink/60">{mb(it.file.size)}</span>
              {it.message && <span className={it.status === "error" ? "text-vermilion" : "text-emerald"} role={it.status === "error" ? "alert" : undefined}>{it.message}</span>}
              {it.status === "error" && <span className="mt-auto flex gap-3 font-semibold">
                {canRetry(it) && <button type="button" className="underline" onClick={() => retry(it.key)}>Reintentar</button>}
                <button type="button" className="underline" onClick={() => remove(it.key)}>Quitar</button>
              </span>}
            </div>
          </li>;
        })}
      </ul>
    </div>}
  </div>;
}
