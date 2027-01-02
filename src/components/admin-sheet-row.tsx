"use client";

import { useState, type ReactNode } from "react";

/** Fila de planilla con «+» para abrir el detalle debajo, como los grupos de Excel. `head` es la primera celda y queda fija al desplazar. */
export function AdminSheetRow({ name, head, cells, detail, columns, testId, defaultOpen = false, openLabel, id, data, headSpan }: { name: string; head: ReactNode; cells: ReactNode; detail: ReactNode; columns: number; testId?: string; defaultOpen?: boolean; /** Acción a la vista que abre el detalle, además del «+». */ openLabel?: string; id?: string; /** Columnas que ocupa la primera celda (filas compactas). */ headSpan?: number; data?: Record<`data-${string}`, string | number> }) {
  const [open, setOpen] = useState(defaultOpen);
  return <>
    <tr {...data} id={id} data-testid={testId} data-open={open || undefined}>
      <th scope="row" colSpan={headSpan}><div className="sheet-head">
        <button type="button" aria-expanded={open} aria-label={`${open ? "Ocultar" : "Ver"} el detalle de ${name}`} onClick={() => setOpen(!open)} className="sheet-toggle">{open ? "−" : "+"}</button>
        <div className="sheet-name"><div>{head}</div>{openLabel && !open && <button type="button" className="sheet-open" onClick={() => setOpen(true)}>{openLabel}</button>}</div>
      </div></th>
      {cells}
    </tr>
    {open && <tr className="sheet-detail"><td colSpan={columns}><div>{detail}</div></td></tr>}
  </>;
}
