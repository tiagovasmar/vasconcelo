import type { Metadata } from "next";
import { TemplateGallery } from "@/components/marketing/template-gallery";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Plantillas de historias" };

export default async function PlantillasPage() {
  await requireAdmin("/admin/marketing/plantillas");
  return (
    <div className="mx-auto max-w-[1680px] px-4 py-8 sm:px-8">
      <p className="eyebrow text-emerald">Marketing y contenido</p>
      <h1 className="mt-2 text-2xl font-semibold sm:text-3xl">Plantillas</h1>
      <p className="mt-2 max-w-3xl text-sm text-ink/75">Ejemplos con datos FICTICIOS (placas dibujadas con la palabra DEMO y precios de muestra). Las líneas punteadas marcan dónde va un sticker real de Instagram (encuesta, pregunta o enlace) y no se exportan.</p>
      <div className="mt-6"><TemplateGallery /></div>
    </div>
  );
}
