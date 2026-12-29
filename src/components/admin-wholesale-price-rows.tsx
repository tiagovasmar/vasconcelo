"use client";

import Link from "next/link";
import { startTransition, useEffect, useState } from "react";
import { formatUSD } from "@/features/fx/convert";
import { AdminSheetRow } from "./admin-sheet-row";
import { AdminWholesalePrices } from "./admin-wholesale-prices";

export type WholesalePriceRow = { id: string; title: string; sku: string; type: string; state: string; tiers: Array<{ minQty: number; unitPriceUsdMinor: number; state: "borrador" | "publicado" }> };

/** Filas de «Precios mayoristas». El servidor manda solo los datos; las primeras se ven enseguida y el resto se agrega al terminar de cargar. */
const FIRST = 40;
export function AdminWholesalePriceRows({ rows }: { rows: WholesalePriceRow[] }) {
  const [complete, setComplete] = useState(false);
  useEffect(() => { startTransition(() => setComplete(true)); }, []);
  return (complete ? rows : rows.slice(0, FIRST)).map((p) => <tbody key={p.id} data-testid={`mayorista-precio-${p.id}`}><AdminSheetRow name={p.title} columns={5} openLabel="Editar precios" defaultOpen={rows.length === 1}
    head={<><h2 className="font-semibold">{p.title}</h2><small>{p.sku}</small></>}
    cells={<><td data-label="Tipo" data-text="">{p.type}</td>
      <td data-label="Estado" data-text="">{p.state}</td>
      <td data-label="Tramos en USD">{p.tiers.length ? <div>{p.tiers.map((t) => <div key={`${t.minQty}-${t.state}`}>{t.minQty}+ u.: <b>{formatUSD(t.unitPriceUsdMinor)}</b></div>)}</div> : <span className="sheet-empty">—</span>}</td>
      <td data-label="Precio minorista y stock"><Link href={`/admin/productos?q=${encodeURIComponent(p.id)}`} prefetch={false} className="font-semibold underline underline-offset-4">Ver producto</Link></td></>}
    detail={<div className="sheet-form"><AdminWholesalePrices productId={p.id} title={p.title} initialTiers={p.tiers} /></div>} /></tbody>);
}
