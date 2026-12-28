import { draftMode } from "next/headers";
import { getDb } from "@/db/client";
import { discardStoreContentDraft, PREVIEW_COOKIE, saveStoreContent, saveStoreContentDraft } from "@/features/admin/storefront-content";
import { SaleError } from "@/features/sales/errors";
import { adminAction } from "@/server/admin-api";

const cookie = (on: boolean) => `${PREVIEW_COOKIE}=${on ? "1" : ""}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${on ? 3600 : 0}${process.env.NODE_ENV === "production" && !process.env.ENTORNO_LOCAL ? "; Secure" : ""}`;

/** Publicar el contenido editable de la tienda (textos, banners, destacados, contacto, preguntas). */
export function PUT(req: Request) {
  return adminAction(req, "tienda-contenido", async ({ body, user }) => saveStoreContent(getDb(), body, user.email), { limit: 30, bodyLimit: 64_000 });
}

/** Borrador privado + vista previa (cookie solo para el administrador) o descartar el borrador. */
export async function POST(req: Request) {
  let preview: boolean | null = null;
  const res = await adminAction(req, "tienda-contenido", async ({ body, user }) => {
    const b = (body ?? {}) as { action?: string; content?: unknown };
    if (b.action === "preview") { preview = true; return saveStoreContentDraft(getDb(), b.content, user.email); }
    if (b.action === "discard") { preview = false; return discardStoreContentDraft(getDb()); }
    throw new SaleError(400, "invalid_input", "Acción desconocida.");
  }, { limit: 60, bodyLimit: 64_000 });
  if (res.ok && preview !== null) {
    const draft = await draftMode();
    if (preview) draft.enable(); else draft.disable();
    res.headers.append("Set-Cookie", cookie(preview));
  }
  return res;
}
