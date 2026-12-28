import type { RawParams } from "@/features/catalog/query";
import { Catalogo, metadata } from "../catalogo";

export { metadata };
/** /sellados con filtros o búsqueda: hay demasiadas combinaciones para guardarlas, se arma en cada pedido. */
export const dynamic = "force-dynamic";

export default async function SelladosFiltrados({ searchParams }: { searchParams: Promise<RawParams> }) {
  return <Catalogo raw={await searchParams} />;
}
