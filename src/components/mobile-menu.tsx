"use client";

import { useEffect, useRef } from "react";
import { MenuIcon } from "./icons";

/** Menú móvil con <details>: se cierra con Escape, al elegir un enlace y al hacer clic fuera. */
export function MobileMenu({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const summary = el.querySelector("summary");
    const nav = el.querySelector("nav");
    if (!summary || !nav) return;
    let motion: Animation | undefined;
    const setOpen = (open: boolean) => {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduce || !nav.animate) {
        motion?.cancel();
        motion = undefined;
        el.open = open;
        return;
      }
      if (motion) {
        if ((motion.playbackRate > 0) !== open) motion.reverse();
        return;
      }
      if (el.open === open) return;
      el.open = true;
      const duration = 390;
      const anim = nav.animate([
        { clipPath: "inset(0 0 100% 0)", transform: "translateY(-16px)", opacity: 0.45 },
        { clipPath: "inset(0 0 -40px 0)", transform: "translateY(0)", opacity: 1 },
      ], { duration, easing: "cubic-bezier(.32,.08,.25,1)" });
      motion = anim;
      if (!open) {
        anim.currentTime = duration;
        anim.playbackRate = -1.6;
      }
      anim.onfinish = () => {
        if (motion !== anim) return;
        el.open = anim.playbackRate > 0;
        motion = undefined;
      };
    };
    const toggle = (event: MouseEvent) => {
      event.preventDefault();
      setOpen(motion ? motion.playbackRate < 0 : !el.open);
    };
    const close = () => setOpen(false);
    summary.addEventListener("click", toggle);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && el.open) {
        close();
        el.querySelector("summary")?.focus();
      }
    };
    const onClick = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !el.open) return;
      if (!el.contains(e.target) || (nav.contains(e.target) && e.target.closest("a"))) close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick);
    return () => {
      motion?.cancel();
      summary.removeEventListener("click", toggle);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick);
    };
  }, []);

  return (
    <details ref={ref} className="lg:hidden">
      <summary className="flex h-11 w-11 cursor-pointer list-none items-center justify-center hover:bg-ink/5" aria-label="Menú">
        <MenuIcon />
      </summary>
      {children}
    </details>
  );
}
