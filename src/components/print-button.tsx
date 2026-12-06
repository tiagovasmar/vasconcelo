"use client";

export function PrintButton() {
  return <button type="button" onClick={() => window.print()} className="min-h-11 rounded-lg bg-ink px-4 text-sm font-semibold text-paper">Imprimir</button>;
}
