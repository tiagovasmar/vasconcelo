"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { enabled, flush, metric, preference } from "@/features/metricas/client";
import { listing, section } from "@/features/metricas/model";

export function StoreMetrics() {
  const path = usePathname();
  const [active, setActive] = useState(false);
  const last = useRef("");
  useEffect(() => {
    const sync = () => setActive(enabled());
    sync();
    window.addEventListener(preference, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(preference, sync); window.removeEventListener("storage", sync); };
  }, []);
  useEffect(() => {
    if (!active || !section(path)) { last.current = ""; return; }
    const seen = new Set<string>();
    const target = (a: HTMLAnchorElement) => a.origin === location.origin && listing(a.pathname);
    const visible = new Set<HTMLAnchorElement>();
    const count = () => {
      if (document.hidden) return;
      if (last.current !== path) {
        last.current = path;
        metric("page");
        const item = listing(path);
        if (item) metric("view", item);
      }
      for (const link of visible) {
        const item = target(link);
        if (item && !seen.has(item)) { seen.add(item); metric("impression", item); }
      }
    };
    const observer = new IntersectionObserver(entries => {
      for (const e of entries) {
        const a = e.target as HTMLAnchorElement;
        if (e.intersectionRatio >= 0.5) visible.add(a); else visible.delete(a);
      }
      count();
    }, { threshold: 0.5 });
    const scan = (root: Element) => {
      for (const a of [root, ...root.querySelectorAll("a[href]")]) if (a instanceof HTMLAnchorElement && target(a)) observer.observe(a);
    };
    const changes = new MutationObserver(records => {
      for (const r of records) {
        if (r.type === "attributes" && r.target instanceof HTMLAnchorElement) { observer.unobserve(r.target); visible.delete(r.target); scan(r.target); }
        for (const n of r.addedNodes) if (n instanceof Element) scan(n);
      }
    });
    const click = (e: MouseEvent) => {
      if (e.button > 1 || !(e.target instanceof Element)) return;
      const a = e.target.closest<HTMLAnchorElement>("a[href]");
      const item = a && target(a);
      if (item) metric("click", item);
    };
    const visibility = () => document.hidden ? flush() : count();
    count(); scan(document.body);
    changes.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["href"] });
    document.addEventListener("click", click, true);
    document.addEventListener("auxclick", click, true);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", flush);
    return () => {
      changes.disconnect(); observer.disconnect();
      document.removeEventListener("click", click, true);
      document.removeEventListener("auxclick", click, true);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", flush);
    };
  }, [path, active]);
  return null;
}
