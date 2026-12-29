"use client";

import { usePathname } from "next/navigation";

/** El panel y la landing mayorista directa tienen su propia cabecera; la tienda conserva las suyas. */
export function SiteChrome({ header, footer, cart, assistant, children }: { header: React.ReactNode; footer: React.ReactNode; cart: React.ReactNode; assistant: React.ReactNode; children: React.ReactNode }) {
  const pathname = usePathname();
  // La landing mayorista directa (enlace de anuncios) tiene su propio encabezado: sin menú, pie ni carrito minorista.
  const standalone = pathname === "/admin" || pathname?.startsWith("/admin/") || pathname === "/mayorista-directo";
  return <>{!standalone && header}{children}{!standalone && footer}{!standalone && cart}{!standalone && pathname !== "/carrito" && assistant}</>;
}
