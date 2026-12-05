import { errorJson } from "@/server/http";

export function POST() {
  return errorJson(410, "unavailable", "Los pedidos mayoristas se hacen desde el catálogo directo y se envían por WhatsApp.");
}

export function GET() {
  return errorJson(410, "unavailable", "El acceso con cuenta mayorista está deshabilitado.");
}
