import Link from "next/link";
import { WholesaleExport } from "@/components/wholesale-export";
import { WholesalePdfShare } from "@/components/wholesale-pdf-share";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";

/** Catálogo mayorista para mandar a clientes: PDF completo o láminas sueltas. */
export default async function AdminCatalogoMayorista() {
  await requireAdmin("/admin/mayoristas/catalogo");
  return (
    <div className="mx-auto max-w-[1680px] px-4 py-8 sm:px-8 sm:py-10">
      <p className="eyebrow text-emerald">Mayoristas</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Compartir catálogo</h1>
      <WholesalePdfShare />
      <WholesaleExport includeDrafts />
      <p className="text-sm text-ink/75">¿Falta un producto en el PDF? Publicá su precio en <Link href="/admin/precios-mayoristas" className="font-semibold underline underline-offset-4">Precios</Link>.</p>
    </div>
  );
}
