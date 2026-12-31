"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";

const domain = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
const small = "min-h-11 rounded-md border border-ink/30 bg-white px-2 font-semibold hover:border-emerald disabled:opacity-50";

/** Link de compra de un producto, dentro de una celda. Puede estar adentro de otro formulario: no usa `form` ni `name`, y Enter guarda solo el link. */
export function AdminBuyLink({ productId, title, url }: { productId: string; title: string; url?: string }) {
  const router = useRouter();
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [sending, setSending] = useState(false);
  const [refreshing, refresh] = useTransition();
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null), opener = useRef<HTMLButtonElement>(null), wasEditing = useRef(false);
  const busy = sending || refreshing;

  useEffect(() => {
    if (editing) input.current?.select();
    // Al cerrar, el foco vuelve al botón salvo que ya esté en otro lado.
    else if (wasEditing.current && document.activeElement === document.body) opener.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  const open = () => { setValue(url ?? ""); setError(""); setEditing(true); };
  async function save() {
    if (busy) return;
    if (value.trim() === (url ?? "")) return setEditing(false);
    setSending(true); setError("");
    try {
      const res = await fetch("/api/admin/productos/link-compra", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ productId, link: value }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message ?? "No se pudo guardar el link.");
      // El campo se cierra cuando la pantalla ya trae el link nuevo.
      refresh(() => { router.refresh(); setEditing(false); });
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : "No se pudo guardar el link. Revisá la conexión.");
      input.current?.focus();
    } finally { setSending(false); }
  }

  if (!editing) return <div className="flex flex-wrap items-center gap-2 max-lg:justify-end">
    {url && <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Comprar ${title} en ${domain(url)} (se abre en otra pestaña)`} className="flex min-h-11 min-w-0 flex-col justify-center font-semibold text-emerald underline underline-offset-2 lg:min-h-7">
      Comprar<small className="font-normal [overflow-wrap:anywhere]">{domain(url)}</small>
    </a>}
    <button ref={opener} type="button" onClick={open} aria-label={url ? `Editar link de compra de ${title}` : `Poner link de compra de ${title}`} className={small}>{url ? "Editar" : "Poner link"}</button>
  </div>;

  return <div className="min-w-0 lg:w-60" aria-busy={busy}>
    <input ref={input} type="text" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} value={value} readOnly={busy} placeholder="Pegá el link"
      aria-label={`Link de compra de ${title}`} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") { e.preventDefault(); void save(); }
        else if (e.key === "Escape" && !busy) setEditing(false);
      }}
      className="min-h-11 w-full min-w-0 rounded-md border border-ink/40 bg-white px-2 text-left max-lg:text-base lg:min-h-8" />
    <div className="mt-1 flex flex-wrap gap-2 max-lg:justify-end">
      <button type="button" disabled={busy} onClick={() => void save()} className="min-h-11 rounded-md bg-ink px-3 font-semibold text-paper disabled:opacity-50">{busy ? "Guardando…" : url && !value.trim() ? "Borrar link" : "Guardar"}</button>
      <button type="button" disabled={busy} onClick={() => setEditing(false)} className={small}>Cancelar</button>
    </div>
    {error && <p id={`${id}-error`} role="alert" className="mt-1 text-vermilion">{error}</p>}
  </div>;
}
