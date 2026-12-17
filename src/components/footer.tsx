import Link from "next/link";
import { store } from "@/content/store";
import { storefrontOnce } from "@/features/admin/storefront";
import { resolvedContact, storeContentOnce } from "@/features/admin/storefront-content";
import { getWhatsappNumber } from "@/features/inquiries/config";

const cols = [
  { title: "Tienda", links: [["/sellados", "Todos los sellados"], ["/sellados?juego=todos&disp=stock", "En stock"], ["/singles", "Singles"], ["/expansiones", "Expansiones"], ["/mayorista-directo", "Mayoristas"], ["/carrito", "Carrito"]] },
  { title: "Ayuda", links: [["/como-comprar", "Cómo comprar"], ["/como-comprar#envios", "Envíos y retiros"], ["/como-comprar#preguntas", "Preguntas frecuentes"], ["/cuenta", "Mi cuenta"]] },
  { title: "Legal (borrador)", links: [["/privacidad", "Privacidad"], ["/condiciones", "Condiciones"]] },
] as const;

/** Pie de página. Contacto, horario y redes salen de /admin/tienda: un campo vacío simplemente no se muestra. */
export async function Footer() {
  const [content, display, whatsapp] = await Promise.all([storeContentOnce(), storefrontOnce(), getWhatsappNumber()]);
  const c = resolvedContact(content);
  const socials = [
    display.instagram ? { href: `https://www.instagram.com/${display.instagram}/`, label: "Instagram" } : null,
    c.facebook ? { href: c.facebook, label: "Facebook" } : null,
    c.tiktok ? { href: c.tiktok, label: "TikTok" } : null,
  ].filter((s): s is { href: string; label: string } => s !== null);
  return (
    <footer className="bg-ink text-paper">
      <div className="mx-auto grid max-w-[1440px] gap-10 px-4 py-14 sm:px-8 md:grid-cols-[1.4fr_repeat(4,1fr)]">
        <div>
          <p className="display text-4xl italic">{store.name}</p>
          <p className="mono-label mt-2 text-gold">{store.descriptor}</p>
          <p className="mt-5 max-w-xs text-sm leading-relaxed text-paper/70">
            Productos Pokémon TCG sellados en Argentina. Armás el carrito y coordinamos por WhatsApp: disponibilidad,
            importe final, pago y entrega se confirman en el chat.
          </p>
        </div>
        {cols.map((col) => (
          <nav key={col.title} aria-label={col.title}>
            <p className="eyebrow text-gold">{col.title}</p>
            <ul className="mt-4 space-y-3 text-sm">
              {col.links.map(([href, label]) => (
                <li key={label}>
                  <Link href={href} className="text-paper/80 hover:text-gold hover:underline">{label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
        <div data-testid="pie-contacto">
          <p className="eyebrow text-gold">Contacto</p>
          <ul className="mt-4 space-y-3 text-sm text-paper/80">
            {whatsapp && <li><a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer" className="hover:text-gold hover:underline">WhatsApp</a></li>}
            {socials.map((s) => <li key={s.label}><a href={s.href} target="_blank" rel="noopener noreferrer" className="hover:text-gold hover:underline">{s.label}</a></li>)}
            <li>Retiro en {c.pickupAddress}{c.hours ? ` · ${c.hours}` : ""}</li>
          </ul>
        </div>
      </div>
      <div className="border-t border-paper/15">
        <p className="mx-auto max-w-[1440px] px-4 py-5 text-xs text-paper/70 sm:px-8">
          Pokémon y sus personajes son marcas de sus respectivos titulares; este sitio no es oficial.
          <span className="block pt-1 text-paper/65">Sitio en preparación · precios y disponibilidad a confirmar · los pedidos se confirman por WhatsApp.</span>
        </p>
      </div>
    </footer>
  );
}
