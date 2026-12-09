import { desc, eq, ilike, or, sql } from "drizzle-orm";
import { purchaseNumberQuery, purchaseTitle } from "@/features/importaciones/purchase-number";
import { catalog } from "@/content/catalog";
import type { Db } from "@/db/client";
import { costPurchases, customers, inquiries, sales, shipments } from "@/db/schema";

export type SearchHit = { kind: "Venta" | "Pedido" | "Compra" | "Despacho" | "Cliente" | "Producto"; title: string; detail: string; href: string };

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const ilikeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const fecha = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });

/** Referencia exacta (VT-…, CO-…, TT-…, EN-…): a dónde ir directo. */
export async function exactRef(db: Db, raw: string): Promise<string | null> {
  // «#24»: número correlativo de compra.
  if (/^#\s*\d{1,7}$/.test(raw.trim())) {
    const [p] = await db.select({ id: costPurchases.id }).from(costPurchases).where(eq(costPurchases.number, purchaseNumberQuery(raw)!)).limit(1);
    return p ? `/admin/compras/${p.id}` : null;
  }
  const q = raw.trim().toUpperCase();
  if (!/^[A-Z]{2}-[A-Z0-9]{6,14}$/.test(q)) return null;
  const [[s], [i], [c], [e]] = await Promise.all([
    db.select({ id: sales.id }).from(sales).where(sql`upper(${sales.id}) = ${q}`).limit(1),
    db.select({ id: inquiries.id }).from(inquiries).where(sql`upper(${inquiries.id}) = ${q}`).limit(1),
    db.select({ id: costPurchases.id }).from(costPurchases).where(sql`upper(${costPurchases.id}) = ${q}`).limit(1),
    db.select({ id: shipments.id }).from(shipments).where(sql`upper(${shipments.id}) = ${q}`).limit(1),
  ]);
  if (s) return `/admin/ventas/${s.id}`;
  if (i) return `/admin/pedidos/${i.id}`;
  if (c) return `/admin/compras/${c.id}`;
  if (e) return "/admin/compras?vista=despachos";
  return null;
}

/** Búsqueda general del panel: ventas, pedidos, compras, despachos, clientes y productos. Solo lee. */
export async function adminSearch(db: Db, raw: string): Promise<SearchHit[]> {
  const q = raw.trim().slice(0, 80);
  if (q.length < 2) return [];
  const like = `%${ilikeEscape(q)}%`;
  const [saleRows, orderRows, purchaseRows, shipmentRows, customerRows] = await Promise.all([
    db.select({ id: sales.id, contact: sales.customerContact, note: sales.note, total: sales.totalMinor, status: sales.status, at: sales.createdAt }).from(sales)
      .where(or(ilike(sales.id, like), ilike(sales.customerContact, like), ilike(sales.note, like), sql`${sales.customerId} in (select id from ${customers} where name ilike ${like})`))
      .orderBy(desc(sales.createdAt)).limit(10),
    db.select({ id: inquiries.id, name: inquiries.contactName, phone: inquiries.contactPhone, kind: inquiries.orderKind, at: inquiries.createdAt }).from(inquiries)
      .where(or(ilike(inquiries.id, like), ilike(inquiries.contactName, like), ilike(inquiries.contactPhone, like))).orderBy(desc(inquiries.createdAt)).limit(10),
    db.select({ id: costPurchases.id, number: costPurchases.number, supplier: costPurchases.supplier, reference: costPurchases.reference }).from(costPurchases)
      .where(or(ilike(costPurchases.id, like), ilike(costPurchases.supplier, like), ilike(costPurchases.reference, like),
        purchaseNumberQuery(q) !== null ? eq(costPurchases.number, purchaseNumberQuery(q)!) : undefined)).limit(8),
    db.select({ id: shipments.id, label: shipments.label, status: shipments.status }).from(shipments).where(or(ilike(shipments.id, like), ilike(shipments.label, like))).limit(5),
    db.select({ id: customers.id, name: customers.name, phone: customers.phone, email: customers.email }).from(customers)
      .where(or(ilike(customers.name, like), ilike(customers.phone, like), ilike(customers.email, like))).limit(8),
  ]);
  const n = norm(q);
  const products = catalog.products.filter((p) => !p.retired && norm(`${p.title} ${p.sku} ${p.id}`).includes(n)).slice(0, 10);
  const pesos = (m: number) => `$ ${Math.round(m / 100).toLocaleString("es-AR")}`;
  return [
    ...saleRows.map((s): SearchHit => ({ kind: "Venta", title: `${s.id}${s.contact ? ` · ${s.contact}` : ""}`, detail: `${fecha.format(s.at)} · ${pesos(s.total)}${s.status === "anulada" ? " · anulada" : s.status === "agendada" ? " · agendada" : ""}`, href: `/admin/ventas/${s.id}` })),
    ...orderRows.map((o): SearchHit => ({ kind: "Pedido", title: `${o.id}${o.name ? ` · ${o.name}` : ""}`, detail: `${fecha.format(o.at)} · ${o.kind === "mayorista" ? "por mayor" : "por menor"}`, href: `/admin/pedidos/${o.id}` })),
    ...purchaseRows.map((p): SearchHit => ({ kind: "Compra", title: purchaseTitle(p), detail: p.id, href: `/admin/compras/${p.id}` })),
    ...shipmentRows.map((e): SearchHit => ({ kind: "Despacho", title: e.label, detail: `${e.id} · ${e.status.replace(/_/g, " ")}`, href: "/admin/compras?vista=despachos" })),
    ...customerRows.map((c): SearchHit => ({ kind: "Cliente", title: c.name, detail: [c.phone, c.email].filter(Boolean).join(" · ") || "Sin contacto", href: `/admin/clientes/${c.id}` })),
    ...products.map((p): SearchHit => ({ kind: "Producto", title: p.title, detail: p.sku, href: `/admin/productos/${p.id}` })),
  ];
}
