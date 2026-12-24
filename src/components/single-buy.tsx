"use client";

import { useRouter } from "next/navigation";
import { cartActions, useCartSelect } from "@/features/cart/store";
import { preloadCartDrawer } from "./cart-drawer";

/**
 * «Agregar al carrito» y «Comprar ahora» de una carta individual: siempre 1 unidad (es un ejemplar único). Usa el mismo carrito y la misma validación del
 * servidor que el resto de la tienda; una carta próximamente o ya vendida no se puede agregar.
 */
export function SingleBuy({ productId, title, imageSrc, priceMinor, available, size = "card" }: { productId: string; title: string; imageSrc: string | null; priceMinor: number | null; available: boolean; size?: "card" | "page" }) {
  const router = useRouter();
  const inCart = useCartSelect((s) => s.items.some((i) => i.productId === productId));
  const ok = available && priceMinor !== null;
  const h = size === "page" ? "min-h-12 text-base" : "min-h-11 text-sm";
  if (!ok) return null;
  return (
    <div className={`grid gap-2 ${size === "page" ? "mt-4" : "mt-2 sm:grid-cols-2"}`} data-testid="single-comprar">
      <button type="button" disabled={inCart} onPointerDown={preloadCartDrawer} onFocus={preloadCartDrawer}
        onClick={() => cartActions.add(productId, title, 1, priceMinor!, 1, "buy", imageSrc)}
        className={`${h} border border-ink bg-white px-3 font-bold hover:bg-gold disabled:cursor-not-allowed disabled:opacity-60`}>
        {inCart ? "En el carrito" : "Agregar al carrito"}
      </button>
      <button type="button" onClick={() => { cartActions.buyNow(productId, title, 1, priceMinor!, 1, imageSrc); router.push("/carrito"); }}
        className={`${h} bg-ink px-3 font-bold text-paper hover:bg-emerald`}>
        Comprar ahora
      </button>
    </div>
  );
}
