import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { StoreMetrics } from "@/components/store-metrics";
import { MetaPixel } from "@/components/meta-pixel";
import localFont from "next/font/local";
import "./globals.css";
import { store } from "@/content/store";
import { paraCompartir } from "@/content/vistas";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";
import { CartDrawer } from "@/components/cart-drawer";
import { AccountProvider } from "@/components/account-provider";
import { StorefrontVisit } from "@/components/storefront-visit";
import { HydrationMarker } from "@/components/hydration-marker";
import { StoreAssistant } from "@/components/store-assistant";
import { SiteChrome } from "@/components/site-chrome";
import { failLayoutForTests } from "@/server/test-hooks";

// Fuentes locales (licencia OFL, paquetes @fontsource) servidas por Next con precarga y un «fallback» del mismo tamaño:
// evita el salto de diseño al cargarlas.
const anton = localFont({ src: "../../node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2", weight: "400", display: "swap", variable: "--font-anton", adjustFontFallback: "Arial" });
const figtree = localFont({ src: "../../node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2", weight: "300 900", display: "swap", variable: "--font-figtree", adjustFontFallback: "Arial" });

export const metadata: Metadata = {
  metadataBase: new URL(store.url),
  ...paraCompartir("inicio"),
  title: { default: `${store.name} · ${store.descriptor}`, template: `%s · ${store.name}` },
  description:
    "Cajas, sobres y cartas individuales de Pokémon, One Piece y Dragon Ball en Argentina. Encontrá productos en stock y próximos ingresos.",
};
export const viewport: Viewport = { themeColor: "#121715", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  failLayoutForTests(); // solo pruebas aisladas (sin la variable de entorno no hace nada)
  return (
    <html lang="es-AR" data-scroll-behavior="smooth" className={`${anton.variable} ${figtree.variable}`}>
      <head>
        {/* Sin JavaScript las fotos diferidas llegan dentro de <noscript>: se oculta el recuadro que las reservaba con JavaScript. */}
        <noscript>
          <style>{"[data-foto-diferida]{display:none!important}noscript[data-foto-sin-js]{display:contents}"}</style>
        </noscript>
      </head>
      <body className="min-h-dvh overflow-x-hidden">
        <a
          href="#principal"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:bg-gold focus:px-4 focus:py-2 focus:font-bold"
        >
          Saltar al contenido
        </a>
        <HydrationMarker />
        <StorefrontVisit />
        <StoreMetrics />
        <AccountProvider>
          <SiteChrome header={<Header />} footer={<Footer />} cart={<CartDrawer />} assistant={<Suspense fallback={null}><StoreAssistant /></Suspense>}>
            <main id="principal">{children}</main>
          </SiteChrome>
        </AccountProvider>
        <Suspense fallback={null}><MetaPixel /></Suspense>
      </body>
    </html>
  );
}
