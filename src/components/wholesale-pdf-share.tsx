"use client";

import { useEffect, useState } from "react";
import type { CatalogRow, CatalogExport } from "@/features/mayorista/export-image";

type Ready = { file: File; url: string; canShare: boolean; products: number; missing: number };

async function todayCatalog(): Promise<CatalogExport> {
  const response = await fetch("/api/mayoristas/exportar", { cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || "No pudimos actualizar el catálogo.");
  return data;
}

/**
 * Catálogo mayorista en un solo PDF, con las fotos adentro (se abre sin internet). Solo precios PUBLICADOS: es para mandárselo a clientes.
 * Con `catalog` es la versión para clientes de `/mayorista-directo`: usa los precios que ya muestra la página. Sin él, la del panel pide los precios de hoy.
 * Son dos toques a propósito: el teléfono abre «Compartir» únicamente justo después de un toque, y armar el archivo tarda.
 */
export function WholesalePdfShare({ catalog }: { catalog?: Omit<CatalogExport, "generatedAt"> & { rows: CatalogRow[] } }) {
  const [progress, setProgress] = useState<string | null>(null);
  const [ready, setReady] = useState<Ready | null>(null);
  const [notice, setNotice] = useState("");
  const [inApp, setInApp] = useState(false);
  useEffect(() => () => { if (ready) URL.revokeObjectURL(ready.url); }, [ready]);

  async function prepare() {
    setProgress("Buscando los precios de hoy…"); setNotice(""); setReady(null);
    // El navegador interno de Instagram y Facebook suele no dejar bajar ni compartir archivos.
    setInApp(/Instagram|FBAN|FBAV/i.test(navigator.userAgent));
    try {
      const data: CatalogExport = catalog ? { ...catalog, generatedAt: Date.now() } : await todayCatalog();
      if (!data.rows.length) throw new Error("Todavía no hay precios mayoristas publicados.");
      const [{ renderCatalogImages, exportDate }, { catalogPdf }] = await Promise.all([import("@/features/mayorista/export-image"), import("@/features/mayorista/export-pdf")]);
      const { blobs, missing } = await renderCatalogImages(data, { light: true, onPage: (page, total) => setProgress(`Armando la página ${page} de ${total}…`) });
      const pdf = await catalogPdf(blobs, data.generatedAt);
      const file = new File([pdf], `vasconcelo-catalogo-mayorista-${exportDate(data.generatedAt).replaceAll("/", "-")}.pdf`, { type: "application/pdf" });
      setReady({ file, url: URL.createObjectURL(file), canShare: Boolean(navigator.canShare?.({ files: [file] })), products: data.rows.length, missing });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No pudimos armar el PDF. Intentá nuevamente.");
    } finally { setProgress(null); }
  }

  async function share(file: File) {
    setNotice("");
    try { await navigator.share({ files: [file] }); }
    catch (error) { if ((error as Error).name !== "AbortError") setNotice("No se abrió el menú para compartir. Descargá el PDF y adjuntalo en el chat."); }
  }

  const main = "inline-flex min-h-12 items-center justify-center rounded-md bg-emerald px-5 font-bold text-white disabled:opacity-60";
  const second = "inline-flex min-h-12 items-center justify-center rounded-md border border-emerald px-5 font-bold text-emerald";
  return <section className={`${catalog ? "mt-4" : "mt-6"} rounded-xl border border-ink/15 bg-white p-4 sm:p-5`} aria-labelledby="pdf-mayorista" data-testid="pdf-mayorista">
    <h2 id="pdf-mayorista" className="text-base font-semibold">{catalog ? "Llevate el catálogo en PDF" : "Catálogo en PDF"}</h2>
    <p className="mt-1 max-w-2xl text-sm text-ink/75">{catalog ? "Todos los productos con foto y precio en dólares. Guardalo o compartilo: se abre sin internet." : "Todos los productos con precio mayorista publicado, con foto y precio en dólares. Las fotos van adentro del archivo, así que tu cliente lo abre sin internet."}</p>
    <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
      {!ready && <button type="button" onClick={prepare} disabled={progress !== null} className={main}>{progress ? "Armando el PDF…" : catalog ? "Descargar o compartir el PDF" : "Armar el PDF"}</button>}
      {ready?.canShare && <button type="button" onClick={() => void share(ready.file)} className={main}>Compartir por WhatsApp u otra app</button>}
      {ready && <a href={ready.url} download={ready.file.name} className={ready.canShare ? second : main}>Descargar PDF</a>}
      {ready && <button type="button" onClick={prepare} className="min-h-12 px-2 text-sm font-semibold underline underline-offset-4">Volver a armar</button>}
    </div>
    <p role="status" aria-live="polite" className="mt-2 text-sm">{progress ?? (ready ? `Listo: ${ready.products} productos, ${(ready.file.size / 1_048_576).toLocaleString("es-AR", { maximumFractionDigits: 1 })} MB.${ready.missing ? ` ${ready.missing} sin foto.` : ""}` : "")}</p>
    {notice && <p role="alert" className="mt-2 text-sm font-semibold text-vermilion">{notice}</p>}
    {inApp && <p className="mt-2 text-sm font-semibold" data-testid="pdf-navegador-interno">Estás en el navegador de Instagram o Facebook. Si el PDF no se guarda, tocá el menú (⋯) y elegí «Abrir en el navegador».</p>}
    {!catalog && <p className="mt-2 text-xs text-ink/70">El PDF lleva la fecha y queda fijo: si cambiás precios, armalo de nuevo y volvé a mandarlo.</p>}
    {catalog && ready && <p className="mt-2 text-xs text-ink/70">Lleva la fecha de hoy. Los precios pueden cambiar: antes de pedir, mirá los vigentes en esta página.</p>}
  </section>;
}
