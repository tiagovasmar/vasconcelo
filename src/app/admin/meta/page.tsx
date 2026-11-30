import { AdminMetaSettings } from "@/components/admin-meta-settings";
import { getDb } from "@/db/client";
import { readMetaConfig } from "@/features/meta/config";
import { listMetaConversions } from "@/features/meta/server";
import { when } from "@/features/consultas/ui";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
const statuses: Record<string, string> = { pending: "Pendiente", failed: "Reintento pendiente", sent: "Recibido por Meta", skipped: "No enviado" };
export default async function MetaSettingsPage() {
  await requireAdmin("/admin/meta");
  const db = getDb();
  const [{ config, version }, events] = await Promise.all([readMetaConfig(db), listMetaConversions(db)]);
  return <div className="mx-auto max-w-[1080px] px-4 py-6 sm:px-6">
    <p className="eyebrow text-emerald">Configuración</p><h1 className="mt-2 text-3xl font-semibold">Meta Ads y píxel</h1>
    <p className="mt-2 text-sm">Estado: <b>{config.enabled ? "Activado para visitantes que acepten publicidad" : "Desactivado"}</b>. La recepción de datos se verifica en el Administrador de eventos de Meta.</p>
    <AdminMetaSettings initial={config} version={version} capiReady={Boolean(process.env.META_CONVERSIONS_ACCESS_TOKEN?.trim())} />
    <section className="mt-5 rounded-xl border border-ink/20 bg-white p-4"><h2 className="font-semibold">Cómo conectarlo</h2><ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
      <li>En el Administrador de eventos de Meta, creá o seleccioná un conjunto de datos para la web y elegí la instalación manual del píxel.</li>
      <li>Copiá su ID numérico, pegalo arriba, activá la medición y guardá. No pegues el bloque de código completo ni un token en este campo.</li>
      <li>En «Probar eventos» de Meta abrí la tienda, aceptá las cookies de publicidad y probá visitar un producto, agregar al carrito y generar una consulta.</li>
      <li>Para conectar ventas confirmadas, agregá el token a <code>META_CONVERSIONS_ACCESS_TOKEN</code> en las variables privadas del servidor. El código opcional de pruebas usa <code>META_TEST_EVENT_CODE</code>; retiralo al terminar la prueba.</li>
    </ol></section>
    <section className="mt-5 rounded-xl border border-ink/20 bg-white p-4"><h2 className="font-semibold">Qué se mide</h2><p className="mt-2 text-sm">Visitas, búsquedas de productos, productos vistos, agregados al carrito, inicio del pedido, consultas generadas y clics públicos a WhatsApp. Compra se informa desde el servidor al completar el cobro o registrar una venta vinculada, con el total y la moneda reales.</p><p className="mt-2 text-sm text-ink/75">No se envían nombres, correos, teléfonos, notas internas ni datos de tarjetas. La medición puede verse limitada por bloqueadores o por la elección del visitante. Los reintentos de Meta solo admiten eventos recientes.</p></section>
    <section className="mt-5 rounded-xl border border-ink/20 bg-white p-4"><h2 className="font-semibold">Últimas conversiones del servidor</h2>
      {!events.length ? <p className="mt-2 text-sm">Todavía no hay compras atribuidas. No se envían operaciones anteriores a la conexión del píxel.</p> : <ul className="mt-3 divide-y divide-ink/10">{events.map((e) => <li key={e.eventId} className="py-3 text-sm"><p className="font-semibold">{e.inquiryId} · {new Intl.NumberFormat("es-AR", { style: "currency", currency: e.currency }).format(e.valueMinor / 100)} · {statuses[e.status] ?? e.status}</p><p>{when(e.occurredAt)} · Intentos: {e.attempts}{e.sentAt ? ` · Recibido: ${when(e.sentAt)}` : ""}</p>{e.lastError && <p className="text-ink/75">{e.lastError}</p>}</li>)}</ul>}
    </section>
  </div>;
}
