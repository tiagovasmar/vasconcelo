"use client";

import { metric } from "@/features/metricas/client";
import { ENCARGOS_ACTIVOS } from "@/features/politicas/pausa-encargos";
import { useSyncExternalStore } from "react";
import { metaCartData, trackMeta } from "@/features/meta/client";
import { paymentMethods } from "@/content/checkout-options";

/**
 * Carrito del navegador (localStorage). Guarda SOLO ids, cantidades y el precio que el cliente vio (para poder avisar
 * cambios). No es una fuente confiable de importes: el servidor revalida todo.
 */
/** `mode`: buy = compra de lo disponible · encargo = consulta por encargo (sin precio ni cotización; el servidor decide). */
export type CartMode = "buy" | "encargo";
/** `title` e `imageSrc` son solo para mostrar el panel lateral al instante (sin esperar al servidor); nunca se usan para calcular nada. */
export type CartItem = { productId: string; quantity: number; priceMinor: number; mode: CartMode; title?: string; imageSrc?: string | null };
/** `dni` queda solo en memoria: nunca se guarda en el navegador. */
export type DeliveryDraft = { method: "" | "correo" | "moto" | "retiro"; street: string; number: string; unit: string; dni: string; locality: string; province: string; postalCode: string };
export type CartState = {
  items: CartItem[];
  delivery: DeliveryDraft;
  /** Método de pago elegido; vacío = todavía no eligió uno vigente (también el caso de un carrito viejo con una opción que ya no existe). */
  payment: string;
  couponCode: string;
  contactName: string;
  /** Teléfono: obligatorio con envío, opcional con retiro. */
  contactPhone: string;
  /** Clave de idempotencia vigente y la huella del contenido al que pertenece. */
  idem: { sig: string; key: string } | null;
  /** Último producto agregado (para el aviso flotante). */
  lastAdded: { title: string; quantity: number; seq: number; mode?: CartMode } | null;
  /** «Comprar ya»: el carrito que había antes, guardado aparte mientras `items` tiene solo el producto elegido. null = carrito normal. */
  stash: CartItem[] | null;
};

const KEY = "tienda-carrito-v1";
const emptyDelivery: DeliveryDraft = { method: "", street: "", number: "", unit: "", dni: "", locality: "", province: "", postalCode: "" };
const empty: CartState = { items: [], delivery: emptyDelivery, payment: "", couponCode: "", contactName: "", contactPhone: "", idem: null, lastAdded: null, stash: null };
const validPayments: string[] = paymentMethods.map((p) => p.id);

let state: CartState = empty;
let loaded = false;
const listeners = new Set<() => void>();

const int = (n: unknown, min: number, max: number) => (Number.isInteger(n) && (n as number) >= min && (n as number) <= max ? (n as number) : null);

/** Lee y sanea lo guardado: ignora cualquier cosa que no tenga la forma esperada. */
function sanitizeItems(list: unknown): CartItem[] {
  const seen = new Set<string>();
  const items: CartItem[] = [];
  if (Array.isArray(list)) {
    for (const it of list) {
      const o = it as Record<string, unknown>;
      const q = int(o?.quantity, 1, 99);
      const p = int(o?.priceMinor, 0, 1_000_000_000);
      if (typeof o?.productId === "string" && o.productId.length <= 80 && q !== null && p !== null && !seen.has(o.productId)) {
        seen.add(o.productId);
        if (!ENCARGOS_ACTIVOS && o.mode === "encargo") continue;
        items.push({ productId: o.productId, quantity: q, priceMinor: p, mode: o.mode === "encargo" ? "encargo" : "buy", ...(typeof o.title === "string" && o.title ? { title: o.title.slice(0, 160) } : {}), ...(typeof o.imageSrc === "string" && o.imageSrc.startsWith("/") && o.imageSrc.length <= 300 ? { imageSrc: o.imageSrc } : {}) });
      }
    }
  }
  return items;
}
function sanitize(raw: unknown): CartState {
  if (!raw || typeof raw !== "object") return empty;
  const r = raw as Record<string, unknown>;
  const items = sanitizeItems(r.items);
  const d = (r.delivery ?? {}) as Record<string, unknown>;
  const str = (v: unknown, max = 80) => (typeof v === "string" ? v.slice(0, max) : "");
  // Andreani se reemplazó por el correo: un carrito viejo conserva su elección de envío.
  const method = d.method === "andreani" ? "correo" : ["correo", "moto", "retiro"].includes(d.method as string) ? (d.method as DeliveryDraft["method"]) : "";
  const idem = r.idem as { sig?: unknown; key?: unknown } | null;
  return {
    items,
    delivery: { method, street: str(d.street), number: str(d.number, 10), unit: str(d.unit, 40), dni: "", locality: str(d.locality), province: str(d.province), postalCode: str(d.postalCode, 12) },
    // Un método que ya no existe (p. ej. «coordinar» de un carrito viejo) no se conserva: hay que elegir uno vigente.
    payment: validPayments.includes(str(r.payment, 30)) ? str(r.payment, 30) : "",
    couponCode: str(r.couponCode, 32).trim().toUpperCase(),
    contactName: str(r.contactName, 60),
    contactPhone: str(r.contactPhone, 20),
    idem: idem && typeof idem.sig === "string" && typeof idem.key === "string" ? { sig: idem.sig, key: idem.key } : null,
    lastAdded: null,
    stash: Array.isArray(r.stash) ? sanitizeItems(r.stash) : null,
  };
}

/** Une el carrito guardado con lo que hay ahora (sin duplicar productos: si está en los dos, se queda la cantidad mayor). */
function merge(base: CartItem[], extra: CartItem[]): CartItem[] {
  const out = base.map((i) => ({ ...i }));
  for (const e of extra) {
    const cur = out.find((i) => i.productId === e.productId);
    if (!cur) out.push(e);
    else if (cur.mode === e.mode) cur.quantity = Math.max(cur.quantity, e.quantity);
  }
  return out;
}

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) state = sanitize(JSON.parse(raw));
  } catch {
    state = empty; // localStorage no disponible o dañado: se trabaja en memoria
  }
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) {
      try {
        state = (() => { const next = sanitize(e.newValue ? JSON.parse(e.newValue) : null); return { ...next, delivery: { ...next.delivery, dni: state.delivery.dni }, lastAdded: state.lastAdded }; })();
      } catch {
        /* ignorar */
      }
      emit();
    }
  });
}

function emit() {
  listeners.forEach((l) => l());
}
function commit(next: CartState) {
  state = next;
  try {
    const { lastAdded, ...persist } = next;
    void lastAdded;
    window.localStorage.setItem(KEY, JSON.stringify({ ...persist, delivery: { ...persist.delivery, dni: undefined } }));
  } catch {
    /* sin persistencia: el carrito sigue funcionando en memoria */
  }
  emit();
}

/**
 * Panel lateral del carrito (no se guarda: arranca cerrado). Comparte el estado de `cartActions` con el pedido (/carrito): es la misma lista, no una copia.
 * Al abrir recuerda qué elemento tenía el foco para devolvérselo al cerrar.
 */
let drawerOpen = false;
let parcelSequence = 0;
let parcelIncrement = 0;
let returnFocusTo: HTMLElement | null = null;
const drawerListeners = new Set<() => void>();
export const cartDrawer = {
  open() {
    if (drawerOpen) return;
    if (typeof document !== "undefined") {
      const a = document.activeElement;
      returnFocusTo = a instanceof HTMLElement && a !== document.body ? a : null;
    }
    drawerOpen = true;
    drawerListeners.forEach((l) => l());
  },
  close() {
    if (!drawerOpen) return;
    parcelSequence = 0;
    parcelIncrement = 0;
    drawerOpen = false;
    drawerListeners.forEach((l) => l());
  },
  isOpen: () => drawerOpen,
  parcelSequence: () => parcelSequence,
  parcelIncrement: () => parcelIncrement,
  /**
   * Elemento al que corresponde devolver el foco al cerrar. NO se «consume»: el marco de carga y el panel completo pueden limpiarse uno detrás del otro cuando se cierra
   * justo en el relevo entre los dos (Escape entre el dibujo del panel y sus efectos), y los dos deben devolver el foco al MISMO elemento. Se renueva en el próximo `open()`.
   */
  peekReturnFocus(): HTMLElement | null {
    return returnFocusTo;
  },
  /** Elemento al que corresponde devolver el foco (una sola vez). */
  takeReturnFocus(): HTMLElement | null {
    const el = returnFocusTo;
    returnFocusTo = null;
    return el;
  },
};
export function useCartDrawerOpen(): boolean {
  return useSyncExternalStore(
    (cb) => {
      drawerListeners.add(cb);
      return () => drawerListeners.delete(cb);
    },
    () => drawerOpen,
    () => false,
  );
}

export const cartActions = {
  /** Suma al carrito sin duplicar líneas; respeta `max` (stock/límite por pedido). Devuelve cuántas unidades quedaron. */
  add(productId: string, title: string, quantity: number, priceMinor: number, max = 99, mode: CartMode = "buy", imageSrc?: string | null) {
    load();
    // Agregar algo mientras se está en «Comprar ya» vuelve al carrito completo (el guardado más lo elegido).
    if (state.stash) state = { ...state, items: merge(state.stash, state.items), stash: null, idem: null };
    const q = Math.max(1, Math.floor(quantity));
    const cur = state.items.find((i) => i.productId === productId);
    // Un producto es una sola línea: si ya estaba con otro modo, pasa al nuevo y la cantidad previa se conserva solo si es del mismo modo.
    const base = cur && cur.mode === mode ? cur.quantity : 0;
    const nextQty = Math.min(max, base + q);
    const shown = { title: title.slice(0, 160), ...(imageSrc && imageSrc.startsWith("/") && imageSrc.length <= 300 ? { imageSrc } : {}) };
    const items = cur ? state.items.map((i) => (i.productId === productId ? { ...i, quantity: nextQty, priceMinor, mode, ...shown } : i)) : [...state.items, { productId, quantity: nextQty, priceMinor, mode, ...shown }];
    if (nextQty > base && mode === "buy") { parcelSequence++; parcelIncrement = nextQty - base; }
    commit({ ...state, items, lastAdded: { title, quantity: nextQty - base, seq: (state.lastAdded?.seq ?? 0) + 1, mode } });
    // Se abre el panel lateral solo si realmente se sumó algo (si ya estaba en el máximo no pasó nada nuevo).
    if (nextQty - base > 0) {
      cartDrawer.open();
      if (mode === "buy") metric("add", productId, nextQty - base);
      if (mode === "buy") trackMeta("AddToCart", metaCartData([{ productId, quantity: nextQty - base, priceMinor }]));
    }
    return { quantity: nextQty, clamped: base + q > max };
  },
  /**
   * «Comprar ya»: el pedido queda SOLO con este producto y esta cantidad; lo que había en el carrito se guarda aparte (no se pierde ni se mezcla).
   * No abre el panel lateral: la ficha lleva directo a /carrito.
   */
  buyNow(productId: string, title: string, quantity: number, priceMinor: number, max = 99, imageSrc?: string | null) {
    load();
    const q = Math.min(max, Math.max(1, Math.floor(quantity)));
    const item: CartItem = { productId, quantity: q, priceMinor, mode: "buy", title: title.slice(0, 160), ...(imageSrc && imageSrc.startsWith("/") && imageSrc.length <= 300 ? { imageSrc } : {}) };
    commit({ ...state, stash: state.stash ?? state.items, items: [item], idem: null });
    metric("add", productId, q);
    trackMeta("AddToCart", metaCartData([{ productId, quantity: q, priceMinor }]));
  },
  /** Sale de «Comprar ya» y vuelve al carrito guardado, sumando el producto elegido. */
  restoreStash() {
    load();
    if (!state.stash) return;
    commit({ ...state, items: merge(state.stash, state.items), stash: null, idem: null });
  },
  /** Pedido de «Comprar ya» enviado: vuelve el carrito que había antes (lo comprado ya no se repite). */
  finishBuyNow() {
    load();
    if (!state.stash) return;
    commit({ ...state, items: state.stash, stash: null, idem: null });
  },
  /** Pasa una línea a compra o a consulta por encargo (p. ej. un producto que quedó sin precio o sin stock). */
  setMode(productId: string, mode: CartMode) {
    load();
    commit({ ...state, items: state.items.map((i) => (i.productId === productId ? { ...i, mode } : i)) });
  },
  setQuantity(productId: string, quantity: number) {
    load();
    const q = int(quantity, 1, 99);
    if (q === null) return;
    const previous = state.items.find(i => i.productId === productId);
    if (drawerOpen && previous?.mode === "buy" && previous.quantity < q) { parcelSequence++; parcelIncrement = q - previous.quantity; }
    commit({ ...state, items: state.items.map((i) => (i.productId === productId ? { ...i, quantity: q } : i)) });
  },
  remove(productId: string) {
    load();
    commit({ ...state, items: state.items.filter((i) => i.productId !== productId) });
  },
  /** El cliente aceptó el precio nuevo. */
  acceptPrice(productId: string, priceMinor: number) {
    load();
    commit({ ...state, items: state.items.map((i) => (i.productId === productId ? { ...i, priceMinor } : i)) });
  },
  setDelivery(patch: Partial<DeliveryDraft>) {
    load();
    commit({ ...state, delivery: { ...state.delivery, ...patch } });
  },
  setCouponCode(value: string) { commit({ ...state, couponCode: value.trim().toUpperCase().slice(0, 32), idem: null }); },
  setPayment(payment: string) {
    load();
    commit({ ...state, payment });
  },
  setContactName(contactName: string) {
    load();
    commit({ ...state, contactName: contactName.slice(0, 60) });
  },
  setContactPhone(contactPhone: string) {
    load();
    commit({ ...state, contactPhone: contactPhone.slice(0, 20) });
  },
  setIdempotency(idem: { sig: string; key: string } | null) {
    load();
    commit({ ...state, idem });
  },
  /** Al cerrar sesión: se conservan los productos pero se borran el nombre y los datos de entrega del formulario. */
  clearPersonal() {
    load();
    commit({ ...state, delivery: emptyDelivery, contactName: "", contactPhone: "", idem: null });
  },
  clear() {
    load();
    commit({ ...empty, delivery: state.delivery, payment: state.payment, contactName: state.contactName, contactPhone: state.contactPhone });
  },
};

function subscribe(cb: () => void) {
  load();
  listeners.add(cb);
  return () => listeners.delete(cb);
}
const getSnapshot = () => {
  load();
  return state;
};

export function useCart(): CartState {
  return useSyncExternalStore(subscribe, getSnapshot, () => empty);
}

/**
 * Lee solo un dato del carrito (número, texto o booleano): el componente se vuelve a dibujar únicamente si ESE dato cambia. Las tarjetas del catálogo usan
 * esto para no redibujarse todas juntas cada vez que se agrega o se cambia otra cosa del carrito.
 */
export function useCartSelect<T extends string | number | boolean | null>(select: (s: CartState) => T): T {
  return useSyncExternalStore(subscribe, () => select(getSnapshot()), () => select(empty));
}

export const cartCount = (s: CartState) => s.items.reduce((n, i) => n + i.quantity, 0);
