"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { activeAdminLink, adminHref, adminSections } from "@/features/admin/navigation";
import { AdminIcon } from "./admin-icon";

export function AdminNavigation({ children }: { children: React.ReactNode }) {
  const params = useSearchParams();
  const active = activeAdminLink(usePathname(), params);
  const current = active?.section;
  const wholesale = useWholesaleCount(usePathname());
  const menu = useRef<HTMLDialogElement>(null);
  const tabs = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = tabs.current;
    const selected = bar?.querySelector<HTMLElement>('[aria-current="page"]');
    if (bar && selected && bar.scrollWidth > bar.clientWidth) {
      bar.scrollLeft = selected.offsetLeft - bar.offsetLeft - 16;
    }
  }, [active?.link]);
  const badge = (n: number, label: string) => n > 0 && <span className="ml-auto min-w-5 rounded-full bg-vermilion px-1.5 text-center text-xs font-bold leading-5 text-paper" data-testid="contador-mayorista">
    <span aria-hidden="true">{n > 99 ? "99+" : n}</span><span className="sr-only">{n} {label}</span>
  </span>;
  return (
    <>
      <nav className="panel-dock lg:hidden" aria-label="Accesos rápidos">
        {([["home","Inicio"],["products","Stock"],["sales","Ventas"],["truck","Compras"]] as const).map(([icon,label]) => {
          const section = adminSections.find(s => s.icon === icon)!;
          return <Link key={icon} prefetch={false} href={adminHref(section.links[0][0])} aria-current={section === current ? "true" : undefined}>
            <AdminIcon name={icon} />{label}
          </Link>;
        })}
        <button type="button" aria-haspopup="dialog" onClick={() => menu.current?.showModal()}>
          <svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M2 4h16M2 10h16M2 16h16"/></svg>
          Menú{wholesale > 0 && <span className="absolute top-1 right-2 size-2 rounded-full bg-vermilion" />}
        </button>
      </nav>
      <dialog ref={menu} className="panel-menu" aria-label="Menú del panel" onClick={e => { if(e.target === e.currentTarget) menu.current?.close(); }}>
        <div className="p-4">
          <div className="flex items-center justify-between"><strong className="text-xl">Menú del panel</strong><button className="min-h-11 px-3 font-semibold" onClick={()=>menu.current?.close()}>Cerrar ×</button></div>
          <div className="grid grid-cols-2 gap-2 py-3">
            {adminSections.map(s => <Link key={s.label} prefetch={false} href={adminHref(s.links[0][0])} aria-current={current === s ? "true" : undefined} onClick={()=>menu.current?.close()}>
              <AdminIcon name={s.icon}/>{s.label}{s.icon === "wholesale" && badge(wholesale,"solicitudes nuevas")}
            </Link>)}
            <Link href="/" onClick={()=>menu.current?.close()}>Ver la tienda ↗</Link>
          </div>
          <Link href="/admin/compras?vista=stock" onClick={()=>menu.current?.close()}>Asignar compras a stock propio →</Link>
          <Link href="/admin/precios-mayoristas" onClick={()=>menu.current?.close()}>Precios mayoristas →</Link>
        </div>
      </dialog>
      <nav aria-label="Panel del dueño" className="hidden lg:block min-w-0 border-b border-ink/15 bg-white px-3 py-2 lg:border-r lg:border-b-0 lg:px-2 lg:py-5">
        <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:thin] lg:sticky lg:top-5 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0">
          {adminSections.map((group) => (
            <li key={group.label} className="shrink-0">
              <Link href={adminHref(group.links[0][0])} prefetch={false} aria-current={current === group ? "true" : undefined}
                className={`inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-md border border-transparent px-2.5 text-sm font-semibold hover:border-emerald/30 hover:bg-paper-2 lg:flex ${current === group ? "bg-emerald/10 font-bold text-emerald" : ""}`}><AdminIcon name={group.icon} />{group.label}{group.label === "Mayorista" && badge(wholesale, wholesale === 1 ? "solicitud de pedido nueva" : "solicitudes de pedido nuevas")}</Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="panel-content min-w-0">
        {current && current.label !== "Inicio" && <p className="hidden lg:block border-b border-ink/10 bg-white px-4 py-3 text-sm text-ink/75 sm:px-6"><b className="text-ink">{current.label}</b> · {current.description}</p>}
        {current && current.links.length > 1 && (
          <nav ref={tabs} aria-label={current.label} className="flex gap-x-3 overflow-x-auto border-b border-ink/15 px-4 [scrollbar-width:thin] sm:flex-wrap sm:px-6">
            {current.links.map(([path, label]) => (
              <Link key={path} href={adminHref(path)} prefetch={false} aria-current={active?.link[0] === path ? "page" : undefined}
                className={`inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-1 text-sm ${active?.link[0] === path ? "border-emerald font-bold text-emerald" : "border-transparent hover:border-ink/40"}`}>{label}{path === "mayoristas/solicitud-de-pedido" && <span className="ml-1.5">{badge(wholesale, "por revisar")}</span>}</Link>
            ))}
          </nav>
        )}
        {children}
      </div>
    </>
  );
}

/** Solicitudes de pedido mayorista sin revisar. Se actualiza al navegar, cada minuto y al volver a la pestaña. */
function useWholesaleCount(pathname: string) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let request: AbortController | undefined;
    async function update() {
      if (document.hidden) return;
      request?.abort();
      const current = new AbortController();
      request = current;
      try {
        const res = await fetch("/api/admin/mayorista/contador", { cache: "no-store", signal: current.signal });
        if (res.ok) { const data = await res.json(); if (!current.signal.aborted && typeof data.total === "number") setN(data.total); }
      } catch { /* conserva el último número */ }
    }
    void update();
    const timer = window.setInterval(update, 60_000);
    document.addEventListener("visibilitychange", update);
    return () => { request?.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, [pathname]);
  return n;
}
