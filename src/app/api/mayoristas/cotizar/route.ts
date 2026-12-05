import { errorJson } from "@/server/http";

export function POST() {
  return errorJson(410, "unavailable", "Los pedidos mayoristas se hacen desde el catálogo directo y se envían por WhatsApp.");
}
