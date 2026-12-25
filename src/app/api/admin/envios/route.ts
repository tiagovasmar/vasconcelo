import { carrierStatus } from "@/features/importaciones/carrier-status";
import { setDispatchHidden } from "@/features/importaciones/dispatch-visibility";
import { addPurchasesToShipment, receiveGroupedDispatch, receiveShipment } from "@/features/importaciones/service";
import { saveNextLeg } from "@/features/importaciones/miami-next";
import { closeCountIfReviewed, confirmArrival, correctDispatch, receiveAfterTaxes } from "@/features/importaciones/ingreso-stock";
import { getDb } from "@/db/client";
import { addLinesToShipment, createDispatchFromLines, receiveDispatchLines, setTransitParcel } from "@/features/importaciones/dispatch-lines";
import { flushQuietly } from "@/features/avisos/outbox";
import { createShipment, createWholesaleDispatch, removeShipmentItem, scheduleShipmentStock, setShipmentItem, updateShipmentCosts, updateShipmentCustomsPayment, updateShipmentMetadata, updateShipmentStatus } from "@/features/pedidos/envios";
import { SaleError } from "@/features/sales/errors";
import { adminAction } from "@/server/admin-api";

export const runtime = "nodejs";

/** Envíos internacionales agrupados: crear, sumar o quitar artículos de varios pedidos y avanzar el estado con la fecha real. */
export async function POST(req: Request) {
  return adminAction(req, "envios", async ({ user, body }) => {
    const b = (body ?? {}) as Record<string, unknown>;
    const db = getDb();
    if (b.action === "carrier_status") return carrierStatus(db, String(b.shipmentId ?? ""), user.email);
    if (b.action === "visibility") return setDispatchHidden(db, String(b.shipmentId ?? ""), b.hidden, user.email);
    if (b.action === "availability") return scheduleShipmentStock(db, String(b.shipmentId ?? ""), b);
    const actor = { id: user.id, email: user.email };
    const out = await (async (): Promise<unknown> => {
      switch (b.action) {
        // Impuestos pagados = la mercadería ya está: con la casilla marcada, pasa al stock en el mismo paso.
        case "costs": case "customs_payment": {
          const shipmentId = String(b.shipmentId ?? "");
          const saved = b.action === "costs" ? await updateShipmentCosts(db, shipmentId, b, Date.now(), user.email) : await updateShipmentCustomsPayment(db, shipmentId, b);
          return b.action === "customs_payment" && !b.customsPaidAt ? saved : { ...saved, ...await receiveAfterTaxes(db, shipmentId, b, actor) };
        }
        case "confirm_arrival": return confirmArrival(db, b, actor);
        case "correct_dispatch": return correctDispatch(db, b, actor);
        case "receive_all": return receiveShipment(db, String(b.shipmentId ?? ""), actor);
        case "receive_group": return receiveGroupedDispatch(db, b, actor);
        case "create": return createShipment(db, b, actor);
        case "wholesale_dispatch": return createWholesaleDispatch(db, b, actor);
        case "create_dispatch": return db.transaction(async (tx) => {
          const dispatch = await createShipment(tx, b, actor);
          if (dispatch.replayed) return dispatch;
          const added = await addPurchasesToShipment(tx, { shipmentId: dispatch.id, purchaseIds: b.purchaseIds });
          if (!added.quantity) throw new SaleError(409, "order_rule", "Las compras seleccionadas ya están en otro despacho.");
          return dispatch;
        });
        case "purchases": return addPurchasesToShipment(db, b);
        case "create_dispatch_lines": return createDispatchFromLines(db, b, actor);
        case "lines": return addLinesToShipment(db, b, actor);
        case "miami_next": return saveNextLeg(db, b, actor);
        case "transit_parcel": return setTransitParcel(db, b);
        case "receive_lines": return receiveDispatchLines(db, b, actor);
        case "item": return setShipmentItem(db, String(b.shipmentId ?? ""), { lineId: Number(b.lineId), quantity: b.quantity });
        case "remove_item": return removeShipmentItem(db, String(b.shipmentId ?? ""), Number(b.lineId));
        case "metadata": return updateShipmentMetadata(db, String(b.shipmentId ?? ""), b);
        case "status": return updateShipmentStatus(db, String(b.shipmentId ?? ""), b, actor);
        default: throw new SaleError(400, "invalid_input", "Acción desconocida.");
      }
    })();
    if (b.action === "receive_group" || b.action === "receive_all" || b.action === "receive_lines") await closeCountIfReviewed(db, String(b.shipmentId ?? ""));
    await flushQuietly(db);
    return out;
  });
}
