"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/** Barra fina arriba del panel desde que se toca un enlace hasta que llega la pantalla nueva: el toque siempre tiene respuesta. */
export function AdminProgress() {
  const here = `${usePathname()}?${useSearchParams()}`;
  const [from, setFrom] = useState<string | null>(null);
  useEffect(() => {
    let timer = 0;
    // En captura no: si la pantalla frena la navegación (cambios sin guardar), el evento ya llega cancelado o no llega.
    const onClick = (e: MouseEvent) => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target || a.hasAttribute("download") || a.origin !== location.origin || !a.pathname.startsWith("/admin")) return;
      if (a.pathname + a.search === location.pathname + location.search) return;
      setFrom(here);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setFrom(null), 15_000);
    };
    window.addEventListener("click", onClick);
    return () => { window.removeEventListener("click", onClick); window.clearTimeout(timer); };
  }, [here]);
  return from === here ? <div className="admin-progress" role="progressbar" aria-label="Cargando la pantalla" /> : null;
}
