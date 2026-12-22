"use client";

import { useId, useState, type ReactNode } from "react";

export function SalesSummary({ children, amount, hint, detail }: {
  children: ReactNode;
  amount: string;
  hint: string;
  detail: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="ventas-resumen">
      {children}
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
        className="min-w-0 cursor-pointer rounded-lg border border-ink/15 bg-white p-2 text-left transition-colors hover:border-emerald focus-visible:outline-2 focus-visible:outline-emerald aria-expanded:border-emerald aria-expanded:bg-emerald/5 sm:p-3">
        <span className="flex items-center justify-between gap-1 text-xs text-ink/70">Falta cobrar (todo)
          <svg aria-hidden="true" viewBox="0 0 20 20" className={`size-5 shrink-0 text-emerald motion-safe:transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2"><path d="m5 8 5 5 5-5" /></svg>
        </span>
        <span className="block break-words text-base font-bold tabular-nums text-vermilion sm:text-xl">{amount}</span>
        <span className="block text-xs text-ink/70">{hint}</span>
        <span className="block text-xs font-semibold text-emerald underline">{open ? "Ocultar detalle" : "Ver de quién es"}</span>
      </button>
      <section id={id} hidden={!open} aria-label="Ventas por cobrar" data-testid="ventas-a-cobrar"
        className="col-span-full min-w-0 overflow-hidden rounded-lg border border-ink/15 bg-white">
        {detail}
      </section>
    </div>
  );
}
