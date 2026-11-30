"use client";

import { usePathname } from "next/navigation";

/** El panel tiene su propia cabecera y navegación; la tienda conserva las suyas. */
export function SiteChrome({ header, footer, cart, children }: { header: React.ReactNode; footer: React.ReactNode; cart: React.ReactNode; children: React.ReactNode }) {
  const pathname = usePathname();
  const admin = pathname === "/admin" || pathname?.startsWith("/admin/");
  return <>{!admin && header}{children}{!admin && footer}{!admin && cart}</>;
}
