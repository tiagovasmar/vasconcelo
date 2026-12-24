"use client";

import { useState, type ReactNode } from "react";

/** Fila de planilla con «+» para abrir el detalle debajo, como los grupos de Excel. `head` es la primera celda y queda fija al desplazar. */
export function AdminSheetRow({ name, head, cells, detail, columns, testId }: { name: string; head: ReactNode; cells: ReactNode; detail: ReactNode; columns: number; testId?: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <tr data-testid={testId} data-open={open || undefined}>
      <th scope="row"><div className="sheet-head">
        <button type="button" aria-expanded={open} aria-label={`${open ? "Ocultar" : "Ver"} el detalle de ${name}`} onClick={() => setOpen(!open)} className="sheet-toggle">{open ? "−" : "+"}</button>
        {head}
      </div></th>
      {cells}
    </tr>
    {open && <tr className="sheet-detail"><td colSpan={columns}><div>{detail}</div></td></tr>}
  </>;
}
