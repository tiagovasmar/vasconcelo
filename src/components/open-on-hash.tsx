"use client";

import { useEffect } from "react";

/** Un enlace con ancla (#id-del-despacho, #crear-despacho-compras) abre los desplegables que contienen el destino y el detalle de la propia tarjeta. */
export function OpenOnHash() {
  useEffect(() => {
    const open = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const el = id ? document.getElementById(id) : null;
      if (!el) return;
      for (let node: HTMLElement | null = el; node; node = node.parentElement) if (node instanceof HTMLDetailsElement) node.open = true;
      const own = el.querySelector<HTMLDetailsElement>(":scope > details[data-detalle]");
      if (own) own.open = true;
      requestAnimationFrame(() => el.scrollIntoView({ block: "start" }));
    };
    // Los enlaces internos de Next cambian el ancla sin avisar con «hashchange».
    const click = (e: MouseEvent) => { if ((e.target as Element | null)?.closest?.("a[href*='#']")) setTimeout(open, 50); };
    open();
    window.addEventListener("hashchange", open);
    document.addEventListener("click", click);
    return () => { window.removeEventListener("hashchange", open); document.removeEventListener("click", click); };
  }, []);
  return null;
}
