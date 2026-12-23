import type { Metadata } from "next";
import Link from "next/link";
import { CampaignActions } from "@/components/marketing/campaign-actions";
import { getDb } from "@/db/client";
import { listCampaigns } from "@/features/marketing/campanas";
import { templateInfo, isTemplateId } from "@/features/marketing/plantillas";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Campañas de historias" };

const when = (ms: number) => new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(ms));

export default async function CampanasPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin("/admin/marketing/campanas");
  const sp = await searchParams;
  const archived = sp.ver === "archivadas";
  const all = await listCampaigns(getDb(), 300);
  const list = all.filter((c) => (archived ? c.status === "archivada" : c.status !== "archivada"));
  return (
    <div className="mx-auto max-w-[1680px] px-4 py-8 sm:px-8">
      <p className="eyebrow text-emerald">Marketing y contenido</p>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold sm:text-3xl">Campañas guardadas</h1>
        <Link href="/admin/marketing/historias" prefetch={false} className="inline-flex min-h-11 items-center rounded-lg bg-emerald px-4 text-sm font-semibold text-paper">Nueva campaña</Link>
      </div>
      <p className="mt-2 text-sm"><Link href={archived ? "/admin/marketing/campanas" : "/admin/marketing/campanas?ver=archivadas"} className="underline underline-offset-4">{archived ? "Ver borradores" : `Ver archivadas (${all.filter((c) => c.status === "archivada").length})`}</Link></p>
      {list.length ? (
        <ul className="mt-5 space-y-3" data-testid="lista-campanas">
          {list.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink/15 bg-white p-4">
              <div className="min-w-0">
                <Link href={`/admin/marketing/historias?campana=${c.id}`} prefetch={false} className="font-semibold text-emerald underline-offset-4 hover:underline">{c.name}</Link>
                <p className="mt-1 text-sm text-ink/75">{c.stories.length} historias · {c.items.length} productos · {c.template === "campana" ? "Campaña automática" : isTemplateId(c.template) ? templateInfo(c.template).name : c.template}</p>
                <p className="mt-0.5 text-xs text-ink/60">Actualizada {when(c.updatedAt)} por {c.updatedByEmail}{c.duplicatedFrom ? " · copia de otra campaña" : ""}</p>
              </div>
              <CampaignActions id={c.id} archived={c.status === "archivada"} />
            </li>
          ))}
        </ul>
      ) : <p className="mt-6 rounded-xl border border-dashed border-ink/30 bg-white p-6 text-sm text-ink/75">{archived ? "No hay campañas archivadas." : "Todavía no guardaste campañas. Generá historias y tocá «Guardar borrador»."}</p>}
    </div>
  );
}
