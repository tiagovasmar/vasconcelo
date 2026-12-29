import type { Metadata } from "next";
import Link from "next/link";
import { ArrowIcon, CartIcon, CubeIcon, TruckIcon } from "@/components/icons";
import { defaultFaq } from "@/content/faq";
import { resolvedContact, storeContentOnce } from "@/features/admin/storefront-content";

export const metadata: Metadata = {
  title: "Cómo comprar",
  description: "Cómo comprar en Vasconcelo: carrito, transferencia con comprobante, efectivo por WhatsApp y entregas.",
};

const stepsFor = (c: Contact) => [
  { icon: <CartIcon />, title: "Armá tu carrito", text: "Sumá los productos en stock. No hace falta cuenta: podés comprar como invitado. En el resumen ves productos, descuentos y total." },
  { icon: <TruckIcon />, title: "Elegí entrega y pago", text: `Correo a domicilio, moto en CABA y AMBA o retiro en ${c.pickupAddress}. Pagás con Mercado Pago, por transferencia o en efectivo. ${c.payOnDelivery}` },
  { icon: <ArrowIcon />, title: "Finalizá y transferí", text: "Con transferencia, al tocar «Finalizar compra» ves el total, el alias y el CVU de la tienda. Transferís desde tu banco." },
  { icon: <CubeIcon />, title: "Subí el comprobante", text: "En la misma página subís el comprobante: apartamos tus productos. El pago queda confirmado cuando verificamos el ingreso, y coordinamos la entrega." },
];

const routesFor = (c: Contact): Array<{ title: string; text: React.ReactNode }> => [
  { title: "Mercado Pago", text: "Elegí dinero en cuenta y completá el pago en Mercado Pago." },
  { title: "Transferencia (productos en stock)", text: "Finalizás la compra en la web, transferís al alias de la tienda y subís el comprobante. Al subirlo apartamos tus productos; la tienda revisa el ingreso y confirma el pago. Podés ver el estado en el seguimiento de tu pedido." },
  { title: "Efectivo", text: `Preparás el pedido en la web y lo enviás por WhatsApp. La tienda confirma disponibilidad y coordina el pago al retirar o recibir. ${c.payOnDelivery}` },
];


type Contact = ReturnType<typeof resolvedContact>;

/** Página guardada ya armada: se rehace al cambiar algo en el panel, con cada venta y con el dólar del día (src/server/paginas.ts). 24 h es el tope de seguridad. */
export const revalidate = 86400;

export default async function ComoComprar() {
  const content = await storeContentOnce();
  const c = resolvedContact(content);
  const steps = stepsFor(c);
  const routes = routesFor(c);
  const faqs = content.faq.length ? content.faq : defaultFaq(c.payOnDelivery);
  return (
    <>
      <section className="relative isolate overflow-hidden bg-ink text-paper">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_80%_20%,#1f8a63_0%,#0b4032_40%,#121715_85%)]" aria-hidden="true" />
        <div className="grid-lines absolute inset-0 -z-10 opacity-60" aria-hidden="true" />
        <div className="mx-auto max-w-[1440px] px-4 py-10 sm:px-8 sm:py-14">
          <p className="eyebrow text-vermilion-bright">Cómo comprar</p>
          <h1 className="display mt-3 text-[clamp(2.6rem,9vw,6rem)]">De tu carrito <span className="text-gold">a tu próxima apertura.</span></h1>
          <p className="mt-4 max-w-xl text-paper/80">Con transferencia finalizás la compra en la web y subís el comprobante. En efectivo, seguís por WhatsApp. También podés pagar con dinero en cuenta de Mercado Pago. Podés comprar como invitado.</p>
        </div>
      </section>

      <div className="paper-texture">
        <div className="mx-auto max-w-[1440px] space-y-16 px-4 py-12 sm:px-8 sm:py-16">
          <section aria-labelledby="pasos">
            <p className="eyebrow text-vermilion">01 / Pasos</p>
            <h2 id="pasos" className="display mt-2 text-4xl normal-case sm:text-5xl">Cuatro pasos</h2>
            <ol className="mt-6 grid gap-px bg-ink/15 sm:grid-cols-2 lg:grid-cols-4">
              {steps.map((s, i) => (
                <li key={s.title} className="relative bg-paper p-6">
                  <span className="display absolute right-4 top-2 text-[4.5rem] leading-none text-ink/10" aria-hidden="true">{i + 1}</span>
                  <span className="text-emerald">{s.icon}</span>
                  <h3 className="mt-4 text-lg font-bold">{i + 1}. {s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink/80">{s.text}</p>
                </li>
              ))}
            </ol>
            <Link href="/sellados" className="mt-6 inline-flex items-center gap-3 bg-gold px-6 py-3.5 font-bold hover:bg-ink hover:text-paper">Explorar la tienda <ArrowIcon /></Link>
          </section>

          <section id="formas-de-pago" aria-labelledby="h-pago" className="scroll-mt-6">
            <p className="eyebrow text-vermilion">02 / Según cómo pagás</p>
            <h2 id="h-pago" className="display mt-2 text-4xl normal-case sm:text-5xl">Tres recorridos</h2>
            <p className="mt-3 max-w-2xl text-sm text-ink/80" data-testid="medios-de-pago">{c.paymentMethodsText}</p>
            <div className="mt-6 grid gap-4 md:grid-cols-3">
              {routes.map((r) => <div key={r.title} className="border border-ink/25 bg-white/70 p-5"><h3 className="text-lg font-bold">{r.title}</h3><p className="mt-2 text-sm leading-relaxed text-ink/80">{r.text}</p></div>)}
            </div>
          </section>

          <section id="envios" aria-labelledby="h-envios" className="scroll-mt-6">
            <p className="eyebrow text-vermilion">03 / Entregas</p>
            <h2 id="h-envios" className="display mt-2 text-4xl normal-case sm:text-5xl">Envíos y retiros</h2>
            <p className="mt-3 max-w-2xl text-sm text-ink/80" data-testid="texto-envios">{c.shippingText}</p>
            <div className="mt-6 grid gap-4 md:grid-cols-3">
              <div className="border border-ink/25 bg-white/70 p-5"><h3 className="text-lg font-bold">Correo a domicilio</h3><p className="mt-2 text-sm leading-relaxed text-ink/80">Correo Argentino, a todo el país. Pagás la mitad del envío y la otra mitad la ponemos nosotros: el importe aparece en el carrito al elegir tu provincia.</p></div>
              <div className="border border-ink/25 bg-white/70 p-5"><h3 className="text-lg font-bold">Moto en CABA y AMBA</h3><p className="mt-2 text-sm leading-relaxed text-ink/80">El costo y la cobertura de tu zona se confirman por WhatsApp: no todas las direcciones están cubiertas.</p></div>
              <div className="border border-ink/25 bg-white/70 p-5"><h3 className="text-lg font-bold">Retiro en {c.pickupAddress}</h3>{c.hours && <p className="mt-2 text-sm font-semibold">Horario: {c.hours}</p>}<p className="mt-2 text-sm leading-relaxed text-ink/80">{c.pickupNote}</p></div>
            </div>
            <p className="mt-4 max-w-2xl text-sm text-ink/70">Para enviarte el pedido te pedimos nombre, DNI, teléfono y domicilio completo. Si retirás, alcanza con tu nombre y apellido.</p>
          </section>

          <section id="preguntas" aria-labelledby="h-faq" className="scroll-mt-6 max-w-3xl">
            <p className="eyebrow text-vermilion">04 / Preguntas frecuentes</p>
            <h2 id="h-faq" className="display mt-2 text-4xl normal-case sm:text-5xl">Lo que más nos preguntan</h2>
            <div className="mt-6 divide-y divide-ink/15 border-y border-ink/25">
              {faqs.map(({ q, a }) => (
                <details key={q} className="group py-1">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-3 text-lg font-bold">
                    {q} <span aria-hidden="true" className="text-2xl transition group-open:rotate-45">+</span>
                  </summary>
                  <p className="pb-4 pr-8 leading-relaxed text-ink/85">{a}</p>
                </details>
              ))}
            </div>
            <p className="mt-6 text-sm text-ink/70">Más detalle en <Link href="/condiciones" className="underline">Condiciones</Link> y <Link href="/privacidad" className="underline">Privacidad</Link> (borradores).</p>
          </section>
        </div>
      </div>
    </>
  );
}
