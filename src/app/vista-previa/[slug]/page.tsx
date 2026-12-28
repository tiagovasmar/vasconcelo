import type { Metadata } from "next";
import { Ficha, metadataFicha } from "@/app/productos/[slug]/ficha";

/** /productos/…?preview=1 (ver `rewrites` en next.config.ts): el dueño ve una ficha sin publicar. Para el resto es la misma ficha pública o un 404. */
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { ...(await metadataFicha((await params).slug)), robots: { index: false, follow: false } };
}

export default async function VistaPrevia({ params }: Props) {
  return <Ficha slug={(await params).slug} allowPreview />;
}
