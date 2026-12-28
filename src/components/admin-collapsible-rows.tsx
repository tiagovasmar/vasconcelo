"use client";

import { useEffect, useState, type ReactNode } from "react";

/**
 * Grupo de filas plegable dentro de una tabla del panel (un `<tbody>`): arranca cerrado (salvo `defaultOpen`) y se abre con su encabezado o con un enlace a `#id`.
 * Las filas comparten las columnas del resto de la tabla.
 */
export function AdminCollapsibleRows({ id, title, hint, count, colSpan, className, testId, defaultOpen = false, children }: {
  id: string; title: string; hint?: string; count: number; colSpan: number; className?: string; testId?: string; defaultOpen?: boolean; children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    const sync = () => { if (window.location.hash === `#${id}`) setOpen(true); };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [id]);
  return (
    <tbody data-testid={testId} data-abierto={open ? "1" : "0"}>
      <tr>
        <th scope="rowgroup" colSpan={colSpan} id={id} className={`scroll-mt-4 border-t-2 p-0 text-left font-semibold ${className ?? ""}`}>
          <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex min-h-12 w-full flex-wrap items-center gap-x-2 px-3 py-2 text-left">
            <span aria-hidden className={`inline-block text-xs transition-transform ${open ? "rotate-90" : ""}`}>▶</span>
            <span>{title} ({count})</span>
            {hint && <span className="text-xs font-normal normal-case tracking-normal text-ink/75">{hint}</span>}
            <span className="ml-auto text-xs font-semibold underline underline-offset-2">{open ? "Ocultar" : "Desplegar"}</span>
          </button>
        </th>
      </tr>
      {open ? children : null}
    </tbody>
  );
}
