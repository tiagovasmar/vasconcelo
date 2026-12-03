"use client";

import { useState } from "react";

/** Copia un texto (alias, importe, enlace) con respaldo para navegadores sin portapapeles asíncrono. Avisa el resultado a lectores de pantalla. */
export function CopyButton({ text, label, className = "", testId }: { text: string; label: string; className?: string; testId?: string }) {
  const [state, setState] = useState<"idle" | "ok" | "error">("idle");
  async function copy() {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
      try {
        const area = document.createElement("textarea");
        area.value = text; area.setAttribute("readonly", ""); area.style.position = "fixed"; area.style.opacity = "0";
        document.body.appendChild(area); area.select(); ok = document.execCommand("copy"); area.remove();
      } catch { ok = false; }
    }
    setState(ok ? "ok" : "error");
    setTimeout(() => setState("idle"), 2500);
  }
  return (
    <button type="button" onClick={copy} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold ${className}`} data-testid={testId}>
      <span aria-hidden="true">{state === "ok" ? "✓" : "⧉"}</span>
      <span>{state === "ok" ? "Copiado" : state === "error" ? "Copialo a mano" : label}</span>
      <span className="sr-only" role="status">{state === "ok" ? `${label}: copiado` : ""}</span>
    </button>
  );
}
