"use client";

import { enabled, metric } from "@/features/metricas/client";
import Link from "next/link";
import { META_CHANGE, metaCartData, trackMeta } from "@/features/meta/client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { cartActions, useCart, type DeliveryDraft } from "@/features/cart/store";
import { pricingFor, useCartValidation, type ServerLine } from "@/features/cart/validation";
import { CONTACT_NAME_MESSAGE, isFullName, normalizeName, PHONE_REQUIRED_MESSAGE, provinces, validateDelivery } from "@/features/inquiries/delivery";
import { DEFAULT_SHIPPING_RATES, quoteShipping, type ShippingRates } from "@/features/inquiries/envio";
import { buildMessage } from "@/features/inquiries/message";
import { paymentMethods, PAY_ON_DELIVERY_NOTICE, PICKUP_ADDRESS, PICKUP_NOTICE } from "@/content/checkout-options";
import { encargo as politicaEncargo } from "@/content/politicas";
import { ENCARGO_EXPLICACION } from "@/features/politicas/encargos";
import { LanguageBadge } from "./language-badge";
import { kindLabel, wideKinds } from "@/content/labels";
import { formatARS } from "@/lib/format";
import { formatRate } from "@/features/fx/convert";
import { BoxArt, PackArt } from "./art-reserva";
import { SafeImage } from "./safe-image";
import { failureMessage, failureOf, failureOfStatus, requestJson } from "@/lib/request";
import { toneBg } from "./tones";
import { useAccount } from "./account-provider";

const field = "h-12 w-full border border-ink/40 bg-white px-3 text-base sm:text-sm aria-[invalid=true]:border-vermilion aria-[invalid=true]:bg-vermilion/5";
const label = "mb-1 block text-[.7rem] font-bold uppercase tracking-[.14em] text-ink/70";
const money = (m: number) => formatARS(m);
/** Plazo máximo para preparar la consulta (escribe en la base: más holgado que las lecturas). */
const SUBMIT_TIMEOUT_MS = 20_000;

/** Ilustración de reserva del producto (sin foto, o si la foto no se pudo descargar). */
function Reserva({ line }: { line: ServerLine }) {
  const p = line.product!;
  const wide = wideKinds.includes(p.kind);
  const text = kindLabel[p.kind].toUpperCase();
  return wide ? <BoxArt tone={p.fallbackTone} label={text} className="w-[88%]" /> : <PackArt tone={p.fallbackTone} label={text} className="h-[88%] w-auto" />;
}

function Thumb({ line }: { line: ServerLine }) {
  const p = line.product;
  if (!p) return <div className="h-full w-full bg-ink/10" />;
  if (p.imageSrc) return <SafeImage src={p.imageSrc} alt={p.imageAlt} width={160} height={160} className="h-full w-full object-contain" fallback={<Reserva line={line} />} />;
  return <Reserva line={line} />;
}

function deliveryPayload({ method, province, ...home }: DeliveryDraft) {
  if (method === "correo") return { method, province, ...home };
  if (method === "moto") return { method, ...home };
  return { method };
}

/** Logo oficial de Mercado Pago, sin modificar. Solo va sobre blanco o sobre el amarillo de la marca. */
function WalletLogo({ className = "" }: { className?: string }) {
  // El archivo oficial trae mucho margen: se recorta la vista, no el dibujo.
  return <span className={`relative block shrink-0 overflow-hidden ${className}`} style={{ aspectRatio: "787.35 / 198.77" }}>
    {/* eslint-disable-next-line @next/next/no-img-element -- SVG estático de marca */}
    <img src="/images/pagos/mercado-pago.svg" alt="Mercado Pago" className="absolute max-w-none" style={{ width: "133.21%", left: "-16.6%", top: "-56.95%" }} />
  </span>;
}

/** Textos informativos editables desde /admin/tienda. No cambian precios, descuentos ni stock. */
export type CartInfoTexts = { pickupNotice: string; payOnDelivery: string };
const defaultInfo: CartInfoTexts = { pickupNotice: PICKUP_NOTICE, payOnDelivery: PAY_ON_DELIVERY_NOTICE };

export function CartView({ walletEnabled = false, shippingRates = DEFAULT_SHIPPING_RATES, whatsappConfigured, info = defaultInfo }: { walletEnabled?: boolean; /** Costo aproximado del correo por zona. */ shippingRates?: ShippingRates; whatsappConfigured: boolean; info?: CartInfoTexts }) {
  const cart = useCart();
  const { user } = useAccount();
  const prefilled = useRef(false);
  const router = useRouter();
  // false en el servidor y true en el navegador: evita diferencias de hidratación con el carrito guardado.
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  // Validación compartida con el panel lateral: un solo pedido al servidor por contenido del carrito.
  const validation = useCartValidation(mounted);
  const lines: Record<string, ServerLine> | null = validation.data?.lines ?? null;
  /** Cotización con la que el servidor convirtió los precios USD (null si ningún precio depende del dólar). */
  const fx = validation.data?.fx ?? null;
  const loadError = validation.error;
  const notices = validation.notices;
  const [attempted, setAttempted] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const measured = useRef(new Set<string>());
  useEffect(() => {
    const measure = () => {
      if (!enabled()) return;
      for (const item of cart.items) if (item.mode === "buy" && !measured.current.has(item.productId)) {
        measured.current.add(item.productId);
        metric("checkout", item.productId, item.quantity);
      }
    };
    measure();
    window.addEventListener("vas-metricas-v1",measure);
    return () => window.removeEventListener("vas-metricas-v1",measure);
  }, [cart.items]);
  const checkoutEvent = useRef<string | null>(null);
  useEffect(() => {
    checkoutEvent.current ??= crypto.randomUUID();
    const send = () => { const items = cart.items.filter((i) => i.mode === "buy"); if (items.length) trackMeta("InitiateCheckout", metaCartData(items), checkoutEvent.current!); };
    send(); window.addEventListener(META_CHANGE, send);
    return () => window.removeEventListener(META_CHANGE, send);
  }, [cart.items]);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [submitError, setSubmitError] = useState("");
  const [serverFieldErrors, setServerFieldErrors] = useState<Record<string, string>>({});
  // Barra inferior del celular (resumen + próximo paso): se oculta cuando el resumen ya se ve y mientras se escribe en un campo (teclado abierto).
  const [resumenVisible, setResumenVisible] = useState(false);
  const [escribiendo, setEscribiendo] = useState(false);
  useEffect(() => {
    // La barra también se oculta mientras se ve el botón «Continuar»: si no, al tocarlo podía aparecer la barra justo encima y quedarse con el toque.
    const els = ["resumen-title", "cta-continuar"].map((id) => document.getElementById(id)).filter((e): e is HTMLElement => Boolean(e));
    if (!els.length || typeof IntersectionObserver === "undefined") return;
    const visibles = new Set<Element>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) visibles.add(e.target);
        else visibles.delete(e.target);
      }
      setResumenVisible(visibles.size > 0);
    }, { threshold: 0 });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [mounted, cart.items.length]);
  useEffect(() => {
    const campo = (t: EventTarget | null) => t instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) && !["radio", "checkbox"].includes((t as HTMLInputElement).type);
    // La barra inferior vuelve un instante DESPUÉS de salir del campo: el toque que provocó la salida (p. ej. sobre una opción de entrega cerca del borde de la pantalla)
    // no puede caer sobre una barra que aparece justo en ese momento.
    let espera = 0;
    const on = (e: FocusEvent) => { if (campo(e.target)) { window.clearTimeout(espera); setEscribiendo(true); } };
    const off = () => { window.clearTimeout(espera); espera = window.setTimeout(() => setEscribiendo(false), 400); };
    document.addEventListener("focusin", on);
    document.addEventListener("focusout", off);
    return () => { window.clearTimeout(espera); document.removeEventListener("focusin", on); document.removeEventListener("focusout", off); };
  }, []);

  // Con sesión iniciada, se aprovecha el nombre del perfil (una sola vez) para no volver a escribirlo; igual se puede corregir.
  useEffect(() => {
    if (user && !prefilled.current && !cart.contactName) {
      prefilled.current = true;
      cartActions.setContactName(user.name);
    }
  }, [user, cart.contactName]);

  const view = cart.items.map((item) => ({ item, line: lines?.[item.productId] }));
  const blocking = view.filter(({ line }) => line && line.status !== "ok" && line.status !== "encargo");
  const verifying = !validation.fresh || !lines || view.some(({ line }) => !line);
  const unitOf = (v: (typeof view)[number]) => v.line?.unitPriceMinor ?? v.item.priceMinor;
  // Lo que se compra (con precio) y lo que se consulta por encargo (sin precio ni cotización) van separados.
  const stockView = view.filter((v) => v.item.mode !== "encargo");
  const encargoView = view.filter((v) => v.item.mode === "encargo");
  const mixed = stockView.length > 0 && encargoView.length > 0;
  // Mercado Pago viene elegido de entrada; deja de estarlo solo si la persona toca otro medio.
  const [otherPayment, setOtherPayment] = useState(false);
  const wallet = walletEnabled && !otherPayment && stockView.length > 0 && encargoView.length === 0;
  const payment = wallet ? "transferencia" : cart.payment;
  /** Compra de stock propio por transferencia: se finaliza como en una tienda (total, alias y comprobante); WhatsApp queda solo para dudas. */
  const choosingPayment = !payment && stockView.length > 0 && encargoView.length === 0;
  const storeCheckout = payment === "transferencia" && stockView.length > 0 && encargoView.length === 0;
  const subtotal = stockView.reduce((n, v) => n + (v.line?.status === "unavailable" || v.line?.status === "retired" || v.line?.status === "out_of_stock" || v.line?.status === "pending_commercial" ? 0 : unitOf(v) * v.item.quantity), 0);
  const units = stockView.reduce((n, v) => n + v.item.quantity, 0);
  const encargoUnits = encargoView.reduce((n, v) => n + v.item.quantity, 0);
  // Usamos los importes del servidor cuando corresponden al contenido actual del carrito.
  // El navegador no calcula ningún descuento: el servidor los vuelve a calcular al preparar la consulta y avisa si algo cambió.
  const sp = validation.fresh ? pricingFor(validation.data) : null;
  const comboOff = sp?.comboDiscountMinor ?? 0;
  const totalFinal = sp ? sp.totalMinor : subtotal;
  const promotionOff = sp?.promotionDiscountMinor ?? 0;
  const couponError = validation.fresh ? validation.data?.couponError : null;
  const anyOff = comboOff + promotionOff > 0;
  const pricedOf = (id: string) => sp?.lines.find((l) => l.productId === id);

  const delivery = cart.delivery;
  const quote = delivery.method === "correo" && stockView.length > 0 && encargoView.length === 0 && (provinces as readonly string[]).includes(delivery.province)
    ? quoteShipping(delivery.province as (typeof provinces)[number], shippingRates) : null;
  const shippingMinor = quote?.customerMinor ?? 0;
  const toPay = totalFinal + shippingMinor;
  /** Con retiro no hay envío; con moto o sin elegir sigue «A coordinar». */
  const envioTexto = delivery.method === "retiro" ? "No aplica: retiro" : "A coordinar";
  const needsPhone = delivery.method === "correo" || delivery.method === "moto";
  const parsed = useMemo(() => (delivery.method ? validateDelivery(deliveryPayload(delivery)) : null), [delivery]);
  const errors = useMemo(() => {
    const out: Record<string, string> = {};
    if (!isFullName(cart.contactName)) out.contactName = CONTACT_NAME_MESSAGE;
    if (needsPhone && cart.contactPhone.replace(/\D/g, "").length < 6) out.contactPhone = PHONE_REQUIRED_MESSAGE;
    if (!delivery.method) out.method = "Elegí cómo querés recibirlo.";
    else if (parsed && !parsed.success) for (const i of parsed.error.issues) out[String(i.path[0])] ??= i.message;
    if (!paymentMethods.some((p) => p.id === payment)) out.payment = "Elegí cómo preferís pagar.";
    // Un error del servidor sobre un campo solo se muestra mientras ese campo no cambie (si ya lo corrigió, deja de molestar).
    return { ...out, ...serverFieldErrors };
  }, [cart.contactName, cart.contactPhone, needsPhone, payment, delivery.method, parsed, serverFieldErrors]);
  const show = (k: string) => (attempted || touched[k]) && errors[k];
  const phoneError = serverFieldErrors.contactPhone ?? show("contactPhone");
  const touch = (k: string) => setTouched((t) => ({ ...t, [k]: true }));
  const deliveryOk = Boolean(parsed?.success);
  const formOk = deliveryOk && !errors.contactName && !errors.contactPhone && !errors.payment;

  const preview = (() => {
    if (cart.items.length === 0 || verifying) return "";
    const okLines = view.filter((v) => v.line?.product && v.line.status !== "unavailable");
    // Sin datos de entrega completos se usa un valor provisional solo para armar la vista previa (la línea «Entrega» se reemplaza más abajo); con retiro no hay envío, con cualquier otra modalidad (o sin elegir) sí.
    const method = parsed?.success ? parsed.data : delivery.method === "retiro" ? { method: "retiro" as const } : { method: "moto" as const, street: "", number: "", dni: "", locality: "", postalCode: "" };
    let text = buildMessage({
      reference: "(se asigna al preparar la consulta)", contactName: normalizeName(cart.contactName) || undefined,
      lines: okLines.map((v) => { const pl = pricedOf(v.item.productId); return { quantity: v.item.quantity, title: v.line!.product!.title, language: v.line!.product!.language, sku: v.line!.product!.sku, unitPriceMinor: v.item.mode === "encargo" ? null : unitOf(v), packSize: v.line!.product!.packSize ?? null, comboUnits: pl?.comboUnits ?? 0, comboDiscountMinor: pl?.comboDiscountMinor ?? 0, promotionDiscountMinor: pl?.promotionDiscountMinor ?? 0 }; }),
      subtotalMinor: subtotal, comboDiscountMinor: comboOff, promotionDiscountMinor: promotionOff, promotions: sp?.promotions, shippingMinor, delivery: method, paymentLabel: paymentMethods.find((p) => p.id === payment)?.label ?? "",
    });
    if (!parsed?.success) text = text.replace(/Entrega: .*/, "Entrega: (completá los datos de entrega)");
    if (!payment) text = text.replace(/Método de pago: .*/, "Método de pago: (elegí cómo preferís pagar)");
    return text;
  })();

  const canContinue = cart.items.length > 0 && !verifying && blocking.length === 0 && !loadError && !couponError && !submitting;
  const scrollToError = () => {
    const field = ["contactName", "contactPhone", "dni", "street", "number", "unit", "locality", "province", "postalCode"].find((k) => errors[k] && document.getElementById(k));
    const id = field ?? (errors.method || !deliveryOk ? "entrega" : "pago-title");
    const el = document.getElementById(id);
    el?.scrollIntoView({ block: "center" });
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) el.focus({ preventScroll: true });
  };

  const editDelivery = (key: Exclude<keyof DeliveryDraft, "method">, value: string) => {
    cartActions.setDelivery({ [key]: value });
    setServerFieldErrors(({ [key]: _drop, ...rest }) => { void _drop; return rest; });
  };
  const textField = (key: Exclude<keyof DeliveryDraft, "method" | "province">, title: string, className: string, input: React.InputHTMLAttributes<HTMLInputElement>) => (
    <Field id={key} label={title} className={className} error={show(key) ? errors[key] : undefined}>
      <input id={key} {...input} value={delivery[key]} onChange={(e) => editDelivery(key, e.target.value)} onBlur={() => touch(key)} aria-invalid={Boolean(show(key))} aria-describedby={show(key) ? `err-${key}` : undefined} className={field} />
    </Field>
  );

  const renderLine = ({ item, line }: (typeof view)[number]) => {
    const porEncargo = item.mode === "encargo";
    const pendingPrice = line?.status === "pending_commercial";
    const unit = line?.unitPriceMinor ?? item.priceMinor;
    const bad = line && line.status !== "ok" && line.status !== "encargo";
    return (
      <li key={item.productId} className="py-4" data-testid={`linea-${item.productId}`}>
        <div className="grid grid-cols-[84px_1fr] gap-3 sm:grid-cols-[96px_1fr_auto] sm:gap-4">
          <div className={`flex aspect-square items-center justify-center overflow-hidden ${line?.product ? (line.product.imageSrc ? "bg-white" : toneBg[line.product.fallbackTone]) : "bg-ink/10"}`}>{line ? <Thumb line={line} /> : item.imageSrc ? <SafeImage src={item.imageSrc} alt="" width={160} height={160} className="h-full w-full object-contain" fallback={null} /> : null}</div>
          <div className="min-w-0">
            {line?.product ? (
              <>
                <Link href={`/productos/${line.product.slug}`} className="font-bold leading-tight hover:underline">{line.product.title}</Link>
                {line.product.packSize
                  ? <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-ink/65" data-testid={`pack-${item.productId}`}>{kindLabel[line.product.kind]} · pack de {line.product.packSize} unidades (cada unidad del carrito es un pack) · SKU {line.product.sku}</p>
                  : <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-ink/65"><LanguageBadge language={line.product.language} size="plain" /> · {kindLabel[line.product.kind]} · SKU {line.product.sku}</p>}
              </>
            ) : (
              <>
                <p className="font-bold leading-tight">{line ? "Producto ya no disponible" : item.title ?? "Cargando…"}</p>
                {/* Misma altura que la fila de idioma y SKU que aparece al validar: así nada se mueve cuando llega la respuesta. */}
                <p className="mt-0.5 min-h-[2.45rem] text-xs sm:min-h-6" aria-hidden="true">&nbsp;</p>
              </>
            )}
            <p className="mt-1 text-sm">
              {porEncargo ? <b data-testid={`cotizacion-${item.productId}`}>Cotización a confirmar</b> : (
                <>
                  {line?.status === "price_changed" && line.previousPriceMinor !== null && <s className="mr-2 text-ink/50">{money(line.previousPriceMinor)}</s>}
                  {line?.status !== "price_changed" && line?.offerPreviousMinor && <s className="mr-2 text-ink/60">{money(line.offerPreviousMinor)}</s>}
                  {pendingPrice ? <b>Precio a confirmar</b> : (<><b>{money(unit)}</b> <span className="text-ink/60">{line?.product?.packSize ? "por pack" : "c/u"}</span></>)}
                </>
              )}
            </p>
          </div>
          <div className="col-span-2 flex flex-wrap items-center justify-between gap-3 sm:col-span-1 sm:flex-col sm:items-end">
            <div className="flex h-12 items-center border border-ink/40 bg-white" role="group" aria-label={`Cantidad de ${line?.product?.title ?? "producto"}`}>
              <button type="button" onClick={() => (item.quantity <= 1 ? cartActions.remove(item.productId) : cartActions.setQuantity(item.productId, item.quantity - 1))} aria-label={item.quantity <= 1 ? "Quitar del carrito" : "Menos"} className="h-12 w-11 text-xl hover:bg-gold">−</button>
              <output className="w-9 text-center font-bold" aria-live="polite" data-testid={`cantidad-${item.productId}`}>{item.quantity}</output>
              <button type="button" onClick={() => cartActions.setQuantity(item.productId, item.quantity + 1)} disabled={Boolean(line && item.quantity >= (line.maxQuantity || 99))} aria-label="Más" className="h-12 w-11 text-xl hover:bg-gold disabled:opacity-40">+</button>
            </div>
            <p className="text-right text-lg font-extrabold" data-testid={`subtotal-${item.productId}`}>
              {porEncargo || pendingPrice ? "—" : (() => {
                const pl = pricedOf(item.productId);
                const off = (pl?.comboDiscountMinor ?? 0) + (pl?.promotionDiscountMinor ?? 0);
                return off > 0 && pl ? <><s className="mr-1.5 text-sm font-semibold text-ink/75" data-testid={`original-${item.productId}`}>{money(pl.listTotalMinor)}</s>{money(pl.finalTotalMinor)}</> : money(unit * item.quantity);
              })()}
            </p>
            <button type="button" onClick={() => cartActions.remove(item.productId)} className="min-h-11 text-sm font-semibold underline hover:text-vermilion" aria-label={`Quitar ${line?.product?.title ?? "producto"} del carrito`}>Quitar</button>
            {(() => {
              const pl = pricedOf(item.productId);
              const off = (pl?.comboDiscountMinor ?? 0) + (pl?.promotionDiscountMinor ?? 0);
              return off > 0 && pl ? (
                <p className="w-full basis-full text-right text-xs font-semibold text-emerald sm:w-52 sm:basis-auto" data-testid={`ahorro-${item.productId}`}>
                  Ahorrás {money(off)} · descuentos aplicados
                </p>
              ) : null;
            })()}
          </div>
        </div>
        {bad && line.status === "price_changed" && (
          <div role="alert" className="mt-3 border-l-4 border-vermilion bg-vermilion/10 p-3 text-sm">
            <p><b>Cambió el precio.</b> Antes {money(line.previousPriceMinor ?? 0)}, ahora {money(line.unitPriceMinor ?? 0)}. Confirmalo para continuar.</p>
            <button type="button" onClick={() => cartActions.acceptPrice(item.productId, line.unitPriceMinor ?? item.priceMinor)} className="mt-2 min-h-11 bg-ink px-4 font-bold text-paper hover:bg-emerald">Aceptar el nuevo precio</button>
          </div>
        )}
        {bad && line.status === "pending_commercial" && (
          <div role="alert" className="mt-3 border-l-4 border-vermilion bg-vermilion/10 p-3 text-sm" data-testid="aviso-pendiente">
            <p><b>Todavía no se puede comprar.</b> El precio y la disponibilidad de este producto están por confirmarse. Quitalo del carrito para continuar.</p>
          </div>
        )}
        {bad && line.status === "retired" && (
          <p role="alert" className="mt-3 border-l-4 border-vermilion bg-vermilion/10 p-3 text-sm" data-testid="aviso-retirado">
            <b>Este producto fue retirado de la tienda.</b> Ya no se puede comprar ni consultar por encargo: quitalo del carrito para continuar.
          </p>
        )}
        {bad && (line.status === "out_of_stock" || line.status === "unavailable") && (
          <div role="alert" className="mt-3 border-l-4 border-vermilion bg-vermilion/10 p-3 text-sm">
            <p><b>{line.status === "out_of_stock" ? "Sin stock por ahora." : "Este producto ya no está en el catálogo."}</b> Quitalo del carrito para continuar.</p>
          </div>
        )}
      </li>
    );
  };

  async function submit() {
    if (submittingRef.current) return; // doble toque: una sola consulta por vez
    setAttempted(true);
    setSubmitError("");
    setServerFieldErrors({});
    if (!canContinue) return;
    if (!parsed?.success || !formOk) {
      scrollToError();
      return;
    }
    const itemsPayload = cart.items.map((i) => ({ productId: i.productId, quantity: i.quantity, mode: i.mode, ...(i.mode === "buy" ? { expectedPriceMinor: i.priceMinor } : {}) }));
    const sig = JSON.stringify([[...itemsPayload].sort((a, b) => a.productId.localeCompare(b.productId)).map((i) => [i.productId, i.quantity, i.mode]), parsed.data, payment, normalizeName(cart.contactName), cart.contactPhone.trim(), cart.couponCode]);
    // Misma clave mientras el contenido no cambie; si cambia, clave nueva.
    const key = cart.idem?.sig === sig ? cart.idem.key : crypto.randomUUID().replace(/-/g, "");
    if (cart.idem?.sig !== sig) cartActions.setIdempotency({ sig, key });
    submittingRef.current = true;
    setSubmitting(true);
    try {
      // Con plazo máximo, pero SIN reintento automático: es una escritura. Si se corta la respuesta, la consulta pudo haberse guardado; al reintentar a mano se manda
      // la MISMA clave de idempotencia (mientras el contenido no cambie) y el servidor devuelve la consulta ya guardada en lugar de crear otra.
      const res = await requestJson<{ checkoutUrl?: string; alreadyPaying?: boolean; reference?: string; error?: { code?: string; message?: string; details?: unknown } }>("/api/inquiries", {
        method: "POST", headers: { "Content-Type": "application/json", ...(wallet ? { "x-checkout": "wallet" } : {}) }, timeoutMs: SUBMIT_TIMEOUT_MS,
        body: JSON.stringify({ couponCode: cart.couponCode, items: itemsPayload, delivery: parsed.data, payment, contactName: normalizeName(cart.contactName), contactPhone: cart.contactPhone.trim() || undefined, ...(sp ? { expectedTotalMinor: sp.totalMinor + shippingMinor } : {}), idempotencyKey: key }),
      });
      const data = res.data;
      if (res.ok && data?.reference) {
        for (const i of cart.items) if (i.mode === "buy") metric("submit", i.productId, i.quantity);
        trackMeta("Lead", { ...metaCartData(cart.items.filter((i) => i.mode === "buy")), ...(sp ? { value: sp.totalMinor / 100 } : {}) }, `lead:${data.reference}`, true);
        // «Comprar ya»: lo comprado no vuelve al carrito; reaparece el carrito que había antes.
        if (cart.stash) cartActions.finishBuyNow();
        if (wallet && data.checkoutUrl) { window.location.assign(data.checkoutUrl); return; }
        router.push(wallet ? "/carrito/consulta/" + data.reference + (data.alreadyPaying ? "?mp=regreso" : "?mp=fallo") : storeCheckout ? `/carrito/consulta/${data.reference}` : `/carrito/consulta/${data.reference}?abrir=1`);
        return; // el carrito se conserva
      }
      const err = data?.error;
      if (err?.code === "invalid_input" && Array.isArray(err.details)) {
        const fe: Record<string, string> = {};
        for (const d of err.details as Array<{ path: string; message: string }>) fe[d.path.split(".")[1] ?? d.path] ??= d.message;
        setServerFieldErrors(fe);
      }
      if (["price_changed", "pending_commercial", "out_of_stock", "unavailable", "retired", "over_limit"].includes(err?.code ?? "")) validation.retry();
      setSubmitError(err?.message ?? `${failureMessage(failureOfStatus(res.status), "preparar tu consulta")} Intentá de nuevo.`);
    } catch (e) {
      // Sin respuesta (corte o demora): no se puede afirmar que NO se guardó. Reintentar es seguro por la clave de idempotencia.
      setSubmitError(`${failureMessage(failureOf(e), "confirmar tu consulta")} No sabemos si llegó a guardarse: podés tocar de nuevo el botón, y si ya estaba guardada se abre la misma, no se duplica. Tu carrito y tus datos siguen acá.`);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  if (!mounted) {
    return <p className="py-16 text-center text-ink/60" role="status">Cargando tu carrito…</p>;
  }

  if (cart.items.length === 0) {
    return (
      <div className="border border-dashed border-ink/40 bg-white/60 p-8 text-center sm:p-16">
        <p className="display text-4xl normal-case sm:text-5xl">Tu carrito está vacío.</p>
        <p className="mx-auto mt-3 max-w-md text-sm text-ink/70">Explorá los sellados y sumá lo que quieras: después coordinamos por WhatsApp.</p>
        <Link href="/sellados" className="mt-6 inline-block bg-gold px-6 py-3.5 font-bold hover:bg-ink hover:text-paper">Ver todos los sellados</Link>
      </div>
    );
  }

  // Primera validación pendiente: no se dibuja el pedido a medias. Un marco de altura fija evita que, al llegar los precios, los avisos (cambió el precio, sin stock)
  // y los datos de cada línea empujen todo lo que ya se veía. Si la validación falla se muestra el pedido con el error y el botón de reintento.
  if (!lines && !loadError) {
    return (
      <div role="status" aria-live="polite" className="flex min-h-[70vh] items-start border border-dashed border-ink/30 bg-white/50 p-6 text-sm text-ink/70" data-testid="verificando-pedido">
        <p>Verificando precios y disponibilidad de tu carrito…</p>
      </div>
    );
  }

  return (
    <div className="grid gap-4 pb-20 sm:gap-6 lg:grid-cols-[1.55fr_1fr] lg:items-start lg:pb-0">
      <div className="space-y-4 sm:space-y-6">
        {cart.stash && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-gold bg-gold/20 p-4 text-sm" data-testid="aviso-comprar-ya">
            <p><b>Comprar ya:</b> este pedido es solo con el producto que elegiste.{cart.stash.length > 0 ? <> Tu carrito ({cart.stash.length} {cart.stash.length === 1 ? "producto" : "productos"}) quedó guardado.</> : null}</p>
            {cart.stash.length > 0 && <button type="button" onClick={() => cartActions.restoreStash()} className="min-h-11 border-2 border-ink px-4 font-bold hover:bg-ink hover:text-paper" data-testid="volver-carrito">Sumarlo a mi carrito</button>}
          </div>
        )}
        {notices.length > 0 && (
          <div role="status" className="border-l-4 border-emerald bg-emerald/10 p-4 text-sm">
            {notices.map((n, i) => <p key={i}>{n}</p>)}
            <button type="button" onClick={validation.clearNotices} className="mt-2 font-semibold underline">Entendido</button>
          </div>
        )}
        {loadError && (
          <div role="alert" className="border-l-4 border-vermilion bg-vermilion/10 p-4 text-sm">
            <p>{loadError} No podemos continuar hasta verificar tu pedido.</p>
            <button type="button" onClick={validation.retry} className="mt-2 font-semibold underline">Reintentar</button>
          </div>
        )}

        <section aria-labelledby="carrito-items" className="border border-ink/25 bg-white/70 p-4 sm:p-6">
          <h2 id="carrito-items" className="display text-3xl normal-case">Tu carrito</h2>
          <p className="mt-1 min-h-4 text-xs text-ink/60" role="status">{verifying && !loadError ? "Verificando precios y disponibilidad…" : ""}</p>
          {stockView.length > 0 && (
            <>
              {mixed && <h3 className="mt-4 text-sm font-bold uppercase tracking-[.12em] text-ink/70">Para comprar (disponibles)</h3>}
              <ul className="mt-4 divide-y divide-ink/15" data-testid="lineas-compra">{stockView.map(renderLine)}</ul>
            </>
          )}
          {encargoView.length > 0 && (
            <div className={stockView.length > 0 ? "mt-8 border-t border-ink/25 pt-5" : ""} data-testid="seccion-encargo">
              <h3 id="encargo-title" className="text-sm font-bold uppercase tracking-[.12em] text-ink/70">Por encargo · sin cotizar</h3>
              <p className="mt-2 text-sm text-ink/80">{ENCARGO_EXPLICACION}</p>
              <p className="mt-1 text-xs text-ink/65">Consultar no reserva mercadería ni compromete el pedido: el proveedor, la disponibilidad, la cotización y la fecha se confirman antes. No hay precio ni seña hasta que se cotice.</p>
              <ul className="mt-3 divide-y divide-ink/15" data-testid="lineas-encargo">{encargoView.map(renderLine)}</ul>
            </div>
          )}
          <p className="mt-4 border-t border-ink/15 pt-3 text-sm lg:hidden" data-testid="proximo-paso">
            {stockView.length > 0 && <><b data-testid="proximo-paso-subtotal">{money(subtotal)}</b> en productos · </>}
            <a href="#pago" className="font-semibold underline">Siguiente: pago y entrega ↓</a>
          </p>
        </section>

        <section id="pago" aria-labelledby="pago-title" className="scroll-mt-4 border border-ink/25 bg-white/70 p-4 sm:p-6">
          <h2 id="pago-title" className="display text-3xl normal-case">¿Cómo preferís pagar?</h2>
          {delivery.method === "moto" && <p className="mt-2 text-sm">{info.payOnDelivery} Confirmá la cobertura por WhatsApp.</p>}
          <fieldset className="mt-4 space-y-2" aria-describedby={show("payment") ? "err-payment" : undefined}>
            <legend className="sr-only">Método de pago</legend>
            {walletEnabled && stockView.length > 0 && encargoView.length === 0 && <label data-testid="pago-mercadopago" className={`flex cursor-pointer items-center gap-3 border-2 bg-white p-3 text-sm sm:p-4 ${wallet ? "border-[#0a0080]" : "border-ink/30"}`}>
              <input type="radio" name="pago" value="wallet" checked={wallet} onChange={() => { setOtherPayment(false); touch("payment"); }} className="h-5 w-5 shrink-0 accent-[#0b4032]" />
              <span className="min-w-0 flex-1"><b className="block text-base">Mercado Pago</b><span className="text-ink/70">Con el dinero de tu cuenta. El pago se confirma solo.</span></span>
              <WalletLogo className="w-24 sm:w-32" />
            </label>}
            {paymentMethods.map((m) => (
              <label key={m.id} className={`flex min-h-12 cursor-pointer items-center gap-3 border p-3 text-sm ${!wallet && payment === m.id ? "border-ink bg-gold/30" : "border-ink/30 bg-white"}`}>
                <input type="radio" name="pago" value={m.id} checked={!wallet && payment === m.id} onChange={() => { setOtherPayment(true); cartActions.setPayment(m.id); touch("payment"); }} className="h-5 w-5 accent-[#0b4032]" />
                <span><b className="block">{m.label}</b>{m.id === "transferencia" && stockView.length > 0 && encargoView.length === 0 ? <span className="text-ink/70" data-testid="ayuda-transferencia">Transferí al alias y subí el comprobante.</span> : m.id === "efectivo" ? <span className="text-ink/70">{delivery.method === "correo" ? "Lo coordinamos por WhatsApp antes del envío." : "Al retirar o recibir. Lo coordinamos por WhatsApp."}</span> : null}</span>
              </label>
            ))}
            {show("payment") && <p id="err-payment" role="alert" className="text-sm font-semibold text-vermilion">{errors.payment}</p>}
          </fieldset>
        </section>
        <section id="entrega" aria-labelledby="entrega-title" className="scroll-mt-4 border border-ink/25 bg-white/70 p-4 sm:p-6">
          <h2 id="entrega-title" className="display text-3xl normal-case">¿Cómo lo recibís?</h2>
          <div className="mt-4 max-w-sm">
            <label htmlFor="contactName" className={label}>Nombre y apellido <span className="text-vermilion" aria-hidden="true">*</span></label>
            <input id="contactName" name="contactName" required aria-required="true" autoComplete="name" maxLength={60} value={cart.contactName} onChange={(e) => { cartActions.setContactName(e.target.value); setServerFieldErrors(({ contactName: _drop, ...rest }) => { void _drop; return rest; }); }} onBlur={() => touch("contactName")} aria-invalid={Boolean(show("contactName"))} aria-describedby={show("contactName") ? "err-contactName" : "ayuda-contactName"} className={field} />
            {show("contactName") ? <p id="err-contactName" role="alert" className="mt-1 text-sm font-semibold text-vermilion">{errors.contactName}</p> : <p id="ayuda-contactName" className="mt-1 text-xs text-ink/65">Obligatorio, también si retirás. Lo usamos para identificar tu pedido.</p>}
          </div>
          <div className="mt-4 max-w-sm">
            <label htmlFor="contactPhone" className={label}>Teléfono {needsPhone ? <span className="text-vermilion" aria-hidden="true">*</span> : "(opcional)"}</label>
            <input id="contactPhone" name="contactPhone" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} value={cart.contactPhone} onChange={(e) => { cartActions.setContactPhone(e.target.value); setServerFieldErrors(({ contactPhone: _drop, ...rest }) => { void _drop; return rest; }); }} onBlur={() => touch("contactPhone")} required={needsPhone} aria-required={needsPhone} aria-invalid={Boolean(phoneError)} aria-describedby={phoneError ? "err-contactPhone" : "ayuda-contactPhone"} className={field} />
            {phoneError ? <p id="err-contactPhone" role="alert" className="mt-1 text-sm font-semibold text-vermilion">{phoneError}</p> : <p id="ayuda-contactPhone" className="mt-1 text-xs text-ink/65">{needsPhone ? "El correo o la moto lo usan para avisarte." : "Opcional. Solo para que podamos responderte."}</p>}
          </div>
          <fieldset className="mt-5" aria-describedby={show("method") ? "err-method" : undefined}>
            <legend className="sr-only">Modalidad de entrega</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {([
                ["correo", "Correo a domicilio", "Correo Argentino, a todo el país. Pagás solo la mitad del envío."],
                ["moto", "Moto — CABA y AMBA", "Costo y cobertura a confirmar por WhatsApp."],
                ["retiro", "Retiro", "Av. Rivadavia 14600. Horario y dirección exacta por WhatsApp."],
              ] as const).map(([id, title, hint]) => (
                <label key={id} className={`flex min-h-20 cursor-pointer gap-3 border p-3 text-sm ${delivery.method === id ? "border-ink bg-gold/30" : "border-ink/30 bg-white hover:border-ink"}`}>
                  <input type="radio" name="entrega" value={id} checked={delivery.method === id} onChange={() => { cartActions.setDelivery({ method: id }); setServerFieldErrors({}); touch("method"); }} className="mt-1 h-5 w-5 accent-[#0b4032]" />
                  <span><b className="block">{title}</b><span className="text-ink/65">{hint}</span></span>
                </label>
              ))}
            </div>
            {show("method") && <p id="err-method" role="alert" className="mt-2 text-sm font-semibold text-vermilion">{errors.method}</p>}
          </fieldset>

          {needsPhone && (
            <div className="mt-5 grid gap-4 sm:grid-cols-6">
              {textField("dni", "DNI de quien recibe", "sm:col-span-2", { inputMode: "numeric", autoComplete: "off", maxLength: 10, placeholder: "Ej.: 30111222" })}
              {textField("street", "Calle", "sm:col-span-4", { autoComplete: "address-line1", maxLength: 80 })}
              {textField("number", "Altura", "sm:col-span-2", { autoComplete: "off", maxLength: 10 })}
              {textField("unit", "Piso o depto. (opcional)", "sm:col-span-4", { autoComplete: "address-line2", maxLength: 40 })}
              {delivery.method === "correo" && (
                <Field id="province" label="Provincia" className="sm:col-span-6" error={show("province") ? errors.province : undefined}>
                  <select id="province" autoComplete="address-level1" value={delivery.province} onChange={(e) => editDelivery("province", e.target.value)} onBlur={() => touch("province")} aria-invalid={Boolean(show("province"))} aria-describedby={show("province") ? "err-province" : undefined} className={field}>
                    <option value="">Elegí una provincia</option>
                    {provinces.map((p) => <option key={p}>{p}</option>)}
                  </select>
                </Field>
              )}
              {textField("locality", "Localidad", "sm:col-span-4", { autoComplete: "address-level2", maxLength: 80 })}
              {textField("postalCode", "Código postal", "sm:col-span-2", { autoComplete: "postal-code", maxLength: 8, placeholder: "Ej.: 1704" })}
              {quote ? (
                <p className="border-l-4 border-emerald bg-emerald/10 p-3 text-sm sm:col-span-6" role="status" data-testid="envio-mitad">
                  Envío a {delivery.province}: cuesta unos {money(Math.round(quote.costMinor / 10_000) * 10_000)}. <b>Pagás {money(quote.customerMinor)}</b> y nosotros ponemos la otra mitad.
                </p>
              ) : <p className="text-sm text-ink/70 sm:col-span-6">{delivery.method === "moto" ? "Solo CABA y AMBA. El costo y la cobertura se confirman por WhatsApp." : stockView.length > 0 && encargoView.length === 0 ? "Elegí tu provincia para ver cuánto pagás de envío." : "El envío se coordina cuando se cotiza el encargo."}</p>}
              <p className="text-xs text-ink/65 sm:col-span-6">Usamos estos datos solo para entregarte el pedido. <Link href="/privacidad" className="underline">Privacidad</Link></p>
            </div>
          )}
          {delivery.method === "retiro" && (
            <p className="mt-5 max-w-xl border-l-4 border-emerald bg-emerald/10 p-3 text-sm font-semibold" data-testid="aviso-retiro" role="note">{info.pickupNotice}</p>
          )}
        </section>

        <p className="text-sm">¿Ya tenés cuenta? <Link href="/cuenta" className="font-semibold underline">Iniciá sesión</Link> (opcional: podés consultar como invitado).</p>
      </div>

      <aside id="resumen" className="scroll-mt-4 space-y-4 sm:space-y-6 lg:sticky lg:top-4" aria-label="Resumen del pedido">
        <section className="border border-emerald/40 bg-emerald/10 p-5 sm:p-6" aria-labelledby="resumen-title">
          <h2 id="resumen-title" className="display text-3xl normal-case">Resumen del pedido</h2>
          <details open={Boolean(cart.couponCode || couponError)}><summary className="cursor-pointer py-3 text-sm font-semibold">Cupón de descuento</summary>
          <form onSubmit={(e) => { e.preventDefault(); cartActions.setCouponCode(String(new FormData(e.currentTarget).get("coupon") ?? "")); }}>
            <label htmlFor="cart-coupon" className="sr-only">Cupón de descuento</label>
            <div className="mt-1 flex flex-wrap gap-2"><input key={cart.couponCode} id="cart-coupon" name="coupon" defaultValue={cart.couponCode} maxLength={32} pattern="[A-Za-z0-9_-]{3,32}" placeholder="Ingresá tu código" className="min-h-11 min-w-0 flex-1 border border-ink/30 bg-white px-3 uppercase" /><button type="submit" className="min-h-11 bg-ink px-4 text-white">Aplicar</button>{cart.couponCode && <button type="button" onClick={() => cartActions.setCouponCode("")} className="min-h-11 px-2 underline">Quitar</button>}</div>
            {couponError && <p role="alert" className="mt-2 text-sm text-vermilion">{couponError} Podés quitarlo para continuar.</p>}
            {validation.fresh && validation.data?.couponNotice && <p role="status" className="mt-2 text-sm">{validation.data.couponNotice}</p>}
          </form></details>
          {stockView.length > 0 ? (
            <div className="mt-4 space-y-3 text-base" data-testid="resumen-grupos">
              <section aria-labelledby="res-productos" className="rounded-md bg-white/70 p-3">
                <h3 id="res-productos" className="text-xs font-bold uppercase tracking-[.12em] text-ink/70">Productos</h3>
                <ul className="mt-2 space-y-1.5 text-sm" data-testid="resumen-lineas">
                  {stockView.map((v) => {
                    const pl = pricedOf(v.item.productId);
                    const pending = v.line?.status === "pending_commercial" || v.line?.status === "unavailable" || v.line?.status === "retired" || v.line?.status === "out_of_stock";
                    return <li key={v.item.productId} className="flex justify-between gap-3"><span className="min-w-0"><b>{v.item.quantity} ×</b> {v.line?.product?.title ?? v.item.title ?? "Producto"}</span><span className="shrink-0 font-semibold">{pending ? "—" : money(pl?.listTotalMinor ?? unitOf(v) * v.item.quantity)}</span></li>;
                  })}
                </ul>
                <dl className="mt-2 border-t border-ink/15 pt-2">
                  <div className="flex justify-between"><dt>{mixed ? "Subtotal disponibles" : "Subtotal"} ({units} {units === 1 ? "unidad" : "unidades"})</dt><dd className="font-semibold" data-testid="resumen-productos">{money(subtotal)}</dd></div>
                </dl>
              </section>
              {anyOff && <section aria-labelledby="res-descuentos" className="rounded-md bg-white/70 p-3 text-emerald">
                <h3 id="res-descuentos" className="text-xs font-bold uppercase tracking-[.12em]">Descuentos</h3>
                <dl className="mt-2 space-y-1 text-sm">
                  {comboOff > 0 && <div className="flex justify-between"><dt>Combo caja + sobres ({"10"}%)</dt><dd className="font-semibold" data-testid="resumen-descuento-combo">−{money(comboOff)}</dd></div>}
                  {promotionOff > 0 && (sp?.promotions?.length ? sp.promotions.map((p) => <div key={p.id} className="flex justify-between"><dt>{p.code || p.name}</dt><dd className="font-semibold">−{money(p.discountMinor)}</dd></div>) : <div className="flex justify-between"><dt>Cupones y promociones</dt><dd className="font-semibold">−{money(promotionOff)}</dd></div>)}
                </dl>
              </section>}
              <section aria-labelledby="res-envio" className="rounded-md bg-white/70 p-3">
                <h3 id="res-envio" className="text-xs font-bold uppercase tracking-[.12em] text-ink/70">Envío</h3>
                <dl className="mt-2 text-sm"><div className="flex justify-between gap-3"><dt>{delivery.method === "retiro" ? `Retiro en ${PICKUP_ADDRESS}` : delivery.method === "correo" ? "Correo a domicilio" : delivery.method === "moto" ? "Moto CABA/AMBA" : "Sin elegir"}</dt><dd className="shrink-0 font-semibold" data-testid="resumen-envio">{delivery.method === "retiro" ? "Sin costo" : quote ? money(quote.customerMinor) : delivery.method === "correo" ? "Elegí tu provincia" : delivery.method ? "Se cotiza aparte" : "—"}</dd></div></dl>
                {quote && <p className="mt-1 text-xs text-emerald">La mitad del envío la pagamos nosotros.</p>}
              </section>
              <dl className="border-t-2 border-ink pt-3">
                {anyOff && <div className="flex justify-between text-sm text-ink/70"><dt>Antes de descuentos</dt><dd data-testid="resumen-subtotal"><s>{money(subtotal)}</s></dd></div>}
                <div className="flex items-end justify-between gap-3"><dt className="text-lg font-bold leading-tight">{delivery.method === "retiro" || quote ? "Total a pagar" : "Total de productos"}</dt><dd className="text-3xl font-extrabold" data-testid={anyOff ? "resumen-total-descuento" : "resumen-subtotal"}>{money(toPay)}</dd></div>
                {delivery.method === "moto" && <p className="mt-1 text-sm font-semibold" data-testid="resumen-envio-aparte">+ envío, que se cotiza y se coordina aparte por WhatsApp.</p>}
              </dl>
              <div className="min-h-[3.1rem]">{fx && stockView.some((v) => v.line?.unitPriceUsdMinor) && <p className="text-xs text-ink/70" data-testid="resumen-fx">Precios en pesos calculados con {fx.mode === "manual" ? "la cotización fijada por la tienda" : "el dólar blue (venta)"} a {formatRate(fx.rate10k)} por dólar, redondeados a múltiplos de $100 por unidad. La consulta que prepares guarda esta cotización.</p>}</div>
              <p className="text-xs text-ink/70">{mixed ? "No incluye los productos por encargo (sin cotizar). " : ""}{choosingPayment ? "Elegí la entrega y el medio de pago para continuar." : storeCheckout ? (delivery.method === "retiro" ? "El horario de retiro se coordina por WhatsApp." : "") : delivery.method === "retiro" ? "El importe final y el horario de retiro se confirman por WhatsApp." : quote ? "La forma de pago se coordina por WhatsApp." : "Envío e importe final se confirman por WhatsApp."}</p>
            </div>
          ) : (
            <dl className="mt-4 space-y-2 text-base">
              <div className="flex justify-between"><dt>Productos con precio</dt><dd data-testid="resumen-productos">—</dd></div>
              <div className="flex justify-between"><dt>Envío</dt><dd className="font-semibold" data-testid="resumen-envio">{envioTexto}</dd></div>
            </dl>
          )}
          {encargoView.length > 0 && (
            <div className="mt-3 border-t border-ink/15 pt-3 text-sm" data-testid="resumen-encargo">
              <p><b>Por encargo:</b> {encargoView.length} {encargoView.length === 1 ? "producto" : "productos"} ({encargoUnits} {encargoUnits === 1 ? "unidad" : "unidades"}) · cotización a confirmar.</p>
              <p className="mt-1 text-xs text-ink/70">Si se confirman la disponibilidad y la cotización, la seña es del {politicaEncargo.senaPercent}% de lo cotizado y el saldo del {100 - politicaEncargo.senaPercent}%. Todavía no hay importe ni seña que pagar. Los descuentos no se aplican a los encargos.</p>
            </div>
          )}
          <dl className="mt-3 space-y-1 border-t border-ink/15 pt-3 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-ink/65">Nombre y apellido</dt><dd className="text-right font-semibold" data-testid="resumen-nombre">{normalizeName(cart.contactName) || "Falta completar"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink/65">Entrega</dt><dd className="text-right font-semibold" data-testid="resumen-entrega">{delivery.method === "correo" ? "Correo a domicilio" : delivery.method === "moto" ? "Moto CABA/AMBA" : delivery.method === "retiro" ? `Retiro en ${PICKUP_ADDRESS}` : "Sin elegir"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink/65">Pago</dt><dd className="text-right font-semibold" data-testid="resumen-pago">{wallet ? "Mercado Pago" : paymentMethods.find((p) => p.id === payment)?.label ?? "Sin elegir"}</dd></div>
          </dl>

          {blocking.length > 0 && <p role="alert" className="mt-4 text-sm font-semibold text-vermilion">Resolvé los avisos del carrito para continuar.</p>}
          {submitError && (
            <div role="alert" className="mt-4 border-l-4 border-vermilion bg-vermilion/10 p-3 text-sm" data-testid="error-envio">
              <p className="font-semibold">{submitError}</p>
              <button type="button" onClick={submit} disabled={submitting || !canContinue} className="mt-2 min-h-11 border-2 border-ink px-4 font-bold hover:bg-gold disabled:opacity-50" data-testid="reintentar-envio">Reintentar</button>
            </div>
          )}
          <button id="cta-continuar" type="button" onClick={submit} disabled={!canContinue} aria-describedby="cta-nota" className={`mt-5 flex min-h-14 w-full items-center justify-center gap-3 px-4 text-lg font-bold disabled:cursor-not-allowed disabled:opacity-50 ${wallet ? "bg-[#ffe600] text-[#0a0080] hover:bg-[#f5dc00]" : "bg-emerald text-paper hover:bg-emerald-2"}`}>
            {submitting ? (storeCheckout ? "Registrando tu compra…" : "Preparando tu consulta…") : choosingPayment ? "Finalizar compra" : wallet ? <><span>Comprar con</span><WalletLogo className="w-32" /></> : storeCheckout ? "Finalizar compra" : stockView.length === 0 && encargoView.length > 0 ? "Consultar por encargo por WhatsApp" : "Continuar por WhatsApp"}
          </button>
          {attempted && !formOk && canContinue && <p role="alert" className="mt-2 text-sm font-semibold text-vermilion" data-testid="faltan-datos">{errors.contactName ? "Completá tu nombre y apellido para continuar." : errors.contactPhone ? "Completá tu teléfono para continuar." : errors.payment && deliveryOk ? "Elegí cómo preferís pagar para continuar." : "Completá los datos de entrega para continuar."}</p>}
          <p id="cta-nota" className="mt-3 text-center text-sm">
            {choosingPayment ? "Todavía no elegiste cómo pagar." : wallet ? "Vas a Mercado Pago, pagás con el dinero de tu cuenta y volvés a la tienda." : storeCheckout ? "Al finalizar ves el total, el alias para transferir y dónde subir el comprobante." : whatsappConfigured ? "Se abrirá el chat con tu pedido listo. Solo tenés que enviarlo." : "Modo demostración: se prepara tu consulta y verás el mensaje para copiarlo; todavía no hay un chat configurado."}
          </p>
          <p className="mt-2 text-center text-xs text-ink/65">{choosingPayment ? null : wallet ? "Apartamos tu pedido cuando se acredita el pago." : storeCheckout ? "Apartamos tu pedido cuando subís el comprobante; el pago queda confirmado cuando verificamos el ingreso." : "Abrir WhatsApp no confirma pago, reserva ni venta. Disponibilidad y pago sujetos a confirmación."}</p>
        </section>

        {choosingPayment && <details className="border border-ink/15 bg-paper p-4">
          <summary className="cursor-pointer text-sm font-bold">Ver detalle del pedido</summary>
          <pre className="mt-3 whitespace-pre-wrap break-words text-xs" data-testid="vista-previa">{preview || "Estamos verificando tu pedido…"}</pre>
        </details>}
        {!choosingPayment && !storeCheckout && <section className="border border-ink/25 bg-white/70 p-5 sm:p-6" aria-labelledby="preview-title">
          <h2 id="preview-title" className="display text-2xl normal-case">Así llega tu consulta</h2>
          <pre tabIndex={0} aria-label="Vista previa del mensaje" className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-words border border-ink/15 bg-paper-2 p-3 font-mono text-xs leading-relaxed" data-testid="vista-previa">{preview || "Estamos verificando tu pedido…"}</pre>
          <p className="mt-2 text-xs text-ink/60">Vista previa: la referencia y los importes finales los fija el servidor al preparar la consulta.</p>
        </section>}
      </aside>
      {!resumenVisible && !escribiendo && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-ink bg-paper px-3 py-2 pb-[max(.5rem,env(safe-area-inset-bottom))] shadow-[0_-6px_16px_rgba(18,23,21,.18)] lg:hidden" data-bottom-bar data-testid="barra-carrito">
          <div className="mx-auto flex max-w-[640px] items-center gap-3">
            <p className="min-w-0 flex-1 text-sm leading-tight">
              {stockView.length > 0 ? <><span className="block text-xs text-ink/70">{quote ? "Total con envío" : anyOff ? "Total de productos" : "Subtotal de productos"} ({units})</span><b className="text-lg">{money(toPay)}</b></> : <b>Consulta por encargo</b>}
            </p>
            <button type="button" onClick={() => document.getElementById("resumen")?.scrollIntoView({ behavior: "smooth", block: "start" })} className="h-11 shrink-0 bg-emerald px-4 text-sm font-bold text-paper hover:bg-emerald-2">
              Ver resumen y continuar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ id, label: text, error, className, children }: { id: string; label: string; error?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={id} className={label}>{text}</label>
      {children}
      {error && <p id={`err-${id}`} role="alert" className="mt-1 text-sm font-semibold text-vermilion">{error}</p>}
    </div>
  );
}
