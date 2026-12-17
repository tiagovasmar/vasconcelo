"use client";
import { section, localDay, type Kind } from "./model";

export const preference = "vas-metricas-v1";
export function enabled() {
  try {
    return typeof window !== "undefined" && localStorage.getItem(preference) === "yes" &&
      navigator.doNotTrack !== "1" && !(navigator as Navigator & {globalPrivacyControl?: boolean}).globalPrivacyControl;
  } catch { return false; }
}

type Action = { id: string; kind: Kind; source: string; target: string; quantity: number };
let queue: Action[] = [];
let timer: number | undefined;
export function flush() {
  clearTimeout(timer);
  timer = undefined;
  const events = queue;
  queue = [];
  if (!events.length || !enabled()) return;
  try {
    const day = localDay(Date.now());
    const saved = JSON.parse(localStorage.getItem("vas-metricas-dia") ?? "null");
    const visitor = saved?.day === day ? saved.visitor : crypto.randomUUID();
    localStorage.setItem("vas-metricas-dia", JSON.stringify({ day, visitor }));
    void fetch("/api/metricas", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visitor, events }), keepalive: true, referrerPolicy: "no-referrer" }).catch(() => {});
  } catch { /* La medición nunca interrumpe el carrito. */ }
}

export function metric(kind: Kind, target = "", quantity = 1) {
  try {
    if (!enabled()) return;
    const source = section(location.pathname);
    if (!source) return;
    queue.push({ id: crypto.randomUUID(), kind, source, target, quantity });
    if (queue.length >= 30 || kind === "submit") flush();
    else timer ??= window.setTimeout(flush, 800);
  } catch { /* Navegación sin almacenamiento. */ }
}
