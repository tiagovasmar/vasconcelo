import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { listExports } from "@/features/marketing/campanas";
import { isTemplateId, templateInfo } from "@/features/marketing/plantillas";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Historial de diseños" };

const when = (ms: number) => new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(ms));
const KIND = { zip: "ZIP", png: "PNG", compartir: "Compartido" } as Record<string, string>;

export default async function HistorialPage() {
  await requireAdmin("/admin/marketing/historial");
  const rows = await listExports(getDb(), 200);
  return (
    <div className="mx-auto max-w-[1680px] px-4 py-8 sm:px-8">
      <p className="eyebrow text-emerald">Marketing y contenido</p>
      <h1 className="mt-2 text-2xl font-semibold sm:text-3xl">Historial de diseños</h1>
      <p className="mt-2 max-w-2xl text-sm text-ink/75">Cada descarga o «compartir» queda anotada (sin la imagen). «Borrador» = salió con marca de agua por fotos sin permiso de uso.</p>
      {rows.length ? (
        <div className="mt-5 overflow-x-auto rounded-xl border border-ink/15 bg-white">
          <table className="w-full min-w-[720px] text-left text-sm" data-testid="historial-disenos">
            <thead className="bg-paper text-xs uppercase tracking-wide text-ink/70"><tr><th className="p-3">Fecha</th><th className="p-3">Campaña</th><th className="p-3">Archivos</th><th className="p-3">Plantillas</th><th className="p-3">Productos</th><th className="p-3">Tipo</th></tr></thead>
            <tbody>
              {rows.map(({ e, campaignName }) => {
                const files = e.fileNames as string[];
                const templates = [...new Set(e.templates as string[])].map((t) => (isTemplateId(t) ? templateInfo(t).name : t));
                return (
                  <tr key={e.id} className="border-t border-ink/10 align-top">
                    <td className="p-3 whitespace-nowrap">{when(e.createdAt)}<span className="block text-xs text-ink/60">{e.actorEmail}</span></td>
                    <td className="p-3">{e.campaignId && campaignName ? <Link href={`/admin/marketing/historias?campana=${e.campaignId}`} prefetch={false} className="underline underline-offset-4">{campaignName}</Link> : <span className="text-ink/60">Sin guardar</span>}</td>
                    <td className="p-3"><span className="font-semibold">{files.length}</span><span className="block max-w-[16rem] truncate font-mono text-xs text-ink/60" title={files.join(", ")}>{files.slice(0, 3).join(", ")}{files.length > 3 ? "…" : ""}</span></td>
                    <td className="p-3 text-xs">{templates.join(", ")}</td>
                    <td className="p-3">{(e.itemIds as string[]).length}</td>
                    <td className="p-3">{KIND[e.kind] ?? e.kind}{e.final ? "" : <span className="ml-1 rounded bg-vermilion/15 px-1.5 text-xs font-semibold text-vermilion">Borrador</span>}{e.visualPriceEdits ? <span className="ml-1 rounded bg-gold/30 px-1.5 text-xs font-semibold">Precio visual</span> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <p className="mt-6 rounded-xl border border-dashed border-ink/30 bg-white p-6 text-sm text-ink/75">Todavía no se descargaron historias.</p>}
    </div>
  );
}
