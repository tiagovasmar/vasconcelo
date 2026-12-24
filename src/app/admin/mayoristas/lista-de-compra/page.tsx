import type { Metadata } from "next";
import { AdminShoppingList } from "@/components/admin-shopping-list";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Lista de compra" };

export default async function ShoppingListPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin("/admin/mayoristas/lista-de-compra");
  const { pedido, borrador } = await searchParams;
  const selected = (Array.isArray(pedido) ? pedido : pedido ? [pedido] : []).filter((id) => /^[A-Za-z0-9_-]{1,80}$/.test(id));
  return <AdminShoppingList selected={[...new Set(selected)]} draft={borrador === "1"} />;
}
