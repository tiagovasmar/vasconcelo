import Link from "next/link";
import { getDb } from "@/db/client";
import { requireAdmin } from "@/server/admin";
import { AdminSinglesSheet } from "@/components/admin-singles-sheet";
import { AdminSinglesFromPhotos, AdminSinglesFromPurchase } from "@/components/admin-singles-create";
import { AdminSinglesExcel } from "@/components/admin-singles-excel";
import { CHATGPT_PROMPT } from "@/features/singles/excel";
import { VIEW_LABEL, purchaseItemsForSingles, purchasesForSingles, singlesSheet, type SinglesView } from "@/features/singles/panel";
import { recognizerStatus } from "@/features/singles/ia";

export const dynamic = "force-dynamic";

const VIEWS = Object.keys(VIEW_LABEL) as SinglesView[];
type Tab = SinglesView | "crear-compras" | "crear-fotos" | "crear-excel";
const CREATE_TABS = ["crear-compras", "crear-fotos", "crear-excel"] as const;
const CREATE_OPTIONS: Array<[(typeof CREATE_TABS)[number], string]> = [["crear-excel", "Subir un Excel"], ["crear-compras", "Desde una compra"], ["crear-fotos", "Desde fotos"]];
const isCreate = (t: string): t is (typeof CREATE_TABS)[number] => (CREATE_TABS as readonly string[]).includes(t);

export default async function SinglesAdmin({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin("/admin/singles");
  const sp = await searchParams;
  const raw = typeof sp.vista === "string" ? sp.vista : "todos";
  const tab: Tab = isCreate(raw) ? raw : VIEWS.find((v) => v === raw) ?? "todos";
  const compra = typeof sp.compra === "string" ? sp.compra.slice(0, 80) : "";
  const db = getDb();
  const ai = recognizerStatus();
  const sheet = await singlesSheet(db, { view: isCreate(tab) ? "todos" : tab, purchaseId: compra || undefined });
  const href = (v: Tab) => `/admin/singles?${new URLSearchParams({ ...(v !== "todos" ? { vista: v } : {}), ...(compra && v !== "crear-fotos" && v !== "crear-excel" ? { compra } : {}) }).toString()}`;
  const tabs: Array<[Tab, string, number | null]> = [
    ...VIEWS.filter((v) => v !== "excluidos" || sheet.counts.excluidos > 0).map((v): [Tab, string, number] => [v, VIEW_LABEL[v], sheet.counts[v]]),
  ];
  const fromPurchase = tab === "crear-compras" && compra ? await purchaseItemsForSingles(db, compra) : null;
  const purchases = tab === "crear-compras" && !compra ? await purchasesForSingles(db) : [];

  return (
    <div className="mx-auto max-w-[1680px] px-4 py-6 sm:px-6">
      <p className="eyebrow text-emerald">Productos y stock</p>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Singles</h1>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link href="/admin/productos" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">Precios y stock</Link>
          <Link href="/singles" prefetch={false} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">Ver en la tienda ↗</Link>
        </div>
      </div>
      <p className="mt-1 max-w-3xl text-sm text-ink/70">Cada carta es un ejemplar único con su foto, certificación, costo, precio y estado. Comprar una carta no la pone a la venta: se publica desde acá. Costos y márgenes solo se ven en el panel.</p>
      <nav aria-label="Cargar cartas" className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-emerald/30 bg-emerald/5 p-3" data-testid="singles-cargar">
        <b className="mr-1 w-full text-sm sm:w-auto">Cargar cartas</b>
        {CREATE_OPTIONS.map(([v, label]) => (
          <Link key={v} href={href(v)} aria-current={v === tab ? "page" : undefined} className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 text-sm font-semibold ${v === tab ? "border-ink bg-ink text-paper" : v === "crear-excel" ? "border-emerald bg-emerald text-paper hover:bg-ink" : "border-ink/30 bg-white hover:border-emerald"}`}>
            {v === "crear-excel" && <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><rect x="2" y="2" width="12" height="12" rx="1.5" /><path d="M2 6h12M2 10h12M6.5 2v12" /></svg>}
            {label}
          </Link>
        ))}
        <span className="text-xs text-ink/70">Con Excel subís todas las cartas de una compra juntas.</span>
      </nav>
      <nav aria-label="Vistas de singles" className="mt-4 flex gap-2 overflow-x-auto pb-1">
        {tabs.map(([v, label, n]) => (
          <Link key={v} href={href(v)} aria-current={v === tab ? "page" : undefined} className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${v === tab ? "border-emerald bg-emerald text-paper" : "border-ink/30 bg-white hover:border-emerald"}`}>
            {label}{n !== null ? <> · <span data-testid={`singles-cuenta-${v}`}>{n}</span></> : null}
          </Link>
        ))}
      </nav>
      {compra && tab !== "crear-fotos" && tab !== "crear-excel" && (
        <p className="mt-2 text-sm">Mostrando solo la compra elegida. <Link href={`/admin/singles${tab !== "todos" ? `?vista=${tab}` : ""}`} className="font-semibold underline underline-offset-4">Ver todas</Link> · <Link href={`/admin/compras/${encodeURIComponent(compra)}`} className="font-semibold underline underline-offset-4">Ir a la compra</Link></p>
      )}

      <div className="mt-4">
        {tab === "crear-excel" ? (
          <AdminSinglesExcel prompt={CHATGPT_PROMPT} />
        ) : tab === "crear-fotos" ? (
          <AdminSinglesFromPhotos aiConfigured={ai.configured} />
        ) : tab === "crear-compras" ? (
          fromPurchase ? (
            <>
              <h2 className="text-lg font-semibold">Compra #{fromPurchase.purchase.number} · {fromPurchase.purchase.supplier}</h2>
              {fromPurchase.warnings.map((w) => <p key={w} className="mt-1 rounded-md bg-amber-100 px-3 py-2 text-sm">{w}</p>)}
              <div className="mt-2"><AdminSinglesFromPurchase purchaseId={fromPurchase.purchase.id} items={fromPurchase.items} aiConfigured={ai.configured} /></div>
            </>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2" data-testid="singles-compras">
              {purchases.length === 0 && <li className="rounded-xl border border-dashed border-ink/40 p-6 text-center text-ink/70">No hay compras registradas.</li>}
              {purchases.map((p) => (
                <li key={p.id}>
                  <Link href={`/admin/singles?vista=crear-compras&compra=${encodeURIComponent(p.id)}`} className="flex min-h-14 items-center justify-between gap-2 rounded-xl border border-ink/15 bg-white px-4 py-3 hover:border-emerald">
                    <span className="min-w-0"><b>#{p.number}</b> · <span className="truncate">{p.reference || p.supplier}</span></span>
                    <span className="shrink-0 text-xs text-ink/60">{p.singles ? `${p.singles} cartas creadas` : "Sin cartas"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )
        ) : (
          <AdminSinglesSheet rows={sheet.rows} aiConfigured={ai.configured} aiSimulated={ai.simulated} />
        )}
      </div>
    </div>
  );
}
