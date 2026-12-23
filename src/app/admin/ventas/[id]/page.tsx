import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminSalesList } from "@/components/admin-sales-list";
import { getDb } from "@/db/client";
import { loadSale } from "@/features/sales/service";
import { saleBilling } from "@/features/facturacion/service";
import { SaleBilling } from "@/components/sale-billing";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";

export default async function Venta({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdmin(`/admin/ventas/${encodeURIComponent(id)}`);
  const db = getDb();
  const sale = await loadSale(db, id);
  if (!sale) notFound();
  const billing = sale.status === "agendada" ? null : await saleBilling(db, id);
  return (
    <div className="mx-auto max-w-[1240px] px-4 py-8 sm:px-8">
      <p className="eyebrow text-emerald">Contabilidad</p>
      <h1 className="mt-2 text-2xl font-semibold">Detalle de la venta</h1>
      <div className="mt-3"><AdminSalesList sales={[sale]} /></div>
      {billing && <><nav className="mt-3 flex flex-wrap gap-x-5 text-sm font-semibold" aria-label="Secciones de la venta"><a href="#cobros" className="underline">Cobros</a><a href="#comprobante" className="underline">Comprobante</a><Link href="/admin/facturacion#comprobantes" className="underline">Bandeja de comprobantes</Link></nav>
      <SaleBilling b={billing} /></>}
      <Link href="/admin/ventas/todas" className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold underline">Ver todas las ventas</Link>
    </div>
  );
}
