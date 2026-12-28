import { Listado, metadata } from "./listado";

export { metadata };
/** Página guardada ya armada: se rehace al cambiar algo en el panel, con cada venta y con el dólar del día (src/server/paginas.ts). 24 h es el tope de seguridad. */
export const revalidate = 86400;

export default function Singles() {
  return <Listado sp={{}} />;
}
