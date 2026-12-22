import type { Metadata } from "next";
import { cookies } from "next/headers";
import { after } from "next/server";
import { notFound, redirect } from "next/navigation";
import { ConsultaDetail } from "@/components/consulta-detail";
import { OrderTracking } from "@/components/order-tracking";
import { getWhatsappNumber } from "@/features/inquiries/config";
import { customerOrderView, stockTransferPhase } from "@/features/pedidos/service";
import { flushQuietly } from "@/features/avisos/outbox";
import { settleWalletOrder } from "@/features/pedidos/pago-mercadopago";
import { getDb } from "@/db/client";
import { getInquiryFor, hashToken } from "@/features/inquiries/service";
import { SESSION_COOKIE } from "@/server/http";
import { getUser } from "@/server/session";

export const metadata: Metadata = { title: "Tu consulta", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function ConsultaPage({ params, searchParams }: { params: Promise<{ ref: string }>; searchParams: Promise<{ abrir?: string; mp?: string }> }) {
  const { ref } = await params;
  const { abrir, mp } = await searchParams;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = await getUser();
  // Solo quien la preparó (la sesión de invitado o la cuenta) puede verla: la referencia sola no da acceso.
  const inquiry = await getInquiryFor(getDb(), ref, {
    sessionTokenHash: token && /^[A-Za-z0-9_-]{20,64}$/.test(token) ? hashToken(token) : undefined,
    userId: user?.id,
  });
  if (!inquiry) notFound();
  const back = mp === "regreso" || mp === "fallo" ? mp : undefined;
  let view = await customerOrderView(getDb(), ref);
  // Volvió de Mercado Pago: se comprueba el pago en su API sin esperar el aviso (idempotente). El parámetro de la dirección no prueba nada.
  if (back && (stockTransferPhase(view) ?? "pagado") !== "pagado") {
    await settleWalletOrder(getDb(), ref);
    view = await customerOrderView(getDb(), ref);
    if (view?.payments.length) after(() => flushQuietly(getDb()));
  }
  if (view?.preorder && user) redirect(`/cuenta/consultas/${ref}`);
  const payFirst = stockTransferPhase(view);

  return (
    <ConsultaDetail
      tracking={view ? <OrderTracking walletReturn={back} view={view} whatsappNumber={await getWhatsappNumber()} /> : null}
      inquiry={inquiry}
      payFirst={payFirst}
      walletReturn={back}
      paidWithWallet={Boolean(view?.payments.some((p) => p.method === "mercadopago"))}
      // Con transferencia de stock propio, primero se ven el importe, el alias y la carga del comprobante: el chat no se abre solo (el botón sigue a mano).
      autoOpen={abrir === "1" && !payFirst}
      links={[
        { href: "/carrito", label: "← Volver al carrito (se conserva)" },
        { href: "/sellados", label: "Seguir explorando" },
        ...(user ? [{ href: "/cuenta/consultas", label: "Mis consultas" }] : []),
      ]}
    />
  );
}
