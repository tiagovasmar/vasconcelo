import { walletConfig } from "@/features/inquiries/mercadopago";
import type { Metadata } from "next";
import Link from "next/link";
import { CartView } from "@/components/cart-view";
import { getDb } from "@/db/client";
import { getShippingRates } from "@/features/inquiries/envio-tarifas";
import { getWhatsappNumber } from "@/features/inquiries/config";
import { resolvedContact, storeContentOnce } from "@/features/admin/storefront-content";

export const metadata: Metadata = { title: "Carrito" };
// El estado de WhatsApp (configurado o demo) se lee al responder, no al compilar.
export const dynamic = "force-dynamic";

export default async function CarritoPage() {
  const contact = resolvedContact(await storeContentOnce());
  return (
    <div className="paper-texture">
      <div className="mx-auto max-w-[1440px] px-4 py-4 sm:px-8 sm:py-10">
        <nav aria-label="Ruta" className="text-sm text-ink/70">
          <Link href="/" className="hover:underline">Inicio</Link> / <span aria-current="page" className="font-semibold text-ink">Carrito</span>
        </nav>
        <h1 className="display mt-2 text-[clamp(1.8rem,7vw,5rem)] normal-case leading-[.95] sm:mt-4">Tu compra</h1>

        <div className="mt-4 min-h-[70vh] sm:mt-8">
          <CartView shippingRates={(await getShippingRates(getDb())).rates} walletEnabled={Boolean(walletConfig())} whatsappConfigured={Boolean(await getWhatsappNumber())} info={{ pickupNotice: `Retiro en ${contact.pickupAddress}. ${contact.hours ? `Horario: ${contact.hours}. ` : ""}${contact.pickupNote}`, payOnDelivery: contact.payOnDelivery }} />
        </div>
      </div>
    </div>
  );
}
