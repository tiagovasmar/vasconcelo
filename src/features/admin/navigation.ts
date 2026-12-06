import type { AdminIconName } from "@/components/admin-icon";

export const adminSections: ReadonlyArray<{ label: string; icon: AdminIconName; description: string; links: ReadonlyArray<readonly [string, string]> }> = [
  { label: "Inicio", icon: "home", description: "Pendientes del día y resumen de la tienda.", links: [["", "Inicio"]] },
  { label: "Ventas", icon: "sales", description: "Todas las ventas por mayor y por menor, lo que falta cobrar y la carga de ventas.", links: [["ventas/todas", "Todas las ventas"], ["ventas", "Registrar venta"]] },
  { label: "Productos", icon: "products", description: "Catálogo, precios, stock, compras e importaciones.", links: [["productos", "Precios y stock"], ["compras", "Compras e importaciones"], ["proveedores", "Proveedores"], ["reposicion", "Reposición"], ["ventas/movimientos", "Movimientos de stock"], ["historial", "Historial de cambios"]] },
  { label: "Mayorista", icon: "wholesale", description: "Pedidos mayoristas, solicitudes de acceso y lista de precios.", links: [["pedidos?tipo=mayorista", "Pedidos mayoristas"], ["pedidos?tipo=mayorista&saldo=pendientes", "Pedidos mayoristas pendientes"], ["mayoristas/solicitud-de-pedido", "Solicitud de pedido"], ["pedidos/nuevo-mayorista", "Nuevo pedido"], ["mayoristas", "Configuración mayorista"], ["precios-mayoristas", "Precios mayoristas"]] },
  { label: "Contabilidad", icon: "accounting", description: "Registro de ventas, entregas agendadas, gastos, costos y resultados.", links: [["contabilidad", "Resumen y gastos"], ["contabilidad/movimientos", "Movimientos y CSV"], ["contabilidad/tarjetas", "Conciliación de tarjeta"], ["costos", "Ganancias y comisiones"], ["costos-productos", "Costos por producto"]] },
  { label: "Configuración", icon: "settings", description: "Datos de la tienda, cotizaciones, avisos y publicidad.", links: [["tienda", "Configuración de la tienda"], ["cotizacion", "Cotizaciones"], ["avisos", "Avisos"], ["meta", "Meta Ads"], ["notificaciones", "Notificaciones"]] },
  { label: "Clientes", icon: "customers", description: "Perfiles, historial de compras, pedidos y saldos a favor.", links: [["clientes", "Perfiles e historial"]] },
  { label: "Facturación", icon: "receipt", description: "Resumen de importes, cobros, señas y saldos pendientes.", links: [["facturacion", "Resumen y cobros"], ["facturacion#comprobantes", "Comprobantes"], ["pedidos", "Pedidos y entregas"], ["consultas", "Consultas y reservas"]] },
  { label: "Promociones", icon: "promotions", description: "Cupones, descuentos automáticos, combinaciones, vigencia y límites de uso.", links: [["promociones", "Configurar promociones"]] },
];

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
