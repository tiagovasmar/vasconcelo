import { getDb } from "@/db/client";
import { editReservation } from "@/features/sales/service";
import { adminAction } from "@/server/admin-api";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return adminAction(req, "editar-reserva", ({body,user}) => editReservation(getDb(), id, body, user));
}
