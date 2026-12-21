"use client";

import { ImportCustomerSale } from "./import-customer-sale";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { stockSources } from "@/features/importaciones/stock-sources";
import { AdminOrderProductPhoto } from "./admin-order-product-photo";

type Row = Awaited<ReturnType<typeof stockSources>>[number];
const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const date = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });
const units = (n: number, label: string) => `${n} ${label}${n === 1 ? "" : "s"}`;
const field = "min-h-11 rounded-lg border border-ink/30 bg-white px-3";
const sum = (rows: Row[], key: "stock" | "free") => rows.reduce((n,r) => n + r[key], 0);

export function StockSources({ rows, tracking, rate }: { rows: Row[]; tracking: Record<number, React.ReactNode>; rate: number | null }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("todos");
  const [notice, setNotice] = useState("");
  const grouped = new Map<string, Row[]>();
  for (const r of rows) {
    if (!grouped.has(r.productId)) grouped.set(r.productId, []);
    grouped.get(r.productId)!.push(r);
  }
  const groups = [...grouped.values()].filter(group => {
    if (filter === "preventas" && !group.some(r => r.presales.length)) return false;
    if (filter === "libres" && !sum(group, "free") || filter === "propias" && !sum(group, "stock")) return false;
    const text = normalize(group.map(r => [r.title, r.sku, r.purchase, r.purchaseId, r.label].join(" ")).join(" "));
    return normalize(search).trim().split(/\s+/).every(word => text.includes(word));
  }).sort((a,b) => Number(!!sum(b,"free")) - Number(!!sum(a,"free")) || a[0].title.localeCompare(b[0].title,"es"));
  return <div className="own-stock mx-auto max-w-[1080px] space-y-5 px-4 py-7 sm:px-8">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="eyebrow text-emerald">Compras e importaciones</p>
        <h1 className="mt-2 text-3xl font-semibold">Stock propio</h1></div>
      <Link href="/proximamente" target="_blank" className="text-sm font-semibold underline">Ver Próximamente ↗</Link>
    </header>
    <p>Elegí un producto, buscá la compra de origen y asigná las unidades que querés mostrar en Próximamente.</p>
    <div className="grid grid-cols-3 gap-2">
      {[[grouped.size,"Productos"],[sum(rows,"free"),"Libres"],[sum(rows,"stock"),"Asignadas"]].map(([n,label]) =>
        <div key={label} className="rounded-xl border border-ink/10 bg-white px-3 py-3"><b className="block text-2xl tabular-nums">{n}</b><span className="text-xs sm:text-sm">{label}</span></div>)}
    </div>
    <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
      <input type="search" className={field+" min-w-0"} aria-label="Buscar producto o compra" placeholder="Buscar producto, SKU o compra" value={search} onChange={e=>setSearch(e.target.value)} />
      <select className={field} aria-label="Filtrar productos" value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="todos">Todos los productos</option><option value="libres">Con unidades libres</option><option value="propias">Con stock asignado</option><option value="preventas">Con preventas o reservas</option>
      </select>
    </div>
    {notice && <p role="status" className="rounded-lg bg-emerald/10 p-3 text-sm font-semibold text-emerald">{notice}</p>}
    <div className="divide-y divide-ink/15 rounded-xl border border-ink/20 bg-white">
      {!groups.length && <p className="p-5 text-sm">No hay unidades pendientes que coincidan. Las cajas recibidas, reservadas o asignadas a clientes quedan fuera de esta lista.</p>}
      {groups.map(group => {
        const r = group[0];
        const count = new Set(group.map(g=>g.purchaseId)).size;
        return <details key={r.productId} className="group p-3 sm:p-4">
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3">
            <AdminOrderProductPhoto src={r.image} title={r.title} size={48} />
            <span className="min-w-0 flex-1 text-sm"><b>{r.title}</b><span className="block text-xs text-ink/65">{r.sku} · {count} {count === 1 ? "compra" : "compras"}</span></span>
            <span className="flex w-full flex-wrap items-center justify-between gap-3 text-xs sm:w-auto sm:text-sm">
              {group.some(g=>g.presales.length>0) && <span className="font-bold text-emerald">{group.flatMap(g=>g.presales).reduce((n,s)=>n+s.units,0)} apartadas</span>}
              <b>{units(sum(group,"free"),"libre")}</b><span className="text-emerald">{units(sum(group,"stock"),"asignada")}</span>
              <span className="rounded-lg bg-emerald px-3 py-2 font-semibold text-white"><span className="group-open:hidden">Ver compras</span><span className="hidden group-open:inline">Cerrar</span></span>
            </span>
          </summary>
          <div className="mt-3 divide-y divide-ink/15 rounded-lg bg-paper px-3">
            {group.map((row,i) => <div key={[row.itemId,row.shipmentId].join(":")} className="py-2">
              {row.stock + row.free > 0 ? <Source key={row.stock+":"+row.free} row={row} notify={setNotice} /> :
                <Link className="text-sm font-semibold underline" href={`/admin/compras/${row.purchaseId}`}>{row.purchase} · {row.label}</Link>}
              {group.findIndex(g=>g.itemId===row.itemId) === i && <div className="mb-2 rounded-lg bg-white px-3 py-2 text-sm">
                <b>Seguimiento de la compra</b>
                {tracking[row.itemId] ?? <p className="text-xs text-ink/70">Todavía sin despacho</p>}
              </div>}
              {row.presales.map(s => <Link key={s.id} href={`/admin/ventas/${s.id}`} className="block py-1 text-sm font-semibold underline">
                {s.reservation ? "Reserva" : "Preventa"} · {s.units} u. · {s.contact || s.id}
              </Link>)}
              {row.stock > 0 && <ImportCustomerSale purchaseId={row.purchaseId} items={[{id:row.itemId,title:row.title,available:row.stock}]}
                stockSource={{shipmentId:row.shipmentId,productId:row.productId}} defaultRate10k={rate} />}
            </div>)}
          </div>
        </details>;
      })}
    </div>
  </div>;
}

function Source({ row, notify }: {row: Row; notify: (text: string) => void}) {
  const router = useRouter();
  const [removing,setRemoving] = useState(!row.free);
  const [input,setInput] = useState("1");
  const [busy,setBusy] = useState(false);
  const [pending,start] = useTransition();
  const [error,setError] = useState("");
  const limit = removing ? row.stock : row.free;
  const amount = Number(input);
  const valid = Number.isInteger(amount) && amount > 0 && amount <= limit;
  async function save() {
    if (!valid || busy || pending) return;
    setBusy(true); setError(""); notify("");
    try {
      const response = await fetch("/api/admin/compras",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:"stock_source",itemId:row.itemId, productId:row.productId, shipmentId:row.shipmentId,
          expected:row.stock, free:row.free, target:row.stock + (removing ? -amount : amount)})});
      if (!response.ok) {
        const data = await response.json();
        setError(data.error?.message ?? "Revisá la cantidad."); return;
      }
      notify(`${row.title} · ${amount} u. ${removing ? "devueltas a la compra" : "asignadas a stock propio"} · ${row.purchase}`);
      start(()=>router.refresh());
    } catch { setError("No se pudo verificar el cambio. Actualizá la página."); }
    finally { setBusy(false); }
  }
  return <div className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
    <div className="min-w-0 flex-1 basis-60 break-words">
      <Link className="font-semibold underline" href={`/admin/compras/${row.purchaseId}`}>{row.purchase}</Link>
      <p className="my-1 text-xs text-ink/70">{date.format(row.date)} · {row.label} · {row.currency} {(row.unit/100).toLocaleString("es-AR")} c/u</p>
      <p>{units(row.bought,"comprada")} · <b>{units(row.free,"libre")}</b> · {units(row.stock,"asignada")}</p>
    </div>
    <fieldset disabled={busy || pending} className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <div className="unit-control">
        <button type="button" className="hidden" aria-label="Restar una unidad" disabled={!valid || amount <= 1} onClick={()=>setInput(String(amount-1))}>−</button>
        <input type="number" inputMode="numeric" min={1} max={limit} className={field+" w-20"} aria-label="Unidades" value={input} onChange={e=>setInput(e.target.value)} />
        <button type="button" className="hidden" aria-label="Sumar una unidad" disabled={!valid || amount >= limit} onClick={()=>setInput(String(amount+1))}>+</button>
        </div>
        <button type="button" className="min-h-11 text-xs underline" onClick={()=>setInput(String(limit))}>{limit === 1 ? "Máx. 1" : `Todas (${limit})`}</button>
        <button type="button" disabled={!valid} onClick={save} className="min-h-11 rounded-lg bg-ink px-3 font-semibold text-white disabled:opacity-50">{busy||pending ? "Guardando…" : removing ? "Quitar" : "Asignar"}</button>
      </div>
      {row.free > 0 && row.stock > 0 && <button type="button" className="mt-1 min-h-11 text-xs underline" onClick={()=>{setRemoving(!removing);setInput("1");setError("");}}>{removing ? "Volver a asignar" : "Quitar unidades asignadas"}</button>}
      {!valid && <p className="text-xs text-vermilion">Ingresá entre 1 y {limit}.</p>}
      {error && <p role="alert" className="mt-1 max-w-64 text-xs text-vermilion">{error}</p>}
    </fieldset>
  </div>;
}
