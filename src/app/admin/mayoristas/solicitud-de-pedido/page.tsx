import { Sheet } from "@/components/admin-sheet";
import { inArray } from "drizzle-orm";
import Link from "next/link";
import { getDb } from "@/db/client";
import { inquiryLines } from "@/db/schema";
import { formatUSD } from "@/features/fx/convert";
import { wholesaleLinePrice } from "@/features/pedidos/wholesale-line-prices";
import { formatARS } from "@/lib/format";
import { when } from "@/features/consultas/ui";
import { listOrders } from "@/features/pedidos/service";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";

const path = "/admin/mayoristas/solicitud-de-pedido";

export default async function AdminSolicitudDePedido({ searchParams }: { searchParams: Promise<{ estado?: string | string[]; q?: string | string[] }> }) {
  await requireAdmin(path);
  const params = await searchParams;
  const rejected = params.estado === "rechazadas";
  const whatsapp = params.estado === "whatsapp";
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const db = getDb();
  const rows = await listOrders(db, { kind: "mayorista", review: rejected ? "rejected" : whatsapp ? "whatsapp" : "pending", search });
  // Total pedido por solicitud: en USD (precio de la lista mayorista) y en pesos con la cotización guardada en el pedido, sin mezclar monedas.
  const lines = rows.length ? await db.select({ id: inquiryLines.inquiryId, quantity: inquiryLines.quantity, unitPriceMinor: inquiryLines.unitPriceMinor,
    unitPriceUsdMinor: inquiryLines.unitPriceUsdMinor, lineSubtotalMinor: inquiryLines.lineSubtotalMinor })
    .from(inquiryLines).where(inArray(inquiryLines.inquiryId, rows.map(r => r.reference))) : [];
  const totals = new Map<string, { usd: number; ars: number }>();
  for (const line of lines) {
    const t = totals.get(line.id) ?? { usd: 0, ars: 0 };
    if (wholesaleLinePrice(line)?.currency === "USD") t.usd += line.unitPriceUsdMinor! * line.quantity;
    t.ars += line.lineSubtotalMinor;
    totals.set(line.id, t);
  }

  const tabs = [
    { label: "Por aprobar", href: path, active: !rejected && !whatsapp },
    { label: "Esperando WhatsApp", href: path + "?estado=whatsapp", active: whatsapp },
    { label: "Rechazadas", href: `${path}?estado=rechazadas`, active: rejected },
  ];

  return (
    <div className="mx-auto max-w-[1680px] px-4 py-8 sm:px-8 sm:py-10">
      <p className="text-sm"><Link href="/admin/mayoristas" className="underline underline-offset-4">← Mayoristas</Link></p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Solicitud de pedido</h1>
      <p className="mt-2 text-sm text-ink/75">Revisá los pedidos que llegan del catálogo mayorista y decidí si los aprobás.</p>
      <nav className="mt-4 flex flex-wrap gap-2" aria-label="Estado de las solicitudes">
        {tabs.map(tab => <Link key={tab.href} href={tab.href} aria-current={tab.active ? "page" : undefined}
          className={`inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-semibold ${tab.active ? "border-emerald bg-emerald text-paper" : "border-ink/25 bg-white"}`}>
          {tab.label}
        </Link>)}
      </nav>
      {rows.length ? <Sheet label="Solicitudes de pedido" testId="solicitudes-mayoristas" className="mt-4" head={["Cliente", "Pedido", "Teléfono", "Fecha", "Total USD", "Total pesos"]}><tbody>
        {rows.map(row => { const t = totals.get(row.reference); return <tr key={row.reference}>
          <th scope="row"><b>{row.name ?? "Sin nombre"}</b></th>
          <td data-label="Pedido"><Link href={`/admin/pedidos/${row.reference}`} className="font-semibold underline max-lg:inline-flex max-lg:min-h-11 max-lg:items-center">{row.reference}<span className="sr-only"> · {rejected ? "Ver solicitud" : "Revisar solicitud"}</span></Link></td>
          <td data-label="Teléfono">{row.phone ?? <span className="sheet-empty">Sin teléfono</span>}</td>
          <td data-label="Fecha">{when(row.createdAt)}</td>
          <td data-label="Total USD" data-testid="total-solicitud">{t && t.usd > 0 ? <strong>{formatUSD(t.usd)}</strong> : <span className="sheet-empty">—</span>}</td>
          <td data-label="Total pesos">{t && t.ars > 0 ? `${t.usd > 0 ? "≈ " : ""}${formatARS(t.ars)}` : <span className="sheet-empty">—</span>}</td>
        </tr>; })}
      </tbody></Sheet> : <p role="status" className="mt-4 rounded-xl border border-dashed border-ink/40 bg-white/60 p-8 text-center text-ink/70">
        {search ? "No encontramos solicitudes con ese filtro." : rejected ? "No hay solicitudes rechazadas." : whatsapp ? "No hay solicitudes esperando WhatsApp." : "No hay solicitudes por aprobar."}
      </p>}
    </div>
  );
}
