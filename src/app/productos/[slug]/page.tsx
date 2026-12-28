import type { Metadata } from "next";
import { Ficha, metadataFicha } from "./ficha";

/** Página guardada ya armada: se rehace al cambiar algo en el panel, con cada venta y con el dólar del día (src/server/paginas.ts). 24 h es el tope de seguridad. */
export const revalidate = 86400;
/** Ninguna ficha se arma al compilar: cada una se guarda con su primera visita. */
export const generateStaticParams = () => [];

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFicha((await params).slug);
}

export default async function ProductPage({ params }: Props) {
  return <Ficha slug={(await params).slug} />;
}
