"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ExcelRow } from "@/features/singles/excel";
import type { ExcelImportResult, ExcelReview } from "@/features/singles/excel-import";

/**
 * «Cargar desde Excel»: el dueño baja la plantilla (o le pasa a ChatGPT el texto de abajo), sube la planilla, revisa fila por fila (verde = completa,
 * amarillo = se importa con avisos, rojo = no se importa) y aprieta «Importar». Se crean la compra y las cartas SIN precio de venta, y la planilla de singles
 * muestra al lado el precio sugerido (57 % de margen sobre el precio de venta). Nada se publica.
 */
type Msg = { ok: boolean; text: string } | null;
const btn = "min-h-11 rounded-lg px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50";
const TONE: Record<ExcelRow["state"], string> = { verde: "border-l-emerald bg-emerald/5", amarillo: "border-l-amber-400 bg-amber-50", rojo: "border-l-red-600 bg-red-50" };
const LABEL: Record<ExcelRow["state"], string> = { verde: "Lista", amarillo: "Con avisos", rojo: "No se importa" };
const money = (minor: number | null, cur: string) => minor === null ? "—" : `${cur} ${(minor / 100).toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;

async function send(file: File, modo: "revisar" | "importar") {
  const form = new FormData();
  form.set("file", file);
  form.set("modo", modo);
  const res = await fetch("/api/admin/singles/excel", { method: "POST", body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? "No se pudo leer la planilla.");
  return data;
}

export function AdminSinglesExcel({ prompt }: { prompt: string }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [review, setReview] = useState<ExcelReview | null>(null);
  const [done, setDone] = useState<ExcelImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [copied, setCopied] = useState(false);

  async function check(f: File) {
    setFile(f); setReview(null); setDone(null); setMsg(null); setBusy(true);
    try { setReview(await send(f, "revisar")); }
    catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "No se pudo leer la planilla." }); }
    finally { setBusy(false); }
  }
  async function importNow() {
    if (!file) return;
    setBusy(true); setMsg(null);
    try {
      const r: ExcelImportResult = await send(file, "importar");
      setDone(r);
      setMsg({ ok: true, text: r.created
        ? `Se crearon ${r.created} carta(s) sin precio de venta.${r.existing ? ` ${r.existing} ya estaban cargadas.` : ""} Poné el precio en la planilla (tenés el sugerido al lado).`
        : `Esta planilla ya se había importado: no se duplicó nada (${r.existing} carta(s) ya cargadas).` });
      router.refresh();
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "No se pudo importar." }); }
    finally { setBusy(false); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(prompt); setCopied(true); setTimeout(() => setCopied(false), 2500); }
    catch { setMsg({ ok: false, text: "No se pudo copiar: seleccioná el texto y copialo a mano." }); }
  }

  const counts = review ? { verde: review.rows.filter((r) => r.state === "verde").length, amarillo: review.rows.filter((r) => r.state === "amarillo").length, rojo: review.rows.filter((r) => r.state === "rojo").length } : null;

  return (
    <div className="grid gap-4" data-testid="singles-excel">
      <section className="rounded-xl border border-ink/15 bg-white p-4">
        <h2 className="text-lg font-semibold">1 · Armá la planilla</h2>
        <p className="mt-1 text-sm text-ink/70">Una fila por carta comprada: nombre, gradeadora, nota, certificación, y lo que pagaste (el precio sugerido lo calcula el panel con un 57 % de margen sobre el precio de venta). Podés pedírsela a ChatGPT con el texto de abajo o completar la plantilla a mano.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a href="/api/admin/singles/excel" download className={`${btn} inline-flex items-center border border-ink/30 bg-white hover:border-emerald`}>Descargar plantilla (.xlsx)</a>
          <button type="button" onClick={copy} className={`${btn} border border-ink/30 bg-white hover:border-emerald`}>{copied ? "¡Copiado!" : "Copiar texto para ChatGPT"}</button>
        </div>
        <details className="mt-3">
          <summary className="min-h-11 cursor-pointer text-sm font-semibold underline underline-offset-4">Ver el texto para ChatGPT</summary>
          <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-md bg-ink/5 p-3 text-xs" data-testid="singles-excel-prompt">{prompt}</pre>
        </details>
      </section>

      <section className="rounded-xl border border-ink/15 bg-white p-4">
        <h2 className="text-lg font-semibold">2 · Subila y revisala</h2>
        <label className="mt-2 block text-sm font-semibold" htmlFor="singles-excel-archivo">Planilla (.xlsx o .csv, hasta 4 MB)</label>
        <input id="singles-excel-archivo" type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" disabled={busy}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void check(f); }} className="mt-2 block min-h-11 w-full text-sm" />
        {busy && <p role="status" className="mt-2 text-sm font-semibold">{review ? "Importando…" : "Leyendo la planilla…"}</p>}
        {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 rounded-md px-3 py-2 text-sm ${msg.ok ? "bg-emerald/10" : "bg-red-50 text-red-800"}`}>{msg.text}</p>}
        {review && counts && (
          <>
            <p className="mt-3 text-sm" data-testid="singles-excel-resumen">
              <b>{review.rows.length}</b> fila(s): <span className="font-semibold text-emerald">{counts.verde} listas</span> · <span className="font-semibold text-amber-700">{counts.amarillo} con avisos</span> · <span className="font-semibold text-red-700">{counts.rojo} no se importan</span>
              {review.unknownColumns.length > 0 && <span className="block text-xs text-ink/60">Columnas que no se usan: {review.unknownColumns.join(", ")}.</span>}
            </p>
            <ul className="mt-2 grid gap-1.5">
              {review.rows.map((r) => (
                <li key={r.line} data-testid="singles-excel-fila" data-estado={r.state} className={`rounded-md border border-ink/10 border-l-4 px-3 py-2 text-sm ${TONE[r.state]}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="min-w-0 font-semibold">Fila {r.line} · {r.cardName ?? "Sin nombre"}{r.quantity > 1 ? ` × ${r.quantity}` : ""}</span>
                    <span className="text-xs font-semibold">{LABEL[r.state]}</span>
                  </div>
                  <p className="text-xs text-ink/70">
                    {[r.grader === "sin_gradear" ? "Sin gradear" : [r.grader === "otra" ? r.graderOther : r.grader, r.grade, r.gradeLabel].filter(Boolean).join(" "), r.certNumber && `Cert. ${r.certNumber}`,
                      `Pagado ${money(r.unitPriceMinor, r.currency)}`, r.photoUrl ? "con foto" : null].filter(Boolean).join(" · ")}
                  </p>
                  {[...r.errors, ...r.warnings].map((t) => <p key={t} className={`text-xs ${r.errors.includes(t) ? "text-red-800" : "text-amber-800"}`}>{t}</p>)}
                </li>
              ))}
            </ul>
            {!done && (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button type="button" disabled={busy || !review.importable} onClick={importNow} className={`${btn} bg-emerald text-paper hover:bg-ink`} data-testid="singles-excel-importar">
                  Importar {review.units} carta(s)
                </button>
                <span className="text-xs text-ink/60">Se crea la compra con estos costos{review.byCurrency.RMB ? " (más la comisión de Taobao)" : ""} y las cartas quedan «Por publicar», sin precio de venta. Las filas en rojo no se importan.</span>
              </div>
            )}
          </>
        )}
      </section>

      {done && (
        <section className="rounded-xl border border-emerald/40 bg-emerald/5 p-4" data-testid="singles-excel-listo">
          <h2 className="text-lg font-semibold">3 · Poné los precios</h2>
          <p className="mt-1 text-sm">En la planilla, cada carta muestra el precio sugerido con un botón «Usar». El sugerido sale del costo de cada carta con un 57 % de margen. Las fotos del anuncio quedan listas para usar.</p>
          {done.warnings.map((w) => <p key={w} className="mt-1 rounded-md bg-amber-100 px-3 py-2 text-sm">{w}</p>)}
          <div className="mt-2 flex flex-wrap gap-3">
            {done.purchases.map((p) => (
              <Link key={p.id} href={`/admin/singles?vista=por_publicar&compra=${encodeURIComponent(p.id)}`} className={`${btn} inline-flex items-center bg-emerald text-paper hover:bg-ink`}>Ir a poner precios ({p.currency})</Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
