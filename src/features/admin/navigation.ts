import type { AdminIconName } from "@/components/admin-icon";

export const adminSections: ReadonlyArray<{ label: string; icon: AdminIconName; description: string; links: ReadonlyArray<readonly [string, string]> }> = [
  { label: "Inicio", icon: "home", description: "Pendientes del día y resumen de la tienda.", links: [["", "Inicio"], ["kpis", "Cómo va el negocio"]] },
  { label: "Ventas", icon: "sales", description: "Todas las ventas por mayor y por menor, lo que falta cobrar, la carga de ventas y las consultas.", links: [["ventas/todas", "Todas las ventas"], ["ventas", "Registrar venta"], ["ventas/presupuesto", "Presupuesto rápido"], ["consultas", "Consultas y reservas"]] },
  { label: "Mayorista", icon: "wholesale", description: "Pedidos mayoristas, solicitudes, nuevo pedido, lista de compra, precios y configuración.", links: [["pedidos?tipo=mayorista", "Pedidos"], ["mayoristas/solicitud-de-pedido", "Solicitudes"], ["pedidos/nuevo-mayorista", "Nuevo pedido"], ["mayoristas/lista-de-compra", "Armar lista"], ["precios-mayoristas", "Precios"], ["mayoristas", "Configuración"]] },
  { label: "Compras", icon: "truck", description: "Compras, despachos a Miami y a Argentina, proveedores y reposición.", links: [["compras", "Compras"], ["compras?vista=stock", "Stock propio"], ["compras?vista=miami", "Despacho a Miami"], ["compras?vista=despachos", "Despacho a Argentina"], ["proveedores", "Proveedores"], ["reposicion", "Reposición"]] },
  { label: "Productos", icon: "products", description: "Catálogo, precios, costos, stock, movimientos e historial de cambios.", links: [["productos", "Precios y stock"], ["productos/en-camino", "Stock en camino"], ["productos/costos", "Costos"], ["productos/inversion", "En qué invertir"], ["productos/rentabilidad", "Precios y rentabilidad"], ["productos/control", "Control físico"], ["singles", "Singles"], ["ventas/movimientos", "Movimientos"], ["historial", "Historial"]] },
  { label: "Clientes", icon: "customers", description: "Perfiles, historial de compras, pedidos, deudas y saldos a favor.", links: [["clientes", "Clientes"]] },
  { label: "Cobros", icon: "receipt", description: "Resumen de importes, cobros, señas, saldos pendientes y comprobantes.", links: [["facturacion", "Resumen y cobros"], ["facturacion#comprobantes", "Comprobantes"]] },
  { label: "Contabilidad", icon: "accounting", description: "Gastos, movimientos, tarjeta, ganancias y costos por producto.", links: [["contabilidad", "Resumen y gastos"], ["contabilidad/movimientos", "Movimientos"], ["contabilidad/tarjetas", "Tarjeta"], ["costos", "Ganancias"], ["costos-productos", "Costos por producto"]] },
  { label: "Promociones", icon: "promotions", description: "Cupones, descuentos automáticos, combinaciones, vigencia y límites de uso.", links: [["promociones", "Promociones"]] },
  // Marketing y contenido (A4, 12/2026): generador de historias de Instagram con plantillas, campañas guardadas e historial de descargas.
  { label: "Marketing", icon: "marketing", description: "Historias de Instagram con fotos, nombres y precios del catálogo, plantillas, campañas guardadas e historial.", links: [["marketing/historias", "Generar historias"], ["marketing/metricas", "Métricas de la tienda"], ["marketing/asistente", "Asistente de la tienda"], ["marketing/plantillas", "Plantillas"], ["marketing/campanas", "Campañas guardadas"], ["marketing/historial", "Historial de diseños"]] },
  { label: "Configuración", icon: "settings", description: "Datos de la tienda, cotizaciones, avisos, Meta y notificaciones.", links: [["tienda", "Tienda"], ["cotizacion", "Cotizaciones"], ["avisos", "Avisos"], ["meta", "Meta"], ["notificaciones", "Notificaciones"]] },
];

/** Secciones que abren un grupo nuevo en el menú de la compu (línea separadora arriba). */
export const adminGroupStarts: ReadonlySet<string> = new Set(["Ventas", "Compras", "Clientes", "Promociones"]);

export const adminHref = (path: string) => path ? `/admin/${path}` : "/admin";

/** La ruta más específica gana: movimientos de stock y nuevo mayorista tienen sección propia. */
export function activeAdminLink(pathname: string, params: Pick<URLSearchParams, "get">) {
  const path = pathname.replace(/^\/admin\/?/, "").replace(/\/$/, "");
  return adminSections.flatMap((section) => section.links.map((link) => ({ section, link })))
    .filter(({ link: [destination] }) => {
      const [route, query] = destination.split("?");
      if (route ? path !== route && !path.startsWith(`${route}/`) : path !== "") return false;
      return !query || [...new URLSearchParams(query)].every(([key, value]) => params.get(key) === value);
    }).sort((a, b) => b.link[0].length - a.link[0].length)[0];
}
