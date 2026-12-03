import "server-only";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { hashToken, newSessionToken } from "@/features/inquiries/service";
import { SESSION_COOKIE } from "@/server/http";

/**
 * Sesión de INVITADO de la landing mayorista: la misma cookie httpOnly que usa el carrito (`consulta_sid`). Su hash queda en la consulta y es lo que,
 * junto con el enlace privado firmado, autoriza a ver el seguimiento, los pagos y los comprobantes. El valor nunca viaja en el cuerpo ni en la URL.
 */
export async function guestSession() {
  const existing = (await cookies()).get(SESSION_COOKIE)?.value;
  const valid = Boolean(existing && /^[A-Za-z0-9_-]{20,64}$/.test(existing));
  const token = valid ? existing! : newSessionToken();
  return {
    sessionTokenHash: hashToken(token),
    attach(res: NextResponse) {
      res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 90 });
      return res;
    },
  };
}
