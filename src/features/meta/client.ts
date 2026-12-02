"use client";

import { META_BROWSER_COOKIE, META_CONSENT_COOKIE, META_CUSTOM_EVENTS, publicMetaLocation, type MetaConfig, type MetaEventData, type MetaEventName } from "./model";

type Pixel = ((...args: unknown[]) => void) & { callMethod?: (...args: unknown[]) => void; queue: unknown[][]; push?: Pixel; loaded: boolean; version: string };
declare global { interface Window { fbq?: Pixel; _fbq?: Pixel } }
const CHOICE = "vas-meta-choice-v1";
export const META_CHANGE = "vas-meta-change";
let config: MetaConfig = { enabled: false, pixelId: "" };
let initialized = "";
let memoryChoice: "granted" | "denied" | null = null;
let pending: Array<{ name: MetaEventName; data: MetaEventData; id: string; once: boolean }> = [];
const sent = new Set<string>();
export function metaChoice(): "granted" | "denied" | null {
  if (typeof window === "undefined") return null;
  if ((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl || navigator.doNotTrack === "1") return "denied";
  try { const value = localStorage.getItem(CHOICE); return value === "granted" || value === "denied" ? value : memoryChoice; } catch { return memoryChoice; }
}
function cookie(name: string, value: string, age = 60 * 60 * 24 * 90) { document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${age}; Path=/; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`; }
export function chooseMeta(value: "granted" | "denied") {
  memoryChoice = value;
  try { localStorage.setItem(CHOICE, value); } catch { /* La elección permanece solo en esta página si no hay almacenamiento. */ }
  cookie(META_CONSENT_COOKIE, value);
  if (value === "granted" && !document.cookie.split("; ").some((v) => v.startsWith(`${META_BROWSER_COOKIE}=`))) cookie(META_BROWSER_COOKIE, crypto.randomUUID());
  if (value === "denied") {
    pending = [];
    window.fbq?.("consent", "revoke");
    void fetch("/api/meta/consent", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", keepalive: true }).catch(() => {});
    for (const name of ["_fbp", "_fbc"]) { cookie(name, "", 0); document.cookie = `${name}=; Max-Age=0; Path=/; Domain=.${location.hostname}; SameSite=Lax`; }
  }
  window.dispatchEvent(new Event(META_CHANGE));
}
export function configureMeta(value: MetaConfig) { config = value; }
export function pauseMeta(clearQueue = true) { if (clearQueue) pending = []; window.fbq?.("consent", "revoke"); }
export function startMeta() {
  if (!config.enabled || !config.pixelId || metaChoice() !== "granted" || !publicMetaLocation(location.pathname, location.search)) return false;
  cookie(META_CONSENT_COOKIE, "granted");
  if (!document.cookie.split("; ").some((v) => v.startsWith(`${META_BROWSER_COOKIE}=`))) cookie(META_BROWSER_COOKIE, crypto.randomUUID());
  const click = new URLSearchParams(location.search).get("fbclid");
  if (click && /^[A-Za-z0-9_-]{1,1000}$/.test(click) && !document.cookie.split("; ").some((v) => v.startsWith("_fbc="))) cookie("_fbc", `fb.1.${Date.now()}.${click}`);
  if (!window.fbq) {
    const pixel: Pixel = Object.assign((...args: unknown[]) => { if (pixel.callMethod) pixel.callMethod(...args); else pixel.queue.push(args); }, { queue: [] as unknown[][], loaded: true, version: "2.0" });
    pixel.push = pixel; window.fbq = pixel; window._fbq = pixel;
    const script = document.createElement("script"); script.async = true; script.src = "https://connect.facebook.net/en_US/fbevents.js"; script.id = "vas-meta-pixel"; document.head.appendChild(script);
  }
  window.fbq("consent", "grant");
  if (initialized !== config.pixelId) {
    if (initialized) return false; // Cambiar de dataset exige recargar para no mezclar píxeles.
    window.fbq("set", "autoConfig", false, config.pixelId);
    window.fbq("init", config.pixelId);
    initialized = config.pixelId;
  }
  const queue = pending; pending = [];
  for (const event of queue) trackMeta(event.name, event.data, event.id, event.once);
  return true;
}
/** Nunca lanza: un fallo del píxel (bloqueador, script roto, almacenamiento) no puede frenar un pedido ni una compra. */
export function trackMeta(name: MetaEventName, data: MetaEventData = {}, id?: string, once = false) {
  try { send(name, data, id ?? crypto.randomUUID(), once); } catch { /* la medición es opcional */ }
}
function send(name: MetaEventName, data: MetaEventData, id: string, once: boolean) {
  if (typeof window === "undefined" || metaChoice() !== "granted" || !publicMetaLocation(location.pathname, location.search)) return;
  if (!initialized || !config.enabled || initialized !== config.pixelId) { if (pending.length < 50) pending.push({ name, data, id, once }); return; }
  if (sent.has(id)) return;
  const key = `vas-meta-event:${id}`;
  try { if (once && localStorage.getItem(key)) return; } catch { /* deduplicación en memoria */ }
  window.fbq?.(META_CUSTOM_EVENTS.has(name) ? "trackSingleCustom" : "trackSingle", config.pixelId, name, data, { eventID: id });
  sent.add(id);
  try { if (once) localStorage.setItem(key, "1"); } catch { /* opcional */ }
}
export const metaCartData = (items: Array<{ productId: string; quantity: number; priceMinor: number }>): MetaEventData => ({ content_ids: items.map((i) => i.productId), content_type: "product", contents: items.map((i) => ({ id: i.productId, quantity: i.quantity, item_price: i.priceMinor / 100 })), value: items.reduce((n, i) => n + i.priceMinor * i.quantity, 0) / 100, currency: "ARS", num_items: items.reduce((n, i) => n + i.quantity, 0) });
