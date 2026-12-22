"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Al volver de Mercado Pago, vuelve a consultar el estado unas pocas veces; después queda el botón. */
export function WalletRefresh() {
  const router = useRouter();
  useEffect(() => {
    let left = 6;
    const timer = setInterval(() => {
      if (document.hidden) return;
      router.refresh();
      if (--left <= 0) clearInterval(timer);
    }, 5000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
