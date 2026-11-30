"use client";

import { useEffect, useId, useState } from "react";
import type { CustomerDraft } from "@/features/customers/service";

export type CustomerSelection = { customerId?: string; customer?: CustomerDraft };
type Row = { id: string; name: string; phone: string | null; email: string | null; address: string | null };
export function AdminCustomerPicker({ value, onChange, allowSearch = true, preferNew = false }: { value: CustomerSelection; onChange: (value: CustomerSelection) => void; allowSearch?: boolean; preferNew?: boolean }) {
  const id = useId(); const [query, setQuery] = useState(""); const [rows, setRows] = useState<Row[]>([]);
  const [mode, setMode] = useState<"existing" | "new">(value.customerId ? "existing" : preferNew || value.customer?.name ? "new" : "existing");
  const [searched, setSearched] = useState(""); const [searchError, setSearchError] = useState(false);
  useEffect(() => {
    if (query.trim().length < 2) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => { void fetch(`/api/admin/clientes?q=${encodeURIComponent(query.trim())}`, { signal: ctl.signal }).then((r) => { if (!r.ok) throw new Error(); return r.json(); }).then((r) => { if (!ctl.signal.aborted) { setRows(r.customers); setSearched(query.trim()); } }).catch(() => { if (!ctl.signal.aborted) setSearchError(true); }); }, 180);
    return () => { ctl.abort(); clearTimeout(timer); };
  }, [query]);
  const input = "min-h-11 w-full rounded-md border border-ink/30 bg-white px-3 text-base";
  const change = (field: keyof CustomerDraft, text: string) => onChange({ customer: { name: "", ...value.customer, [field]: text } });
  return <section className="grid gap-3 rounded-lg border border-ink/15 bg-paper-2 p-3" aria-label="Cliente de la operación">
    <h3 className="font-semibold">Cliente</h3>
    {allowSearch && <div className="flex flex-wrap gap-2" role="group" aria-label="Elegir tipo de perfil">{([['existing', 'Seleccionar perfil existente'], ['new', 'Crear perfil nuevo']] as const).map(([option, label]) => <button key={option} type="button" aria-pressed={mode === option} className={`min-h-11 rounded-md border px-3 text-sm font-semibold ${mode === option ? "border-ink bg-ink text-white" : "border-ink/30 bg-white"}`} onClick={() => { if (mode !== option) onChange({}); setMode(option); setQuery(""); setRows([]); setSearchError(false); }}>{label}</button>)}</div>}
    {allowSearch && mode === "existing" && !value.customerId && <>
      <label className="grid gap-1 text-sm">Buscar un cliente guardado<input value={query} onChange={(e) => { setQuery(e.target.value); setRows([]); setSearched(""); setSearchError(false); }} type="search" className={input} placeholder="Nombre, teléfono o correo" /></label>
      {query.trim().length < 2 && <p className="text-xs text-ink/70">Escribí al menos dos caracteres y seleccioná el perfil de la lista.</p>}
      {rows.length > 0 && <ul className="max-h-48 overflow-y-auto rounded border border-ink/15 bg-white">{rows.map((row) => <li key={row.id}><button type="button" className="min-h-11 w-full p-2 text-left text-sm hover:bg-paper-2" onClick={() => { onChange({ customerId: row.id, customer: { name: row.name, phone: row.phone, email: row.email, address: row.address } }); setQuery(""); setRows([]); }}>{row.name} · {row.phone ?? row.email ?? "Sin contacto"}</button></li>)}</ul>}
      {searched === query.trim() && searched.length >= 2 && !rows.length && <p role="status" className="text-sm">No se encontraron perfiles. Podés elegir «Crear perfil nuevo».</p>}
      {searchError && <p role="alert" className="text-sm text-vermilion">No se pudieron cargar los perfiles. Volvé a escribir la búsqueda para reintentar.</p>}
    </>}
    {value.customerId ? <div className="text-sm"><b>{value.customer?.name || "Cliente seleccionado"}</b><p>{value.customer?.phone} {value.customer?.email}</p><button type="button" onClick={() => { onChange({}); setMode("existing"); }} className="min-h-11 underline">Elegir otro cliente</button></div> : (!allowSearch || mode === "new") && <div className="grid gap-3 sm:grid-cols-2">
      <label htmlFor={`${id}-name`} className="grid gap-1 text-sm">Nombre del cliente<input id={`${id}-name`} value={value.customer?.name ?? ""} onChange={(e) => change("name", e.target.value)} maxLength={120} className={input} autoComplete="name" /></label>
      <label className="grid gap-1 text-sm">Teléfono del cliente<input type="tel" value={value.customer?.phone ?? ""} onChange={(e) => change("phone", e.target.value)} maxLength={40} className={input} autoComplete="tel" /></label>
      <label className="grid gap-1 text-sm">Correo del cliente<input type="email" value={value.customer?.email ?? ""} onChange={(e) => change("email", e.target.value)} maxLength={160} className={input} autoComplete="email" /></label>
      <label className="grid gap-1 text-sm">Dirección o localidad<input value={value.customer?.address ?? ""} onChange={(e) => change("address", e.target.value)} maxLength={300} className={input} /></label>
    </div>}
    <p className="text-xs text-ink/70">El perfil queda asociado al guardar la operación. Si el teléfono o correo ya existen, se usa ese perfil para evitar duplicados. En ventas de mostrador podés dejarlo vacío.</p>
  </section>;
}
