import { Listado, metadata, type SinglesParams } from "../listado";

export { metadata };
/** /singles con filtros: se arma en cada pedido. */
export const dynamic = "force-dynamic";

export default async function SinglesFiltrados({ searchParams }: { searchParams: Promise<SinglesParams> }) {
  return <Listado sp={await searchParams} />;
}
